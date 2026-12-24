import { IPC } from '../../common/constants';
import { supabase } from './supabase';

type Result = { code: number; msg?: any };

const listeners = new Map<string, Set<(...args: any[]) => void>>();
function emit(channel: string, ...args: any[]) {
  listeners.get(channel)?.forEach((listener) => listener(...args));
}

supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') {
    emit(IPC.AuthExpired);
  }
});

async function callRpc(fnName: string, params?: Record<string, any>) {
  const { data, error } = await supabase.rpc(fnName, params);
  if (error) {
    if (error.code === 'PGRST301' || error.message?.toLowerCase().includes('jwt')) {
      emit(IPC.AuthExpired);
    }
    throw new Error(error.message);
  }
  return data;
}

async function invoke(channel: string, ...args: any[]): Promise<Result> {
  const input = args[0] || {};
  try {
    if (channel === IPC.AuthStatus) {
      const { data } = await supabase.auth.getSession();
      return { code: 1, authenticated: !!data.session } as any;
    }

    if (channel === IPC.Login) {
      const email = String(input.username || '').trim();
      const password = String(input.password || '');
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.session) {
        throw new Error(error?.message || 'Login failed. Check your email and password.');
      }
      return { code: 1 };
    }

    if (channel === IPC.Logout) {
      await supabase.auth.signOut();
      return { code: 1 };
    }

    if (channel === IPC.getAllPlaystations) {
      return { code: 1, msg: await callRpc('get_all_playstations') };
    }

    if (channel === IPC.createPlaystation) {
      return { code: 1, msg: await callRpc('create_playstation', { p_input: input }) };
    }

    if (channel === IPC.getSession) {
      const { data, error } = await supabase
        .from('sessions')
        .select(
          'SessionID:sessionid, PlayStationID:playstationid, PlayersNumber:playersnumber, DurationMinutes:durationminutes, StartTime:starttime, GrossAmount:grossamount, DiscountPercent:discountpercent, DiscountAmount:discountamount, TotalAmount:totalamount, PerPersonAmount:perpersonamount, HourlyRate:hourlyrate, HalfHourRate:halfhourrate'
        )
        .eq('playstationid', Number(input.PlayStationID))
        .is('endtime', null)
        .order('sessionid', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data
        ? { code: 1, msg: data }
        : { code: 0, msg: 'No active session found for this console.' };
    }

    if (channel === IPC.Reserve) return { code: 1, msg: await callRpc('reserve_session', { p_input: input }) };
    if (channel === IPC.End) return { code: 1, msg: await callRpc('end_session', { p_input: input }) };
    if (channel === IPC.AddPlayers) return { code: 1, msg: await callRpc('add_players', { p_input: input }) };
    if (channel === IPC.ExtendTime) return { code: 1, msg: await callRpc('extend_time', { p_input: input }) };
    if (channel === IPC.UpdateRates) {
      return {
        code: 1,
        msg: await callRpc('update_rates', {
          p_playstation_id: Number(input.PlayStationID),
          p_rates: input.rates,
        }),
      };
    }
    if (channel === IPC.Delete) {
      return {
        code: 1,
        msg: await callRpc('delete_playstation', { p_playstation_id: Number(input.PlayStationID) }),
      };
    }
    if (channel === IPC.GetLedger) {
      return {
        code: 1,
        msg: await callRpc('get_ledger', {
          p_from: String(input.from || ''),
          p_to: String(input.to || ''),
        }),
      };
    }
    if (channel === IPC.GetBillingHistory) {
      return {
        code: 1,
        msg: await callRpc('get_billing_history', { p_session_id: Number(input.SessionID) }),
      };
    }
    if (channel === IPC.EditBilling) return { code: 1, msg: await callRpc('edit_billing', { p_input: input }) };
    if (channel === IPC.DeleteBilling) {
      return {
        code: 1,
        msg: await callRpc('delete_billing', {
          p_billing_id: Number(input.BillingID),
          p_reason: String(input.reason || ''),
        }),
      };
    }
    if (channel === IPC.Reset) {
      return {
        code: 1,
        msg: await callRpc('admin_reset', { p_confirmation: String(input.confirmation || '') }),
      };
    }

    return { code: 0, msg: `Unsupported browser operation: ${channel}` };
  } catch (error) {
    return { code: 0, msg: error instanceof Error ? error.message : String(error) };
  }
}

export function installBrowserIpc() {
  if (window.ipcRenderer) return;
  window.ipcRenderer = {
    invoke,
    on: (channel: string, listener: (...args: any[]) => void) => {
      if (!listeners.has(channel)) listeners.set(channel, new Set());
      listeners.get(channel)!.add(listener);
      return () => listeners.get(channel)?.delete(listener);
    },
  };
}