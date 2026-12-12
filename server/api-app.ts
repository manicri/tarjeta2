import crypto from 'node:crypto';
import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import { getStore, StoreConfigurationError } from './db.ts';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const FALLBACK_RANDOM_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret) return envSecret;
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (serviceKey) {
    return crypto.createHmac('sha256', 'marobel-session-key').update(serviceKey).digest('hex');
  }
  return FALLBACK_RANDOM_SECRET;
}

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
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAdminToken(token: string): AdminSessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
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

const loginAttempts = new Map<string, { count: number; lockUntil: number }>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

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
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(`cid:${encoded}`).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyClientCookie(rawValue: string): string | null {
  const parts = rawValue.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(`cid:${encoded}`).digest('base64url');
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
  const host =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host']
      : req.headers.host) || '';
  try {
    return new URL(origin).host === host.split(',')[0].trim();
  } catch {
    return false;
  }
}

const ADMIN_COOKIE_NAME = 'marobel_adm';
const ADMIN_COOKIE_MAX_AGE_SEC = 60 * 60 * 12;

function setAdminCookie(res: Response, req: Request, token: string): void {
  const value = encodeURIComponent(token);
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${ADMIN_COOKIE_NAME}=${value}; Path=/; Max-Age=${ADMIN_COOKIE_MAX_AGE_SEC}; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${ADMIN_COOKIE_NAME}=${value}; Path=/; Max-Age=${ADMIN_COOKIE_MAX_AGE_SEC}; HttpOnly; SameSite=Lax`
    );
  }
}

function clearAdminCookie(res: Response, req: Request): void {
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${ADMIN_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${ADMIN_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
    );
  }
}

function extractAdminTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[ADMIN_COOKIE_NAME];
  return cookieToken ? cookieToken.trim() : null;
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractAdminTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: 'Acceso restringido. Inicia sesión como administradora.' });
    return;
  }
  const session = verifyAdminToken(token);
  if (!session) {
    res.status(401).json({ error: 'Tu sesión expiró. Ingresa nuevamente tu PIN.' });
    return;
  }
  req.adminSession = session;
  next();
}

export interface ApiRouterOptions {
  enableSse: boolean;
  requireSupabase?: boolean;
}

export function createApiRouter(options: ApiRouterOptions): Router {
  const router = express.Router();
  const requireSupabase = Boolean(options.requireSupabase);

  const wrap =
    (fn: (req: AuthenticatedRequest, res: Response) => Promise<void>) =>
    (req: AuthenticatedRequest, res: Response) => {
      void fn(req, res).catch((err: unknown) => {
        if (err instanceof StoreConfigurationError) {
          res.status(503).json({ error: err.message });
          return;
        }
        console.error('API route error:', err);
        res.status(500).json({ error: 'Ocurrió un error interno en el servidor.' });
      });
    };

  // Real-time SSE stream (Express) or serverless hint (Netlify)
  router.get('/events', (req: Request, res: Response) => {
    if (!options.enableSse) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.status(200).send('event: serverless\ndata: {"mode":"serverless"}\n\n');
      return;
    }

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
  router.get(
    '/config/public',
    wrap(async (_req, res) => {
      const store = await getStore(requireSupabase);
      res.json(await store.getPublicConfig());
    })
  );

  // Public Client Session Restore
  router.get(
    '/clients/session',
    wrap(async (req, res) => {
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
      const store = await getStore(requireSupabase);
      const client = await store.getClientPublicById(clientId);
      if (!client) {
        clearClientCookie(res, req);
        res.json({ client: null });
        return;
      }
      res.json({ client });
    })
  );

  // Public Client Forget
  router.post('/clients/forget', (req: Request, res: Response) => {
    if (!isSameOriginPost(req)) {
      res.status(403).json({ error: 'Origen no autorizado.' });
      return;
    }
    clearClientCookie(res, req);
    res.json({ ok: true });
  });

  // Public Client Lookup (phone or cedula)
  router.get(
    '/clients/lookup',
    wrap(async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!q || q.length > 40) {
        res.status(400).json({ error: 'Ingresa un número de celular o cédula válido.' });
        return;
      }
      const store = await getStore(requireSupabase);
      const client = await store.findClientPublicByQuery(q);
      if (!client) {
        res.status(404).json({ error: 'No encontramos una tarjeta con ese celular o cédula.' });
        return;
      }
      setClientCookie(res, req, client.id);
      res.json({ client });
    })
  );

  // Public Client Fetch by ID
  router.get(
    '/clients/:id',
    wrap(async (req, res) => {
      const id = String(req.params.id || '').trim();
      if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) {
        res.status(400).json({ error: 'Identificador de tarjeta inválido.' });
        return;
      }
      const store = await getStore(requireSupabase);
      const client = await store.getClientPublicById(id);
      if (!client) {
        res.status(404).json({ error: 'Tarjeta no encontrada.' });
        return;
      }
      res.json({ client });
    })
  );

  // Public Client Self-Registration
  router.post(
    '/clients/register',
    wrap(async (req, res) => {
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

      const store = await getStore(requireSupabase);
      const result = await store.registerClient({ nombre, cedula, celular, birthDay, birthMonth, birthYear });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      setClientCookie(res, req, result.client.id);
      if (options.enableSse) broadcastEvent('clients_changed', { clientId: result.client.id });
      res.status(201).json({ client: result.client });
    })
  );

  // Admin Auth Status
  router.get(
    '/admin/auth-status',
    wrap(async (_req, res) => {
      const store = await getStore(requireSupabase);
      res.json(await store.getAdminAuthMeta());
    })
  );

  // First-Run Admin PIN Setup
  router.post(
    '/admin/setup-pin',
    wrap(async (req, res) => {
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
      if (!/^\d{4,6}$/.test(pin)) {
        res.status(400).json({ error: 'El PIN debe tener entre 4 y 6 dígitos numéricos.' });
        return;
      }
      const store = await getStore(requireSupabase);
      const claimed = await store.claimInitialPin(pin);
      if (!claimed.ok) {
        res.status(claimed.status).json({ error: claimed.error });
        return;
      }
      const meta = await store.getAdminAuthMeta();
      const token = signAdminToken(meta.adminEmail);
      setAdminCookie(res, req, token);
      res.status(201).json({ token, adminEmail: meta.adminEmail });
    })
  );

  // Admin Login
  router.post(
    '/admin/login',
    wrap(async (req, res) => {
      const ip = getClientIp(req);
      const record = loginAttempts.get(ip);
      if (record && record.lockUntil > Date.now()) {
        const waitSecs = Math.ceil((record.lockUntil - Date.now()) / 1000);
        res.status(429).json({ error: `Demasiados intentos. Espera ${waitSecs}s para reintentar.` });
        return;
      }

      const store = await getStore(requireSupabase);
      const meta = await store.getAdminAuthMeta();
      if (!meta.pinConfigured) {
        res.status(400).json({ error: 'Aún no se ha configurado el PIN inicial.' });
        return;
      }

      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
      if (!/^\d{4,6}$/.test(pin)) {
        res.status(400).json({ error: 'Ingresa un PIN numérico de 4 a 6 dígitos.' });
        return;
      }

      const valid = await store.verifyAdminPin(pin);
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
      setAdminCookie(res, req, token);
      res.json({ token, adminEmail: meta.adminEmail });
    })
  );

  // Admin Session Check & Logout
  router.get('/admin/session', (req: Request, res: Response) => {
    const token = extractAdminTokenFromRequest(req);
    if (!token) {
      res.json({ authenticated: false });
      return;
    }
    const session = verifyAdminToken(token);
    if (!session) {
      clearAdminCookie(res, req);
      res.json({ authenticated: false });
      return;
    }
    res.json({ authenticated: true, token, adminEmail: session.email });
  });

  router.post('/admin/logout', (req: Request, res: Response) => {
    clearAdminCookie(res, req);
    res.json({ ok: true });
  });

  // Protected Admin Routes
  router.get('/admin/verify', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    res.json({ ok: true, email: req.adminSession?.email });
  });

  router.get(
    '/admin/clients',
    requireAdmin,
    wrap(async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const store = await getStore(requireSupabase);
      const [clients, stats] = await Promise.all([
        store.listClientsAdmin(q),
        store.getAdminDashboardStats(),
      ]);
      res.json({ clients, stats });
    })
  );

  router.get(
    '/admin/clients/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const id = String(req.params.id || '').trim();
      const store = await getStore(requireSupabase);
      const client = await store.getClientAdminById(id);
      if (!client) {
        res.status(404).json({ error: 'Clienta no encontrada.' });
        return;
      }
      res.json({ client });
    })
  );

  router.post(
    '/admin/clients',
    requireAdmin,
    wrap(async (req, res) => {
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

      const store = await getStore(requireSupabase);
      const result = await store.registerClient({ nombre, cedula, celular, birthDay, birthMonth, birthYear });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      const adminClient = await store.getClientAdminById(result.client.id);
      if (options.enableSse) broadcastEvent('clients_changed', { clientId: result.client.id });
      res.status(201).json({ client: adminClient });
    })
  );

  router.put(
    '/admin/clients/:id',
    requireAdmin,
    wrap(async (req, res) => {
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

      const store = await getStore(requireSupabase);
      const result = await store.updateClientByAdmin(id, { nombre, cedula, celular, birthDay, birthMonth, birthYear });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      if (options.enableSse) {
        broadcastEvent('client_updated', { clientId: id }, id);
        broadcastEvent('clients_changed', { clientId: id });
      }
      res.json({ client: result.client });
    })
  );

  router.post(
    '/admin/clients/:id/hearts',
    requireAdmin,
    wrap(async (req, res) => {
      const id = String(req.params.id || '').trim();
      const rawDelta = req.body?.delta;
      if (rawDelta !== 1 && rawDelta !== -1) {
        res.status(400).json({ error: 'Operación inválida.' });
        return;
      }
      const servicio = typeof req.body?.servicio === 'string' ? req.body.servicio : null;
      const nota = typeof req.body?.nota === 'string' ? req.body.nota : null;
      const actor = req.adminSession?.email || 'Admin';

      const store = await getStore(requireSupabase);
      const result = await store.adjustClientHearts(id, rawDelta, servicio, nota, actor);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      if (options.enableSse) {
        broadcastEvent('client_updated', { clientId: id, delta: rawDelta }, id);
        broadcastEvent('clients_changed', { clientId: id });
      }
      res.json({ client: result.client });
    })
  );

  router.post(
    '/admin/clients/:id/redeem-reward',
    requireAdmin,
    wrap(async (req, res) => {
      const id = String(req.params.id || '').trim();
      const actor = req.adminSession?.email || 'Admin';
      const store = await getStore(requireSupabase);
      const result = await store.redeemFiveHeartsReward(id, actor);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      if (options.enableSse) {
        broadcastEvent('client_updated', { clientId: id, redeemed: 'reward' }, id);
        broadcastEvent('clients_changed', { clientId: id });
      }
      res.json({ client: result.client });
    })
  );

  router.post(
    '/admin/clients/:id/redeem-birthday',
    requireAdmin,
    wrap(async (req, res) => {
      const id = String(req.params.id || '').trim();
      const actor = req.adminSession?.email || 'Admin';
      const store = await getStore(requireSupabase);
      const result = await store.redeemBirthdayGift(id, actor);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      if (options.enableSse) {
        broadcastEvent('client_updated', { clientId: id, redeemed: 'birthday' }, id);
        broadcastEvent('clients_changed', { clientId: id });
      }
      res.json({ client: result.client });
    })
  );

  router.get(
    '/admin/birthdays',
    requireAdmin,
    wrap(async (_req, res) => {
      const store = await getStore(requireSupabase);
      res.json({ birthdays: await store.listBirthdaysCurrentMonth() });
    })
  );

  router.get(
    '/admin/audit',
    requireAdmin,
    wrap(async (req, res) => {
      const rawFilter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
      const filter = rawFilter === 'movimientos' || rawFilter === 'canjes' ? rawFilter : 'all';
      const store = await getStore(requireSupabase);
      res.json({ entries: await store.listAuditEntries(filter) });
    })
  );

  router.put(
    '/admin/config',
    requireAdmin,
    wrap(async (req, res) => {
      const body = req.body ?? {};
      const reward5Hearts = typeof body.reward5Hearts === 'string' ? body.reward5Hearts : '';
      const rewardBirthday = typeof body.rewardBirthday === 'string' ? body.rewardBirthday : '';
      const whatsappNumber = typeof body.whatsappNumber === 'string' ? body.whatsappNumber : '';
      const whatsappTemplateWelcome = typeof body.whatsappTemplateWelcome === 'string' ? body.whatsappTemplateWelcome : '';
      const whatsappTemplateBirthday = typeof body.whatsappTemplateBirthday === 'string' ? body.whatsappTemplateBirthday : '';
      const whatsappTemplateReminder = typeof body.whatsappTemplateReminder === 'string' ? body.whatsappTemplateReminder : '';
      const services = Array.isArray(body.services)
        ? body.services.filter((s: unknown): s is string => typeof s === 'string')
        : [];
      const newPin = typeof body.newPin === 'string' ? body.newPin : undefined;

      const store = await getStore(requireSupabase);
      const result = await store.updateSpaConfig({
        reward5Hearts,
        rewardBirthday,
        whatsappNumber,
        whatsappTemplateWelcome,
        whatsappTemplateBirthday,
        whatsappTemplateReminder,
        services,
        newPin,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      if (options.enableSse) broadcastEvent('config_updated', { config: result.config });
      res.json({ config: result.config });
    })
  );

  return router;
}
