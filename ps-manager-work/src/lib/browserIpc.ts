
import { IPC } from '../../common/constants';
import { Capacitor } from '@capacitor/core';

type UserRole = 'owner' | 'partner';

type Result = {
  code: number;
  msg?: unknown;
  authenticated?: boolean;
  role?: UserRole;
  username?: string;
};

const listeners = new Map<string, Set<(...args: unknown[]) => void>>();

function emit(channel: string, ...args: unknown[]) {
  listeners.get(channel)?.forEach((listener) => {
    listener(...args);
  });
}

// Empty means same-origin (Vercel frontend + API in one deployment).
// Set VITE_API_BASE_URL only for clients such as the installed Android app.
const API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const TOKEN_KEY = 'grindxgaming_api_token';
const EXPIRY_KEY = 'grindxgaming_api_token_expiry';

// Android keeps authentication across app restarts.
// Web continues using sessionStorage as before.
const isAndroid = Capacitor.getPlatform() === 'android';

const authStorage: Storage = isAndroid
  ? localStorage
  : sessionStorage;

const ANDROID_LOGIN_DURATION = 4 * 60 * 60 * 1000;

function clearAuthentication() {
  authStorage.removeItem(TOKEN_KEY);
  authStorage.removeItem(EXPIRY_KEY);
}

function getToken(): string {
  const token = authStorage.getItem(TOKEN_KEY) || '';
  const expiry = Number(authStorage.getItem(EXPIRY_KEY) || 0);

  if (!token || !expiry || Date.now() >= expiry) {
    clearAuthentication();
    return '';
  }

  return token;
}

async function apiRequest(
  path: string,
  method = 'GET',
  body?: unknown,
  publicRoute = false
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const token = getToken();

  if (!publicRoute && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  const payload = await response.json().catch(() => ({}));

  if (response.status === 401 && !publicRoute) {
    clearAuthentication();
    emit(IPC.AuthExpired);
  }

  if (!response.ok) {
    throw new Error(
      payload?.message || `API request failed (${response.status}).`
    );
  }

  return payload;
}

async function invoke(channel: string, ...args: unknown[]): Promise<Result> {
  const input = (args[0] ?? {}) as Record<string, unknown>;

  try {
    // Check current authentication and retrieve the server-verified role.
    if (channel === IPC.AuthStatus) {
      if (!getToken()) {
        return { code: 1, authenticated: false };
      }

      const payload = await apiRequest('/api/auth/me');
      const role = payload?.user?.role;

      if (role !== 'owner' && role !== 'partner') {
        clearAuthentication();
        return { code: 1, authenticated: false };
      }

      return {
        code: 1,
        authenticated: true,
        role,
        username: payload.user.username,
      };
    }

    // Login
    if (channel === IPC.Login) {
      const payload = await apiRequest(
        '/api/auth/login',
        'POST',
        {
          username: String(input.username || ''),
          password: String(input.password || ''),
        },
        true
      );

      if (typeof payload?.token !== 'string') {
        throw new Error('The API did not return an authentication token.');
      }

      const role = payload?.user?.role;

      if (role !== 'owner' && role !== 'partner') {
        throw new Error('The API returned an invalid account role.');
      }

      authStorage.setItem(TOKEN_KEY, payload.token);

      const loginDuration = isAndroid
        ? ANDROID_LOGIN_DURATION
        : Number(payload.expiresIn || 28800) * 1000;

      authStorage.setItem(
        EXPIRY_KEY,
        String(Date.now() + loginDuration)
      );

      return {
        code: 1,
        role,
        username: payload.user.username,
      };
    }
    
    // Verify the password of the currently signed-in account.
    if (channel === IPC.VerifyPassword) {
      return {
        code: 1,
        msg: await apiRequest(
          '/api/auth/verify-password',
          'POST',
          { password: String(input.password || '') }
        ),
      };
    }

    // Change the signed-in account password
    if (channel === IPC.ChangePassword) {
      return {
        code: 1,
        msg: await apiRequest(
          '/api/auth/change-password',
          'POST',
          {
            currentPassword: String(input.currentPassword || ''),
            newPassword: String(input.newPassword || ''),
          }
        ),
      };
    }

    // Create a partner account (owner only, enforced by the API)
    if (channel === IPC.CreateUser) {
      return {
        code: 1,
        msg: await apiRequest(
          '/api/admin/users',
          'POST',
          {
            username: String(input.username || ''),
            password: String(input.password || ''),
          }
        ),
      };
    }

    // Logout
    if (channel === IPC.Logout) {
      clearAuthentication();
      return { code: 1 };
    }

    // Consoles
    if (channel === IPC.getAllPlaystations) {
      return {
        code: 1,
        msg: await apiRequest('/api/consoles'),
      };
    }

    if (channel === IPC.createPlaystation) {
      const created = await apiRequest('/api/consoles', 'POST', input);
      const consoles = await apiRequest('/api/consoles');

      return {
        code: 1,
        msg: consoles.find(
          (item: { PlayStationID?: number | string }) =>
            Number(item.PlayStationID) === Number(created.id)
        ),
      };
    }

    if (channel === IPC.getSession) {
      const session = await apiRequest(
        `/api/consoles/${Number(input.PlayStationID)}/session`
      );

      return session
        ? { code: 1, msg: session }
        : { code: 0, msg: 'No active session found for this console.' };
    }

    // Sessions
    if (channel === IPC.Reserve) {
      return {
        code: 1,
        msg: await apiRequest('/api/sessions/reserve', 'POST', input),
      };
    }

    if (channel === IPC.Pause) {
      return {
        code: 1,
        msg: await apiRequest('/api/sessions/pause', 'POST', {
          PlayStationID: Number(input.PlayStationID),
          Reason: String(input.Reason || ''),
        }),
      };
    }

    if (channel === IPC.Resume) {
      return {
        code: 1,
        msg: await apiRequest('/api/sessions/resume', 'POST', {
          PlayStationID: Number(input.PlayStationID),
        }),
      };
    }

    if (channel === IPC.End) {
      return {
        code: 1,
        msg: await apiRequest('/api/sessions/end', 'POST', input),
      };
    }

    if (channel === IPC.AddPlayers) {
      return {
        code: 1,
        msg: await apiRequest('/api/sessions/add-players', 'POST', input),
      };
    }

    if (channel === IPC.ExtendTime) {
      return {
        code: 1,
        msg: await apiRequest('/api/sessions/extend', 'POST', input),
      };
    }

    if (channel === IPC.ModifySession) {
      return {
        code: 1,
        msg: await apiRequest('/api/sessions/modify', 'POST', input),
      };
    }

    if (channel === IPC.AddSessionAddon) {
      return {
        code: 1,
        msg: await apiRequest('/api/sessions/addons', 'POST', input),
      };
    }

    if (channel === IPC.RemoveSessionAddon) {
      return {
        code: 1,
        msg: await apiRequest('/api/sessions/addons/remove', 'POST', input),
      };
    }

    // Add-ons setup
    if (channel === IPC.GetAddons) {
      return {
        code: 1,
        msg: await apiRequest('/api/addons'),
      };
    }

    if (channel === IPC.AddAddon) {
      return {
        code: 1,
        msg: await apiRequest('/api/addons', 'POST', input),
      };
    }

    if (channel === IPC.UpdateAddon) {
      return {
        code: 1,
        msg: await apiRequest(
          `/api/addons/${Number(input.AddonID)}`,
          'PUT',
          input
        ),
      };
    }

    if (channel === IPC.DeleteAddon) {
      return {
        code: 1,
        msg: await apiRequest(
          `/api/addons/${Number(input.AddonID)}`,
          'DELETE'
        ),
      };
    }

    // Console management
    if (channel === IPC.UpdateRates) {
      return {
        code: 1,
        msg: await apiRequest(
          `/api/consoles/${Number(input.PlayStationID)}/rates`,
          'PUT',
          { rates: input.rates }
        ),
      };
    }

    if (channel === IPC.Delete) {
      return {
        code: 1,
        msg: await apiRequest(
          `/api/consoles/${Number(input.PlayStationID)}`,
          'DELETE'
        ),
      };
    }

    // Ledger
    if (channel === IPC.GetLedger) {
      const params = new URLSearchParams({
        from: String(input.from || ''),
        to: String(input.to || ''),
      });

      return {
        code: 1,
        msg: await apiRequest(`/api/ledger?${params.toString()}`),
      };
    }

    if (channel === IPC.GetPaymentStats) {
      const params = new URLSearchParams({
        from: String(input.from || ''),
        to: String(input.to || ''),
      });

      return {
        code: 1,
        msg: await apiRequest(`/api/payment-stats?${params.toString()}`),
      };
    }

    if (channel === IPC.GetBillingHistory) {
      return {
        code: 1,
        msg: await apiRequest(
          `/api/ledger/${Number(input.SessionID)}/history`
        ),
      };
    }

    if (channel === IPC.EditBilling) {
      return {
        code: 1,
        msg: await apiRequest(
          `/api/ledger/${Number(input.BillingID)}`,
          'PUT',
          input
        ),
      };
    }

    if (channel === IPC.DeleteBilling) {
      return {
        code: 1,
        msg: await apiRequest(
          `/api/ledger/${Number(input.BillingID)}`,
          'DELETE',
          { reason: input.reason || '' }
        ),
      };
    }

    // Reset - API independently enforces owner permissions.
    if (channel === IPC.Reset) {
      return {
        code: 1,
        msg: await apiRequest(
          '/api/admin/reset',
          'POST',
          { confirmation: String(input.confirmation || '') }
        ),
      };
    }

    return {
      code: 0,
      msg: `Unsupported browser operation: ${channel}`,
    };
  } catch (error) {
    return {
      code: 0,
      msg: error instanceof Error ? error.message : String(error),
    };
  }
}

export function installBrowserIpc() {
  if (window.ipcRenderer) return;

  window.ipcRenderer = {
    invoke,
    on: (channel: string, listener: (...args: unknown[]) => void) => {
      if (!listeners.has(channel)) {
        listeners.set(channel, new Set());
      }

      listeners.get(channel)!.add(listener);

      return () => listeners.get(channel)?.delete(listener);
    },
  };
}
