/*
  GRINDxGAMING Supabase Data API migration
  Run this in Supabase Dashboard -> SQL Editor after schema-supabase.sql.

  The app's Express API calls this single RPC using a server-only Supabase key.
  Mutating workflows execute within one PostgreSQL transaction per RPC request.
*/


CREATE OR REPLACE FUNCTION public.grindx_execute(p_action text, p_args jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id integer;
  v_session_id bigint;
  v_billing_id bigint;
  v_players integer;
  v_duration integer;
  v_additional integer;
  v_discount numeric(5,2);
  v_hourly numeric(10,2);
  v_half numeric(10,2);
  v_gross numeric(10,2);
  v_discount_amount numeric(10,2);
  v_total numeric(10,2);
  v_per_person numeric(10,2);
  v_start timestamp(0);
  v_end timestamp(0);
  v_session record;
  v_old record;
  v_rate record;
  v_result jsonb;
  v_row jsonb;
BEGIN
  CASE p_action
    WHEN 'health' THEN
      RETURN jsonb_build_object('status', 'ok');

    WHEN 'get_all_playstations' THEN
      SELECT COALESCE(jsonb_agg(item ORDER BY (item->>'PlayStationID')::bigint), '[]'::jsonb)
      INTO v_result
      FROM (
        SELECT jsonb_build_object(
          'PlayStationID', ps.playstationid,
          'PlayStationType', ps.playstationtype,
          'PlayStationName', ps.playstationname,
          'IsAvailable', (s.sessionid IS NULL),
          'ActiveSessionID', s.sessionid,
          'StartTime', CASE WHEN s.starttime IS NULL THEN NULL ELSE to_char(s.starttime, 'YYYY-MM-DD"T"HH24:MI:SS') END,
          'ActivePlayersNumber', s.playersnumber,
          'ActiveDurationMinutes', s.durationminutes,
          'ActiveGrossAmount', s.grossamount,
          'ActiveDiscountPercent', s.discountpercent,
          'ActiveDiscountAmount', s.discountamount,
          'ActiveTotalAmount', s.totalamount,
          'ActivePerPersonAmount', s.perpersonamount,
          'rates', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'PlayersNumber', r.playersnumber,
              'HourlyAmount', r.hourlyamount,
              'HalfHourAmount', r.halfhouramount
            ) ORDER BY r.playersnumber)
            FROM public.playstationrates r WHERE r.playstationid = ps.playstationid
          ), '[]'::jsonb)
        ) AS item
        FROM public.playstations ps
        LEFT JOIN LATERAL (
          SELECT * FROM public.sessions sx
          WHERE sx.playstationid = ps.playstationid AND sx.endtime IS NULL
          ORDER BY sx.sessionid DESC LIMIT 1
        ) s ON TRUE
        WHERE ps.isdeleted = FALSE
      ) q;
      RETURN v_result;

    WHEN 'get_session' THEN
      SELECT to_jsonb(q) INTO v_result FROM (
        SELECT sessionid AS "SessionID", playstationid AS "PlayStationID",
          playersnumber AS "PlayersNumber", durationminutes AS "DurationMinutes",
          to_char(starttime, 'YYYY-MM-DD"T"HH24:MI:SS') AS "StartTime",
          grossamount AS "GrossAmount", discountpercent AS "DiscountPercent",
          discountamount AS "DiscountAmount", totalamount AS "TotalAmount",
          perpersonamount AS "PerPersonAmount", hourlyrate AS "HourlyRate",
          halfhourrate AS "HalfHourRate"
        FROM public.sessions
        WHERE playstationid = (p_args->>'PlayStationID')::integer AND endtime IS NULL
        ORDER BY sessionid DESC LIMIT 1
      ) q;
      RETURN v_result;

    WHEN 'add_playstation' THEN
      INSERT INTO public.playstations(playstationtype, playstationname, isavailable, isdeleted)
      VALUES (upper(p_args->>'PlayStationType'), trim(p_args->>'PlayStationName'), TRUE, FALSE)
      RETURNING playstationid INTO v_id;
      IF jsonb_typeof(p_args->'rates') <> 'array' OR jsonb_array_length(p_args->'rates') <> 4 THEN
        RAISE EXCEPTION 'Add rates for 1, 2, 3 and 4 players.';
      END IF;
      INSERT INTO public.playstationrates(playstationid, playersnumber, hourlyamount, halfhouramount)
      SELECT v_id, (r->>'PlayersNumber')::smallint, (r->>'HourlyAmount')::numeric, (r->>'HalfHourAmount')::numeric
      FROM jsonb_array_elements(p_args->'rates') r;
      RETURN jsonb_build_object('id', v_id);

    WHEN 'update_console_rates' THEN
      v_id := (p_args->>'PlayStationID')::integer;
      PERFORM 1 FROM public.playstations
        WHERE playstationid = v_id AND isdeleted = FALSE AND isavailable = TRUE FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Console not found or currently in use. End its session before changing rates.'; END IF;
      IF jsonb_typeof(p_args->'rates') <> 'array' OR jsonb_array_length(p_args->'rates') <> 4 THEN
        RAISE EXCEPTION 'Add rates for 1, 2, 3 and 4 players.';
      END IF;
      DELETE FROM public.playstationrates WHERE playstationid = v_id;
      INSERT INTO public.playstationrates(playstationid, playersnumber, hourlyamount, halfhouramount)
      SELECT v_id, (r->>'PlayersNumber')::smallint, (r->>'HourlyAmount')::numeric, (r->>'HalfHourAmount')::numeric
      FROM jsonb_array_elements(p_args->'rates') r;
      RETURN jsonb_build_object('success', true);

    WHEN 'reserve' THEN
      v_id := (p_args->>'PlayStationID')::integer;
      v_players := (p_args->>'PlayersNumber')::integer;
      v_duration := (p_args->>'DurationMinutes')::integer;
      v_discount := COALESCE((p_args->>'DiscountPercent')::numeric, 0);
      IF v_players NOT BETWEEN 1 AND 4 THEN RAISE EXCEPTION 'Player count must be between 1 and 4.'; END IF;
      IF v_duration < 30 OR v_duration % 30 <> 0 THEN RAISE EXCEPTION 'Session duration must be a positive 30-minute increment.'; END IF;
      IF v_discount < 0 OR v_discount > 100 THEN RAISE EXCEPTION 'Discount must be between 0 and 100%%.'; END IF;
      PERFORM 1 FROM public.playstations WHERE playstationid = v_id AND isdeleted = FALSE AND isavailable = TRUE FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'This console is already reserved or does not exist.'; END IF;
      SELECT hourlyamount, halfhouramount INTO v_rate FROM public.playstationrates WHERE playstationid = v_id AND playersnumber = v_players;
      IF NOT FOUND THEN
    RAISE EXCEPTION 'No saved rate exists for % player(s). Edit this console rates in setup.', v_players;
END IF;
      v_hourly := v_rate.hourlyamount; v_half := v_rate.halfhouramount;
      v_gross := floor(v_duration / 60.0) * v_hourly + CASE WHEN v_duration % 60 = 30 THEN v_half ELSE 0 END;
      v_gross := round(v_gross, 2);
      v_discount_amount := round(v_gross * v_discount / 100, 2);
      v_total := round(v_gross - v_discount_amount, 2);
      v_per_person := round(v_total / v_players, 2);
      v_start := timezone('Asia/Kolkata', CURRENT_TIMESTAMP)::timestamp(0);
      INSERT INTO public.sessions(playstationid, playersnumber, durationminutes, starttime,
        hourlyrate, halfhourrate, grossamount, discountpercent, discountamount, totalamount, perpersonamount)
      VALUES (v_id, v_players, v_duration, v_start, v_hourly, v_half, v_gross, v_discount,
        v_discount_amount, v_total, v_per_person)
      RETURNING sessionid INTO v_session_id;
      UPDATE public.playstations SET isavailable = FALSE WHERE playstationid = v_id;
      RETURN jsonb_build_object('SessionID', v_session_id, 'GrossAmount', v_gross,
        'DiscountPercent', v_discount, 'DiscountAmount', v_discount_amount, 'TotalAmount', v_total,
        'PerPersonAmount', v_per_person, 'HourlyRate', v_hourly, 'HalfHourRate', v_half,
        'PlayersNumber', v_players, 'DurationMinutes', v_duration,
        'StartTime', to_char(v_start, 'YYYY-MM-DD"T"HH24:MI:SS'));

    WHEN 'add_players' OR 'extend_time' THEN
      v_id := (p_args->>'PlayStationID')::integer;
      SELECT * INTO v_session FROM public.sessions
        WHERE playstationid = v_id AND endtime IS NULL ORDER BY sessionid DESC LIMIT 1 FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'No active session was found for this console.'; END IF;
      v_players := v_session.playersnumber;
      v_duration := v_session.durationminutes;
      IF p_action = 'add_players' THEN
        v_additional := (p_args->>'additionalPlayers')::integer;
        IF v_additional < 1 THEN RAISE EXCEPTION 'Choose at least one additional player.'; END IF;
        v_players := v_players + v_additional;
        IF v_players NOT BETWEEN 1 AND 4 THEN RAISE EXCEPTION 'Player count must be between 1 and 4.'; END IF;
      ELSE
        v_additional := (p_args->>'additionalMinutes')::integer;
        IF v_additional < 30 OR v_additional % 30 <> 0 THEN RAISE EXCEPTION 'Extension must be in 30-minute increments.'; END IF;
        v_duration := v_duration + v_additional;
      END IF;
      SELECT hourlyamount, halfhouramount INTO v_rate FROM public.playstationrates WHERE playstationid = v_id AND playersnumber = v_players;
      IF NOT FOUND THEN
    RAISE EXCEPTION 'No saved rate exists for % player(s). Edit this console rates in setup.', v_players;
END IF;
      v_hourly := v_rate.hourlyamount; v_half := v_rate.halfhouramount;
      v_gross := round(floor(v_duration / 60.0) * v_hourly + CASE WHEN v_duration % 60 = 30 THEN v_half ELSE 0 END, 2);
      v_discount := v_session.discountpercent;
      v_discount_amount := round(v_gross * v_discount / 100, 2);
      v_total := round(v_gross - v_discount_amount, 2);
      v_per_person := round(v_total / v_players, 2);
      UPDATE public.sessions SET playersnumber = v_players, durationminutes = v_duration,
        hourlyrate = v_hourly, halfhourrate = v_half, grossamount = v_gross,
        discountpercent = v_discount, discountamount = v_discount_amount,
        totalamount = v_total, perpersonamount = v_per_person WHERE sessionid = v_session.sessionid;
      RETURN jsonb_build_object('success', true);

    WHEN 'end_session' THEN
      v_id := (p_args->>'PlayStationID')::integer;
      SELECT * INTO v_session FROM public.sessions
        WHERE playstationid = v_id AND endtime IS NULL ORDER BY sessionid DESC LIMIT 1 FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'No active session was found for this console.'; END IF;
      v_end := timezone('Asia/Kolkata', CURRENT_TIMESTAMP)::timestamp(0);
      UPDATE public.sessions SET endtime = v_end WHERE sessionid = v_session.sessionid;
      UPDATE public.playstations SET isavailable = TRUE WHERE playstationid = v_id;
      INSERT INTO public.billing(sessionid, playstationid, playersnumber, durationminutes,
        grossamount, discountpercent, discountamount, totalamount, perpersonamount)
      VALUES (v_session.sessionid, v_id, v_session.playersnumber, v_session.durationminutes,
        v_session.grossamount, v_session.discountpercent, v_session.discountamount,
        v_session.totalamount, v_session.perpersonamount) RETURNING billingid INTO v_billing_id;
      RETURN jsonb_build_object('SessionID', v_session.sessionid, 'PlayStationID', v_id,
        'PlayersNumber', v_session.playersnumber, 'DurationMinutes', v_session.durationminutes,
        'StartTime', to_char(v_session.starttime, 'YYYY-MM-DD"T"HH24:MI:SS'),
        'EndTime', to_char(v_end, 'YYYY-MM-DD"T"HH24:MI:SS'),
        'GrossAmount', v_session.grossamount, 'DiscountPercent', v_session.discountpercent,
        'DiscountAmount', v_session.discountamount, 'TotalAmount', v_session.totalamount,
        'PerPersonAmount', v_session.perpersonamount, 'BillingID', v_billing_id);

    WHEN 'get_ledger' THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(q) ORDER BY q."EndTime" DESC, q."BillingID" DESC), '[]'::jsonb)
      INTO v_result FROM (
        SELECT b.billingid AS "BillingID", b.sessionid AS "SessionID", b.playstationid AS "PlayStationID",
          p.playstationname AS "PlayStationName", s.starttime AS "StartTime", s.endtime AS "EndTime",
          b.playersnumber AS "PlayersNumber", b.durationminutes AS "DurationMinutes",
          b.grossamount AS "GrossAmount", b.discountpercent AS "DiscountPercent",
          b.discountamount AS "DiscountAmount", b.totalamount AS "TotalAmount",
          b.perpersonamount AS "PerPersonAmount", b.createdat AS "CreatedAt"
        FROM public.billing b JOIN public.sessions s ON s.sessionid = b.sessionid
        JOIN public.playstations p ON p.playstationid = s.playstationid
        WHERE b.isdeleted = FALSE AND s.endtime >= (p_args->>'fromDate')::date
          AND s.endtime < ((p_args->>'toDate')::date + interval '1 day')
      ) q;
      RETURN v_result;

    WHEN 'get_billing_history' THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(q) ORDER BY q."BillingID" DESC), '[]'::jsonb)
      INTO v_result FROM (
        SELECT billingid AS "BillingID", sessionid AS "SessionID", playersnumber AS "PlayersNumber",
          durationminutes AS "DurationMinutes", grossamount AS "GrossAmount",
          discountpercent AS "DiscountPercent", discountamount AS "DiscountAmount",
          totalamount AS "TotalAmount", perpersonamount AS "PerPersonAmount",
          createdat AS "CreatedAt", isdeleted AS "IsDeleted", replacesbillingid AS "ReplacesBillingID",
          editreason AS "EditReason"
        FROM public.billing WHERE sessionid = (p_args->>'SessionID')::bigint
      ) q;
      RETURN v_result;

    WHEN 'edit_billing' THEN
      v_billing_id := (p_args->>'BillingID')::bigint;
      SELECT * INTO v_old FROM public.billing WHERE billingid = v_billing_id AND isdeleted = FALSE FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'This billing entry is no longer current. Refresh the ledger.'; END IF;
      UPDATE public.billing SET isdeleted = TRUE WHERE billingid = v_billing_id;
      INSERT INTO public.billing(sessionid, playstationid, playersnumber, durationminutes,
        grossamount, discountpercent, discountamount, totalamount, perpersonamount,
        replacesbillingid, editreason)
      VALUES (v_old.sessionid, v_old.playstationid, (p_args->>'PlayersNumber')::smallint,
        (p_args->>'DurationMinutes')::integer, (p_args->>'GrossAmount')::numeric,
        (p_args->>'DiscountPercent')::numeric, (p_args->>'DiscountAmount')::numeric,
        (p_args->>'TotalAmount')::numeric, (p_args->>'PerPersonAmount')::numeric,
        v_billing_id, left(COALESCE(p_args->>'EditReason', ''), 500))
      RETURNING billingid INTO v_billing_id;
      RETURN jsonb_build_object('BillingID', v_billing_id);

    WHEN 'delete_billing' THEN
      UPDATE public.billing SET isdeleted = TRUE,
        editreason = CASE WHEN COALESCE(p_args->>'reason', '') = '' THEN editreason ELSE left(p_args->>'reason', 500) END
      WHERE billingid = (p_args->>'BillingID')::bigint AND isdeleted = FALSE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Billing entry not found or already deleted.'; END IF;
      RETURN jsonb_build_object('success', true);

    WHEN 'delete_playstation' THEN
      UPDATE public.playstations SET isdeleted = TRUE
      WHERE playstationid = (p_args->>'PlayStationID')::integer AND isavailable = TRUE AND isdeleted = FALSE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Console could not be deleted. It may be in an active session.'; END IF;
      RETURN jsonb_build_object('success', true);

    WHEN 'reset_all' THEN
      TRUNCATE TABLE public.billing, public.sessions, public.playstationrates, public.playstations RESTART IDENTITY CASCADE;
      RETURN jsonb_build_object('success', true);

    ELSE
      RAISE EXCEPTION 'Unknown GRINDxGAMING database action: %', p_action;
  END CASE;
END;
$$;

REVOKE ALL ON FUNCTION public.grindx_execute(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grindx_execute(text, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grindx_execute(text, jsonb) TO service_role;

-- Do not expose customer/business data through the public or authenticated Data API roles.
REVOKE ALL ON TABLE public.playstations, public.playstationrates, public.sessions, public.billing FROM anon, authenticated;
