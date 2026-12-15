import crypto from 'node:crypto';
import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import { getStore, StoreConfigurationError } from './db.ts';
import {
  escapeHtml,
  isSmtpConfigured,
  sendFailedAttemptAlerts,
  sendLoginApprovalEmails,
  sendTestSecurityEmail,
} from './mailer.ts';
import { isValidEmail, maskEmail, parseDeviceSummary } from './shared.ts';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const APPROVAL_TTL_MS = 10 * 60 * 1000;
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

interface AccessDecisionPayload {
  kind: 'access_decision';
  requestId: string;
  action: 'approve' | 'reject';
  actor: string;
  exp: number;
}

function signAccessDecisionToken(payload: Omit<AccessDecisionPayload, 'kind'>): string {
  const full: AccessDecisionPayload = { kind: 'access_decision', ...payload };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(`dec:${encoded}`).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAccessDecisionToken(token: string): AccessDecisionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(`dec:${encoded}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AccessDecisionPayload;
    if (
      parsed.kind !== 'access_decision' ||
      typeof parsed.requestId !== 'string' ||
      (parsed.action !== 'approve' && parsed.action !== 'reject') ||
      typeof parsed.actor !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'utf8');
  const b = Buffer.from(bHex, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getClientIp(req: Request): string {
  const netlifyIp = req.headers['x-nf-client-connection-ip'];
  if (typeof netlifyIp === 'string' && netlifyIp.trim()) {
    return netlifyIp.trim();
  }
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function getUserAgent(req: Request): string {
  const ua = req.headers['user-agent'];
  return typeof ua === 'string' ? ua.slice(0, 300) : '';
}

function getPublicBaseUrl(req: Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl) && !envUrl.includes('MY_APP_URL')) {
    return envUrl;
  }
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string' && protoHeader.trim()
      ? protoHeader.split(',')[0].trim()
      : req.protocol || 'https';
  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  const host = (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader).split(',')[0].trim();
  return `${proto}://${host}`;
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
    try {
      const val = decodeURIComponent(part.slice(eqIndex + 1).trim());
      result[key] = val;
    } catch {
      // Ignore malformed cookie value
    }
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

function isSameOriginMutation(req: Request): boolean {
  const host =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host']
      : req.headers.host) || '';
  const cleanHost = host.split(',')[0].trim();

  const origin = req.headers.origin;
  if (origin) {
    try {
      return new URL(origin).host === cleanHost;
    } catch {
      return false;
    }
  }

  const referer = req.headers.referer;
  if (referer && cleanHost) {
    try {
      return new URL(referer).host === cleanHost;
    } catch {
      return false;
    }
  }

  return true;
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

function renderDecisionHtml(params: {
  title: string;
  heading: string;
  message: string;
  tone: 'ok' | 'danger' | 'neutral';
  metaLines?: string[];
}): string {
  const badgeBg = params.tone === 'ok' ? '#5D3A1A' : params.tone === 'danger' ? '#8A1C1C' : '#9E6B3B';
  const detailsHtml =
    params.metaLines && params.metaLines.length > 0
      ? `<div style="margin-top:16px;padding:14px;border-radius:12px;background:#F6F0E6;font-size:13px;color:#5D3A1A;line-height:1.6;">
           ${params.metaLines.map((line) => `<div>${escapeHtml(line)}</div>`).join('')}
         </div>`
      : '';

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(params.title)}</title>
</head>
<body style="margin:0;padding:24px;font-family:system-ui,-apple-system,sans-serif;background:#F6F0E6;color:#1E1E1E;display:flex;min-height:100vh;align-items:center;justify-content:center;">
  <main style="max-width:460px;width:100%;background:#FFFFFF;border:1px solid rgba(158,107,59,0.35);border-radius:24px;padding:28px;box-shadow:0 18px 40px -24px rgba(93,58,26,0.35);">
    <span style="display:inline-block;padding:6px 12px;border-radius:999px;background:${badgeBg};color:#F6F0E6;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">
      Marobel Beauty Studio · Seguridad
    </span>
    <h1 style="margin:14px 0 8px;font-size:24px;color:#5D3A1A;">${escapeHtml(params.heading)}</h1>
    <p style="margin:0;font-size:15px;line-height:1.5;color:#333;">${escapeHtml(params.message)}</p>
    ${detailsHtml}
    <p style="margin:20px 0 0;font-size:12px;color:#6E5A49;">Ya puedes cerrar esta ventana.</p>
  </main>
</body>
</html>`;
}

export interface ApiRouterOptions {
  enableSse: boolean;
  requireSupabase?: boolean;
}

export function createApiRouter(options: ApiRouterOptions): Router {
  const router = express.Router();
  const requireSupabase = Boolean(options.requireSupabase);

  // Baseline security headers & same-origin protection on mutating routes
  router.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');

    if (req.path.startsWith('/admin') || req.path.startsWith('/clients')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }

    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      if (!isSameOriginMutation(req)) {
        res.status(403).json({ error: 'Solicitud rechazada por origen no autorizado.' });
        return;
      }
    }

    next();
  });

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
    clearClientCookie(res, req);
    res.json({ ok: true });
  });

  // Public Client Lookup (rate-limited against enumeration)
  router.get(
    '/clients/lookup',
    wrap(async (req, res) => {
      const ip = getClientIp(req);
      const store = await getStore(requireSupabase);
      const limit = await store.checkRateLimit(`lookup:${ip}`, 15, 5 * 60_000);
      if (!limit.allowed) {
        res.status(429).json({
          error: `Demasiadas consultas seguidas. Espera ${limit.retryAfterSec}s para intentar de nuevo.`,
        });
        return;
      }

      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!q || q.length < 4 || q.length > 40) {
        res.status(400).json({ error: 'Ingresa un número de celular o cédula válido.' });
        return;
      }
      const client = await store.findClientPublicByQuery(q);
      if (!client) {
        res.status(404).json({ error: 'No encontramos una tarjeta con ese celular o cédula.' });
        return;
      }
      setClientCookie(res, req, client.id);
      res.json({ client });
    })
  );

  // Public Client Fetch by ID (rate-limited)
  router.get(
    '/clients/:id',
    wrap(async (req, res) => {
      const id = String(req.params.id || '').trim();
      if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) {
        res.status(400).json({ error: 'Identificador de tarjeta inválido.' });
        return;
      }
      const ip = getClientIp(req);
      const store = await getStore(requireSupabase);
      const limit = await store.checkRateLimit(`card:${ip}`, 30, 5 * 60_000);
      if (!limit.allowed) {
        res.status(429).json({
          error: `Demasiadas solicitudes. Espera ${limit.retryAfterSec}s para continuar.`,
        });
        return;
      }
      const client = await store.getClientPublicById(id);
      if (!client) {
        res.status(404).json({ error: 'Tarjeta no encontrada.' });
        return;
      }
      res.json({ client });
    })
  );

  // Public Client Self-Registration (rate-limited)
  router.post(
    '/clients/register',
    wrap(async (req, res) => {
      const ip = getClientIp(req);
      const store = await getStore(requireSupabase);
      const limit = await store.checkRateLimit(`register:${ip}`, 8, 15 * 60_000);
      if (!limit.allowed) {
        res.status(429).json({
          error: `Has realizado varios registros recientemente. Espera ${limit.retryAfterSec}s para intentar de nuevo.`,
        });
        return;
      }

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

  // Admin Auth Status (never exposes raw owner emails publicly)
  router.get(
    '/admin/auth-status',
    wrap(async (_req, res) => {
      const store = await getStore(requireSupabase);
      const meta = await store.getAdminAuthMeta();
      res.json({
        pinConfigured: meta.pinConfigured,
        envPinActive: meta.envPinActive,
        adminEmail: maskEmail(meta.adminEmail),
        requireLoginApproval: meta.requireLoginApproval,
        smtpConfigured: meta.smtpConfigured,
        alertEmailsConfigured: meta.alertEmailsConfigured,
      });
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
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const meta = await store.getAdminAuthMeta();
      await store.recordSecurityLog({
        eventType: 'login_success',
        status: 'ok',
        ipAddress: ip,
        userAgent: ua,
        deviceSummary: parseDeviceSummary(ua),
        details: 'PIN inicial creado y acceso concedido por primera vez.',
        actor: meta.adminEmail,
      });
      const token = signAdminToken(meta.adminEmail);
      setAdminCookie(res, req, token);
      res.status(201).json({ status: 'authenticated', token, adminEmail: meta.adminEmail });
    })
  );

  // Admin Login with persistent lockout, failed-attempt alerts, and dual-owner email approval
  router.post(
    '/admin/login',
    wrap(async (req, res) => {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const deviceSummary = parseDeviceSummary(ua);
      const store = await getStore(requireSupabase);

      const failState = await store.getFailedLoginState(ip);
      if (failState.lockUntil > Date.now()) {
        const waitSecs = Math.ceil((failState.lockUntil - Date.now()) / 1000);
        await store.recordSecurityLog({
          eventType: 'login_locked',
          status: 'blocked',
          ipAddress: ip,
          userAgent: ua,
          deviceSummary,
          details: `Intento bloqueado temporalmente (${waitSecs}s restantes).`,
          actor: 'Desconocido',
        });
        res.status(429).json({ error: `Demasiados intentos fallidos. Espera ${waitSecs}s para reintentar.` });
        return;
      }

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
      const secCfg = await store.getAdminSecurityConfig();
      const recipients = [secCfg.alertEmailPrimary, secCfg.alertEmailSecondary].filter(isValidEmail);

      if (!valid) {
        const nextFail = await store.recordFailedLoginAttempt(ip);
        const locked = nextFail.lockUntil > Date.now();

        await store.recordSecurityLog({
          eventType: locked ? 'login_locked' : 'login_failed',
          status: locked ? 'blocked' : 'warning',
          ipAddress: ip,
          userAgent: ua,
          deviceSummary,
          details: locked
            ? `PIN incorrecto (${nextFail.count} intentos). IP bloqueada temporalmente.`
            : `PIN incorrecto (intento #${nextFail.count}).`,
          actor: 'Desconocido',
        });

        // Alert both owners by email starting at 3rd wrong attempt and on lockouts
        if (nextFail.count >= 3 && recipients.length > 0 && isSmtpConfigured()) {
          const publicCfg = await store.getPublicConfig();
          const mailRes = await sendFailedAttemptAlerts({
            recipients,
            spaName: publicCfg.spaName,
            ipAddress: ip,
            deviceSummary,
            userAgent: ua,
            attemptCount: nextFail.count,
            locked,
            timestampIso: new Date().toISOString(),
          });

          if (mailRes.sentTo.length > 0) {
            await store.recordSecurityLog({
              eventType: 'alert_email_sent',
              status: 'ok',
              ipAddress: ip,
              userAgent: ua,
              deviceSummary,
              details: `Alerta de intentos fallidos enviada a ${mailRes.sentTo.map(maskEmail).join(', ')}.`,
              actor: 'Sistema',
            });
          } else if (mailRes.failedTo.length > 0) {
            await store.recordSecurityLog({
              eventType: 'alert_email_failed',
              status: 'warning',
              ipAddress: ip,
              userAgent: ua,
              deviceSummary,
              details: `No se pudo enviar alerta por correo (${mailRes.errorMessage || 'error SMTP'}).`,
              actor: 'Sistema',
            });
          }
        }

        res.status(locked ? 429 : 401).json({
          error: locked
            ? 'Demasiados intentos incorrectos. Se envió una alerta de seguridad y el acceso quedó bloqueado temporalmente.'
            : 'PIN incorrecto.',
        });
        return;
      }

      // PIN is valid
      await store.clearFailedLoginAttempts(ip);

      // Require 1-of-2 owner approval when enabled, emails configured, and SMTP ready
      if (secCfg.requireLoginApproval && recipients.length > 0 && isSmtpConfigured()) {
        const pollSecret = crypto.randomBytes(24).toString('base64url');
        const requestSecretHash = sha256Hex(pollSecret);
        const expMs = Date.now() + APPROVAL_TTL_MS;
        const expiresAt = new Date(expMs).toISOString();

        const reqRecord = await store.createLoginRequest({
          ipAddress: ip,
          userAgent: ua,
          deviceSummary,
          requestSecretHash,
          expiresAt,
        });

        const baseUrl = getPublicBaseUrl(req);
        const recipientActions = recipients.map((email) => {
          const approveToken = signAccessDecisionToken({
            requestId: reqRecord.id,
            action: 'approve',
            actor: email,
            exp: expMs,
          });
          const rejectToken = signAccessDecisionToken({
            requestId: reqRecord.id,
            action: 'reject',
            actor: email,
            exp: expMs,
          });
          return {
            email,
            approveUrl: `${baseUrl}/api/admin/access-decision?token=${encodeURIComponent(approveToken)}`,
            rejectUrl: `${baseUrl}/api/admin/access-decision?token=${encodeURIComponent(rejectToken)}`,
          };
        });

        const publicCfg = await store.getPublicConfig();
        const mailRes = await sendLoginApprovalEmails({
          recipientActions,
          spaName: publicCfg.spaName,
          requestId: reqRecord.id,
          ipAddress: ip,
          deviceSummary,
          userAgent: ua,
          timestampIso: reqRecord.createdAt,
        });

        if (mailRes.sentTo.length === 0) {
          await store.decideLoginRequest(reqRecord.id, 'rejected', 'Error de envío SMTP');
          await store.recordSecurityLog({
            eventType: 'alert_email_failed',
            status: 'blocked',
            ipAddress: ip,
            userAgent: ua,
            deviceSummary,
            details: `PIN correcto pero falló el envío del correo de autorización (${mailRes.errorMessage || 'error SMTP'}).`,
            actor: 'Sistema',
          });
          res.status(503).json({
            error:
              'PIN correcto, pero no pudimos enviar el correo de autorización. Verifica las variables SMTP del servidor.',
          });
          return;
        }

        await store.recordSecurityLog({
          eventType: 'login_pending',
          status: 'pending',
          ipAddress: ip,
          userAgent: ua,
          deviceSummary,
          details: `PIN correcto. Solicitud ${reqRecord.id} esperando permiso de: ${mailRes.sentTo.map(maskEmail).join(', ')}.`,
          actor: 'Pendiente',
        });

        res.status(202).json({
          status: 'pending_approval',
          requestId: reqRecord.id,
          pollSecret,
          expiresAt,
          ipAddress: ip,
          deviceSummary,
          recipientsMasked: mailRes.sentTo.map(maskEmail),
        });
        return;
      }

      const token = signAdminToken(meta.adminEmail);
      setAdminCookie(res, req, token);
      const smtpWarning = Boolean(secCfg.requireLoginApproval && !isSmtpConfigured());
      await store.recordSecurityLog({
        eventType: 'login_success',
        status: 'ok',
        ipAddress: ip,
        userAgent: ua,
        deviceSummary,
        details: smtpWarning
          ? 'Acceso concedido (aprobación por correo pendiente de configurar variables SMTP).'
          : 'Acceso concedido al panel administrativo.',
        actor: meta.adminEmail,
      });

      res.json({
        status: 'authenticated',
        token,
        adminEmail: meta.adminEmail,
        smtpWarning,
      });
    })
  );

  // Poll approval status from waiting login screen
  router.get(
    '/admin/login-status/:id',
    wrap(async (req, res) => {
      const id = String(req.params.id || '').trim();
      if (!/^REQ-[A-Z0-9]{6,20}$/.test(id)) {
        res.status(400).json({ error: 'Solicitud inválida.' });
        return;
      }

      const secretHeader = req.headers['x-request-secret'];
      const rawSecret =
        typeof secretHeader === 'string' && secretHeader.trim()
          ? secretHeader.trim()
          : typeof req.query.secret === 'string'
            ? req.query.secret.trim()
            : '';
      if (!rawSecret) {
        res.status(401).json({ error: 'Falta llave de verificación.' });
        return;
      }

      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const store = await getStore(requireSupabase);
      const limit = await store.checkRateLimit(`poll:${ip}`, 150, 5 * 60_000);
      if (!limit.allowed) {
        res.status(429).json({ error: 'Demasiadas consultas de verificación.' });
        return;
      }

      const record = await store.getLoginRequestById(id);
      if (!record) {
        res.status(404).json({ status: 'expired', error: 'Solicitud no encontrada.' });
        return;
      }

      const secretHash = sha256Hex(rawSecret);
      if (!timingSafeHexEqual(secretHash, record.requestSecretHash)) {
        res.status(403).json({ error: 'Llave de verificación incorrecta.' });
        return;
      }

      if (record.status === 'pending') {
        res.json({ status: 'pending', expiresAt: record.expiresAt });
        return;
      }

      if (record.status === 'rejected') {
        res.status(403).json({
          status: 'rejected',
          error: 'El acceso fue rechazado por una de las propietarias.',
        });
        return;
      }

      if (record.status === 'expired') {
        res.status(410).json({
          status: 'expired',
          error: 'El permiso expiró sin respuesta. Ingresa el PIN nuevamente.',
        });
        return;
      }

      const consumed = await store.consumeApprovedLoginRequest(id, secretHash);
      if (!consumed) {
        res.status(409).json({
          status: 'expired',
          error: 'Esta autorización ya fue utilizada o expiró. Ingresa el PIN nuevamente.',
        });
        return;
      }

      const meta = await store.getAdminAuthMeta();
      const actor = record.approvedBy || meta.adminEmail;
      await store.recordSecurityLog({
        eventType: 'login_success',
        status: 'ok',
        ipAddress: ip,
        userAgent: ua,
        deviceSummary: parseDeviceSummary(ua),
        details: `Panel desbloqueado tras autorización (${record.id}).`,
        actor,
      });

      const token = signAdminToken(actor);
      setAdminCookie(res, req, token);
      res.json({
        status: 'approved',
        token,
        adminEmail: actor,
      });
    })
  );

  // One-click signed owner email approval/rejection endpoint
  router.get(
    '/admin/access-decision',
    wrap(async (req, res) => {
      const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
      const payload = rawToken ? verifyAccessDecisionToken(rawToken) : null;
      if (!payload) {
        res
          .status(400)
          .type('html')
          .send(
            renderDecisionHtml({
              title: 'Enlace inválido o expirado',
              heading: 'Enlace inválido o expirado',
              message: 'Este enlace de autorización ya venció o no es válido.',
              tone: 'danger',
            })
          );
        return;
      }

      const store = await getStore(requireSupabase);
      const decision = payload.action === 'approve' ? 'approved' : 'rejected';
      const result = await store.decideLoginRequest(payload.requestId, decision, payload.actor);

      if (!result.ok) {
        if (result.reason === 'expired') {
          res
            .status(410)
            .type('html')
            .send(
              renderDecisionHtml({
                title: 'Solicitud expirada',
                heading: 'La solicitud venció',
                message: 'Pasaron más de 10 minutos sin respuesta. Si aún deseas entrar, ingresa el PIN nuevamente.',
                tone: 'neutral',
              })
            );
          return;
        }
        if (result.reason === 'already_decided' && result.request) {
          const alreadyApproved = result.request.status === 'approved';
          res
            .status(200)
            .type('html')
            .send(
              renderDecisionHtml({
                title: 'Solicitud ya atendida',
                heading: alreadyApproved ? 'Acceso ya permitido' : 'Acceso ya rechazado',
                message: `Esta solicitud ya fue ${alreadyApproved ? 'aprobada' : 'rechazada'} anteriormente por ${result.request.approvedBy || 'una propietaria'}.`,
                tone: alreadyApproved ? 'ok' : 'danger',
                metaLines: [
                  `Solicitud: ${result.request.id}`,
                  `Dirección IP: ${result.request.ipAddress}`,
                  `Dispositivo: ${result.request.deviceSummary}`,
                ],
              })
            );
          return;
        }
        res
          .status(404)
          .type('html')
          .send(
            renderDecisionHtml({
              title: 'Solicitud no encontrada',
              heading: 'Solicitud no encontrada',
              message: 'No encontramos esa solicitud de acceso.',
              tone: 'danger',
            })
          );
        return;
      }

      await store.recordSecurityLog({
        eventType: decision === 'approved' ? 'login_approved' : 'login_rejected',
        status: decision === 'approved' ? 'ok' : 'blocked',
        ipAddress: result.request.ipAddress,
        userAgent: '',
        deviceSummary: result.request.deviceSummary,
        details:
          decision === 'approved'
            ? `Acceso permitido por correo (${result.request.id}).`
            : `Intento de acceso rechazado por correo (${result.request.id}).`,
        actor: payload.actor,
      });

      res
        .status(200)
        .type('html')
        .send(
          renderDecisionHtml({
            title: decision === 'approved' ? 'Acceso permitido' : 'Acceso rechazado',
            heading: decision === 'approved' ? '¡Acceso permitido!' : 'Intento rechazado',
            message:
              decision === 'approved'
                ? 'El dispositivo ya puede ingresar al panel de administradora de Marobel Beauty Studio.'
                : 'Bloqueamos este ingreso. Si no reconoces este intento, cambia tu PIN desde Configuración.',
            tone: decision === 'approved' ? 'ok' : 'danger',
            metaLines: [
              `Autorizado/Revisado por: ${payload.actor}`,
              `Dirección IP del solicitante: ${result.request.ipAddress}`,
              `Dispositivo: ${result.request.deviceSummary}`,
            ],
          })
        );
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
    '/admin/security',
    requireAdmin,
    wrap(async (_req, res) => {
      const store = await getStore(requireSupabase);
      res.json(await store.listSecurityOverview());
    })
  );

  router.post(
    '/admin/security/requests/:id/decide',
    requireAdmin,
    wrap(async (req: AuthenticatedRequest, res) => {
      const id = String(req.params.id || '').trim();
      if (!/^REQ-[A-Z0-9]{6,20}$/.test(id)) {
        res.status(400).json({ error: 'Solicitud inválida.' });
        return;
      }
      const action = req.body?.action === 'approve' ? 'approved' : req.body?.action === 'reject' ? 'rejected' : null;
      if (!action) {
        res.status(400).json({ error: 'Acción inválida.' });
        return;
      }
      const actor = req.adminSession?.email || 'Administradora';
      const store = await getStore(requireSupabase);
      const result = await store.decideLoginRequest(id, action, actor);
      if (!result.ok) {
        res.status(409).json({ error: 'La solicitud ya fue procesada o expiró.' });
        return;
      }
      await store.recordSecurityLog({
        eventType: action === 'approved' ? 'login_approved' : 'login_rejected',
        status: action === 'approved' ? 'ok' : 'blocked',
        ipAddress: result.request.ipAddress,
        userAgent: '',
        deviceSummary: result.request.deviceSummary,
        details:
          action === 'approved'
            ? `Acceso permitido desde el panel (${id}).`
            : `Acceso rechazado desde el panel (${id}).`,
        actor,
      });
      res.json({ ok: true, request: result.request });
    })
  );

  router.post(
    '/admin/security/test-email',
    requireAdmin,
    wrap(async (req: AuthenticatedRequest, res) => {
      if (!isSmtpConfigured()) {
        res.status(400).json({
          error:
            'Falta configurar SMTP_HOST, SMTP_USER y SMTP_PASS en las variables de entorno del servidor (Netlify) para enviar correos.',
        });
        return;
      }
      const store = await getStore(requireSupabase);
      const [secCfg, publicCfg] = await Promise.all([
        store.getAdminSecurityConfig(),
        store.getPublicConfig(),
      ]);
      const recipients = [secCfg.alertEmailPrimary, secCfg.alertEmailSecondary].filter(isValidEmail);
      if (recipients.length === 0) {
        res.status(400).json({ error: 'Guarda primero al menos un correo de seguridad válido.' });
        return;
      }

      const mailRes = await sendTestSecurityEmail({ recipients, spaName: publicCfg.spaName });
      if (mailRes.sentTo.length === 0) {
        res.status(502).json({
          error: `No se pudo enviar el correo de prueba (${mailRes.errorMessage || 'revisa tus credenciales SMTP'}).`,
        });
        return;
      }

      await store.recordSecurityLog({
        eventType: 'alert_email_sent',
        status: 'ok',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        deviceSummary: parseDeviceSummary(getUserAgent(req)),
        details: `Correo de prueba enviado a: ${mailRes.sentTo.join(', ')}.`,
        actor: req.adminSession?.email || 'Admin',
      });

      res.json({
        ok: true,
        sentTo: mailRes.sentTo,
        failedTo: mailRes.failedTo,
      });
    })
  );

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
      if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) {
        res.status(400).json({ error: 'Identificador de clienta inválido.' });
        return;
      }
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
      if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) {
        res.status(400).json({ error: 'Identificador de clienta inválido.' });
        return;
      }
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
    wrap(async (req: AuthenticatedRequest, res) => {
      const id = String(req.params.id || '').trim();
      if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) {
        res.status(400).json({ error: 'Identificador de clienta inválido.' });
        return;
      }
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
    wrap(async (req: AuthenticatedRequest, res) => {
      const id = String(req.params.id || '').trim();
      if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) {
        res.status(400).json({ error: 'Identificador de clienta inválido.' });
        return;
      }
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
    wrap(async (req: AuthenticatedRequest, res) => {
      const id = String(req.params.id || '').trim();
      if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) {
        res.status(400).json({ error: 'Identificador de clienta inválido.' });
        return;
      }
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
    wrap(async (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const reward5Hearts = typeof body.reward5Hearts === 'string' ? body.reward5Hearts : '';
      const rewardBirthday = typeof body.rewardBirthday === 'string' ? body.rewardBirthday : '';
      const welcomeMessage = typeof body.welcomeMessage === 'string' ? body.welcomeMessage : '';
      const whatsappNumber = typeof body.whatsappNumber === 'string' ? body.whatsappNumber : '';
      const whatsappTemplateWelcome = typeof body.whatsappTemplateWelcome === 'string' ? body.whatsappTemplateWelcome : '';
      const whatsappTemplateBirthday = typeof body.whatsappTemplateBirthday === 'string' ? body.whatsappTemplateBirthday : '';
      const whatsappTemplateReminder = typeof body.whatsappTemplateReminder === 'string' ? body.whatsappTemplateReminder : '';
      const alertEmailPrimary = typeof body.alertEmailPrimary === 'string' ? body.alertEmailPrimary : undefined;
      const alertEmailSecondary = typeof body.alertEmailSecondary === 'string' ? body.alertEmailSecondary : undefined;
      const requireLoginApproval =
        typeof body.requireLoginApproval === 'boolean' ? body.requireLoginApproval : undefined;
      const services = Array.isArray(body.services)
        ? body.services.filter((s: unknown): s is string => typeof s === 'string')
        : [];
      const newPin = typeof body.newPin === 'string' ? body.newPin : undefined;

      const store = await getStore(requireSupabase);
      const result = await store.updateSpaConfig({
        reward5Hearts,
        rewardBirthday,
        welcomeMessage,
        whatsappNumber,
        whatsappTemplateWelcome,
        whatsappTemplateBirthday,
        whatsappTemplateReminder,
        alertEmailPrimary,
        alertEmailSecondary,
        requireLoginApproval,
        services,
        newPin,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      await store.recordSecurityLog({
        eventType: 'config_changed',
        status: 'ok',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        deviceSummary: parseDeviceSummary(getUserAgent(req)),
        details: newPin ? 'Configuración de seguridad/spa y PIN actualizados.' : 'Configuración del spa y alertas actualizada.',
        actor: req.adminSession?.email || 'Admin',
      });
      if (options.enableSse) broadcastEvent('config_updated', { config: result.config });
      res.json({ config: result.config, securityConfig: await store.getAdminSecurityConfig() });
    })
  );

  return router;
}
