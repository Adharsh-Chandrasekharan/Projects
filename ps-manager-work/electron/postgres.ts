import { createClient, SupabaseClient } from '@supabase/supabase-js';

export interface ConsoleRate {
  PlayersNumber: number;
  HourlyAmount: number;
  HalfHourAmount: number;
}

export interface ConsoleInput {
  PlayStationName: string;
  PlayStationType: string;
  rates: ConsoleRate[];
}

export interface Quote {
  GrossAmount: number;
  DiscountPercent: number;
  DiscountAmount: number;
  TotalAmount: number;
  PerPersonAmount: number;
  HourlyRate: number;
  HalfHourRate: number;
}

const roundMoney = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100;

export function calculateQuote(rate: ConsoleRate, durationMinutes: number, discountPercent: number): Quote {
  if (!Number.isInteger(durationMinutes) || durationMinutes < 30 || durationMinutes % 30 !== 0) {
    throw new Error('Session duration must be a positive 30-minute increment.');
  }
  if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
    throw new Error('Discount must be between 0 and 100%.');
  }
  const fullHours = Math.floor(durationMinutes / 60);
  const remainingMinutes = durationMinutes % 60;
  const grossAmount = roundMoney(fullHours * Number(rate.HourlyAmount) +
    (remainingMinutes === 30 ? Number(rate.HalfHourAmount) : 0));
  const discountAmount = roundMoney(grossAmount * discountPercent / 100);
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

/**
 * Server-only Supabase Data API adapter. Never import this module from renderer code.
 * Mutating workflows are executed inside PostgreSQL RPC functions so their changes
 * remain atomic despite the HTTP/Data API transport.
 */
export class PostgresDatabase {
  private client?: SupabaseClient;

  private getClient(): SupabaseClient {
    if (this.client) return this.client;
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      throw new Error('Supabase server settings are missing. Set SUPABASE_URL and SUPABASE_SECRET_KEY in the API environment.');
    }
    this.client = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: { headers: { 'X-Client-Info': 'grindxgaming-server' } },
    });
    return this.client;
  }

  private async rpc<T = any>(action: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.getClient().rpc('grindx_execute', {
      p_action: action,
      p_args: args,
    });
    if (error) throw new Error(error.message || `Supabase operation failed: ${action}`);
    return data as T;
  }

    async getAppUserByUsername(username: string): Promise<any | null> {
    const { data, error } = await this.getClient()
      .from('app_users')
      .select('id, username, password_hash, role, is_active')
      .eq('username', username)
      .maybeSingle();

    if (error) throw new Error(error.message || 'Could not retrieve user.');
    return data;
  }

  async getAppUserById(id: string): Promise<any | null> {
    const { data, error } = await this.getClient()
      .from('app_users')
      .select('id, username, password_hash, role, is_active')
      .eq('id', id)
      .maybeSingle();

    if (error) throw new Error(error.message || 'Could not retrieve user.');
    return data;
  }

  async createAppUser(user: {
    username: string;
    password_hash: string;
    role: 'owner' | 'partner';
  }): Promise<any> {
    const { data, error } = await this.getClient()
      .from('app_users')
      .insert({
        username: user.username,
        password_hash: user.password_hash,
        role: user.role,
      })
      .select('id, username, role, is_active')
      .single();

    if (error) throw new Error(error.message || 'Could not create user.');
    return data;
  }

  async connect(): Promise<void> {
    await this.rpc('health');
  }

  async getAllPlaystations(): Promise<any[]> {
    return (await this.rpc<any[]>('get_all_playstations')) || [];
  }

  async addPlaystation(input: ConsoleInput): Promise<number> {
    const normalized = {
      PlayStationName: String(input.PlayStationName || '').trim(),
      PlayStationType: String(input.PlayStationType || '').toUpperCase(),
      rates: input.rates,
    };
    this.validateConsoleInput(normalized);
    const result = await this.rpc<{ id: number }>('add_playstation', normalized as any);
    return Number(result.id);
  }

  async updateConsoleRates(id: number, rates: ConsoleRate[]): Promise<void> {
    this.validateRates(rates);
    await this.rpc('update_console_rates', { PlayStationID: id, rates });
  }

  async getSession(playStationId: number): Promise<any | null> {
    return this.rpc('get_session', { PlayStationID: playStationId });
  }

  async reserve(playStationId: number, playersNumber: number, durationMinutes: number, discountPercent: number): Promise<any> {
    this.validatePlayers(playersNumber);
    calculateQuote({ PlayersNumber: playersNumber, HourlyAmount: 0, HalfHourAmount: 0 }, durationMinutes, discountPercent);
    return this.rpc('reserve', {
      PlayStationID: playStationId,
      PlayersNumber: playersNumber,
      DurationMinutes: durationMinutes,
      DiscountPercent: discountPercent,
    });
  }

  async addPlayers(playStationId: number, additionalPlayers: number): Promise<void> {
    if (!Number.isInteger(additionalPlayers) || additionalPlayers < 1) throw new Error('Choose at least one additional player.');
    await this.rpc('add_players', { PlayStationID: playStationId, additionalPlayers });
  }

  async extendTime(playStationId: number, additionalMinutes: number): Promise<void> {
    if (!Number.isInteger(additionalMinutes) || additionalMinutes < 30 || additionalMinutes % 30 !== 0) {
      throw new Error('Extension must be in 30-minute increments.');
    }
    await this.rpc('extend_time', { PlayStationID: playStationId, additionalMinutes });
  }

  async endSession(playStationId: number): Promise<any> {
    return this.rpc('end_session', { PlayStationID: playStationId });
  }

  async getLedger(fromDate: string, toDate: string): Promise<any[]> {
    return (await this.rpc<any[]>('get_ledger', { fromDate, toDate })) || [];
  }

  async getBillingHistory(sessionId: number): Promise<any[]> {
    return (await this.rpc<any[]>('get_billing_history', { SessionID: sessionId })) || [];
  }

  async editBilling(billingId: number, input: any): Promise<{ BillingID: number }> {
    const players = Number(input.PlayersNumber);
    const duration = Number(input.DurationMinutes);
    const amounts = [input.GrossAmount, input.DiscountPercent, input.DiscountAmount, input.TotalAmount, input.PerPersonAmount].map(Number);
    if (!Number.isInteger(players) || players < 1 || players > 4) throw new Error('Players must be between 1 and 4.');
    if (!Number.isInteger(duration) || duration < 1) throw new Error('Duration must be a positive number of minutes.');
    if (amounts.some(v => !Number.isFinite(v) || v < 0) || amounts[1] > 100) throw new Error('Billing amounts or discount are invalid.');
    return this.rpc('edit_billing', { BillingID: billingId, ...input });
  }

  async deleteBilling(billingId: number, reason = ''): Promise<void> {
    await this.rpc('delete_billing', { BillingID: billingId, reason: reason.slice(0, 500) });
  }

  async deletePlaystation(playStationId: number): Promise<void> {
    await this.rpc('delete_playstation', { PlayStationID: playStationId });
  }

  async resetAll(): Promise<void> {
    await this.rpc('reset_all');
  }

  private validateConsoleInput(input: ConsoleInput): void {
    if (!input.PlayStationName || input.PlayStationName.length > 100) throw new Error('Enter a console name (maximum 100 characters).');
    if (!['PS3', 'PS4', 'PS5'].includes(input.PlayStationType)) throw new Error('Choose PS3, PS4 or PS5.');
    this.validateRates(input.rates);
  }

  private validateRates(rates: ConsoleRate[]): void {
    if (!Array.isArray(rates) || rates.length !== 4) throw new Error('Add rates for 1, 2, 3 and 4 players.');
    const playerCounts = new Set(rates.map(rate => Number(rate.PlayersNumber)));
    if ([1, 2, 3, 4].some(count => !playerCounts.has(count))) throw new Error('Rates must include all player counts from 1 to 4.');
    for (const rate of rates) {
      if (![rate.HourlyAmount, rate.HalfHourAmount].every(value => Number.isFinite(Number(value)) && Number(value) >= 0)) {
        throw new Error('Rates must be valid non-negative amounts.');
      }
    }
  }

  private validatePlayers(playersNumber: number): void {
    if (!Number.isInteger(playersNumber) || playersNumber < 1 || playersNumber > 4) throw new Error('Player count must be between 1 and 4.');
  }

  async close(): Promise<void> {
    // Supabase Data API uses stateless HTTP requests; there is no connection pool to close.
    this.client = undefined;
  }
}
