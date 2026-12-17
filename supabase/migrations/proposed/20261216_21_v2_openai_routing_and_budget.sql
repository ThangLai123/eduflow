BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep AI routing private and independent from public commercial settings.
CREATE TABLE public.ai_approved_model_routes (
  task text NOT NULL,
  model text NOT NULL,
  reasoning_efforts text[] NOT NULL CHECK (cardinality(reasoning_efforts) > 0 AND
    array_position(reasoning_efforts, NULL) IS NULL AND reasoning_efforts <@ ARRAY['none','low','medium','high','xhigh','max']),
  min_output_tokens integer NOT NULL CHECK (min_output_tokens >= 128),
  max_output_tokens integer NOT NULL CHECK (max_output_tokens BETWEEN min_output_tokens AND 128000),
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
  reasoning_effort text NOT NULL,
  max_output_tokens integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT ai_route_approved FOREIGN KEY (task, model) REFERENCES public.ai_approved_model_routes(task, model)
);
ALTER TABLE public.ai_model_routes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_model_routes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ai_model_routes TO service_role;

CREATE FUNCTION public.admin_update_ai_model_route(
  p_task text, p_model text, p_reason text, p_reasoning_effort text, p_max_output_tokens integer
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  previous_route jsonb;
  next_route jsonb;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(COALESCE(p_reason, ''))) NOT BETWEEN 5 AND 500 THEN
    RAISE EXCEPTION 'INVALID_REASON' USING ERRCODE = '22023';
  END IF;
  IF p_task IS NULL OR p_task NOT IN ('analytics.commentary','grading.read_score','lesson_plan.generate_period',
      'lesson_plan.generate_weekly','lecture.generate','quick_questions.generate','quick_questions.regenerate_one',
      'assessment.generate','assessment.regenerate_question','assessment.review_answer') THEN
    RAISE EXCEPTION 'INVALID_AI_TASK' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ai_model_routes:' || p_task, 20261221));
  SELECT to_jsonb(r) - 'updated_at' - 'updated_by' INTO previous_route FROM public.ai_model_routes r WHERE task = p_task;
  IF p_model IS NULL THEN
    IF p_reasoning_effort IS NOT NULL OR p_max_output_tokens IS NOT NULL THEN
      RAISE EXCEPTION 'INVALID_AI_ROUTE' USING ERRCODE = '22023';
    END IF;
    DELETE FROM public.ai_model_routes WHERE task = p_task;
  ELSE
    PERFORM 1 FROM public.ai_approved_model_routes a WHERE a.task = p_task AND a.model = p_model
      AND p_reasoning_effort = ANY(a.reasoning_efforts)
      AND p_max_output_tokens BETWEEN a.min_output_tokens AND a.max_output_tokens FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_AI_ROUTE' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.ai_model_routes AS r (task, model, reasoning_effort, max_output_tokens, updated_by)
    VALUES (p_task, p_model, p_reasoning_effort, p_max_output_tokens, auth.uid())
    ON CONFLICT (task) DO UPDATE SET model = EXCLUDED.model, reasoning_effort = EXCLUDED.reasoning_effort,
      max_output_tokens = EXCLUDED.max_output_tokens, updated_by = auth.uid(), updated_at = now()
    RETURNING to_jsonb(r) - 'updated_at' - 'updated_by' INTO next_route;
  END IF;
  PERFORM public.fn_v2_log_admin_activity('settings', 'update_ai_model', 'ai_model_route', p_task,
    'Cập nhật cấu hình tác vụ AI', previous_route, next_route, btrim(p_reason));
  RETURN jsonb_build_object('task', p_task, 'route', next_route);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_update_ai_model_route(text,text,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_ai_model_route(text,text,text,text,integer) TO authenticated;

CREATE INDEX idx_ai_usage_openai_budget_period ON public.ai_usage (usage_month, usage_date)
  WHERE metadata->>'provider' = 'openai' AND metadata ? 'budget_reserved_microusd';

CREATE TABLE public.ai_openai_budget (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  daily_microusd bigint CHECK (daily_microusd > 0),
  monthly_microusd bigint CHECK (monthly_microusd > 0),
  warning_percent integer NOT NULL DEFAULT 80 CHECK (warning_percent BETWEEN 1 AND 99),
  paused boolean NOT NULL DEFAULT false,
  CHECK (daily_microusd <= monthly_microusd),
  CHECK ((daily_microusd IS NULL) = (monthly_microusd IS NULL))
);
ALTER TABLE public.ai_openai_budget ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_openai_budget FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO public.ai_openai_budget DEFAULT VALUES;

CREATE FUNCTION public.admin_update_openai_budget(
  p_daily_microusd bigint, p_monthly_microusd bigint, p_warning_percent integer, p_paused boolean, p_reason text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  previous_budget jsonb;
  next_budget jsonb;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(COALESCE(p_reason, ''))) NOT BETWEEN 5 AND 500 THEN
    RAISE EXCEPTION 'INVALID_REASON' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('eduflow_openai_budget', 20261221));
  SELECT to_jsonb(b) - 'singleton' INTO previous_budget FROM public.ai_openai_budget b WHERE singleton;
  UPDATE public.ai_openai_budget b SET daily_microusd = p_daily_microusd, monthly_microusd = p_monthly_microusd,
    warning_percent = p_warning_percent, paused = p_paused WHERE singleton
    RETURNING to_jsonb(b) - 'singleton' INTO next_budget;
  PERFORM public.fn_v2_log_admin_activity('settings', 'update_ai_budget', 'ai_openai_budget', 'openai',
    'Cập nhật ngân sách OpenAI', previous_budget, next_budget, btrim(p_reason));
  RETURN next_budget;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_update_openai_budget(bigint,bigint,integer,boolean,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_openai_budget(bigint,bigint,integer,boolean,text) TO authenticated;

CREATE FUNCTION public.rpc_openai_budget_status(p_daily_microusd bigint, p_monthly_microusd bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  config public.ai_openai_budget%ROWTYPE;
  local_day date := (statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  used_today bigint;
  used_month bigint;
  daily_limit bigint;
  monthly_limit bigint;
BEGIN
  SELECT * INTO STRICT config FROM public.ai_openai_budget WHERE singleton;
  daily_limit := CASE WHEN p_daily_microusd > 0 THEN least(p_daily_microusd, config.daily_microusd) END;
  monthly_limit := CASE WHEN p_monthly_microusd > 0 THEN least(p_monthly_microusd, config.monthly_microusd) END;
  SELECT COALESCE(sum(amount), 0), COALESCE(sum(amount) FILTER (WHERE usage_date = local_day), 0)
  INTO used_month, used_today
  FROM (
    SELECT u.usage_date, CASE
      WHEN u.usage_status = 'reserved' OR COALESCE(u.metadata->>'provider_cost_uncertain','true') = 'true'
        THEN (u.metadata->>'budget_reserved_microusd')::bigint
      ELSE COALESCE((u.metadata->>'estimated_cost_microusd')::bigint, (u.metadata->>'budget_reserved_microusd')::bigint)
    END AS amount
    FROM public.ai_usage u WHERE u.usage_month = to_char(local_day, 'YYYY-MM')
      AND u.metadata->>'provider' = 'openai' AND u.metadata ? 'budget_reserved_microusd'
  ) AS costs;
  RETURN jsonb_build_object('dailyLimit', daily_limit, 'monthlyLimit', monthly_limit, 'usedToday', used_today,
    'usedMonth', used_month, 'configuredDaily', config.daily_microusd, 'configuredMonthly', config.monthly_microusd,
    'warningPercent', config.warning_percent, 'paused', config.paused,
    'nearLimit', COALESCE(used_today::numeric * 100 >= daily_limit::numeric * config.warning_percent OR
      used_month::numeric * 100 >= monthly_limit::numeric * config.warning_percent, false));
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_openai_budget_status(bigint,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_openai_budget_status(bigint,bigint) TO service_role;

-- Called only after quota reservation. Serializes the budget check and hold
-- across accounts. Existing settle metadata carries the measured estimate.
CREATE FUNCTION public.rpc_hold_openai_budget(
  p_user_id uuid, p_request_id uuid, p_max_microusd bigint, p_daily_microusd bigint, p_monthly_microusd bigint
)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  requested public.ai_usage%ROWTYPE;
  budget jsonb;
BEGIN
  IF p_max_microusd IS NULL OR p_daily_microusd IS NULL OR p_monthly_microusd IS NULL
    OR p_max_microusd <= 0 OR p_daily_microusd <= 0 OR p_monthly_microusd <= 0 THEN
    RETURN 'AI_NOT_CONFIGURED';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('eduflow_openai_budget', 20261221));
  SELECT * INTO requested FROM public.ai_usage
    WHERE user_id = p_user_id AND request_id = p_request_id FOR UPDATE;
  IF NOT FOUND OR requested.usage_status <> 'reserved' OR requested.metadata ? 'budget_reserved_microusd' OR
    requested.usage_date <> (statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date THEN
    RETURN 'AI_REQUEST_NOT_RESERVED';
  END IF;

  budget := public.rpc_openai_budget_status(p_daily_microusd, p_monthly_microusd);
  IF (budget->>'paused')::boolean THEN RETURN 'AI_PROVIDER_PAUSED'; END IF;
  IF (budget->>'usedToday')::numeric + p_max_microusd > (budget->>'dailyLimit')::numeric
    OR (budget->>'usedMonth')::numeric + p_max_microusd > (budget->>'monthlyLimit')::numeric THEN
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

CREATE FUNCTION public.admin_get_ai_provider_requests(p_before_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  cursor_time timestamptz;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_before_id IS NOT NULL THEN
    SELECT created_at INTO STRICT cursor_time FROM public.ai_usage
    WHERE id = p_before_id AND metadata->>'provider' = 'openai';
  END IF;
  RETURN (
    SELECT COALESCE(jsonb_agg(to_jsonb(recent) ORDER BY created_at DESC, id DESC), '[]')
    FROM (
      SELECT u.id, u.request_id, u.created_at, u.usage_status AS status,
        COALESCE(u.metadata->>'task_type', u.feature_code) AS task,
        COALESCE(u.metadata->>'resolved_model_name', u.metadata->>'model_name') AS model,
        u.metadata->>'reasoning_effort' AS reasoning_effort,
        (u.metadata->>'estimated_cost_microusd')::bigint AS cost_microusd,
        (u.metadata->>'budget_reserved_microusd')::bigint AS reserved_microusd,
        COALESCE((u.metadata->>'provider_cost_uncertain')::boolean, false) AS uncertain,
        (u.metadata->>'provider_latency_ms')::integer AS provider_latency_ms,
        (u.metadata->>'latency_ms')::integer AS total_latency_ms,
        u.metadata->>'error_code' AS error_code
      FROM public.ai_usage u WHERE u.metadata->>'provider' = 'openai'
        AND (p_before_id IS NULL OR (u.created_at, u.id) < (cursor_time, p_before_id))
      ORDER BY u.created_at DESC, u.id DESC LIMIT 50
    ) recent
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_ai_provider_requests(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_ai_provider_requests(uuid) TO authenticated;

COMMIT;
