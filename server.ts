import crypto from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  adjustClientHearts,
  claimInitialPin,
  findClientPublicByQuery,
  getAdminAuthMeta,
  getAdminDashboardStats,
  getClientAdminById,
  getClientPublicById,
  getPublicConfig,
  listAuditEntries,
  listBirthdaysCurrentMonth,
  listClientsAdmin,
  redeemBirthdayGift,
  redeemFiveHeartsReward,
  registerClient,
  updateClientByAdmin,
  updateSpaConfig,
  verifyAdminPin,
} from './server/db.ts';

dotenv.config();

const PORT = 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

interface AdminSessionPayload {
  role: 'admin';
  email: string;
  exp: number;
}

function signAdminToken(email: string): string {
  const payload: AdminSessionPayload = {
    role: 'admin',
    email,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAdminToken(token: string): AdminSessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AdminSessionPayload;
    if (parsed.role !== 'admin' || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// Simple in-memory login rate limiter
const loginAttempts = new Map<string, { count: number; lockUntil: number }>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

// Server-Sent Events (SSE) clients for real-time updates
interface SseSubscriber {
  id: string;
  clientId: string | null;
  res: Response;
}

const sseSubscribers = new Set<SseSubscriber>();

function broadcastEvent(eventName: string, data: Record<string, unknown>, targetClientId?: string): void {
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const sub of sseSubscribers) {
    if (!targetClientId || !sub.clientId || sub.clientId === targetClientId) {
      sub.res.write(payload);
    }
  }
}

interface AuthenticatedRequest extends Request {
  adminSession?: AdminSessionPayload;
}

const CLIENT_COOKIE_NAME = 'marobel_cid';
const CLIENT_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 30;

function signClientCookie(clientId: string): string {
  const encoded = Buffer.from(clientId, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(`cid:${encoded}`).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyClientCookie(rawValue: string): string | null {
  const parts = rawValue.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(`cid:${encoded}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const clientId = Buffer.from(encoded, 'base64url').toString('utf8');
    return /^[A-Za-z0-9_-]{4,40}$/.test(clientId) ? clientId : null;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = decodeURIComponent(part.slice(eqIndex + 1).trim());
    result[key] = val;
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  return req.secure;
}

function setClientCookie(res: Response, req: Request, clientId: string): void {
  const value = encodeURIComponent(signClientCookie(clientId));
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${CLIENT_COOKIE_NAME}=${value}; Path=/; Max-Age=${CLIENT_COOKIE_MAX_AGE_SEC}; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${CLIENT_COOKIE_NAME}=${value}; Path=/; Max-Age=${CLIENT_COOKIE_MAX_AGE_SEC}; HttpOnly; SameSite=Lax`
    );
  }
}

function clearClientCookie(res: Response, req: Request): void {
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${CLIENT_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${CLIENT_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
    );
  }
}

function isSameOriginPost(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = (typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : req.headers.host) || '';
  try {
    return new URL(origin).host === host.split(',')[0].trim();
  } catch {
    return false;
  }
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Acceso restringido. Inicia sesión como administradora.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const session = verifyAdminToken(token);
  if (!session) {
    res.status(401).json({ error: 'Tu sesión expiró. Ingresa nuevamente tu PIN.' });
    return;
  }
  req.adminSession = session;
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  // Real-time SSE stream
  app.get('/api/events', (req: Request, res: Response) => {
    const rawClientId = typeof req.query.clientId === 'string' ? req.query.clientId.trim() : '';
    const clientId = rawClientId && /^[A-Za-z0-9_-]{4,40}$/.test(rawClientId) ? rawClientId : null;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sub: SseSubscriber = {
      id: crypto.randomUUID(),
      clientId,
      res,
    };
    sseSubscribers.add(sub);
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    const keepalive = setInterval(() => {
      res.write(': ping\n\n');
    }, 25000);

    req.on('close', () => {
      clearInterval(keepalive);
      sseSubscribers.delete(sub);
    });
  });

  // Public Configuration
  app.get('/api/config/public', (_req: Request, res: Response) => {
    res.json(getPublicConfig());
  });

  // Public Client Session Restore (reads signed HttpOnly cookie)
  app.get('/api/clients/session', (req: Request, res: Response) => {
    const cookies = parseCookies(req.headers.cookie);
    const rawCookie = cookies[CLIENT_COOKIE_NAME];
    if (!rawCookie) {
      res.json({ client: null });
      return;
    }
    const clientId = verifyClientCookie(rawCookie);
    if (!clientId) {
      clearClientCookie(res, req);
      res.json({ client: null });
      return;
    }
    const client = getClientPublicById(clientId);
    if (!client) {
      clearClientCookie(res, req);
      res.json({ client: null });
      return;
    }
    res.json({ client });
  });

  // Public Client Forget (clears saved card cookie)
  app.post('/api/clients/forget', (req: Request, res: Response) => {
    if (!isSameOriginPost(req)) {
      res.status(403).json({ error: 'Origen no autorizado.' });
      return;
    }
    clearClientCookie(res, req);
    res.json({ ok: true });
  });

  // Public Client Lookup (phone or cedula) - does not expose phone number
  app.get('/api/clients/lookup', (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q || q.length > 40) {
      res.status(400).json({ error: 'Ingresa un número de celular o cédula válido.' });
      return;
    }
    const client = findClientPublicByQuery(q);
    if (!client) {
      res.status(404).json({ error: 'No encontramos una tarjeta con ese celular o cédula.' });
      return;
    }
    setClientCookie(res, req, client.id);
    res.json({ client });
  });

  // Public Client Fetch by ID (used for live card refresh & QR link)
  app.get('/api/clients/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) {
      res.status(400).json({ error: 'Identificador de tarjeta inválido.' });
      return;
    }
    const client = getClientPublicById(id);
    if (!client) {
      res.status(404).json({ error: 'Tarjeta no encontrada.' });
      return;
    }
    res.json({ client });
  });

  // Public Client Self-Registration (always starts at 0/5 hearts)
  app.post('/api/clients/register', (req: Request, res: Response) => {
    const body = req.body ?? {};
    const nombre = typeof body.nombre === 'string' ? body.nombre : '';
    const cedula = typeof body.cedula === 'string' ? body.cedula : '';
    const celular = typeof body.celular === 'string' ? body.celular : '';
    const birthDay = Number(body.birthDay);
    const birthMonth = Number(body.birthMonth);
    const birthYear =
      body.birthYear === null || body.birthYear === undefined || body.birthYear === ''
        ? null
        : Number(body.birthYear);

    const result = registerClient({ nombre, cedula, celular, birthDay, birthMonth, birthYear });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    setClientCookie(res, req, result.client.id);
    broadcastEvent('clients_changed', { clientId: result.client.id });
    res.status(201).json({ client: result.client });
  });

  // Admin Auth Status
  app.get('/api/admin/auth-status', (_req: Request, res: Response) => {
    res.json(getAdminAuthMeta());
  });

  // First-Run Admin PIN Setup (only succeeds once when no PIN/env PIN exists)
  app.post('/api/admin/setup-pin', (req: Request, res: Response) => {
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!/^\d{4,6}$/.test(pin)) {
      res.status(400).json({ error: 'El PIN debe tener entre 4 y 6 dígitos numéricos.' });
      return;
    }
    const claimed = claimInitialPin(pin);
    if (!claimed.ok) {
      res.status(claimed.status).json({ error: claimed.error });
      return;
    }
    const meta = getAdminAuthMeta();
    const token = signAdminToken(meta.adminEmail);
    res.status(201).json({ token, adminEmail: meta.adminEmail });
  });

  // Admin Login
  app.post('/api/admin/login', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const record = loginAttempts.get(ip);
    if (record && record.lockUntil > Date.now()) {
      const waitSecs = Math.ceil((record.lockUntil - Date.now()) / 1000);
      res.status(429).json({ error: `Demasiados intentos. Espera ${waitSecs}s para reintentar.` });
      return;
    }

    const meta = getAdminAuthMeta();
    if (!meta.pinConfigured) {
      res.status(400).json({ error: 'Aún no se ha configurado el PIN inicial.' });
      return;
    }

    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!/^\d{4,6}$/.test(pin)) {
      res.status(400).json({ error: 'Ingresa un PIN numérico de 4 a 6 dígitos.' });
      return;
    }

    const valid = verifyAdminPin(pin);
    if (!valid) {
      const nextCount = (record?.count ?? 0) + 1;
      loginAttempts.set(ip, {
        count: nextCount,
        lockUntil: nextCount >= 5 ? Date.now() + 60_000 : 0,
      });
      res.status(401).json({ error: 'PIN incorrecto.' });
      return;
    }

    loginAttempts.delete(ip);
    const token = signAdminToken(meta.adminEmail);
    res.json({ token, adminEmail: meta.adminEmail });
  });

  // Protected Admin Routes
  app.get('/api/admin/verify', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    res.json({ ok: true, email: req.adminSession?.email });
  });

  app.get('/api/admin/clients', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    res.json({ clients: listClientsAdmin(q), stats: getAdminDashboardStats() });
  });

  app.get('/api/admin/clients/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    const client = getClientAdminById(id);
    if (!client) {
      res.status(404).json({ error: 'Clienta no encontrada.' });
      return;
    }
    res.json({ client });
  });

  app.post('/api/admin/clients', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const body = req.body ?? {};
    const nombre = typeof body.nombre === 'string' ? body.nombre : '';
    const cedula = typeof body.cedula === 'string' ? body.cedula : '';
    const celular = typeof body.celular === 'string' ? body.celular : '';
    const birthDay = Number(body.birthDay);
    const birthMonth = Number(body.birthMonth);
    const birthYear =
      body.birthYear === null || body.birthYear === undefined || body.birthYear === ''
        ? null
        : Number(body.birthYear);

    const result = registerClient({ nombre, cedula, celular, birthDay, birthMonth, birthYear });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    const adminClient = getClientAdminById(result.client.id);
    broadcastEvent('clients_changed', { clientId: result.client.id });
    res.status(201).json({ client: adminClient });
  });

  app.put('/api/admin/clients/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    const body = req.body ?? {};
    const nombre = typeof body.nombre === 'string' ? body.nombre : '';
    const cedula = typeof body.cedula === 'string' ? body.cedula : '';
    const celular = typeof body.celular === 'string' ? body.celular : '';
    const birthDay = Number(body.birthDay);
    const birthMonth = Number(body.birthMonth);
    const birthYear =
      body.birthYear === null || body.birthYear === undefined || body.birthYear === ''
        ? null
        : Number(body.birthYear);

    const result = updateClientByAdmin(id, { nombre, cedula, celular, birthDay, birthMonth, birthYear });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    broadcastEvent('client_updated', { clientId: id }, id);
    broadcastEvent('clients_changed', { clientId: id });
    res.json({ client: result.client });
  });

  app.post('/api/admin/clients/:id/hearts', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    const rawDelta = req.body?.delta;
    if (rawDelta !== 1 && rawDelta !== -1) {
      res.status(400).json({ error: 'Operación inválida.' });
      return;
    }
    const servicio = typeof req.body?.servicio === 'string' ? req.body.servicio : null;
    const nota = typeof req.body?.nota === 'string' ? req.body.nota : null;
    const actor = req.adminSession?.email || 'Admin';

    const result = adjustClientHearts(id, rawDelta, servicio, nota, actor);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    broadcastEvent('client_updated', { clientId: id, delta: rawDelta }, id);
    broadcastEvent('clients_changed', { clientId: id });
    res.json({ client: result.client });
  });

  app.post('/api/admin/clients/:id/redeem-reward', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    const actor = req.adminSession?.email || 'Admin';
    const result = redeemFiveHeartsReward(id, actor);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    broadcastEvent('client_updated', { clientId: id, redeemed: 'reward' }, id);
    broadcastEvent('clients_changed', { clientId: id });
    res.json({ client: result.client });
  });

  app.post('/api/admin/clients/:id/redeem-birthday', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    const actor = req.adminSession?.email || 'Admin';
    const result = redeemBirthdayGift(id, actor);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    broadcastEvent('client_updated', { clientId: id, redeemed: 'birthday' }, id);
    broadcastEvent('clients_changed', { clientId: id });
    res.json({ client: result.client });
  });

  app.get('/api/admin/birthdays', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
    res.json({ birthdays: listBirthdaysCurrentMonth() });
  });

  app.get('/api/admin/audit', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const rawFilter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
    const filter = rawFilter === 'movimientos' || rawFilter === 'canjes' ? rawFilter : 'all';
    res.json({ entries: listAuditEntries(filter) });
  });

  app.put('/api/admin/config', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const body = req.body ?? {};
    const reward5Hearts = typeof body.reward5Hearts === 'string' ? body.reward5Hearts : '';
    const rewardBirthday = typeof body.rewardBirthday === 'string' ? body.rewardBirthday : '';
    const whatsappNumber = typeof body.whatsappNumber === 'string' ? body.whatsappNumber : '';
    const services = Array.isArray(body.services)
      ? body.services.filter((s: unknown): s is string => typeof s === 'string')
      : [];
    const newPin = typeof body.newPin === 'string' ? body.newPin : undefined;

    const result = updateSpaConfig({ reward5Hearts, rewardBirthday, whatsappNumber, services, newPin });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    broadcastEvent('config_updated', { config: result.config });
    res.json({ config: result.config });
  });

  const httpServer = createHttpServer(app);

  // Vite dev middleware vs static production dist
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });

    // Prevent @vite/client from attempting HMR WebSocket connections in proxied preview environments
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript').send(`
export class ErrorOverlay {}
export function createHotContext() {
  return {
    accept() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    if (style.parentNode) style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Marobel Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
