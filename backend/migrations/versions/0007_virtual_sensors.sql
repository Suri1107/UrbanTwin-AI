CREATE SCHEMA iot;
CREATE TABLE iot.devices (
    sensor_id text PRIMARY KEY REFERENCES urban.sensors,
    label text NOT NULL, typical_low real NOT NULL, typical_high real NOT NULL,
    CHECK (typical_low < typical_high)
);
CREATE TABLE iot.frames (
    tick bigint PRIMARY KEY CHECK (tick >= 0), simulated_at timestamptz NOT NULL UNIQUE,
    emitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    devices jsonb NOT NULL, generator text NOT NULL DEFAULT 'blr-iot-v1/seed-19'
);
CREATE INDEX sensor_alert_lookup ON urban.sensor_alerts(sensor_id,raised_at DESC);

-- Internal transition. Caller acquires the transaction lock before advancing the clock.
CREATE FUNCTION iot.append_tick() RETURNS bigint LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
    step bigint; stamp timestamptz; d record; latest record; previous_alert record;
    raw double precision; health text; state jsonb := '[]'::jsonb;
BEGIN
    SELECT coalesce(max(tick)+1,0) INTO step FROM iot.frames;
    stamp := timestamptz '2026-12-08 00:00:00+00' + step * interval '1 minute';
    FOR d IN SELECT s.id,s.kind,s.unit,s.interval_seconds,s.zone_id,
                    public.ST_X(s.geom) AS lon,public.ST_Y(s.geom) AS lat,c.*
             FROM iot.devices c JOIN urban.sensors s ON s.id=c.sensor_id ORDER BY s.id LOOP
        raw := NULL;
        IF mod(step*60,d.interval_seconds) = 0 AND NOT (d.kind='Traffic volume' AND mod(step,24) BETWEEN 5 AND 9) THEN
            raw := round((d.typical_low + (d.typical_high-d.typical_low) *
                        (get_byte(decode(md5('19/'||d.id||'/'||step),'hex'),0)/255.0))::numeric,1);
            IF d.kind='Vehicle speed' AND mod(step,24) IN (12,13) THEN raw := -5; END IF;
            IF d.kind='PM2.5' AND mod(step,24) IN (17,18) THEN raw := 95; END IF;
            IF d.kind='Traffic volume' THEN raw := round(raw); END IF;
            INSERT INTO urban.sensor_readings(sensor_id,observed_at,value) VALUES(d.id,stamp,raw);
        END IF;
        SELECT observed_at,value INTO latest FROM urban.sensor_readings
            WHERE sensor_id=d.id ORDER BY observed_at DESC LIMIT 1;
        health := CASE
            WHEN latest.observed_at IS NULL OR stamp-latest.observed_at >= make_interval(secs=>2*d.interval_seconds) THEN 'Offline'
            WHEN latest.value < 0 THEN 'Fault'
            WHEN d.kind='PM2.5' AND latest.value > 80 THEN 'Anomaly'
            ELSE 'Healthy' END;
        SELECT id,reason INTO previous_alert FROM urban.sensor_alerts
            WHERE sensor_id=d.id AND resolved_at IS NULL ORDER BY id DESC LIMIT 1;
        IF previous_alert.reason IS DISTINCT FROM health THEN
            IF previous_alert.id IS NOT NULL THEN
                UPDATE urban.sensor_alerts SET resolved_at=stamp WHERE id=previous_alert.id;
            END IF;
            IF health <> 'Healthy' THEN
                INSERT INTO urban.sensor_alerts(sensor_id,raised_at,reason) VALUES(d.id,stamp,health);
            END IF;
        END IF;
        state := state || jsonb_build_object('id',d.id,'label',d.label,'kind',d.kind,'unit',d.unit,
            'zone',d.zone_id,'interval',d.interval_seconds,'lat',d.lat,'lon',d.lon,'status',health,
            'reading',raw,'last_value',latest.value,'last_seen',latest.observed_at);
    END LOOP;
    IF jsonb_array_length(state)=0 THEN RAISE EXCEPTION 'Seed the virtual network first'; END IF;
    INSERT INTO iot.frames(tick,simulated_at,devices) VALUES(step,stamp,state);
    RETURN step;
END $$;
REVOKE ALL ON FUNCTION iot.append_tick() FROM PUBLIC;

-- The service login can advance only this deterministic scenario, at most once per five seconds.
CREATE FUNCTION iot.advance() RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(814139,9);
    IF EXISTS (SELECT FROM iot.frames WHERE tick=(SELECT max(tick) FROM iot.frames)
               AND emitted_at > clock_timestamp()-interval '5 seconds') THEN RETURN NULL; END IF;
    RETURN iot.append_tick();
END $$;
REVOKE ALL ON FUNCTION iot.advance() FROM PUBLIC;
DO $$ BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='urbantwin_reader') THEN
        GRANT USAGE ON SCHEMA iot TO urbantwin_reader;
        GRANT SELECT ON iot.frames, urban.sensor_alerts TO urbantwin_reader;
    END IF;
END $$;
