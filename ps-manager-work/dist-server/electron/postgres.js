"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PostgresDatabase = exports.calculateQuote = void 0;
const pg_1 = require("pg");
const roundMoney = (amount) => Math.round((amount + Number.EPSILON) * 100) / 100;
function calculateQuote(rate, durationMinutes, discountPercent) {
    if (!Number.isInteger(durationMinutes) || durationMinutes < 30 || durationMinutes % 30 !== 0) {
        throw new Error('Session duration must be a positive 30-minute increment.');
    }
    if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
        throw new Error('Discount must be between 0 and 100%.');
    }
    const fullHours = Math.floor(durationMinutes / 60);
    const remainingMinutes = durationMinutes % 60;
    const gross = fullHours * Number(rate.HourlyAmount) +
        (remainingMinutes === 30 ? Number(rate.HalfHourAmount) : 0);
    const grossAmount = roundMoney(gross);
    const discountAmount = roundMoney(grossAmount * (discountPercent / 100));
    const totalAmount = roundMoney(grossAmount - discountAmount);
    return {
        GrossAmount: grossAmount,
        DiscountPercent: roundMoney(discountPercent),
        DiscountAmount: discountAmount,
        TotalAmount: totalAmount,
        PerPersonAmount: roundMoney(totalAmount / rate.PlayersNumber),
        HourlyRate: roundMoney(Number(rate.HourlyAmount)),
        HalfHourRate: roundMoney(Number(rate.HalfHourAmount)),
    };
}
exports.calculateQuote = calculateQuote;
const consoleColumns = `
  ps.playstationid AS "PlayStationID",
  ps.playstationtype AS "PlayStationType",
  ps.playstationname AS "PlayStationName",
  (s.sessionid IS NULL) AS "IsAvailable",
  s.sessionid AS "ActiveSessionID",
  to_char(s.starttime, 'YYYY-MM-DD"T"HH24:MI:SS') AS "StartTime",
  s.playersnumber AS "ActivePlayersNumber",
  s.durationminutes AS "ActiveDurationMinutes",
  s.grossamount AS "ActiveGrossAmount",
  s.discountpercent AS "ActiveDiscountPercent",
  s.discountamount AS "ActiveDiscountAmount",
  s.totalamount AS "ActiveTotalAmount",
  s.perpersonamount AS "ActivePerPersonAmount"
`;
class PostgresDatabase {
    get config() {
        const connectionString = process.env.DATABASE_URL ||
            process.env.SUPABASE_DB_URL ||
            process.env.POSTGRES_URL;
        // Supabase's direct connection and both pooler modes are supported.
        // Prefer the complete connection URI supplied by Supabase.
        const sslEnabled = String(process.env.PG_SSL ?? (connectionString ? 'true' : 'false')).toLowerCase() === 'true';
        const common = {
            connectionTimeoutMillis: Number(process.env.SQL_CONNECTION_TIMEOUT || 20000),
            idleTimeoutMillis: 30000,
            max: Number(process.env.PG_POOL_MAX || 5),
            keepAlive: true,
            ssl: sslEnabled
                ? {
                    rejectUnauthorized: String(process.env.PG_SSL_REJECT_UNAUTHORIZED || 'false').toLowerCase() === 'true',
                }
                : undefined,
        };
        if (connectionString) {
            return { ...common, connectionString };
        }
        // Individual PG* variables are useful for local PostgreSQL installations.
        const host = process.env.PGHOST;
        const user = process.env.PGUSER;
        const password = process.env.PGPASSWORD;
        const database = process.env.PGDATABASE || 'postgres';
        if (!host || !user || !password) {
            throw new Error('PostgreSQL connection settings are missing. Set DATABASE_URL to your Supabase PostgreSQL connection string.');
        }
        return {
            ...common,
            host,
            port: Number(process.env.PGPORT || 5432),
            user,
            password,
            database,
        };
    }
    async connect() {
        if (this.pool)
            return;
        if (this.connecting)
            return this.connecting;
        this.connecting = (async () => {
            const config = this.config;
            const candidate = new pg_1.Pool(config);
            candidate.on('error', (error) => console.error('[PostgreSQL] Pool error:', error));
            try {
                const client = await candidate.connect();
                try {
                    await client.query('SELECT 1');
                }
                finally {
                    client.release();
                }
            }
            catch (error) {
                await candidate.end();
                const message = error instanceof Error ? error.message : String(error);
                if (/timeout|ECONNREFUSED|ENOTFOUND/i.test(message)) {
                    throw new Error(`PostgreSQL connection failed: ${message}`);
                }
                if (/password authentication failed|role .* does not exist/i.test(message)) {
                    throw new Error(`PostgreSQL authentication failed. Check DATABASE_URL (or PGUSER and PGPASSWORD) in the API environment. ${message}`);
                }
                throw error;
            }
            this.pool = candidate;
            console.info('[PostgreSQL] Connected to the configured PostgreSQL database.');
        })();
        try {
            await this.connecting;
        }
        catch (error) {
            this.pool = undefined;
            throw error;
        }
        finally {
            this.connecting = undefined;
        }
    }
    async getPool() {
        await this.connect();
        if (!this.pool)
            throw new Error('PostgreSQL connection is not available.');
        return this.pool;
    }
    async withTransaction(work) {
        const pool = await this.getPool();
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const result = await work(client);
            await client.query('COMMIT');
            return result;
        }
        catch (error) {
            try {
                await client.query('ROLLBACK');
            }
            catch (rollbackError) {
                console.error('[PostgreSQL] Rollback failed:', rollbackError);
            }
            throw error;
        }
        finally {
            client.release();
        }
    }
    async getAllPlaystations() {
        const pool = await this.getPool();
        const [consoleResult, rateResult] = await Promise.all([
            pool.query(`
        SELECT ${consoleColumns}
        FROM public.playstations ps
        LEFT JOIN public.sessions s
          ON s.playstationid = ps.playstationid AND s.endtime IS NULL
        WHERE ps.isdeleted = FALSE
        ORDER BY ps.playstationid;
      `),
            pool.query(`
        SELECT playstationid AS "PlayStationID",
               playersnumber AS "PlayersNumber",
               hourlyamount AS "HourlyAmount",
               halfhouramount AS "HalfHourAmount"
        FROM public.playstationrates;
      `),
        ]);
        const ratesByConsole = new Map();
        for (const row of rateResult.rows) {
            const id = Number(row.PlayStationID);
            const current = ratesByConsole.get(id) || [];
            current.push({
                PlayersNumber: Number(row.PlayersNumber),
                HourlyAmount: Number(row.HourlyAmount),
                HalfHourAmount: Number(row.HalfHourAmount),
            });
            ratesByConsole.set(id, current);
        }
        return consoleResult.rows.map((row) => ({
            ...row,
            PlayStationID: Number(row.PlayStationID),
            IsAvailable: Boolean(row.IsAvailable),
            ActiveSessionID: row.ActiveSessionID == null ? null : Number(row.ActiveSessionID),
            ActivePlayersNumber: row.ActivePlayersNumber == null ? null : Number(row.ActivePlayersNumber),
            ActiveDurationMinutes: row.ActiveDurationMinutes == null ? null : Number(row.ActiveDurationMinutes),
            ActiveGrossAmount: row.ActiveGrossAmount == null ? null : Number(row.ActiveGrossAmount),
            ActiveDiscountPercent: row.ActiveDiscountPercent == null ? null : Number(row.ActiveDiscountPercent),
            ActiveDiscountAmount: row.ActiveDiscountAmount == null ? null : Number(row.ActiveDiscountAmount),
            ActiveTotalAmount: row.ActiveTotalAmount == null ? null : Number(row.ActiveTotalAmount),
            ActivePerPersonAmount: row.ActivePerPersonAmount == null ? null : Number(row.ActivePerPersonAmount),
            rates: (ratesByConsole.get(Number(row.PlayStationID)) || [])
                .sort((a, b) => a.PlayersNumber - b.PlayersNumber),
        }));
    }
    async addPlaystation(input) {
        const name = input.PlayStationName.trim();
        const type = input.PlayStationType.toUpperCase();
        this.validateConsoleInput({ ...input, PlayStationName: name, PlayStationType: type });
        return this.withTransaction(async (client) => {
            const inserted = await client.query(`
        INSERT INTO public.playstations (playstationtype, playstationname, isavailable, isdeleted)
        VALUES ($1, $2, TRUE, FALSE)
        RETURNING playstationid AS "PlayStationID";
      `, [type, name]);
            const id = Number(inserted.rows[0].PlayStationID);
            for (const rate of input.rates) {
                await client.query(`
          INSERT INTO public.playstationrates
            (playstationid, playersnumber, hourlyamount, halfhouramount)
          VALUES ($1, $2, $3, $4);
        `, [id, rate.PlayersNumber, rate.HourlyAmount, rate.HalfHourAmount]);
            }
            return id;
        });
    }
    async updateConsoleRates(id, rates) {
        this.validateRates(rates);
        await this.withTransaction(async (client) => {
            const consoleResult = await client.query(`
        SELECT playstationid
        FROM public.playstations
        WHERE playstationid = $1 AND isdeleted = FALSE AND isavailable = TRUE
        FOR UPDATE;
      `, [id]);
            if (!consoleResult.rowCount) {
                throw new Error('Console not found or currently in use. End its session before changing rates.');
            }
            await client.query('DELETE FROM public.playstationrates WHERE playstationid = $1;', [id]);
            for (const rate of rates) {
                await client.query(`
          INSERT INTO public.playstationrates
            (playstationid, playersnumber, hourlyamount, halfhouramount)
          VALUES ($1, $2, $3, $4);
        `, [id, rate.PlayersNumber, rate.HourlyAmount, rate.HalfHourAmount]);
            }
        });
    }
    async getSession(playStationId) {
        const pool = await this.getPool();
        const result = await pool.query(`
      SELECT sessionid AS "SessionID",
        playstationid AS "PlayStationID",
        playersnumber AS "PlayersNumber",
        durationminutes AS "DurationMinutes",
        to_char(starttime, 'YYYY-MM-DD"T"HH24:MI:SS') AS "StartTime",
        grossamount AS "GrossAmount",
        discountpercent AS "DiscountPercent",
        discountamount AS "DiscountAmount",
        totalamount AS "TotalAmount",
        perpersonamount AS "PerPersonAmount",
        hourlyrate AS "HourlyRate",
        halfhourrate AS "HalfHourRate"
      FROM public.sessions
      WHERE playstationid = $1 AND endtime IS NULL
      ORDER BY sessionid DESC
      LIMIT 1;
    `, [playStationId]);
        return result.rows[0] || null;
    }
    async reserve(playStationId, playersNumber, durationMinutes, discountPercent) {
        this.validatePlayers(playersNumber);
        return this.withTransaction(async (client) => {
            const consoleResult = await client.query(`
        SELECT playstationid
        FROM public.playstations
        WHERE playstationid = $1 AND isdeleted = FALSE AND isavailable = TRUE
        FOR UPDATE;
      `, [playStationId]);
            if (!consoleResult.rowCount)
                throw new Error('This console is already reserved or does not exist.');
            const rate = await this.getRate(client, playStationId, playersNumber);
            const quote = calculateQuote(rate, durationMinutes, discountPercent);
            const inserted = await client.query(`
        INSERT INTO public.sessions
          (playstationid, playersnumber, durationminutes, starttime, hourlyrate, halfhourrate,
           grossamount, discountpercent, discountamount, totalamount, perpersonamount)
        VALUES ($1, $2, $3, timezone('Asia/Kolkata', CURRENT_TIMESTAMP), $4, $5, $6, $7, $8, $9, $10)
        RETURNING sessionid AS "SessionID",
          to_char(starttime, 'YYYY-MM-DD"T"HH24:MI:SS') AS "StartTime";
      `, [
                playStationId, playersNumber, durationMinutes, quote.HourlyRate, quote.HalfHourRate,
                quote.GrossAmount, quote.DiscountPercent, quote.DiscountAmount, quote.TotalAmount,
                quote.PerPersonAmount,
            ]);
            await client.query('UPDATE public.playstations SET isavailable = FALSE WHERE playstationid = $1;', [playStationId]);
            return {
                SessionID: Number(inserted.rows[0].SessionID),
                ...quote,
                PlayersNumber: playersNumber,
                DurationMinutes: durationMinutes,
                StartTime: String(inserted.rows[0].StartTime),
            };
        });
    }
    async addPlayers(playStationId, additionalPlayers) {
        if (!Number.isInteger(additionalPlayers) || additionalPlayers < 1) {
            throw new Error('Choose at least one additional player.');
        }
        await this.withTransaction(async (client) => {
            const session = await this.getActiveSessionForUpdate(client, playStationId);
            const newPlayers = Number(session.PlayersNumber) + additionalPlayers;
            this.validatePlayers(newPlayers);
            const rate = await this.getRate(client, playStationId, newPlayers);
            const quote = calculateQuote({ ...rate, PlayersNumber: newPlayers }, Number(session.DurationMinutes), Number(session.DiscountPercent));
            await this.updateSessionQuote(client, Number(session.SessionID), newPlayers, Number(session.DurationMinutes), quote);
        });
    }
    async extendTime(playStationId, additionalMinutes) {
        if (!Number.isInteger(additionalMinutes) || additionalMinutes < 30 || additionalMinutes % 30 !== 0) {
            throw new Error('Extension must be in 30-minute increments.');
        }
        await this.withTransaction(async (client) => {
            const session = await this.getActiveSessionForUpdate(client, playStationId);
            const newDuration = Number(session.DurationMinutes) + additionalMinutes;
            const players = Number(session.PlayersNumber);
            const rate = await this.getRate(client, playStationId, players);
            const quote = calculateQuote({ ...rate, PlayersNumber: players }, newDuration, Number(session.DiscountPercent));
            await this.updateSessionQuote(client, Number(session.SessionID), players, newDuration, quote);
        });
    }
    async endSession(playStationId) {
        return this.withTransaction(async (client) => {
            const session = await this.getActiveSessionForUpdate(client, playStationId);
            const endResult = await client.query(`
        UPDATE public.sessions
        SET endtime = timezone('Asia/Kolkata', CURRENT_TIMESTAMP)
        WHERE sessionid = $1
        RETURNING to_char(endtime, 'YYYY-MM-DD"T"HH24:MI:SS') AS "EndTime";
      `, [Number(session.SessionID)]);
            await client.query('UPDATE public.playstations SET isavailable = TRUE WHERE playstationid = $1;', [playStationId]);
            const billing = await client.query(`
        INSERT INTO public.billing
          (sessionid, playstationid, playersnumber, durationminutes, grossamount,
           discountpercent, discountamount, totalamount, perpersonamount)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING billingid AS "BillingID";
      `, [
                Number(session.SessionID), playStationId, Number(session.PlayersNumber),
                Number(session.DurationMinutes), Number(session.GrossAmount),
                Number(session.DiscountPercent), Number(session.DiscountAmount),
                Number(session.TotalAmount), Number(session.PerPersonAmount),
            ]);
            return {
                ...session,
                EndTime: endResult.rows[0]?.EndTime,
                BillingID: Number(billing.rows[0].BillingID),
            };
        });
    }
    async getLedger(fromDate, toDate) {
        const pool = await this.getPool();
        const result = await pool.query(`
      SELECT
        b.billingid AS "BillingID",
        b.sessionid AS "SessionID",
        b.playstationid AS "PlayStationID",
        p.playstationname AS "PlayStationName",
        s.starttime AS "StartTime",
        s.endtime AS "EndTime",
        b.playersnumber AS "PlayersNumber",
        b.durationminutes AS "DurationMinutes",
        b.grossamount AS "GrossAmount",
        b.discountpercent AS "DiscountPercent",
        b.discountamount AS "DiscountAmount",
        b.totalamount AS "TotalAmount",
        b.perpersonamount AS "PerPersonAmount",
        b.createdat AS "CreatedAt"
      FROM public.billing b
      INNER JOIN public.sessions s ON s.sessionid = b.sessionid
      INNER JOIN public.playstations p ON p.playstationid = s.playstationid
      WHERE b.isdeleted = FALSE
        AND s.endtime >= $1::date
        AND s.endtime < ($2::date + INTERVAL '1 day')
      ORDER BY s.endtime DESC, b.billingid DESC;
    `, [fromDate, toDate]);
        return result.rows;
    }
    async getBillingHistory(sessionId) {
        const pool = await this.getPool();
        const result = await pool.query(`
      SELECT
        billingid AS "BillingID",
        sessionid AS "SessionID",
        playersnumber AS "PlayersNumber",
        durationminutes AS "DurationMinutes",
        grossamount AS "GrossAmount",
        discountpercent AS "DiscountPercent",
        discountamount AS "DiscountAmount",
        totalamount AS "TotalAmount",
        perpersonamount AS "PerPersonAmount",
        createdat AS "CreatedAt",
        isdeleted AS "IsDeleted",
        replacesbillingid AS "ReplacesBillingID",
        editreason AS "EditReason"
      FROM public.billing
      WHERE sessionid = $1
      ORDER BY billingid DESC;
    `, [sessionId]);
        return result.rows;
    }
    async editBilling(billingId, input) {
        const players = Number(input.PlayersNumber);
        const duration = Number(input.DurationMinutes);
        const gross = Number(input.GrossAmount);
        const discountPercent = Number(input.DiscountPercent);
        const discountAmount = Number(input.DiscountAmount);
        const total = Number(input.TotalAmount);
        const perPerson = Number(input.PerPersonAmount);
        if (!Number.isInteger(players) || players < 1 || players > 4)
            throw new Error('Players must be between 1 and 4.');
        if (!Number.isInteger(duration) || duration < 1)
            throw new Error('Duration must be a positive number of minutes.');
        if ([gross, discountPercent, discountAmount, total, perPerson].some(v => !Number.isFinite(v) || v < 0)) {
            throw new Error('Billing amounts must be valid non-negative numbers.');
        }
        if (discountPercent > 100)
            throw new Error('Discount cannot exceed 100%.');
        return this.withTransaction(async (client) => {
            const current = await client.query(`
        SELECT *
        FROM public.billing
        WHERE billingid = $1 AND isdeleted = FALSE
        FOR UPDATE;
      `, [billingId]);
            if (!current.rowCount)
                throw new Error('This billing entry is no longer current. Refresh the ledger.');
            const old = current.rows[0];
            await client.query(`
        UPDATE public.billing
        SET isdeleted = TRUE
        WHERE billingid = $1 AND isdeleted = FALSE;
      `, [billingId]);
            const inserted = await client.query(`
        INSERT INTO public.billing
          (sessionid, playstationid, playersnumber, durationminutes, grossamount,
           discountpercent, discountamount, totalamount, perpersonamount,
           replacesbillingid, editreason)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING billingid AS "BillingID";
      `, [
                Number(old.sessionid), Number(old.playstationid), players, duration, gross,
                discountPercent, discountAmount, total, perPerson, billingId,
                String(input.EditReason || '').slice(0, 500),
            ]);
            return { BillingID: Number(inserted.rows[0].BillingID) };
        });
    }
    async deleteBilling(billingId, reason = '') {
        const pool = await this.getPool();
        const result = await pool.query(`
      UPDATE public.billing
      SET isdeleted = TRUE,
          editreason = CASE WHEN $1 = '' THEN editreason ELSE $1 END
      WHERE billingid = $2 AND isdeleted = FALSE;
    `, [reason.slice(0, 500), billingId]);
        if (!result.rowCount)
            throw new Error('Billing entry not found or already deleted.');
    }
    async deletePlaystation(playStationId) {
        const pool = await this.getPool();
        const result = await pool.query(`
      UPDATE public.playstations
      SET isdeleted = TRUE
      WHERE playstationid = $1 AND isavailable = TRUE AND isdeleted = FALSE;
    `, [playStationId]);
        if (!result.rowCount)
            throw new Error('Console could not be deleted. It may be in an active session.');
    }
    async resetAll() {
        await this.withTransaction(async (client) => {
            await client.query('DELETE FROM public.billing;');
            await client.query('DELETE FROM public.sessions;');
            await client.query('DELETE FROM public.playstationrates;');
            await client.query('DELETE FROM public.playstations;');
            await client.query(`
        ALTER TABLE public.billing ALTER COLUMN billingid RESTART WITH 1;
        ALTER TABLE public.sessions ALTER COLUMN sessionid RESTART WITH 1;
        ALTER TABLE public.playstationrates ALTER COLUMN rateid RESTART WITH 1;
        ALTER TABLE public.playstations ALTER COLUMN playstationid RESTART WITH 1;
      `);
        });
    }
    validateConsoleInput(input) {
        if (!input.PlayStationName || input.PlayStationName.length > 100) {
            throw new Error('Enter a console name (maximum 100 characters).');
        }
        if (!['PS3', 'PS4', 'PS5'].includes(input.PlayStationType)) {
            throw new Error('Choose PS3, PS4 or PS5.');
        }
        this.validateRates(input.rates);
    }
    validateRates(rates) {
        if (!Array.isArray(rates) || rates.length !== 4) {
            throw new Error('Add rates for 1, 2, 3 and 4 players.');
        }
        const playerCounts = new Set(rates.map((rate) => Number(rate.PlayersNumber)));
        if ([1, 2, 3, 4].some((count) => !playerCounts.has(count))) {
            throw new Error('Rates must include all player counts from 1 to 4.');
        }
        for (const rate of rates) {
            if (![rate.HourlyAmount, rate.HalfHourAmount].every((value) => Number.isFinite(Number(value)) && Number(value) >= 0)) {
                throw new Error('Rates must be valid non-negative amounts.');
            }
        }
    }
    validatePlayers(playersNumber) {
        if (!Number.isInteger(playersNumber) || playersNumber < 1 || playersNumber > 4) {
            throw new Error('Player count must be between 1 and 4.');
        }
    }
    async getRate(source, playStationId, playersNumber) {
        const result = await source.query(`
      SELECT playersnumber AS "PlayersNumber",
             hourlyamount AS "HourlyAmount",
             halfhouramount AS "HalfHourAmount"
      FROM public.playstationrates
      WHERE playstationid = $1 AND playersnumber = $2;
    `, [playStationId, playersNumber]);
        if (!result.rowCount) {
            throw new Error(`No saved rate exists for ${playersNumber} player(s). Edit this console's rates in setup.`);
        }
        const row = result.rows[0];
        return {
            PlayersNumber: Number(row.PlayersNumber),
            HourlyAmount: Number(row.HourlyAmount),
            HalfHourAmount: Number(row.HalfHourAmount),
        };
    }
    async getActiveSessionForUpdate(client, playStationId) {
        const result = await client.query(`
      SELECT
        sessionid AS "SessionID",
        playstationid AS "PlayStationID",
        playersnumber AS "PlayersNumber",
        durationminutes AS "DurationMinutes",
        starttime AS "StartTime",
        endtime AS "EndTime",
        hourlyrate AS "HourlyRate",
        halfhourrate AS "HalfHourRate",
        grossamount AS "GrossAmount",
        discountpercent AS "DiscountPercent",
        discountamount AS "DiscountAmount",
        totalamount AS "TotalAmount",
        perpersonamount AS "PerPersonAmount"
      FROM public.sessions
      WHERE playstationid = $1 AND endtime IS NULL
      ORDER BY sessionid DESC
      LIMIT 1
      FOR UPDATE;
    `, [playStationId]);
        if (!result.rowCount)
            throw new Error('No active session was found for this console.');
        return result.rows[0];
    }
    async updateSessionQuote(client, sessionId, players, duration, quote) {
        await client.query(`
      UPDATE public.sessions
      SET playersnumber = $1,
          durationminutes = $2,
          hourlyrate = $3,
          halfhourrate = $4,
          grossamount = $5,
          discountpercent = $6,
          discountamount = $7,
          totalamount = $8,
          perpersonamount = $9
      WHERE sessionid = $10;
    `, [
            players, duration, quote.HourlyRate, quote.HalfHourRate,
            quote.GrossAmount, quote.DiscountPercent, quote.DiscountAmount,
            quote.TotalAmount, quote.PerPersonAmount, sessionId,
        ]);
    }
    async close() {
        if (this.pool) {
            const pool = this.pool;
            this.pool = undefined;
            await pool.end();
        }
    }
}
exports.PostgresDatabase = PostgresDatabase;
