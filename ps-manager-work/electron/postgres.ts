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

export interface AddonInput {
  AddonName: string;
  Amount: number;
}

export type PaymentMethod = 'Cash' | 'UPI' | 'Both';

export interface PaymentInput {
  PaymentMethod: PaymentMethod;
  CashAmount: number;
  UpiAmount: number;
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

  async updateAppUserPassword(userId: string, passwordHash: string): Promise<void> {
    const { data, error } = await this.getClient()
      .from('app_users')
      .update({ password_hash: passwordHash })
      .eq('id', userId)
      .eq('is_active', true)
      .select('id')
      .single();

    if (error || !data) throw new Error(error?.message || 'Could not update password.');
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

  async modifySession(playStationId: number, playersNumber: number, durationMinutes: number): Promise<any> {
    if (!Number.isInteger(playStationId) || playStationId <= 0) throw new Error('Choose a valid console.');
    this.validatePlayers(playersNumber);
    calculateQuote({ PlayersNumber: playersNumber, HourlyAmount: 0, HalfHourAmount: 0 }, durationMinutes, 0);
    return this.rpc('modify_session', {
      PlayStationID: playStationId,
      PlayersNumber: playersNumber,
      DurationMinutes: durationMinutes,
    });
  }

  async getAddons(): Promise<any[]> {
    return (await this.rpc<any[]>('get_addons')) || [];
  }

  async addAddon(input: AddonInput): Promise<number> {
    const normalized = this.validateAddonInput(input);
    const result = await this.rpc<{ id: number }>('add_addon', normalized as any);
    return Number(result.id);
  }

  async updateAddon(addonId: number, input: AddonInput): Promise<void> {
    if (!Number.isInteger(addonId) || addonId <= 0) throw new Error('Choose a valid add-on.');
    const normalized = this.validateAddonInput(input);
    await this.rpc('update_addon', { AddonID: addonId, ...normalized });
  }

  async deleteAddon(addonId: number): Promise<void> {
    if (!Number.isInteger(addonId) || addonId <= 0) throw new Error('Choose a valid add-on.');
    await this.rpc('delete_addon', { AddonID: addonId });
  }

  async addSessionAddon(playStationId: number, addonId: number): Promise<any> {
    if (!Number.isInteger(playStationId) || playStationId <= 0) throw new Error('Choose a valid console.');
    if (!Number.isInteger(addonId) || addonId <= 0) throw new Error('Choose a valid add-on.');
    return this.rpc('add_session_addon', { PlayStationID: playStationId, AddonID: addonId });
  }

  async removeSessionAddon(playStationId: number, sessionAddonId: number): Promise<void> {
    if (!Number.isInteger(playStationId) || playStationId <= 0) throw new Error('Choose a valid console.');
    if (!Number.isInteger(sessionAddonId) || sessionAddonId <= 0) throw new Error('Choose a valid session add-on.');
    await this.rpc('remove_session_addon', {
      PlayStationID: playStationId,
      SessionAddonID: sessionAddonId,
    });
  }

  async pauseSession(playStationId: number, reason?: string | null): Promise<any> {
    if (!Number.isInteger(playStationId) || playStationId <= 0) throw new Error('Choose a valid console.');
    const normalizedReason = String(reason ?? '').trim();
    if (normalizedReason.length > 100) {
      throw new Error('Pause reason must be 100 characters or fewer.');
    }
    return this.rpc('pause_session', {
      PlayStationID: playStationId,
      ...(normalizedReason ? { Reason: normalizedReason } : {}),
    });
  }

  async resumeSession(playStationId: number): Promise<any> {
    if (!Number.isInteger(playStationId) || playStationId <= 0) throw new Error('Choose a valid console.');
    return this.rpc('resume_session', { PlayStationID: playStationId });
  }

  async endSession(playStationId: number, payment: PaymentInput): Promise<any> {
    if (!Number.isInteger(playStationId) || playStationId <= 0) throw new Error('Choose a valid console.');
    const normalizedPayment = this.validatePaymentInput(payment);
    return this.rpc('end_session', { PlayStationID: playStationId, ...normalizedPayment });
  }

  async getLedger(fromDate: string, toDate: string): Promise<any[]> {
    return (await this.rpc<any[]>('get_ledger', { fromDate, toDate })) || [];
  }

  async getBillingHistory(sessionId: number): Promise<any[]> {
    return (await this.rpc<any[]>('get_billing_history', { SessionID: sessionId })) || [];
  }

  async getPaymentStats(fromDate: string, toDate: string): Promise<any> {
    return (await this.rpc<any>('get_payment_stats', { fromDate, toDate })) || {
      CashCollected: 0,
      UpiCollected: 0,
      TotalCollected: 0,
    };
  }

  async editBilling(billingId: number, input: any): Promise<{ BillingID: number }> {
    const players = Number(input.PlayersNumber);
    const duration = Number(input.DurationMinutes);
    const grossAmount = Number(input.GrossAmount);
    const discountPercent = Number(input.DiscountPercent);

    if (!Number.isInteger(players) || players < 1 || players > 4) throw new Error('Players must be between 1 and 4.');
    if (!Number.isInteger(duration) || duration < 1) throw new Error('Duration must be a positive number of minutes.');
    if (![grossAmount, discountPercent].every(Number.isFinite) || grossAmount < 0 || discountPercent < 0 || discountPercent > 100) {
      throw new Error('Billing amount or discount is invalid.');
    }

    // Derive the dependent amounts on the server so a tampered request cannot
    // store a bill whose discount, total or per-person share is inconsistent.
    const discountAmount = roundMoney(grossAmount * discountPercent / 100);
    const totalAmount = roundMoney(grossAmount - discountAmount);
    const perPersonAmount = roundMoney(totalAmount / players);
    const editReason = typeof input.EditReason === 'string' ? input.EditReason : '';

    const hasPayment =
      input?.PaymentMethod !== undefined &&
      input?.PaymentMethod !== null &&
      String(input.PaymentMethod).trim() !== '';

    const payment = hasPayment ? this.validatePaymentInput(input) : null;

    return this.rpc('edit_billing', {
      BillingID: billingId,
      PlayersNumber: players,
      DurationMinutes: duration,
      GrossAmount: roundMoney(grossAmount),
      DiscountPercent: roundMoney(discountPercent),
      DiscountAmount: discountAmount,
      TotalAmount: totalAmount,
      PerPersonAmount: perPersonAmount,
      EditReason: editReason,
      ...(payment
        ? {
            PaymentMethod: payment.PaymentMethod,
            CashAmount: payment.CashAmount,
            UpiAmount: payment.UpiAmount,
          }
        : {}),
    });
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

  private validateAddonInput(input: AddonInput): { AddonName: string; Amount: number } {
    const addonName = String(input?.AddonName ?? '').trim();
    const amount = Number(input?.Amount);
    if (!addonName || addonName.length > 100) {
      throw new Error('Enter an add-on name (maximum 100 characters).');
    }
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error('Add-on amount must be zero or more.');
    }
    return { AddonName: addonName, Amount: roundMoney(amount) };
  }

  private validatePaymentInput(input: any): PaymentInput & { TotalReceived: number } {
    const method = String(input?.PaymentMethod ?? '').trim() as PaymentMethod;
    if (!['Cash', 'UPI', 'Both'].includes(method)) {
      throw new Error('Choose a valid payment method.');
    }

    const cashAmount = roundMoney(Number(input?.CashAmount));
    const upiAmount = roundMoney(Number(input?.UpiAmount));

    if (!Number.isFinite(cashAmount) || !Number.isFinite(upiAmount) || cashAmount < 0 || upiAmount < 0) {
      throw new Error('Payment amounts cannot be negative.');
    }

    if (method === 'Cash' && (cashAmount <= 0 || upiAmount !== 0)) {
      throw new Error('Cash payments must include a cash amount and no UPI amount.');
    }
    if (method === 'UPI' && (upiAmount <= 0 || cashAmount !== 0)) {
      throw new Error('UPI payments must include a UPI amount and no cash amount.');
    }
    if (method === 'Both' && (cashAmount <= 0 || upiAmount <= 0)) {
      throw new Error('Enter both cash and UPI amounts for a split payment.');
    }

    return {
      PaymentMethod: method,
      CashAmount: cashAmount,
      UpiAmount: upiAmount,
      TotalReceived: roundMoney(cashAmount + upiAmount),
    };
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
