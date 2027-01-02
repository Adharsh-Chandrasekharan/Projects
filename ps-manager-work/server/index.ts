
import 'dotenv/config';

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { timingSafeEqual } from 'node:crypto';
import { PostgresDatabase } from '../electron/postgres';


const app = express();
const db = new PostgresDatabase();

const PORT = Number(process.env.PORT || 8080);
const JWT_SECRET = process.env.JWT_SECRET || '';
const ADMIN_USERNAME = process.env.API_ADMIN_USERNAME || '';
const ADMIN_PASSWORD = process.env.API_ADMIN_PASSWORD || '';

if (!JWT_SECRET) {
  throw new Error('JWT_SECRET is missing.');
}

const allowedOrigins = (
  process.env.WEB_ORIGIN || 'http://localhost:5173,capacitor://localhost,https://localhost,http://localhost'
).split(',').map(value => value.trim()).filter(Boolean);

// Trust the hosting platform's proxy so req.ip reflects the real client.
app.set('trust proxy', 1);

app.use(helmet());

app.use(cors({
  origin(origin, callback) {
    // Requests without an Origin header come from non-browser clients such as
    // the Electron main process. Browser origins must be explicitly allowed.
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    callback(new Error('Origin not allowed.'));
  },
  allowedHeaders: ['Content-Type', 'Authorization'],
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
}));

app.use(express.json({ limit: '1mb' }));

const BCRYPT_ROUNDS = 10;

// Best-effort in-memory login throttling. Serverless instances do not share
// memory, so use platform-level rate limiting as well in production.
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;

type LoginAttempt = { failures: number; windowStartedAt: number };

const loginAttempts = new Map<string, LoginAttempt>();

function getLoginAttemptKey(scope: 'ip' | 'user', value: string): string {
  return `${scope}:${value.toLowerCase()}`;
}

function isLoginThrottled(keys: string[]): number {
  const now = Date.now();
  let retryAfterSeconds = 0;

  for (const key of keys) {
    const attempt = loginAttempts.get(key);

    if (!attempt) continue;

    if (now - attempt.windowStartedAt >= LOGIN_WINDOW_MS) {
      loginAttempts.delete(key);
      continue;
    }

    if (attempt.failures >= LOGIN_MAX_FAILURES) {
      retryAfterSeconds = Math.max(
        retryAfterSeconds,
        Math.ceil((attempt.windowStartedAt + LOGIN_WINDOW_MS - now) / 1000)
      );
    }
  }

  return retryAfterSeconds;
}

function recordLoginFailure(keys: string[]): void {
  const now = Date.now();

  for (const key of keys) {
    const attempt = loginAttempts.get(key);

    if (!attempt || now - attempt.windowStartedAt >= LOGIN_WINDOW_MS) {
      loginAttempts.set(key, { failures: 1, windowStartedAt: now });
    } else {
      attempt.failures += 1;
    }
  }

  // Keep the map from growing without bound.
  if (loginAttempts.size > 10_000) {
    for (const [key, attempt] of loginAttempts) {
      if (now - attempt.windowStartedAt >= LOGIN_WINDOW_MS) {
        loginAttempts.delete(key);
      }
    }
  }
}

function clearLoginFailures(keys: string[]): void {
  for (const key of keys) {
    loginAttempts.delete(key);
  }
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);

  return left.length === right.length &&
  timingSafeEqual(
    new Uint8Array(left),
    new Uint8Array(right)
  );
}

type UserRole = 'owner' | 'partner';

type AuthClaims = {
  sub: string;
  role: UserRole;
  userId: string;
};

function getAuth(req: Request): AuthClaims | undefined {
  return (req as Request & { auth?: AuthClaims }).auth;
}

function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const header = req.headers.authorization;

  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Authentication required.' });
  }

  try {
    const decoded = jwt.verify(header.slice(7), JWT_SECRET);

    if (
      typeof decoded === 'string' ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.userId !== 'string' ||
      (decoded.role !== 'owner' && decoded.role !== 'partner')
    ) {
      return res.status(401).json({ message: 'Invalid authentication token.' });
    }

    (req as Request & { auth?: AuthClaims }).auth = {
      sub: decoded.sub,
      role: decoded.role,
      userId: decoded.userId,
    };

    next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token.' });
  }
}

function requireOwner(
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (getAuth(req)?.role !== 'owner') {
    return res.status(403).json({
      message: 'Owner permission required.',
    });
  }

  next();
}

function asyncRoute(
  handler: (req: Request, res: Response) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch(next);
  };
}

// Public health check
app.get(['/health', '/api/health'], (_req, res) => {
  res.json({
    status: 'ok',
    service: 'GRINDxGAMING API',
    database: 'Supabase PostgreSQL'
  });
});
// Login: database accounts take precedence over legacy environment credentials.
app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const username =
    typeof req.body?.username === 'string'
      ? req.body.username.trim()
      : '';

  const password =
    typeof req.body?.password === 'string'
      ? req.body.password
      : '';

  const throttleKeys = [
    getLoginAttemptKey('ip', req.ip || 'unknown'),
    getLoginAttemptKey('user', username),
  ];

  const rejectInvalidCredentials = () => {
    recordLoginFailure(throttleKeys);
    return res.status(401).json({ message: 'Invalid credentials.' });
  };

  const retryAfterSeconds = isLoginThrottled(throttleKeys);

  if (retryAfterSeconds > 0) {
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
      message: 'Too many failed login attempts. Try again later.',
    });
  }

  if (!username || !password) {
    return rejectInvalidCredentials();
  }

  let user = await db.getAppUserByUsername(username);

  if (user) {
    if (
      !user.is_active ||
      !(await bcrypt.compare(password, user.password_hash))
    ) {
      return rejectInvalidCredentials();
    }
  } else {
    // One-time migration of the existing environment-based owner account.
    const isLegacyOwner =
      !!ADMIN_USERNAME &&
      !!ADMIN_PASSWORD &&
      safeEqual(username, ADMIN_USERNAME) &&
      safeEqual(password, ADMIN_PASSWORD);

    if (!isLegacyOwner) {
      return rejectInvalidCredentials();
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    try {
      user = await db.createAppUser({
        username,
        password_hash: passwordHash,
        role: 'owner',
      });
    } catch {
      // Another login may have created the account at the same time.
      user = await db.getAppUserByUsername(username);

      if (
        !user ||
        !user.is_active ||
        !(await bcrypt.compare(password, user.password_hash))
      ) {
        return rejectInvalidCredentials();
      }
    }
  }

  if (user.role !== 'owner' && user.role !== 'partner') {
    return res.status(403).json({ message: 'Invalid account role.' });
  }

  clearLoginFailures(throttleKeys);

  const token = jwt.sign(
    {
      sub: user.username,
      role: user.role,
      userId: user.id,
    },
    JWT_SECRET,
    { expiresIn: '8h' }
  );

  res.json({
    token,
    expiresIn: 28800,
    user: {
      username: user.username,
      role: user.role,
    },
  });
}));



// All following routes require authentication
app.use('/api', authenticate);

// Verify the password of the currently authenticated account.
// This does not create a new token or change the current session.
app.post('/api/auth/verify-password', asyncRoute(async (req, res) => {
  const auth = getAuth(req);

  if (!auth?.userId) {
    return res.status(401).json({
      message: 'Authentication required.',
    });
  }

  const password =
    typeof req.body?.password === 'string'
      ? req.body.password
      : '';

  if (!password) {
    return res.status(400).json({
      valid: false,
      message: 'Password is required.',
    });
  }

  const user = await db.getAppUserById(auth.userId);

  if (
    !user ||
    !user.is_active ||
    !(await bcrypt.compare(password, user.password_hash))
  ) {
    return res.status(200).json({ valid: false });
  }

  return res.json({ valid: true });
}));

// Change the password of the currently authenticated account.
app.post('/api/auth/change-password', asyncRoute(async (req, res) => {
  const auth = getAuth(req);

  if (!auth?.userId) {
    return res.status(401).json({
      message: 'Authentication required.',
    });
  }

  const currentPassword =
    typeof req.body?.currentPassword === 'string'
      ? req.body.currentPassword
      : '';

  const newPassword =
    typeof req.body?.newPassword === 'string'
      ? req.body.newPassword
      : '';

  if (!currentPassword || !newPassword) {
    return res.status(400).json({
      message: 'Current and new passwords are required.',
    });
  }

  if (newPassword.length < 12) {
    return res.status(400).json({
      message: 'New password must contain at least 12 characters.',
    });
  }

  if (currentPassword === newPassword) {
    return res.status(400).json({
      message: 'New password must be different from the current password.',
    });
  }

  const user = await db.getAppUserById(auth.userId);

  if (
    !user ||
    !user.is_active ||
    !(await bcrypt.compare(currentPassword, user.password_hash))
  ) {
    return res.status(401).json({
      message: 'Current password is incorrect.',
    });
  }

  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await db.updateAppUserPassword(auth.userId, passwordHash);

  res.json({ success: true });
}));

// Return the currently authenticated account and role.
app.get('/api/auth/me', (req, res) => {
  const auth = getAuth(req);

  res.json({
    user: {
      username: auth?.sub,
      role: auth?.role,
    },
  });
});

// Create a partner account. Only an owner can do this.
app.post('/api/admin/users', requireOwner, asyncRoute(async (req, res) => {
  const username =
    typeof req.body?.username === 'string'
      ? req.body.username.trim()
      : '';

  const password =
    typeof req.body?.password === 'string'
      ? req.body.password
      : '';

  if (!/^[A-Za-z0-9._-]{3,50}$/.test(username)) {
    return res.status(400).json({
      message: 'Username must be 3–50 characters and contain only letters, numbers, dots, underscores or hyphens.',
    });
  }

  if (password.length < 12) {
    return res.status(400).json({
      message: 'Password must contain at least 12 characters.',
    });
  }

  const existing = await db.getAppUserByUsername(username);

  if (existing) {
    return res.status(409).json({
      message: 'That username already exists.',
    });
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const user = await db.createAppUser({
    username,
    password_hash: passwordHash,
    role: 'partner',
  });

  res.status(201).json({
    success: true,
    user: {
      username: user.username,
      role: user.role,
    },
  });
}));

// Get all consoles
app.get('/api/consoles', asyncRoute(async (_req, res) => {
  res.json(await db.getAllPlaystations());
}));

// Add console
app.post('/api/consoles', asyncRoute(async (req, res) => {
  const id = await db.addPlaystation(req.body);
  res.status(201).json({ id });
}));

// Get active session
app.get('/api/consoles/:id/session', asyncRoute(async (req, res) => {
  const session = await db.getSession(Number(req.params.id));
  res.json(session);
}));

// Update console rates
app.put('/api/consoles/:id/rates', asyncRoute(async (req, res) => {
  await db.updateConsoleRates(
    Number(req.params.id),
    req.body.rates
  );
  res.json({ success: true });
}));

// Delete console
app.delete('/api/consoles/:id', asyncRoute(async (req, res) => {
  await db.deletePlaystation(Number(req.params.id));
  res.json({ success: true });
}));

// Add-ons setup
app.get('/api/addons', asyncRoute(async (_req, res) => {
  res.json(await db.getAddons());
}));

app.post('/api/addons', asyncRoute(async (req, res) => {
  const id = await db.addAddon(req.body || {});
  res.status(201).json({ id });
}));

app.put('/api/addons/:id', asyncRoute(async (req, res) => {
  await db.updateAddon(Number(req.params.id), req.body || {});
  res.json({ success: true });
}));

app.delete('/api/addons/:id', asyncRoute(async (req, res) => {
  await db.deleteAddon(Number(req.params.id));
  res.json({ success: true });
}));

// Ledger: current billing versions only. Date boundaries are session EndTime.
app.get('/api/ledger', asyncRoute(async (req, res) => {
  const from = String(req.query.from || '');
  const to = String(req.query.to || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
    return res.status(400).json({ message: 'Provide a valid date range.' });
  }
  res.json(await db.getLedger(from, to));
}));

app.get('/api/payment-stats', asyncRoute(async (req, res) => {
  const from = String(req.query.from || '');
  const to = String(req.query.to || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
    return res.status(400).json({ message: 'Provide a valid date range.' });
  }
  res.json(await db.getPaymentStats(from, to));
}));

app.get('/api/ledger/:sessionId/history', asyncRoute(async (req, res) => {
  res.json(await db.getBillingHistory(Number(req.params.sessionId)));
}));

app.put('/api/ledger/:billingId', asyncRoute(async (req, res) => {
  res.json(await db.editBilling(Number(req.params.billingId), req.body || {}));
}));

app.delete('/api/ledger/:billingId', asyncRoute(async (req, res) => {
  await db.deleteBilling(Number(req.params.billingId), String(req.body?.reason || ''));
  res.json({ success: true });
}));

// Reset all data. This is deliberately protected by JWT authentication
// and requires an explicit confirmation phrase from the administrator.
app.post('/api/admin/reset', requireOwner, asyncRoute(async (req, res) => {
  if (req.body?.confirmation !== 'RESET ALL DATA') {
    return res.status(400).json({ message: 'Explicit reset confirmation is required.' });
  }

  await db.resetAll();
  res.json({ success: true });
}));

// Reserve console
app.post('/api/sessions/reserve', asyncRoute(async (req, res) => {
  const { PlayStationID, PlayersNumber, DurationMinutes, DiscountPercent } =
    req.body;

  const result = await db.reserve(
    Number(PlayStationID),
    Number(PlayersNumber),
    Number(DurationMinutes),
    Number(DiscountPercent ?? 0)
  );

  res.status(201).json(result);
}));

// Add/remove add-ons on the active session for a console
app.post('/api/sessions/addons', asyncRoute(async (req, res) => {
  const result = await db.addSessionAddon(
    Number(req.body?.PlayStationID),
    Number(req.body?.AddonID)
  );
  res.status(201).json(result);
}));

app.post('/api/sessions/addons/remove', asyncRoute(async (req, res) => {
  await db.removeSessionAddon(
    Number(req.body?.PlayStationID),
    Number(req.body?.SessionAddonID)
  );
  res.json({ success: true });
}));

// Pause/resume the active session for a console
app.post('/api/sessions/pause', asyncRoute(async (req, res) => {
  const result = await db.pauseSession(
    Number(req.body?.PlayStationID),
    typeof req.body?.Reason === 'string' ? req.body.Reason : ''
  );
  res.json(result);
}));

app.post('/api/sessions/resume', asyncRoute(async (req, res) => {
  const result = await db.resumeSession(Number(req.body?.PlayStationID));
  res.json(result);
}));

// End session and create billing record
app.post('/api/sessions/end', asyncRoute(async (req, res) => {
  const result = await db.endSession(
    Number(req.body?.PlayStationID),
    {
      PaymentMethod: req.body?.PaymentMethod,
      CashAmount: Number(req.body?.CashAmount),
      UpiAmount: Number(req.body?.UpiAmount),
    } as any
  );
  res.json(result);
}));

// Add players
app.post('/api/sessions/add-players', asyncRoute(async (req, res) => {
  await db.addPlayers(
    Number(req.body.PlayStationID),
    Number(req.body.additionalPlayers)
  );
  res.json({ success: true });
}));

// Extend session
app.post('/api/sessions/extend', asyncRoute(async (req, res) => {
  await db.extendTime(
    Number(req.body.PlayStationID),
    Number(req.body.additionalMinutes)
  );
  res.json({ success: true });
}));

// Change the player count and/or booked duration of an active session.
app.post('/api/sessions/modify', asyncRoute(async (req, res) => {
  const result = await db.modifySession(
    Number(req.body.PlayStationID),
    Number(req.body.PlayersNumber),
    Number(req.body.DurationMinutes)
  );
  res.json(result);
}));

app.get('/api/health/database', asyncRoute(async (_req, res) => {
    await db.getAllPlaystations();
    res.json({ status: 'connected' });
  }));

app.use((
  error: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
) => {
  console.error('[API ERROR]', error);
console.error('[API ERROR MESSAGE]', error?.message);
console.error('[API ERROR STACK]', error?.stack);
  res.status(400).json({ message: error.message || 'Request failed.' });
});

// Export the Express app for Vercel serverless functions.
// Start a standalone listener only when this file is executed directly.
export default app;

if (typeof require !== 'undefined' && require.main === module) {
  const server = app.listen(PORT, () => {
    console.log(`[API] GRINDxGAMING API running on port ${PORT}`);
  });

  async function shutdown() {
    server.close();
    await db.close().catch(console.error);
    process.exit(0);
  }

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
