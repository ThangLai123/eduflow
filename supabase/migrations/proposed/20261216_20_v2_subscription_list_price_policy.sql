-- Apply after Migration 19. Only the list-price catalogue is updated.
BEGIN;

SET LOCAL lock_timeout = '10s';
-- Order creation writes this table before computing a quote. Drain those
-- transactions first so orders on either side of the cutover use one catalogue.
LOCK TABLE public.payment_orders, public.subscription_plans, public.subscription_group_plans
  IN SHARE ROW EXCLUSIVE MODE;

CREATE FUNCTION public.fn_v2_check_subscription_price_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  personal_basic public.subscription_plans%ROWTYPE;
  personal_plus public.subscription_plans%ROWTYPE;
  group_basic public.subscription_group_plans%ROWTYPE;
  group_plus public.subscription_group_plans%ROWTYPE;
BEGIN
  -- Retain row locks until commit so concurrent updates cannot each validate
  -- against the other transaction's previous prices.
  SELECT * INTO STRICT personal_basic FROM public.subscription_plans WHERE code = 'basic' FOR SHARE;
  SELECT * INTO STRICT personal_plus FROM public.subscription_plans WHERE code = 'plus' FOR SHARE;
  SELECT * INTO STRICT group_basic FROM public.subscription_group_plans WHERE plan_code = 'basic' FOR SHARE;
  SELECT * INTO STRICT group_plus FROM public.subscription_group_plans WHERE plan_code = 'plus' FOR SHARE;

  IF EXISTS (
    SELECT 1 FROM (VALUES
      (personal_basic.price_monthly_vnd, personal_plus.price_monthly_vnd,
       group_basic.price_monthly_vnd, group_plus.price_monthly_vnd),
      (personal_basic.price_quarterly_vnd, personal_plus.price_quarterly_vnd,
       group_basic.price_quarterly_vnd, group_plus.price_quarterly_vnd),
      (personal_basic.price_yearly_vnd, personal_plus.price_yearly_vnd,
       group_basic.price_yearly_vnd, group_plus.price_yearly_vnd)
    ) AS prices(basic_personal, plus_personal, basic_group, plus_group)
    WHERE plus_personal <= basic_personal OR plus_group <= basic_group
       OR basic_group <= basic_personal OR plus_group <= plus_personal
  ) THEN
    RAISE EXCEPTION 'INVALID_PRICE_ORDER: Trong cùng chu kỳ, giá PLUS phải cao hơn BASIC cùng hình thức và giá nhóm phải cao hơn giá cá nhân cùng cấp.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_check_subscription_price_order() FROM PUBLIC, anon, authenticated;

-- Deferred so an authorized batch can change both catalogues atomically.
CREATE CONSTRAINT TRIGGER trg_v2_personal_price_order
  AFTER INSERT OR DELETE OR UPDATE OF code, price_monthly_vnd, price_quarterly_vnd, price_yearly_vnd
  ON public.subscription_plans DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.fn_v2_check_subscription_price_order();

CREATE CONSTRAINT TRIGGER trg_v2_group_price_order
  AFTER INSERT OR DELETE OR UPDATE OF plan_code, price_monthly_vnd, price_quarterly_vnd, price_yearly_vnd
  ON public.subscription_group_plans DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.fn_v2_check_subscription_price_order();

DO $$
DECLARE
  target record;
  personal_before public.subscription_plans%ROWTYPE;
  personal_after public.subscription_plans%ROWTYPE;
  group_before public.subscription_group_plans%ROWTYPE;
  group_after public.subscription_group_plans%ROWTYPE;
  migration_reason constant text := 'Migration 20: bảng giá niêm yết EduFlow đã duyệt';
BEGIN
  FOR target IN
    SELECT * FROM (VALUES
      ('free', 0, 0, 0, NULL::integer, NULL::integer, NULL::integer),
      ('basic', 99000, 199000, 699000, 139000, 329000, 1099000),
      ('plus', 199000, 399000, 1399000, 249000, 599000, 1999000)
    ) AS prices(code, personal_month, personal_quarter, personal_year, group_month, group_quarter, group_year)
  LOOP
    SELECT * INTO STRICT personal_before FROM public.subscription_plans WHERE code = target.code;
    IF (personal_before.price_monthly_vnd, personal_before.price_quarterly_vnd, personal_before.price_yearly_vnd)
       IS DISTINCT FROM (target.personal_month, target.personal_quarter, target.personal_year) THEN
      UPDATE public.subscription_plans
      SET price_monthly_vnd = target.personal_month,
          price_quarterly_vnd = target.personal_quarter,
          price_yearly_vnd = target.personal_year
      WHERE id = personal_before.id
      RETURNING * INTO personal_after;

      INSERT INTO public.subscription_plan_versions (plan_id, version_number, snapshot, change_reason, changed_by)
      SELECT personal_after.id, COALESCE(max(version_number), 0) + 1, to_jsonb(personal_after), migration_reason, auth.uid()
      FROM public.subscription_plan_versions WHERE plan_id = personal_after.id;

      PERFORM public.fn_v2_log_admin_activity(
        'plans', 'update_plan', 'subscription_plan', personal_after.id::text,
        format('Cập nhật bảng giá cá nhân %s', upper(target.code)),
        to_jsonb(personal_before), to_jsonb(personal_after), migration_reason
      );
    END IF;

    IF target.group_month IS NOT NULL THEN
      SELECT * INTO STRICT group_before
      FROM public.subscription_group_plans WHERE plan_code = target.code AND plan_id = personal_before.id;
      IF (group_before.price_monthly_vnd, group_before.price_quarterly_vnd, group_before.price_yearly_vnd)
         IS DISTINCT FROM (target.group_month, target.group_quarter, target.group_year) THEN
        UPDATE public.subscription_group_plans
        SET price_monthly_vnd = target.group_month,
            price_quarterly_vnd = target.group_quarter,
            price_yearly_vnd = target.group_year,
            config_version = config_version + 1,
            updated_by = auth.uid()
        WHERE plan_id = group_before.plan_id
        RETURNING * INTO group_after;

        PERFORM public.fn_v2_log_admin_activity(
          'plans', 'update_group_plan', 'subscription_group_plan', target.code,
          format('Cập nhật bảng giá nhóm %s', upper(target.code)),
          to_jsonb(group_before), to_jsonb(group_after), migration_reason
        );
      END IF;
    END IF;
  END LOOP;
END;
$$;

SET CONSTRAINTS trg_v2_personal_price_order, trg_v2_group_price_order IMMEDIATE;

ALTER TABLE public.subscription_plans ADD CONSTRAINT chk_v2_personal_list_prices CHECK (
  CASE WHEN code = 'free' THEN
    price_monthly_vnd IS NOT DISTINCT FROM 0
    AND price_quarterly_vnd IS NOT DISTINCT FROM 0
    AND price_yearly_vnd IS NOT DISTINCT FROM 0
  ELSE COALESCE(
    price_monthly_vnd >= 2000 AND price_quarterly_vnd >= 2000 AND price_yearly_vnd >= 2000
    AND price_quarterly_vnd < price_monthly_vnd::bigint * 3
    AND price_yearly_vnd < price_quarterly_vnd::bigint * 4
    AND price_yearly_vnd < price_monthly_vnd::bigint * 12,
    false
  ) END
);

ALTER TABLE public.subscription_group_plans ADD CONSTRAINT chk_v2_group_list_prices CHECK (
  price_quarterly_vnd < price_monthly_vnd::bigint * 3
  AND price_yearly_vnd < price_quarterly_vnd::bigint * 4
  AND price_yearly_vnd < price_monthly_vnd::bigint * 12
);

-- Hosted default privileges may grant these roles directly. Both payOS
-- webhook and status reconciliation invoke this RPC with service_role.
REVOKE EXECUTE ON FUNCTION public.rpc_next_payos_order_code() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_next_payos_order_code() TO service_role;
REVOKE EXECUTE ON FUNCTION public.rpc_record_verified_payment_event(
  text, text, text, bigint, text, text, integer, timestamptz, jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_record_verified_payment_event(
  text, text, text, bigint, text, text, integer, timestamptz, jsonb
) TO service_role;

COMMIT;
