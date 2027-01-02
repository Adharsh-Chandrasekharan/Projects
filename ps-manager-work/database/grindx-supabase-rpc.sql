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
  v_old_billing_id bigint;
  v_addon_id integer;
  v_addon_name text;
  v_addon_amount numeric(10,2);
  v_addons_amount numeric(10,2);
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
  v_payment_method text;
  v_cash_amount numeric(10,2);
  v_upi_amount numeric(10,2);
  v_total_received numeric(10,2);
  v_payable numeric(10,2);
  v_now timestamp(0);
  v_expiry timestamp(0);
  v_remaining integer;
  v_total_paused integer;
  v_pause_delta integer;
  v_actual_playing integer;
  v_reason text;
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
          'IsPaused', COALESCE(s.is_paused, FALSE),
          'PausedAt', CASE WHEN s.paused_at IS NULL THEN NULL ELSE to_char(s.paused_at, 'YYYY-MM-DD"T"HH24:MI:SS') END,
          'ResumedAt', CASE WHEN s.resumed_at IS NULL THEN NULL ELSE to_char(s.resumed_at, 'YYYY-MM-DD"T"HH24:MI:SS') END,
          'RemainingSeconds', s.remaining_seconds,
          'TotalPausedSeconds', COALESCE(s.total_paused_seconds, 0),
          'ActiveAddonsAmount', COALESCE((
            SELECT SUM(a.amount * a.quantity)
            FROM public.addons_session a
            WHERE a.sessionid = s.sessionid
          ), 0),
          'ActiveAddons', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'SessionAddonID', a.sessionaddonid,
              'AddonID', a.addonid,
              'AddonName', a.addonname,
              'Amount', a.amount,
              'Quantity', a.quantity
            ) ORDER BY a.sessionaddonid)
            FROM public.addons_session a
            WHERE a.sessionid = s.sessionid
          ), '[]'::jsonb),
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
          halfhourrate AS "HalfHourRate",
          COALESCE(is_paused, FALSE) AS "IsPaused",
          CASE WHEN paused_at IS NULL THEN NULL ELSE to_char(paused_at, 'YYYY-MM-DD"T"HH24:MI:SS') END AS "PausedAt",
          CASE WHEN resumed_at IS NULL THEN NULL ELSE to_char(resumed_at, 'YYYY-MM-DD"T"HH24:MI:SS') END AS "ResumedAt",
          remaining_seconds AS "RemainingSeconds",
          COALESCE(total_paused_seconds, 0) AS "TotalPausedSeconds"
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

    WHEN 'get_addons' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'AddonID', a.addonid,
        'AddonName', a.addonname,
        'Amount', a.amount
      ) ORDER BY lower(a.addonname), a.addonid), '[]'::jsonb)
      INTO v_result
      FROM public.addons a
      WHERE a.isdeleted = FALSE;
      RETURN v_result;

    WHEN 'add_addon' THEN
      v_addon_name := trim(COALESCE(p_args->>'AddonName', ''));
      IF v_addon_name = '' OR char_length(v_addon_name) > 100 THEN
        RAISE EXCEPTION 'Enter an add-on name (maximum 100 characters).';
      END IF;
      IF p_args->>'Amount' IS NULL OR btrim(p_args->>'Amount') = '' THEN
        RAISE EXCEPTION 'Enter a valid add-on amount.';
      END IF;
      v_addon_amount := round((p_args->>'Amount')::numeric, 2);
      IF v_addon_amount < 0 THEN
        RAISE EXCEPTION 'Add-on amount must be zero or more.';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.addons
        WHERE isdeleted = FALSE AND lower(addonname) = lower(v_addon_name)
          AND amount = v_addon_amount
      ) THEN
        RAISE EXCEPTION 'An add-on with this name and amount already exists.';
      END IF;
      INSERT INTO public.addons(addonname, amount, isdeleted)
      VALUES (v_addon_name, v_addon_amount, FALSE)
      RETURNING addonid INTO v_addon_id;
      RETURN jsonb_build_object('id', v_addon_id);

    WHEN 'update_addon' THEN
      v_addon_id := (p_args->>'AddonID')::integer;
      v_addon_name := trim(COALESCE(p_args->>'AddonName', ''));
      IF v_addon_id IS NULL OR v_addon_id <= 0 THEN
        RAISE EXCEPTION 'Choose a valid add-on.';
      END IF;
      IF v_addon_name = '' OR char_length(v_addon_name) > 100 THEN
        RAISE EXCEPTION 'Enter an add-on name (maximum 100 characters).';
      END IF;
      IF p_args->>'Amount' IS NULL OR btrim(p_args->>'Amount') = '' THEN
        RAISE EXCEPTION 'Enter a valid add-on amount.';
      END IF;
      v_addon_amount := round((p_args->>'Amount')::numeric, 2);
      IF v_addon_amount < 0 THEN
        RAISE EXCEPTION 'Add-on amount must be zero or more.';
      END IF;
      PERFORM 1 FROM public.addons
        WHERE addonid = v_addon_id AND isdeleted = FALSE FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Add-on not found or already deleted.';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.addons
        WHERE isdeleted = FALSE AND lower(addonname) = lower(v_addon_name)
          AND amount = v_addon_amount
          AND addonid <> v_addon_id
      ) THEN
        RAISE EXCEPTION 'An add-on with this name and amount already exists.';
      END IF;
      UPDATE public.addons
      SET addonname = v_addon_name, amount = v_addon_amount
      WHERE addonid = v_addon_id;
      RETURN jsonb_build_object('success', true);

    WHEN 'delete_addon' THEN
      UPDATE public.addons SET isdeleted = TRUE
      WHERE addonid = (p_args->>'AddonID')::integer AND isdeleted = FALSE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Add-on not found or already deleted.';
      END IF;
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
      INSERT INTO public.session_pause_history(sessionid, eventtype, eventtime)
      VALUES (v_session_id, 'Started', v_start);
      UPDATE public.playstations SET isavailable = FALSE WHERE playstationid = v_id;
      RETURN jsonb_build_object('SessionID', v_session_id, 'GrossAmount', v_gross,
        'DiscountPercent', v_discount, 'DiscountAmount', v_discount_amount, 'TotalAmount', v_total,
        'PerPersonAmount', v_per_person, 'HourlyRate', v_hourly, 'HalfHourRate', v_half,
        'PlayersNumber', v_players, 'DurationMinutes', v_duration,
        'StartTime', to_char(v_start, 'YYYY-MM-DD"T"HH24:MI:SS'));

    WHEN 'add_players', 'extend_time' THEN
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
        totalamount = v_total, perpersonamount = v_per_person,
        remaining_seconds = CASE
          WHEN COALESCE(v_session.is_paused, FALSE) AND p_action = 'extend_time'
            THEN COALESCE(v_session.remaining_seconds, 0) + (v_additional * 60)
          ELSE remaining_seconds
        END
      WHERE sessionid = v_session.sessionid;
      RETURN jsonb_build_object('success', true);

    WHEN 'modify_session' THEN
      v_id := (p_args->>'PlayStationID')::integer;
      v_players := (p_args->>'PlayersNumber')::integer;
      v_duration := (p_args->>'DurationMinutes')::integer;
      IF v_players IS NULL OR v_players NOT BETWEEN 1 AND 4 THEN
        RAISE EXCEPTION 'Player count must be between 1 and 4.';
      END IF;
      IF v_duration IS NULL OR v_duration < 30 OR v_duration % 30 <> 0 THEN
        RAISE EXCEPTION 'Session duration must be a positive 30-minute increment.';
      END IF;
      SELECT * INTO v_session FROM public.sessions
        WHERE playstationid = v_id AND endtime IS NULL ORDER BY sessionid DESC LIMIT 1 FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'No active session was found for this console.'; END IF;
      IF v_session.playersnumber = v_players AND v_session.durationminutes = v_duration THEN
        RAISE EXCEPTION 'Choose a different player count or duration.';
      END IF;
      SELECT hourlyamount, halfhouramount INTO v_rate FROM public.playstationrates WHERE playstationid = v_id AND playersnumber = v_players;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'No saved rate exists for % player(s). Edit this console rates in setup.', v_players;
      END IF;
      IF (v_duration >= 60 AND v_rate.hourlyamount <= 0) OR (v_duration % 60 = 30 AND v_rate.halfhouramount <= 0) THEN
        RAISE EXCEPTION 'No usable rate is configured for % player(s). Update this console rates before changing the session.', v_players;
      END IF;
      v_hourly := v_rate.hourlyamount; v_half := v_rate.halfhouramount;
      v_gross := round(floor(v_duration / 60.0) * v_hourly + CASE WHEN v_duration % 60 = 30 THEN v_half ELSE 0 END, 2);
      v_discount := COALESCE(v_session.discountpercent, 0);
      v_discount_amount := round(v_gross * v_discount / 100, 2);
      v_total := round(v_gross - v_discount_amount, 2);
      v_per_person := round(v_total / v_players, 2);
      IF COALESCE(v_session.is_paused, FALSE) THEN
        v_remaining := GREATEST(
          0,
          (v_duration * 60) - GREATEST(
            0,
            (COALESCE(v_session.durationminutes, 0) * 60) - COALESCE(v_session.remaining_seconds, 0)
          )
        );
      ELSE
        v_remaining := NULL;
      END IF;
      UPDATE public.sessions SET playersnumber = v_players, durationminutes = v_duration,
        hourlyrate = v_hourly, halfhourrate = v_half, grossamount = v_gross,
        discountpercent = v_discount, discountamount = v_discount_amount,
        totalamount = v_total, perpersonamount = v_per_person,
        remaining_seconds = v_remaining
      WHERE sessionid = v_session.sessionid;
      RETURN jsonb_build_object('SessionID', v_session.sessionid, 'PlayStationID', v_id,
        'PlayersNumber', v_players, 'DurationMinutes', v_duration,
        'StartTime', to_char(v_session.starttime, 'YYYY-MM-DD"T"HH24:MI:SS'),
        'EndTime', to_char(v_session.starttime + make_interval(mins => v_duration)
          + make_interval(secs => COALESCE(v_session.total_paused_seconds, 0)), 'YYYY-MM-DD"T"HH24:MI:SS'),
        'GrossAmount', v_gross, 'DiscountPercent', v_discount,
        'DiscountAmount', v_discount_amount, 'TotalAmount', v_total,
        'PerPersonAmount', v_per_person, 'HourlyRate', v_hourly, 'HalfHourRate', v_half);

    WHEN 'add_session_addon' THEN
      v_id := (p_args->>'PlayStationID')::integer;
      v_addon_id := (p_args->>'AddonID')::integer;
      SELECT * INTO v_session FROM public.sessions
        WHERE playstationid = v_id AND endtime IS NULL ORDER BY sessionid DESC LIMIT 1 FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'No active session was found for this console.'; END IF;
      SELECT addonname, amount INTO v_addon_name, v_addon_amount
      FROM public.addons
      WHERE addonid = v_addon_id AND isdeleted = FALSE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Add-on not found or no longer available.'; END IF;
      INSERT INTO public.addons_session(sessionid, addonid, addonname, amount, quantity)
      VALUES (v_session.sessionid, v_addon_id, v_addon_name, v_addon_amount, 1)
      RETURNING sessionaddonid INTO v_session_id;
      RETURN jsonb_build_object(
        'SessionAddonID', v_session_id,
        'AddonID', v_addon_id,
        'AddonName', v_addon_name,
        'Amount', v_addon_amount,
        'Quantity', 1
      );

    WHEN 'remove_session_addon' THEN
      v_id := (p_args->>'PlayStationID')::integer;
      SELECT * INTO v_session FROM public.sessions
        WHERE playstationid = v_id AND endtime IS NULL ORDER BY sessionid DESC LIMIT 1 FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'No active session was found for this console.'; END IF;
      DELETE FROM public.addons_session
      WHERE sessionaddonid = (p_args->>'SessionAddonID')::bigint
        AND sessionid = v_session.sessionid;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Add-on was not found on this session. Refresh and try again.';
      END IF;
      RETURN jsonb_build_object('success', true);

    WHEN 'pause_session' THEN
      v_id := (p_args->>'PlayStationID')::integer;
      v_reason := NULLIF(trim(COALESCE(p_args->>'Reason', '')), '');
      IF v_reason IS NOT NULL AND char_length(v_reason) > 100 THEN
        RAISE EXCEPTION 'Pause reason must be 100 characters or fewer.';
      END IF;

      SELECT * INTO v_session FROM public.sessions
        WHERE playstationid = v_id AND endtime IS NULL
        ORDER BY sessionid DESC LIMIT 1 FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'No active session was found for this console.';
      END IF;
      IF COALESCE(v_session.is_paused, FALSE) THEN
        RAISE EXCEPTION 'This session is already paused.';
      END IF;

      v_now := timezone('Asia/Kolkata', CURRENT_TIMESTAMP)::timestamp(0);
      v_expiry := v_session.starttime
        + make_interval(mins => v_session.durationminutes)
        + make_interval(secs => COALESCE(v_session.total_paused_seconds, 0));
      v_remaining := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_expiry - v_now))))::integer;

      UPDATE public.sessions
      SET is_paused = TRUE,
          paused_at = v_now,
          remaining_seconds = v_remaining
      WHERE sessionid = v_session.sessionid;

      INSERT INTO public.session_pause_history(sessionid, eventtype, eventtime, reason, remainingseconds)
      VALUES (v_session.sessionid, 'Paused', v_now, v_reason, v_remaining);

      RETURN jsonb_build_object(
        'SessionID', v_session.sessionid,
        'PlayStationID', v_id,
        'IsPaused', TRUE,
        'PausedAt', to_char(v_now, 'YYYY-MM-DD"T"HH24:MI:SS'),
        'ResumedAt', CASE WHEN v_session.resumed_at IS NULL THEN NULL ELSE to_char(v_session.resumed_at, 'YYYY-MM-DD"T"HH24:MI:SS') END,
        'RemainingSeconds', v_remaining,
        'TotalPausedSeconds', COALESCE(v_session.total_paused_seconds, 0),
        'Reason', v_reason
      );

    WHEN 'resume_session' THEN
      v_id := (p_args->>'PlayStationID')::integer;

      SELECT * INTO v_session FROM public.sessions
        WHERE playstationid = v_id AND endtime IS NULL
        ORDER BY sessionid DESC LIMIT 1 FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'No active session was found for this console.';
      END IF;
      IF NOT COALESCE(v_session.is_paused, FALSE) THEN
        RAISE EXCEPTION 'This session is not paused.';
      END IF;

      v_now := timezone('Asia/Kolkata', CURRENT_TIMESTAMP)::timestamp(0);
      v_pause_delta := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - v_session.paused_at))))::integer;
      v_total_paused := COALESCE(v_session.total_paused_seconds, 0) + v_pause_delta;

      UPDATE public.sessions
      SET is_paused = FALSE,
          paused_at = NULL,
          resumed_at = v_now,
          remaining_seconds = NULL,
          total_paused_seconds = v_total_paused
      WHERE sessionid = v_session.sessionid;

      INSERT INTO public.session_pause_history(sessionid, eventtype, eventtime, remainingseconds)
      VALUES (v_session.sessionid, 'Resumed', v_now, v_session.remaining_seconds);

      RETURN jsonb_build_object(
        'SessionID', v_session.sessionid,
        'PlayStationID', v_id,
        'IsPaused', FALSE,
        'PausedAt', NULL,
        'ResumedAt', to_char(v_now, 'YYYY-MM-DD"T"HH24:MI:SS'),
        'RemainingSeconds', NULL,
        'TotalPausedSeconds', v_total_paused,
        'PausedSeconds', v_pause_delta
      );

    WHEN 'end_session' THEN
      v_id := (p_args->>'PlayStationID')::integer;
      v_payment_method := trim(COALESCE(p_args->>'PaymentMethod', ''));
      IF v_payment_method NOT IN ('Cash', 'UPI', 'Both') THEN
        RAISE EXCEPTION 'Choose a valid payment method.';
      END IF;
      IF p_args->>'CashAmount' IS NULL OR btrim(p_args->>'CashAmount') = '' THEN
        RAISE EXCEPTION 'Enter a valid cash amount.';
      END IF;
      IF p_args->>'UpiAmount' IS NULL OR btrim(p_args->>'UpiAmount') = '' THEN
        RAISE EXCEPTION 'Enter a valid UPI amount.';
      END IF;
      v_cash_amount := round((p_args->>'CashAmount')::numeric, 2);
      v_upi_amount := round((p_args->>'UpiAmount')::numeric, 2);
      IF v_cash_amount < 0 OR v_upi_amount < 0 THEN
        RAISE EXCEPTION 'Payment amounts cannot be negative.';
      END IF;
      v_total_received := round(v_cash_amount + v_upi_amount, 2);
      IF v_payment_method = 'Cash' AND (v_upi_amount <> 0 OR v_cash_amount <= 0) THEN
        RAISE EXCEPTION 'Cash payments must include a cash amount and no UPI amount.';
      END IF;
      IF v_payment_method = 'UPI' AND (v_cash_amount <> 0 OR v_upi_amount <= 0) THEN
        RAISE EXCEPTION 'UPI payments must include a UPI amount and no cash amount.';
      END IF;
      IF v_payment_method = 'Both' AND (v_cash_amount <= 0 OR v_upi_amount <= 0) THEN
        RAISE EXCEPTION 'Enter both cash and UPI amounts for a split payment.';
      END IF;

      SELECT * INTO v_session FROM public.sessions
        WHERE playstationid = v_id AND endtime IS NULL ORDER BY sessionid DESC LIMIT 1 FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'No active session was found for this console.'; END IF;

      v_addons_amount := COALESCE((
        SELECT SUM(amount * quantity)
        FROM public.addons_session
        WHERE sessionid = v_session.sessionid
      ), 0);
      v_payable := round(v_session.totalamount + v_addons_amount, 2);
      IF v_total_received <> v_payable THEN
        RAISE EXCEPTION 'Payment total (%) must match the payable amount (%).', v_total_received, v_payable;
      END IF;

      v_end := timezone('Asia/Kolkata', CURRENT_TIMESTAMP)::timestamp(0);
      v_total_paused := COALESCE(v_session.total_paused_seconds, 0);
      IF COALESCE(v_session.is_paused, FALSE) AND v_session.paused_at IS NOT NULL THEN
        v_total_paused := v_total_paused +
          GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_end - v_session.paused_at))))::integer;
      END IF;
      v_actual_playing := GREATEST(
        0,
        FLOOR(EXTRACT(EPOCH FROM (v_end - v_session.starttime)))::integer - v_total_paused
      );
      UPDATE public.sessions
      SET endtime = v_end,
          is_paused = FALSE,
          paused_at = NULL,
          remaining_seconds = NULL,
          total_paused_seconds = v_total_paused,
          actual_playing_seconds = v_actual_playing
      WHERE sessionid = v_session.sessionid;
      INSERT INTO public.session_pause_history(sessionid, eventtype, eventtime)
      VALUES (v_session.sessionid, 'Completed', v_end);
      UPDATE public.playstations SET isavailable = TRUE WHERE playstationid = v_id;
      INSERT INTO public.billing(sessionid, playstationid, playersnumber, durationminutes,
        grossamount, discountpercent, discountamount, totalamount, perpersonamount)
      VALUES (v_session.sessionid, v_id, v_session.playersnumber, v_session.durationminutes,
        v_session.grossamount, v_session.discountpercent, v_session.discountamount,
        v_session.totalamount, v_session.perpersonamount) RETURNING billingid INTO v_billing_id;
      INSERT INTO public.addons_billing(billingid, addonid, addonname, amount, quantity)
      SELECT v_billing_id, addonid, addonname, amount, quantity
      FROM public.addons_session
      WHERE sessionid = v_session.sessionid;
      INSERT INTO public.payment_details(billingid, sessionid, paymentmethod, cashamount, upiamount, totalreceived, paidat)
      VALUES (v_billing_id, v_session.sessionid, v_payment_method, v_cash_amount, v_upi_amount, v_total_received, v_end);

      RETURN jsonb_build_object('SessionID', v_session.sessionid, 'PlayStationID', v_id,
        'PlayersNumber', v_session.playersnumber, 'DurationMinutes', v_session.durationminutes,
        'StartTime', to_char(v_session.starttime, 'YYYY-MM-DD"T"HH24:MI:SS'),
        'EndTime', to_char(v_end, 'YYYY-MM-DD"T"HH24:MI:SS'),
        'GrossAmount', v_session.grossamount, 'DiscountPercent', v_session.discountpercent,
        'DiscountAmount', v_session.discountamount, 'TotalAmount', v_session.totalamount,
        'PerPersonAmount', v_session.perpersonamount,
        'AddonsAmount', v_addons_amount,
        'GrandTotalAmount', v_payable,
        'BillingID', v_billing_id,
        'PaymentMethod', v_payment_method,
        'CashAmount', v_cash_amount,
        'UpiAmount', v_upi_amount,
        'TotalReceived', v_total_received,
        'PaidAt', to_char(v_end, 'YYYY-MM-DD"T"HH24:MI:SS'),
        'TotalPausedSeconds', v_total_paused,
        'ActualPlayingSeconds', v_actual_playing);

    WHEN 'get_ledger' THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(q) ORDER BY q."EndTime" DESC, q."BillingID" DESC), '[]'::jsonb)
      INTO v_result FROM (
        SELECT b.billingid AS "BillingID", b.sessionid AS "SessionID", b.playstationid AS "PlayStationID",
          p.playstationname AS "PlayStationName", p.playstationtype AS "PlayStationType",
          s.starttime AS "StartTime", s.endtime AS "EndTime",
          b.playersnumber AS "PlayersNumber", b.durationminutes AS "DurationMinutes",
          b.grossamount AS "GrossAmount", b.discountpercent AS "DiscountPercent",
          b.discountamount AS "DiscountAmount", b.totalamount AS "TotalAmount",
          b.perpersonamount AS "PerPersonAmount", b.createdat AS "CreatedAt",
          COALESCE(ab.addonsamount, 0) AS "AddonsAmount",
          COALESCE(ab.addons, '[]'::jsonb) AS "Addons",
          round(b.totalamount + COALESCE(ab.addonsamount, 0), 2) AS "GrandTotalAmount",
          pd.paymentmethod AS "PaymentMethod",
          pd.cashamount AS "CashAmount",
          pd.upiamount AS "UpiAmount",
          pd.totalreceived AS "TotalReceived",
          pd.paidat AS "PaidAt",
          COALESCE(s.actual_playing_seconds, s.durationminutes * 60) AS "ActualPlayingSeconds",
          COALESCE(s.total_paused_seconds, 0) AS "TotalPausedSeconds"
        FROM public.billing b
        JOIN public.sessions s ON s.sessionid = b.sessionid
        JOIN public.playstations p ON p.playstationid = s.playstationid
        LEFT JOIN public.payment_details pd ON pd.billingid = b.billingid
        LEFT JOIN LATERAL (
          SELECT
            SUM(x.amount * x.quantity) AS addonsamount,
            jsonb_agg(jsonb_build_object(
              'BillingAddonID', x.billingaddonid,
              'AddonID', x.addonid,
              'AddonName', x.addonname,
              'Amount', x.amount,
              'Quantity', x.quantity
            ) ORDER BY x.billingaddonid) AS addons
          FROM public.addons_billing x
          WHERE x.billingid = b.billingid
        ) ab ON TRUE
        WHERE b.isdeleted = FALSE AND s.endtime >= (p_args->>'fromDate')::date
          AND s.endtime < ((p_args->>'toDate')::date + interval '1 day')
      ) q;
      RETURN v_result;

    WHEN 'get_billing_history' THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(q) ORDER BY q."BillingID" DESC), '[]'::jsonb)
      INTO v_result FROM (
        SELECT b.billingid AS "BillingID", b.sessionid AS "SessionID", b.playersnumber AS "PlayersNumber",
          b.durationminutes AS "DurationMinutes", b.grossamount AS "GrossAmount",
          b.discountpercent AS "DiscountPercent", b.discountamount AS "DiscountAmount",
          b.totalamount AS "TotalAmount", b.perpersonamount AS "PerPersonAmount",
          b.createdat AS "CreatedAt", b.isdeleted AS "IsDeleted",
          b.replacesbillingid AS "ReplacesBillingID", b.editreason AS "EditReason",
          COALESCE((
            SELECT SUM(ab.amount * ab.quantity)
            FROM public.addons_billing ab WHERE ab.billingid = b.billingid
          ), 0) AS "AddonsAmount",
          COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'BillingAddonID', ab.billingaddonid,
              'AddonID', ab.addonid,
              'AddonName', ab.addonname,
              'Amount', ab.amount,
              'Quantity', ab.quantity
            ) ORDER BY ab.billingaddonid)
            FROM public.addons_billing ab WHERE ab.billingid = b.billingid
          ), '[]'::jsonb) AS "Addons",
          pd.paymentmethod AS "PaymentMethod",
          pd.cashamount AS "CashAmount",
          pd.upiamount AS "UpiAmount",
          pd.totalreceived AS "TotalReceived",
          pd.paidat AS "PaidAt",
          to_char(s.starttime, 'YYYY-MM-DD"T"HH24:MI:SS') AS "SessionStartTime",
          CASE WHEN s.endtime IS NULL THEN NULL ELSE to_char(s.endtime, 'YYYY-MM-DD"T"HH24:MI:SS') END AS "SessionEndTime",
          COALESCE(s.total_paused_seconds, 0) AS "TotalPausedSeconds",
          COALESCE(s.actual_playing_seconds, s.durationminutes * 60) AS "ActualPlayingSeconds",
          COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'PauseID', h.pauseid,
              'EventType', h.eventtype,
              'EventTime', to_char(h.eventtime, 'YYYY-MM-DD"T"HH24:MI:SS'),
              'Reason', h.reason,
              'RemainingSeconds', h.remainingseconds
            ) ORDER BY h.eventtime, h.pauseid)
            FROM public.session_pause_history h
            WHERE h.sessionid = s.sessionid
          ), '[]'::jsonb) AS "PauseHistory"
        FROM public.billing b
        JOIN public.sessions s ON s.sessionid = b.sessionid
        LEFT JOIN public.payment_details pd ON pd.billingid = b.billingid
        WHERE b.sessionid = (p_args->>'SessionID')::bigint
      ) q;
      RETURN v_result;

    WHEN 'edit_billing' THEN
      v_billing_id := (p_args->>'BillingID')::bigint;
      v_old_billing_id := v_billing_id;
      SELECT * INTO v_old FROM public.billing WHERE billingid = v_billing_id AND isdeleted = FALSE FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'This billing entry is no longer current. Refresh the ledger.'; END IF;

      v_addons_amount := COALESCE((
        SELECT SUM(amount * quantity)
        FROM public.addons_billing
        WHERE billingid = v_old_billing_id
      ), 0);
      v_payable := round((p_args->>'TotalAmount')::numeric + v_addons_amount, 2);

      v_payment_method := NULLIF(trim(COALESCE(p_args->>'PaymentMethod', '')), '');
      IF v_payment_method IS NOT NULL THEN
        IF v_payment_method NOT IN ('Cash', 'UPI', 'Both') THEN
          RAISE EXCEPTION 'Choose a valid payment method.';
        END IF;
        IF p_args->>'CashAmount' IS NULL OR btrim(p_args->>'CashAmount') = '' THEN
          RAISE EXCEPTION 'Enter a valid cash amount.';
        END IF;
        IF p_args->>'UpiAmount' IS NULL OR btrim(p_args->>'UpiAmount') = '' THEN
          RAISE EXCEPTION 'Enter a valid UPI amount.';
        END IF;
        v_cash_amount := round((p_args->>'CashAmount')::numeric, 2);
        v_upi_amount := round((p_args->>'UpiAmount')::numeric, 2);
        IF v_cash_amount < 0 OR v_upi_amount < 0 THEN
          RAISE EXCEPTION 'Payment amounts cannot be negative.';
        END IF;
        v_total_received := round(v_cash_amount + v_upi_amount, 2);
        IF v_payment_method = 'Cash' AND (v_upi_amount <> 0 OR v_cash_amount <= 0) THEN
          RAISE EXCEPTION 'Cash payments must include a cash amount and no UPI amount.';
        END IF;
        IF v_payment_method = 'UPI' AND (v_cash_amount <> 0 OR v_upi_amount <= 0) THEN
          RAISE EXCEPTION 'UPI payments must include a UPI amount and no cash amount.';
        END IF;
        IF v_payment_method = 'Both' AND (v_cash_amount <= 0 OR v_upi_amount <= 0) THEN
          RAISE EXCEPTION 'Enter both cash and UPI amounts for a split payment.';
        END IF;
        IF v_total_received <> v_payable THEN
          RAISE EXCEPTION 'Payment total (%) must match the payable amount (%).', v_total_received, v_payable;
        END IF;
      END IF;

      UPDATE public.billing SET isdeleted = TRUE WHERE billingid = v_billing_id;
      INSERT INTO public.billing(sessionid, playstationid, playersnumber, durationminutes,
        grossamount, discountpercent, discountamount, totalamount, perpersonamount,
        replacesbillingid, editreason)
      VALUES (v_old.sessionid, v_old.playstationid, (p_args->>'PlayersNumber')::smallint,
        (p_args->>'DurationMinutes')::integer, (p_args->>'GrossAmount')::numeric,
        (p_args->>'DiscountPercent')::numeric, (p_args->>'DiscountAmount')::numeric,
        (p_args->>'TotalAmount')::numeric, (p_args->>'PerPersonAmount')::numeric,
        v_old_billing_id, left(COALESCE(p_args->>'EditReason', ''), 500))
      RETURNING billingid INTO v_billing_id;
      INSERT INTO public.addons_billing(billingid, addonid, addonname, amount, quantity)
      SELECT v_billing_id, addonid, addonname, amount, quantity
      FROM public.addons_billing
      WHERE billingid = v_old_billing_id;

      IF v_payment_method IS NOT NULL THEN
        INSERT INTO public.payment_details(billingid, sessionid, paymentmethod, cashamount, upiamount, totalreceived, paidat)
        VALUES (
          v_billing_id,
          v_old.sessionid,
          v_payment_method,
          v_cash_amount,
          v_upi_amount,
          v_total_received,
          COALESCE((SELECT paidat FROM public.payment_details WHERE billingid = v_old_billing_id), timezone('Asia/Kolkata', CURRENT_TIMESTAMP)::timestamp(0))
        );
      ELSE
        INSERT INTO public.payment_details(billingid, sessionid, paymentmethod, cashamount, upiamount, totalreceived, paidat)
        SELECT v_billing_id, v_old.sessionid, paymentmethod, cashamount, upiamount, totalreceived, paidat
        FROM public.payment_details
        WHERE billingid = v_old_billing_id;
      END IF;

      RETURN jsonb_build_object('BillingID', v_billing_id);

    WHEN 'delete_billing' THEN
      UPDATE public.billing SET isdeleted = TRUE,
        editreason = CASE WHEN COALESCE(p_args->>'reason', '') = '' THEN editreason ELSE left(p_args->>'reason', 500) END
      WHERE billingid = (p_args->>'BillingID')::bigint AND isdeleted = FALSE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Billing entry not found or already deleted.'; END IF;
      RETURN jsonb_build_object('success', true);

    WHEN 'get_payment_stats' THEN
      SELECT jsonb_build_object(
        'CashCollected', COALESCE(SUM(pd.cashamount), 0),
        'UpiCollected', COALESCE(SUM(pd.upiamount), 0),
        'TotalCollected', COALESCE(SUM(pd.totalreceived), 0)
      ) INTO v_result
      FROM public.payment_details pd
      JOIN public.billing b ON b.billingid = pd.billingid
      JOIN public.sessions s ON s.sessionid = b.sessionid
      WHERE b.isdeleted = FALSE
        AND s.endtime >= (p_args->>'fromDate')::date
        AND s.endtime < ((p_args->>'toDate')::date + interval '1 day');
      RETURN COALESCE(v_result, jsonb_build_object('CashCollected', 0, 'UpiCollected', 0, 'TotalCollected', 0));

    WHEN 'delete_playstation' THEN
      UPDATE public.playstations SET isdeleted = TRUE
      WHERE playstationid = (p_args->>'PlayStationID')::integer AND isavailable = TRUE AND isdeleted = FALSE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Console could not be deleted. It may be in an active session.'; END IF;
      RETURN jsonb_build_object('success', true);

    WHEN 'reset_all' THEN
      TRUNCATE TABLE public.payment_details, public.session_pause_history, public.addons_billing, public.addons_session, public.addons, public.billing, public.sessions, public.playstationrates, public.playstations RESTART IDENTITY CASCADE;
      RETURN jsonb_build_object('success', true);

    ELSE
      RAISE EXCEPTION 'Unknown GRINDxGAMING database action: %', p_action;
  END CASE;
END;
$$;

REVOKE ALL ON FUNCTION public.grindx_execute(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grindx_execute(text, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grindx_execute(text, jsonb) TO service_role;

-- Do not expose customer/business data or account records through the public or
-- authenticated Data API roles. The API uses the server-only service key, which
-- bypasses RLS.
REVOKE ALL ON TABLE public.playstations, public.playstationrates, public.sessions, public.session_pause_history, public.billing, public.addons, public.addons_session, public.addons_billing, public.payment_details, public.app_users, public.vw_dailybilling FROM PUBLIC, anon, authenticated;

ALTER TABLE public.playstations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playstationrates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_pause_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addons_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addons_billing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
