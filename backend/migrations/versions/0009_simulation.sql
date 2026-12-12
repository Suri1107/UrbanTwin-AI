CREATE FUNCTION accounts.save_simulation(token text, payload jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE uid bigint; sid bigint; eid bigint;
BEGIN
 SELECT user_id INTO uid FROM accounts.sessions WHERE token_hash=token AND expires_at>now() FOR UPDATE;
 IF uid IS NULL THEN RETURN NULL; END IF;
 INSERT INTO urban.simulation_scenarios(user_id,kind,parameters) VALUES(uid,payload->'parameters'->>'kind',payload->'parameters') RETURNING id INTO sid;
 INSERT INTO urban.simulation_executions(scenario_id,dataset_id,seed,engine_version,finished_at)
 VALUES(sid,payload->>'dataset',(payload->>'seed')::bigint,payload->>'engine',now()) RETURNING id INTO eid;
 INSERT INTO urban.simulation_results VALUES(eid,payload->'baseline',payload-'baseline');
 RETURN sid;
END $$;
CREATE FUNCTION accounts.sim_history(token text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'created_at',s.created_at,'parameters',s.parameters) ORDER BY s.id DESC),'[]')
 FROM urban.simulation_scenarios s JOIN accounts.sessions a ON a.user_id=s.user_id WHERE a.token_hash=token AND a.expires_at>now()
$$;
CREATE FUNCTION accounts.sim_result(token text,sid bigint) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT r.outcome||jsonb_build_object('baseline',r.baseline,'id',s.id)
 FROM urban.simulation_scenarios s JOIN accounts.sessions a ON a.user_id=s.user_id
 JOIN urban.simulation_executions e ON e.scenario_id=s.id JOIN urban.simulation_results r ON r.execution_id=e.id
 WHERE a.token_hash=token AND a.expires_at>now() AND s.id=sid
$$;
-- Expiring a demo account removes its owned simulations in dependency order.
ALTER TABLE urban.simulation_results DROP CONSTRAINT simulation_results_execution_id_fkey,
 ADD FOREIGN KEY(execution_id) REFERENCES urban.simulation_executions ON DELETE CASCADE;
ALTER TABLE urban.simulation_executions DROP CONSTRAINT simulation_executions_scenario_id_fkey,
 ADD FOREIGN KEY(scenario_id) REFERENCES urban.simulation_scenarios ON DELETE CASCADE;
ALTER TABLE urban.simulation_scenarios DROP CONSTRAINT simulation_scenarios_user_id_fkey,
 ADD FOREIGN KEY(user_id) REFERENCES urban.users ON DELETE CASCADE;
REVOKE ALL ON FUNCTION accounts.save_simulation(text,jsonb),accounts.sim_history(text),accounts.sim_result(text,bigint) FROM PUBLIC;
DO $$ BEGIN IF EXISTS(SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
 GRANT EXECUTE ON FUNCTION accounts.save_simulation(text,jsonb),accounts.sim_history(text),accounts.sim_result(text,bigint) TO urbantwin_reader;
END IF; END $$;
