BEGIN;
SET LOCAL lock_timeout = '5s';

-- Dedicated short-lived budget. No references to subscriptions, customers or quota.
CREATE TABLE public.eduflow_oa_uat_gate (
  only_row boolean PRIMARY KEY CHECK (only_row),
  ceiling integer NOT NULL CHECK (ceiling BETWEEN 1 AND 5000000),
  expires_at timestamptz NOT NULL
);
CREATE TABLE public.eduflow_oa_uat_ledger (
  request_name text PRIMARY KEY,
  held integer NOT NULL CHECK (held > 0),
  cost integer CHECK (cost >= 0 AND cost <= held),
  outcome jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.eduflow_oa_uat_gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eduflow_oa_uat_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.eduflow_oa_uat_gate, public.eduflow_oa_uat_ledger FROM PUBLIC, anon, authenticated, service_role;
-- The scoped launcher sets the ceiling and expiry only after verifying available credit.

CREATE FUNCTION public.eduflow_oa_uat_hold(p_name text, p_max integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
DECLARE allowed public.eduflow_oa_uat_gate%ROWTYPE;
BEGIN
  SELECT * INTO allowed FROM public.eduflow_oa_uat_gate WHERE only_row FOR UPDATE;
  IF NOT FOUND OR allowed.expires_at <= clock_timestamp() OR p_max IS NULL
    OR p_max <= 0 OR p_name !~ '^[a-z0-9._-]{1,100}$' THEN RETURN false; END IF;
  -- Keep every upper bound in the short-lived benchmark budget until the run closes.
  IF COALESCE((SELECT sum(held) FROM public.eduflow_oa_uat_ledger), 0) + p_max > allowed.ceiling THEN
    RETURN false;
  END IF;
  INSERT INTO public.eduflow_oa_uat_ledger (request_name, held) VALUES (p_name, p_max)
  ON CONFLICT DO NOTHING;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.eduflow_oa_uat_complete(p_name text, p_cost integer, p_outcome jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
BEGIN
  PERFORM 1 FROM public.eduflow_oa_uat_gate WHERE only_row FOR UPDATE;
  UPDATE public.eduflow_oa_uat_ledger
  SET cost = p_cost, outcome = p_outcome WHERE request_name = p_name AND outcome IS NULL;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.eduflow_oa_uat_hold(text,integer),
  public.eduflow_oa_uat_complete(text,integer,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eduflow_oa_uat_hold(text,integer),
  public.eduflow_oa_uat_complete(text,integer,jsonb) TO service_role;
COMMIT;
