BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep AI routing private and independent from public commercial settings.
CREATE TABLE public.ai_approved_model_routes (
  task text NOT NULL,
  model text NOT NULL CHECK (model IN ('gpt-6-luna','gpt-6.1-terra','gpt-6.2-sol')),
  approval_reference text NOT NULL CHECK (length(btrim(approval_reference)) >= 5),
  approved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task, model)
);
ALTER TABLE public.ai_approved_model_routes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_approved_model_routes FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.ai_approved_model_routes TO service_role;

CREATE TABLE public.ai_model_routes (
  task text PRIMARY KEY,
  model text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT ai_route_approved FOREIGN KEY (task, model) REFERENCES public.ai_approved_model_routes(task, model),
  CONSTRAINT ai_route_allowed CHECK (
    CASE
      WHEN task IN ('analytics.commentary','grading.read_score','lesson_plan.generate_period','lesson_plan.generate_weekly',
        'quick_questions.generate','quick_questions.regenerate_one','assessment.regenerate_question')
        THEN model IN ('gpt-6-luna','gpt-6.1-terra')
      WHEN task IN ('lecture.generate','assessment.generate','assessment.review_answer')
        THEN model IN ('gpt-6-luna','gpt-6.1-terra','gpt-6.2-sol')
      ELSE false
    END
  )
);
ALTER TABLE public.ai_model_routes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_model_routes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ai_model_routes TO service_role;

CREATE FUNCTION public.admin_update_ai_model_route(p_task text, p_model text, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  previous_model text;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(COALESCE(p_reason, ''))) NOT BETWEEN 5 AND 500 THEN
    RAISE EXCEPTION 'INVALID_REASON' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ai_model_routes:' || p_task, 20261221));
  SELECT model INTO previous_model FROM public.ai_model_routes WHERE task = p_task;
  IF p_model IS NULL THEN
    IF p_task NOT IN ('analytics.commentary','grading.read_score','lesson_plan.generate_period',
      'lesson_plan.generate_weekly','lecture.generate','quick_questions.generate','quick_questions.regenerate_one',
      'assessment.generate','assessment.regenerate_question','assessment.review_answer') THEN
      RAISE EXCEPTION 'INVALID_AI_TASK' USING ERRCODE = '22023';
    END IF;
    DELETE FROM public.ai_model_routes WHERE task = p_task;
  ELSE
    INSERT INTO public.ai_model_routes (task, model, updated_by)
    VALUES (p_task, p_model, auth.uid())
    ON CONFLICT (task) DO UPDATE SET model = EXCLUDED.model, updated_by = auth.uid(), updated_at = now();
  END IF;
  PERFORM public.fn_v2_log_admin_activity('settings', 'update_ai_model', 'ai_model_route', p_task,
    'Cập nhật model tác vụ AI', jsonb_build_object('model', previous_model),
    jsonb_build_object('model', p_model), btrim(p_reason));
  RETURN jsonb_build_object('task', p_task, 'model', p_model);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_update_ai_model_route(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_ai_model_route(text,text,text) TO authenticated;

CREATE INDEX idx_ai_usage_openai_budget_period ON public.ai_usage (usage_month, usage_date)
  WHERE metadata->>'provider' = 'openai' AND metadata ? 'budget_reserved_microusd';

-- Called only after quota reservation. Serializes the budget check and hold
-- across accounts. Existing settle metadata carries the measured estimate.
CREATE FUNCTION public.rpc_hold_openai_budget(
  p_user_id uuid, p_request_id uuid, p_max_microusd bigint, p_daily_microusd bigint, p_monthly_microusd bigint
)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  requested public.ai_usage%ROWTYPE;
  local_day date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  local_month text := to_char(local_day, 'YYYY-MM');
  used_today numeric;
  used_month numeric;
BEGIN
  IF p_max_microusd IS NULL OR p_daily_microusd IS NULL OR p_monthly_microusd IS NULL
    OR p_max_microusd <= 0 OR p_daily_microusd <= 0 OR p_monthly_microusd <= 0 THEN
    RETURN 'AI_NOT_CONFIGURED';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('eduflow_openai_budget', 20261221));
  SELECT * INTO requested FROM public.ai_usage
    WHERE user_id = p_user_id AND request_id = p_request_id FOR UPDATE;
  IF NOT FOUND OR requested.usage_status <> 'reserved' OR requested.metadata ? 'budget_reserved_microusd' THEN
    RETURN 'AI_REQUEST_NOT_RESERVED';
  END IF;

  SELECT COALESCE(sum(amount), 0), COALESCE(sum(amount) FILTER (WHERE usage_date = local_day), 0)
  INTO used_month, used_today
  FROM (
    SELECT u.usage_date, CASE
      WHEN u.usage_status = 'reserved' OR COALESCE(u.metadata->>'provider_cost_uncertain','true') = 'true'
        THEN (u.metadata->>'budget_reserved_microusd')::bigint
      ELSE COALESCE((u.metadata->>'estimated_cost_microusd')::bigint, 0)
    END AS amount
    FROM public.ai_usage u WHERE u.usage_month = local_month
      AND u.metadata->>'provider' = 'openai' AND u.metadata ? 'budget_reserved_microusd'
  ) AS costs;
  IF used_today + p_max_microusd > p_daily_microusd OR used_month + p_max_microusd > p_monthly_microusd THEN
    RETURN 'AI_PROVIDER_BUDGET';
  END IF;

  -- Limit personal races too, using the existing reserved-usage queue.
  IF (SELECT count(*) FROM public.ai_usage
    WHERE user_id = p_user_id AND created_at >= now() - interval '1 minute'
      AND metadata ? 'budget_reserved_microusd') >= 6 THEN
    RETURN 'AI_RATE_LIMIT';
  END IF;

  UPDATE public.ai_usage SET metadata = metadata || jsonb_build_object(
    'provider', 'openai', 'budget_reserved_microusd', p_max_microusd, 'provider_cost_uncertain', true
  ) WHERE id = requested.id;
  RETURN 'OK';
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_hold_openai_budget(uuid,uuid,bigint,bigint,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_hold_openai_budget(uuid,uuid,bigint,bigint,bigint) TO service_role;

CREATE FUNCTION public.rpc_settle_openai_usage(
  p_user_id uuid, p_request_id uuid, p_final_status text, p_metadata jsonb
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM public.ai_usage WHERE user_id = p_user_id AND request_id = p_request_id
    AND usage_status = 'reserved' AND metadata->>'provider' = 'openai' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM public.rpc_finalize_ai_usage(p_user_id, p_request_id, p_final_status, p_metadata);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_settle_openai_usage(uuid,uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_settle_openai_usage(uuid,uuid,text,jsonb) TO service_role;

CREATE FUNCTION public.rpc_save_openai_material(
  p_user_id uuid, p_request_id uuid, p_material_type text, p_title text,
  p_content jsonb, p_material_metadata jsonb, p_usage_metadata jsonb
)
RETURNS public.teacher_materials LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  saved public.teacher_materials%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.ai_usage WHERE user_id = p_user_id AND request_id = p_request_id
    AND usage_status = 'reserved' AND metadata->>'provider' = 'openai'
    AND metadata ? 'budget_reserved_microusd' AND metadata->>'material_type' = p_material_type FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AI_REQUEST_NOT_RESERVED' USING ERRCODE = '55000'; END IF;
  INSERT INTO public.teacher_materials (owner_user_id, material_type, title, content, status, metadata)
  VALUES (p_user_id, p_material_type, left(p_title, 300), p_content, 'draft',
    p_material_metadata || jsonb_build_object('source_request_id', p_request_id, 'ai_provider', 'openai'))
  RETURNING * INTO saved;
  PERFORM public.rpc_finalize_ai_usage(p_user_id, p_request_id, 'succeeded',
    p_usage_metadata || jsonb_build_object('material_id', saved.id));
  RETURN saved;
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_save_openai_material(uuid,uuid,text,text,jsonb,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_save_openai_material(uuid,uuid,text,text,jsonb,jsonb,jsonb) TO service_role;

CREATE FUNCTION public.admin_get_ai_provider_usage()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  local_day date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  RETURN (
    WITH usage AS MATERIALIZED (
      SELECT u.usage_date, COALESCE(u.metadata->>'task_type', u.feature_code) AS task, u.usage_status AS status,
        CASE WHEN u.quota_source = 'trial' THEN 'PLUS dùng thử'
          WHEN u.group_id IS NOT NULL THEN upper(COALESCE(p.code, 'free')) || ' nhóm'
          ELSE upper(COALESCE(p.code, 'free')) || ' cá nhân'
        END AS plan, u.group_id, u.units_consumed,
        COALESCE((u.metadata->>'input_tokens')::bigint, 0) AS tokens_in,
        COALESCE((u.metadata->>'cached_input_tokens')::bigint, 0) AS cache_tokens,
        COALESCE((u.metadata->>'output_tokens')::bigint, 0) AS tokens_out,
        COALESCE((u.metadata->>'reasoning_tokens')::bigint, 0) AS reasoning_tokens,
        COALESCE((u.metadata->>'estimated_cost_microusd')::bigint, 0) AS cost,
        (u.metadata->>'latency_ms')::integer AS latency,
        COALESCE(u.metadata->>'provider_cost_uncertain','false') = 'true' AS uncertain
      FROM public.ai_usage u LEFT JOIN public.subscription_plans p ON p.id = u.plan_id
      WHERE u.usage_month = to_char(local_day, 'YYYY-MM') AND u.metadata->>'provider' = 'openai'
    ), dimensions AS (
      SELECT 'month'::text AS dimension, 'all'::text AS label, u.* FROM usage u
      UNION ALL SELECT 'day', 'all', u.* FROM usage u WHERE usage_date = local_day
      UNION ALL SELECT 'feature', task, u.* FROM usage u
      UNION ALL SELECT 'plan', plan, u.* FROM usage u
      UNION ALL SELECT 'group', group_id::text, u.* FROM usage u WHERE group_id IS NOT NULL
    ), totals AS (
      SELECT dimension, label, count(*) AS requests,
        COALESCE(sum(units_consumed) FILTER (WHERE status = 'succeeded'), 0) AS units,
        count(*) FILTER (WHERE status IN ('refunded','failed')) AS errors,
        count(*) FILTER (WHERE uncertain) AS uncertain_requests,
        sum(tokens_in) AS input_tokens, sum(cache_tokens) AS cached_tokens,
        sum(tokens_out) AS output_tokens, sum(reasoning_tokens) AS reasoning_tokens, sum(cost) AS cost_microusd,
        round((percentile_cont(0.5) WITHIN GROUP (ORDER BY latency) FILTER (WHERE status = 'succeeded'))::numeric) AS p50_ms,
        round((percentile_cont(0.95) WITHIN GROUP (ORDER BY latency) FILTER (WHERE status = 'succeeded'))::numeric) AS p95_ms
      FROM dimensions GROUP BY dimension, label
    )
    SELECT COALESCE(jsonb_agg(to_jsonb(totals) ORDER BY dimension, cost_microusd DESC, label), '[]') FROM totals
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_ai_provider_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_ai_provider_usage() TO authenticated;

COMMIT;
