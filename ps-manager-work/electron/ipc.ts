
import { ipcMain, BrowserWindow } from 'electron';
import { IPC } from '../common/constants';

type UserRole = 'owner' | 'partner';

type ApiPayload = {
  token?: string;
  expiresIn?: number;
  user?: {
    username?: string;
    role?: UserRole;
  };
  message?: string;
  [key: string]: any;
};

export class Ipc {
  private token = '';
  private tokenExpiry = 0;
  private readonly apiBaseUrl: string;

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    apiBaseUrl: string
  ) {
    this.apiBaseUrl = apiBaseUrl.replace(/\/+$/, '');
    this.registerHandlers();
  }

  private clearAuthentication() {
    this.token = '';
    this.tokenExpiry = 0;
  }

  private getValidToken(): string {
    if (
      !this.token ||
      !this.tokenExpiry ||
      Date.now() >= this.tokenExpiry
    ) {
      this.clearAuthentication();
      return '';
    }

    return this.token;
  }

  private emitAuthExpired() {
    const win = this.getWindow();

    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC.AuthExpired);
    }
  }

  private async apiRequest(
    path: string,
    method = 'GET',
    body?: unknown,
    publicRoute = false
  ): Promise<ApiPayload> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    const token = this.getValidToken();

    if (!publicRoute && token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${this.apiBaseUrl}${path}`, {
      method,
      headers,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body) }),
    });

    const payload: ApiPayload = await response
      .json()
      .catch(() => ({}));

    if (response.status === 401 && !publicRoute) {
      this.clearAuthentication();
      this.emitAuthExpired();
    }

    if (!response.ok) {
      throw new Error(
        payload?.message ||
        `API request failed (${response.status}).`
      );
    }

    return payload;
  }

  private async invoke(
    channel: string,
    ...args: any[]
  ): Promise<any> {
    const input = args[0] || {};

    try {
      // Authentication status
      if (channel === IPC.AuthStatus) {
        if (!this.getValidToken()) {
          return {
            code: 1,
            authenticated: false,
          };
        }

        const payload = await this.apiRequest('/api/auth/me');
        const role = payload?.user?.role;

        if (role !== 'owner' && role !== 'partner') {
          this.clearAuthentication();

          return {
            code: 1,
            authenticated: false,
          };
        }

        return {
          code: 1,
          authenticated: true,
          role,
          username: payload.user?.username,
        };
      }

      // Login
      if (channel === IPC.Login) {
        const payload = await this.apiRequest(
          '/api/auth/login',
          'POST',
          {
            username: String(input.username || ''),
            password: String(input.password || ''),
          },
          true
        );

        if (typeof payload?.token !== 'string') {
          throw new Error(
            'The API did not return an authentication token.'
          );
        }

        const role = payload?.user?.role;

        if (role !== 'owner' && role !== 'partner') {
          throw new Error('The API returned an invalid account role.');
        }

        this.token = payload.token;
        this.tokenExpiry =
          Date.now() +
          Number(payload.expiresIn || 28800) * 1000;

        return {
          code: 1,
          role,
          username: payload.user?.username,
        };
      }

      // Logout
      if (channel === IPC.Logout) {
        this.clearAuthentication();
        return { code: 1 };
      }

      // Password verification
      if (channel === IPC.VerifyPassword) {
        return {
          code: 1,
          msg: await this.apiRequest(
            '/api/auth/verify-password',
            'POST',
            {
              password: String(input.password || ''),
            }
          ),
        };
      }

      // Change the signed-in account password
      if (channel === IPC.ChangePassword) {
        return {
          code: 1,
          msg: await this.apiRequest(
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
          msg: await this.apiRequest(
            '/api/admin/users',
            'POST',
            {
              username: String(input.username || ''),
              password: String(input.password || ''),
            }
          ),
        };
      }

      // Consoles
      if (channel === IPC.getAllPlaystations) {
        return {
          code: 1,
          msg: await this.apiRequest('/api/consoles'),
        };
      }

      if (channel === IPC.createPlaystation) {
        const created = await this.apiRequest(
          '/api/consoles',
          'POST',
          input
        );

        const consoles = await this.apiRequest('/api/consoles');

        return {
          code: 1,
          msg: consoles.find(
            (item: any) =>
              Number(item.PlayStationID) === Number(created.id)
          ),
        };
      }

      if (channel === IPC.getSession) {
        const session = await this.apiRequest(
          `/api/consoles/${Number(input.PlayStationID)}/session`
        );

        return session
          ? { code: 1, msg: session }
          : {
              code: 0,
              msg: 'No active session found for this console.',
            };
      }

      // Sessions
      if (channel === IPC.Reserve) {
        return {
          code: 1,
          msg: await this.apiRequest(
            '/api/sessions/reserve',
            'POST',
            input
          ),
        };
      }

      if (channel === IPC.Pause) {
        return {
          code: 1,
          msg: await this.apiRequest(
            '/api/sessions/pause',
            'POST',
            {
              PlayStationID: Number(input.PlayStationID),
              Reason: String(input.Reason || ''),
            }
          ),
        };
      }

      if (channel === IPC.Resume) {
        return {
          code: 1,
          msg: await this.apiRequest(
            '/api/sessions/resume',
            'POST',
            { PlayStationID: Number(input.PlayStationID) }
          ),
        };
      }

      if (channel === IPC.End) {
        return {
          code: 1,
          msg: await this.apiRequest(
            '/api/sessions/end',
            'POST',
            input
          ),
        };
      }

      if (channel === IPC.AddPlayers) {
        return {
          code: 1,
          msg: await this.apiRequest(
            '/api/sessions/add-players',
            'POST',
            input
          ),
        };
      }

      if (channel === IPC.ExtendTime) {
        return {
          code: 1,
          msg: await this.apiRequest(
            '/api/sessions/extend',
            'POST',
            input
          ),
        };
      }

      if (channel === IPC.ModifySession) {
        return {
          code: 1,
          msg: await this.apiRequest(
            '/api/sessions/modify',
            'POST',
            input
          ),
        };
      }

      if (channel === IPC.AddSessionAddon) {
        return {
          code: 1,
          msg: await this.apiRequest(
            '/api/sessions/addons',
            'POST',
            input
          ),
        };
      }

      if (channel === IPC.RemoveSessionAddon) {
        return {
          code: 1,
          msg: await this.apiRequest(
            '/api/sessions/addons/remove',
            'POST',
            input
          ),
        };
      }

      // Add-ons setup
      if (channel === IPC.GetAddons) {
        return {
          code: 1,
          msg: await this.apiRequest('/api/addons'),
        };
      }

      if (channel === IPC.AddAddon) {
        return {
          code: 1,
          msg: await this.apiRequest('/api/addons', 'POST', input),
        };
      }

      if (channel === IPC.UpdateAddon) {
        return {
          code: 1,
          msg: await this.apiRequest(
            `/api/addons/${Number(input.AddonID)}`,
            'PUT',
            input
          ),
        };
      }

      if (channel === IPC.DeleteAddon) {
        return {
          code: 1,
          msg: await this.apiRequest(
            `/api/addons/${Number(input.AddonID)}`,
            'DELETE'
          ),
        };
      }

      // Console management
      if (channel === IPC.UpdateRates) {
        return {
          code: 1,
          msg: await this.apiRequest(
            `/api/consoles/${Number(input.PlayStationID)}/rates`,
            'PUT',
            { rates: input.rates }
          ),
        };
      }

      if (channel === IPC.Delete) {
        return {
          code: 1,
          msg: await this.apiRequest(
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
          msg: await this.apiRequest(
            `/api/ledger?${params.toString()}`
          ),
        };
      }

      if (channel === IPC.GetPaymentStats) {
        const params = new URLSearchParams({
          from: String(input.from || ''),
          to: String(input.to || ''),
        });

        return {
          code: 1,
          msg: await this.apiRequest(
            `/api/payment-stats?${params.toString()}`
          ),
        };
      }

      if (channel === IPC.GetBillingHistory) {
        return {
          code: 1,
          msg: await this.apiRequest(
            `/api/ledger/${Number(input.SessionID)}/history`
          ),
        };
      }

      if (channel === IPC.EditBilling) {
        return {
          code: 1,
          msg: await this.apiRequest(
            `/api/ledger/${Number(input.BillingID)}`,
            'PUT',
            input
          ),
        };
      }

      if (channel === IPC.DeleteBilling) {
        return {
          code: 1,
          msg: await this.apiRequest(
            `/api/ledger/${Number(input.BillingID)}`,
            'DELETE',
            { reason: input.reason || '' }
          ),
        };
      }

      // Reset - server independently checks owner role.
      if (channel === IPC.Reset) {
        return {
          code: 1,
          msg: await this.apiRequest(
            '/api/admin/reset',
            'POST',
            {
              confirmation: String(input.confirmation || ''),
            }
          ),
        };
      }

      return {
        code: 0,
        msg: `Unsupported desktop operation: ${channel}`,
      };
    } catch (error) {
      return {
        code: 0,
        msg: error instanceof Error
          ? error.message
          : String(error),
      };
    }
  }

  private registerHandlers() {
    const channels = [
      IPC.AuthStatus,
      IPC.Login,
      IPC.Logout,
      IPC.VerifyPassword,
      IPC.CreateUser,
      IPC.ChangePassword,
      IPC.getAllPlaystations,
      IPC.createPlaystation,
      IPC.getSession,
      IPC.Reserve,
      IPC.End,
      IPC.AddPlayers,
      IPC.ExtendTime,
      IPC.ModifySession,
      IPC.AddSessionAddon,
      IPC.RemoveSessionAddon,
      IPC.GetAddons,
      IPC.AddAddon,
      IPC.UpdateAddon,
      IPC.DeleteAddon,
      IPC.UpdateRates,
      IPC.Delete,
      IPC.GetLedger,
      IPC.GetBillingHistory,
      IPC.EditBilling,
      IPC.DeleteBilling,
      IPC.GetPaymentStats,
      IPC.Reset,
    ];

    for (const channel of channels) {
      ipcMain.removeHandler(channel);

      ipcMain.handle(channel, async (_event, ...args) => {
        return this.invoke(channel, ...args);
      });
    }
  }
}
