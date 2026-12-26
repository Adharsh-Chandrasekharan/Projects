"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const node_crypto_1 = require("node:crypto");
const postgres_1 = require("../electron/postgres");
const app = (0, express_1.default)();
const db = new postgres_1.PostgresDatabase();
const PORT = Number(process.env.PORT || 8080);
const JWT_SECRET = process.env.JWT_SECRET || '';
const ADMIN_USERNAME = process.env.API_ADMIN_USERNAME || '';
const ADMIN_PASSWORD = process.env.API_ADMIN_PASSWORD || '';
if (!JWT_SECRET) {
    throw new Error('JWT_SECRET is missing.');
}
const allowedOrigins = (process.env.WEB_ORIGIN || 'http://localhost:5173,capacitor://localhost,https://localhost,http://localhost').split(',').map(value => value.trim()).filter(Boolean);
app.use((0, helmet_1.default)());
app.use((0, cors_1.default)({
    origin(origin, callback) {
        if (!origin || origin === 'null' || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }
        callback(new Error('Origin not allowed.'));
    },
    allowedHeaders: ['Content-Type', 'Authorization'],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
}));
app.use(express_1.default.json({ limit: '1mb' }));
function safeEqual(a, b) {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    return left.length === right.length &&
        (0, node_crypto_1.timingSafeEqual)(new Uint8Array(left), new Uint8Array(right));
}
function getAuth(req) {
    return req.auth;
}
function authenticate(req, res, next) {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Authentication required.' });
    }
    try {
        const decoded = jsonwebtoken_1.default.verify(header.slice(7), JWT_SECRET);
        if (typeof decoded === 'string' ||
            typeof decoded.sub !== 'string' ||
            typeof decoded.userId !== 'string' ||
            (decoded.role !== 'owner' && decoded.role !== 'partner')) {
            return res.status(401).json({ message: 'Invalid authentication token.' });
        }
        req.auth = {
            sub: decoded.sub,
            role: decoded.role,
            userId: decoded.userId,
        };
        next();
    }
    catch {
        return res.status(401).json({ message: 'Invalid or expired token.' });
    }
}
function requireOwner(req, res, next) {
    if (getAuth(req)?.role !== 'owner') {
        return res.status(403).json({
            message: 'Owner permission required.',
        });
    }
    next();
}
function asyncRoute(handler) {
    return (req, res, next) => {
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
    const username = typeof req.body?.username === 'string'
        ? req.body.username.trim()
        : '';
    const password = typeof req.body?.password === 'string'
        ? req.body.password
        : '';
    if (!username || !password) {
        return res.status(401).json({ message: 'Invalid credentials.' });
    }
    let user = await db.getAppUserByUsername(username);
    if (user) {
        if (!user.is_active ||
            !(await bcryptjs_1.default.compare(password, user.password_hash))) {
            return res.status(401).json({ message: 'Invalid credentials.' });
        }
    }
    else {
        // One-time migration of the existing environment-based owner account.
        const isLegacyOwner = !!ADMIN_USERNAME &&
            !!ADMIN_PASSWORD &&
            safeEqual(username, ADMIN_USERNAME) &&
            safeEqual(password, ADMIN_PASSWORD);
        if (!isLegacyOwner) {
            return res.status(401).json({ message: 'Invalid credentials.' });
        }
        const passwordHash = await bcryptjs_1.default.hash(password, 12);
        try {
            user = await db.createAppUser({
                username,
                password_hash: passwordHash,
                role: 'owner',
            });
        }
        catch {
            // Another login may have created the account at the same time.
            user = await db.getAppUserByUsername(username);
            if (!user ||
                !user.is_active ||
                !(await bcryptjs_1.default.compare(password, user.password_hash))) {
                return res.status(401).json({ message: 'Invalid credentials.' });
            }
        }
    }
    if (user.role !== 'owner' && user.role !== 'partner') {
        return res.status(403).json({ message: 'Invalid account role.' });
    }
    const token = jsonwebtoken_1.default.sign({
        sub: user.username,
        role: user.role,
        userId: user.id,
    }, JWT_SECRET, { expiresIn: '8h' });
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
    const password = typeof req.body?.password === 'string'
        ? req.body.password
        : '';
    if (!password) {
        return res.status(400).json({
            valid: false,
            message: 'Password is required.',
        });
    }
    const user = await db.getAppUserById(auth.userId);
    if (!user ||
        !user.is_active ||
        !(await bcryptjs_1.default.compare(password, user.password_hash))) {
        return res.status(200).json({ valid: false });
    }
    return res.json({ valid: true });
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
    const username = typeof req.body?.username === 'string'
        ? req.body.username.trim()
        : '';
    const password = typeof req.body?.password === 'string'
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
    const passwordHash = await bcryptjs_1.default.hash(password, 12);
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
    await db.updateConsoleRates(Number(req.params.id), req.body.rates);
    res.json({ success: true });
}));
// Delete console
app.delete('/api/consoles/:id', asyncRoute(async (req, res) => {
    await db.deletePlaystation(Number(req.params.id));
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
    const { PlayStationID, PlayersNumber, DurationMinutes, DiscountPercent } = req.body;
    const result = await db.reserve(Number(PlayStationID), Number(PlayersNumber), Number(DurationMinutes), Number(DiscountPercent ?? 0));
    res.status(201).json(result);
}));
// End session and create billing record
app.post('/api/sessions/end', asyncRoute(async (req, res) => {
    const result = await db.endSession(Number(req.body.PlayStationID));
    res.json(result);
}));
// Add players
app.post('/api/sessions/add-players', asyncRoute(async (req, res) => {
    await db.addPlayers(Number(req.body.PlayStationID), Number(req.body.additionalPlayers));
    res.json({ success: true });
}));
// Extend session
app.post('/api/sessions/extend', asyncRoute(async (req, res) => {
    await db.extendTime(Number(req.body.PlayStationID), Number(req.body.additionalMinutes));
    res.json({ success: true });
}));
app.get('/api/health/database', asyncRoute(async (_req, res) => {
    await db.getAllPlaystations();
    res.json({ status: 'connected' });
}));
app.use((error, _req, res, _next) => {
    console.error('[API ERROR]', error);
    console.error('[API ERROR MESSAGE]', error?.message);
    console.error('[API ERROR STACK]', error?.stack);
    res.status(400).json({ message: error.message || 'Request failed.' });
});
// Export the Express app for Vercel serverless functions.
// Start a standalone listener only when this file is executed directly.
exports.default = app;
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
