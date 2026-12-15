import crypto from 'node:crypto';
import path from 'node:path';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import type {
  AdminAuthStatus,
  AdminDashboardStats,
  AdminSecurityConfig,
  AdminSecurityOverview,
  AuditEntry,
  BirthdayClientRecord,
  ClientAdminRecord,
  ClientCardData,
  ClientHistoryEntry,
  PendingLoginRequest,
  SecurityEventType,
  SecurityLogEntry,
  SpaConfigPublic,
} from '../src/types.ts';
import type { LoginRequestRecord } from './db.ts';
import { isSmtpConfigured } from './mailer.ts';
import {
  buildHistoryEntries,
  DEFAULT_ALERT_EMAIL_PRIMARY,
  DEFAULT_SERVICES,
  formatFechaNacimiento,
  generateShortCardId,
  hashPin,
  isValidEmail,
  LEGACY_DEFAULT_REWARD_5_HEARTS,
  LEGACY_DEFAULT_REWARD_BIRTHDAY,
  LEGACY_DEFAULT_WHATSAPP_TEMPLATE_BIRTHDAY,
  LEGACY_DEFAULT_WHATSAPP_TEMPLATE_REMINDER,
  LEGACY_DEFAULT_WHATSAPP_TEMPLATE_WELCOME,
  mapRawClientToCardData,
  normalizeCedula,
  normalizePhone,
  type RawClientRow,
  stripLegacyMessage,
  validateBirthDate,
  verifyPinHash,
} from './shared.ts';

interface ConfigRow {
  id: number;
  spa_name: string;
  reward_5_hearts: string;
  reward_birthday: string;
  welcome_message: string | null;
  services_json: string;
  admin_email: string;
  alert_email_primary: string | null;
  alert_email_secondary: string | null;
  require_login_approval: number | null;
  admin_pin_hash: string | null;
  whatsapp_number: string;
  whatsapp_template_welcome: string | null;
  whatsapp_template_birthday: string | null;
  whatsapp_template_reminder: string | null;
  updated_at: string;
}

let dbInstance: DatabaseSyncType | null = null;

async function getDb(): Promise<DatabaseSyncType> {
  if (dbInstance) return dbInstance;
  const { DatabaseSync } = await import('node:sqlite');
  const dbPath = path.resolve(process.cwd(), 'marobel.db');
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS clientes (
      id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      cedula TEXT NOT NULL UNIQUE,
      celular TEXT NOT NULL UNIQUE,
      fecha_nacimiento TEXT NOT NULL,
      birth_day INTEGER NOT NULL CHECK (birth_day >= 1 AND birth_day <= 31),
      birth_month INTEGER NOT NULL CHECK (birth_month >= 1 AND birth_month <= 12),
      birth_year INTEGER,
      corazones INTEGER NOT NULL DEFAULT 0 CHECK (corazones >= 0 AND corazones <= 10),
      tarjetas_completadas INTEGER NOT NULL DEFAULT 0 CHECK (tarjetas_completadas >= 0),
      ultimo_anio_regalo_cumpleanos INTEGER,
      last_heart_awarded_at INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_clientes_birth_month ON clientes(birth_month, birth_day);

    CREATE TABLE IF NOT EXISTS movimientos (
      id TEXT PRIMARY KEY,
      cliente_id TEXT NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
      cliente_nombre TEXT NOT NULL,
      delta INTEGER NOT NULL CHECK (delta IN (-1, 1)),
      servicio TEXT,
      corazones_despues INTEGER NOT NULL CHECK (corazones_despues >= 0 AND corazones_despues <= 10),
      nota TEXT,
      admin_actor TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_movimientos_cliente ON movimientos(cliente_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_movimientos_created ON movimientos(created_at DESC);

    CREATE TABLE IF NOT EXISTS canjes (
      id TEXT PRIMARY KEY,
      cliente_id TEXT NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
      cliente_nombre TEXT NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('premio_5_corazones', 'regalo_cumpleanos')),
      descripcion_premio TEXT NOT NULL,
      anio INTEGER NOT NULL,
      tarjetas_completadas_despues INTEGER NOT NULL,
      admin_actor TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_canjes_cliente ON canjes(cliente_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_canjes_created ON canjes(created_at DESC);

    CREATE TABLE IF NOT EXISTS spa_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      spa_name TEXT NOT NULL,
      reward_5_hearts TEXT NOT NULL DEFAULT '',
      reward_birthday TEXT NOT NULL DEFAULT '',
      welcome_message TEXT NOT NULL DEFAULT '',
      services_json TEXT NOT NULL,
      admin_email TEXT NOT NULL,
      admin_pin_hash TEXT,
      whatsapp_number TEXT NOT NULL DEFAULT '',
      whatsapp_template_welcome TEXT NOT NULL DEFAULT '',
      whatsapp_template_birthday TEXT NOT NULL DEFAULT '',
      whatsapp_template_reminder TEXT NOT NULL DEFAULT '',
      alert_email_primary TEXT NOT NULL DEFAULT 'adridel2300@gmail.com',
      alert_email_secondary TEXT NOT NULL DEFAULT '',
      require_login_approval INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_login_requests (
      id TEXT PRIMARY KEY,
      request_secret_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
      ip_address TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      device_summary TEXT NOT NULL DEFAULT '',
      approved_by TEXT,
      expires_at TEXT NOT NULL,
      decided_at TEXT,
      consumed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_admin_login_requests_created ON admin_login_requests(created_at DESC);

    CREATE TABLE IF NOT EXISTS security_logs (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('ok', 'warning', 'blocked', 'pending')),
      ip_address TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      device_summary TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT 'Sistema',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_security_logs_created ON security_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS security_rate_limits (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 0,
      window_start INTEGER NOT NULL,
      lock_until INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
  `);

  const spaConfigCols = db.prepare('PRAGMA table_info(spa_config)').all() as Array<{ name: string }>;
  if (!spaConfigCols.some((c) => c.name === 'welcome_message')) {
    db.exec("ALTER TABLE spa_config ADD COLUMN welcome_message TEXT NOT NULL DEFAULT ''");
  }
  if (!spaConfigCols.some((c) => c.name === 'whatsapp_number')) {
    db.exec("ALTER TABLE spa_config ADD COLUMN whatsapp_number TEXT NOT NULL DEFAULT ''");
  }
  if (!spaConfigCols.some((c) => c.name === 'whatsapp_template_welcome')) {
    db.exec("ALTER TABLE spa_config ADD COLUMN whatsapp_template_welcome TEXT NOT NULL DEFAULT ''");
  }
  if (!spaConfigCols.some((c) => c.name === 'whatsapp_template_birthday')) {
    db.exec("ALTER TABLE spa_config ADD COLUMN whatsapp_template_birthday TEXT NOT NULL DEFAULT ''");
  }
  if (!spaConfigCols.some((c) => c.name === 'whatsapp_template_reminder')) {
    db.exec("ALTER TABLE spa_config ADD COLUMN whatsapp_template_reminder TEXT NOT NULL DEFAULT ''");
  }
  if (!spaConfigCols.some((c) => c.name === 'alert_email_primary')) {
    db.exec(`ALTER TABLE spa_config ADD COLUMN alert_email_primary TEXT NOT NULL DEFAULT '${DEFAULT_ALERT_EMAIL_PRIMARY}'`);
  }
  if (!spaConfigCols.some((c) => c.name === 'alert_email_secondary')) {
    db.exec("ALTER TABLE spa_config ADD COLUMN alert_email_secondary TEXT NOT NULL DEFAULT ''");
  }
  if (!spaConfigCols.some((c) => c.name === 'require_login_approval')) {
    db.exec('ALTER TABLE spa_config ADD COLUMN require_login_approval INTEGER NOT NULL DEFAULT 1');
  }

  const existingConfig = db.prepare('SELECT * FROM spa_config WHERE id = 1').get() as
    | ConfigRow
    | undefined;
  if (!existingConfig) {
    db.prepare(
      `INSERT INTO spa_config (
        id, spa_name, reward_5_hearts, reward_birthday, welcome_message, services_json, admin_email, alert_email_primary, alert_email_secondary, require_login_approval, admin_pin_hash, whatsapp_number, whatsapp_template_welcome, whatsapp_template_birthday, whatsapp_template_reminder, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      1,
      'Marobel Beauty Studio',
      '',
      '',
      '',
      JSON.stringify(DEFAULT_SERVICES),
      DEFAULT_ALERT_EMAIL_PRIMARY,
      DEFAULT_ALERT_EMAIL_PRIMARY,
      '',
      1,
      null,
      '',
      '',
      '',
      '',
      new Date().toISOString()
    );
  } else {
    const nextSpaName = existingConfig.spa_name === 'Marobel Studio' ? 'Marobel Beauty Studio' : existingConfig.spa_name;
    const nextReward5 = stripLegacyMessage(existingConfig.reward_5_hearts, LEGACY_DEFAULT_REWARD_5_HEARTS);
    const nextRewardBday = stripLegacyMessage(existingConfig.reward_birthday, LEGACY_DEFAULT_REWARD_BIRTHDAY);
    const nextWaWelcome = stripLegacyMessage(existingConfig.whatsapp_template_welcome, LEGACY_DEFAULT_WHATSAPP_TEMPLATE_WELCOME);
    const nextWaBday = stripLegacyMessage(existingConfig.whatsapp_template_birthday, LEGACY_DEFAULT_WHATSAPP_TEMPLATE_BIRTHDAY);
    const nextWaReminder = stripLegacyMessage(existingConfig.whatsapp_template_reminder, LEGACY_DEFAULT_WHATSAPP_TEMPLATE_REMINDER);

    if (
      nextSpaName !== existingConfig.spa_name ||
      nextReward5 !== existingConfig.reward_5_hearts ||
      nextRewardBday !== existingConfig.reward_birthday ||
      nextWaWelcome !== (existingConfig.whatsapp_template_welcome ?? '') ||
      nextWaBday !== (existingConfig.whatsapp_template_birthday ?? '') ||
      nextWaReminder !== (existingConfig.whatsapp_template_reminder ?? '')
    ) {
      db.prepare(
        `UPDATE spa_config
         SET spa_name = ?, reward_5_hearts = ?, reward_birthday = ?, whatsapp_template_welcome = ?, whatsapp_template_birthday = ?, whatsapp_template_reminder = ?
         WHERE id = 1`
      ).run(nextSpaName, nextReward5, nextRewardBday, nextWaWelcome, nextWaBday, nextWaReminder);
    }
  }

  dbInstance = db;
  return db;
}

function getClientHistorySync(db: DatabaseSyncType, clienteId: string): ClientHistoryEntry[] {
  const movs = db
    .prepare(
      `SELECT id, delta, servicio, nota, created_at
       FROM movimientos
       WHERE cliente_id = ?
       ORDER BY created_at DESC
       LIMIT 30`
    )
    .all(clienteId) as Array<{
    id: string;
    delta: number;
    servicio: string | null;
    nota: string | null;
    created_at: string;
  }>;

  const redemptions = db
    .prepare(
      `SELECT id, tipo, descripcion_premio, anio, created_at
       FROM canjes
       WHERE cliente_id = ?
       ORDER BY created_at DESC
       LIMIT 20`
    )
    .all(clienteId) as Array<{
    id: string;
    tipo: 'premio_5_corazones' | 'regalo_cumpleanos';
    descripcion_premio: string;
    anio: number;
    created_at: string;
  }>;

  return buildHistoryEntries(movs, redemptions);
}

function getMemberNumberSync(db: DatabaseSyncType, clienteId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM clientes
       WHERE rowid <= COALESCE((SELECT rowid FROM clientes WHERE id = ?), 0)`
    )
    .get(clienteId) as { cnt?: number } | undefined;
  return Math.max(1, Number(row?.cnt ?? 1));
}

function getClientLastVisitAtSync(db: DatabaseSyncType, clienteId: string, fallbackCreatedAt: string): string {
  const row = db
    .prepare(
      `SELECT MAX(created_at) AS last_at
       FROM movimientos
       WHERE cliente_id = ? AND delta = 1`
    )
    .get(clienteId) as { last_at?: string | null } | undefined;
  return row?.last_at || fallbackCreatedAt;
}

function toClientCardDataSync(db: DatabaseSyncType, row: RawClientRow): ClientCardData {
  return mapRawClientToCardData(
    row,
    getMemberNumberSync(db, row.id),
    getClientLastVisitAtSync(db, row.id, row.created_at),
    getClientHistorySync(db, row.id)
  );
}

function toClientAdminRecordSync(db: DatabaseSyncType, row: RawClientRow): ClientAdminRecord {
  return {
    ...toClientCardDataSync(db, row),
    cedula: row.cedula,
    celular: row.celular,
    birthYear: row.birth_year,
  };
}

export async function getPublicConfig(): Promise<SpaConfigPublic> {
  const db = await getDb();
  const row = db.prepare('SELECT * FROM spa_config WHERE id = 1').get() as unknown as ConfigRow;
  let services: string[] = DEFAULT_SERVICES;
  try {
    const parsed = JSON.parse(row.services_json);
    if (Array.isArray(parsed) && parsed.length > 0) {
      services = parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
    }
  } catch {
    services = DEFAULT_SERVICES;
  }
  return {
    spaName: row.spa_name,
    reward5Hearts: row.reward_5_hearts || '',
    rewardBirthday: row.reward_birthday || '',
    welcomeMessage: row.welcome_message || '',
    whatsappNumber: row.whatsapp_number || '',
    services,
    whatsappTemplateWelcome: row.whatsapp_template_welcome || '',
    whatsappTemplateBirthday: row.whatsapp_template_birthday || '',
    whatsappTemplateReminder: row.whatsapp_template_reminder || '',
  };
}

export async function getAdminAuthMeta(): Promise<AdminAuthStatus> {
  const db = await getDb();
  const row = db
    .prepare(
      'SELECT admin_email, admin_pin_hash, alert_email_primary, alert_email_secondary, require_login_approval FROM spa_config WHERE id = 1'
    )
    .get() as {
    admin_email: string;
    admin_pin_hash: string | null;
    alert_email_primary: string | null;
    alert_email_secondary: string | null;
    require_login_approval: number | null;
  };
  const envPin = (process.env.ADMIN_PIN || '').trim();
  const emails = [row.alert_email_primary || row.admin_email || '', row.alert_email_secondary || ''].filter(
    isValidEmail
  );
  return {
    pinConfigured: envPin.length > 0 || Boolean(row.admin_pin_hash),
    envPinActive: envPin.length > 0,
    adminEmail: row.admin_email,
    requireLoginApproval: row.require_login_approval !== 0,
    smtpConfigured: isSmtpConfigured(),
    alertEmailsConfigured: emails.length,
  };
}

export async function getAdminSecurityConfig(): Promise<AdminSecurityConfig> {
  const db = await getDb();
  const row = db
    .prepare('SELECT admin_email, alert_email_primary, alert_email_secondary, require_login_approval FROM spa_config WHERE id = 1')
    .get() as {
    admin_email: string;
    alert_email_primary: string | null;
    alert_email_secondary: string | null;
    require_login_approval: number | null;
  };
  return {
    alertEmailPrimary: (row.alert_email_primary ?? row.admin_email ?? DEFAULT_ALERT_EMAIL_PRIMARY).trim(),
    alertEmailSecondary: (row.alert_email_secondary ?? '').trim(),
    requireLoginApproval: row.require_login_approval !== 0,
    smtpConfigured: isSmtpConfigured(),
  };
}

export async function claimInitialPin(
  pin: string
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const envPin = (process.env.ADMIN_PIN || '').trim();
  if (envPin.length > 0) {
    return { ok: false, error: 'El PIN administrativo ya está configurado por variable de entorno.', status: 409 };
  }
  const db = await getDb();
  const row = db.prepare('SELECT admin_pin_hash FROM spa_config WHERE id = 1').get() as {
    admin_pin_hash: string | null;
  };
  if (row.admin_pin_hash) {
    return { ok: false, error: 'El PIN inicial ya fue configurado anteriormente.', status: 409 };
  }
  const pinHash = hashPin(pin);
  const result = db
    .prepare('UPDATE spa_config SET admin_pin_hash = ?, updated_at = ? WHERE id = 1 AND admin_pin_hash IS NULL')
    .run(pinHash, new Date().toISOString());
  if (result.changes === 0) {
    return { ok: false, error: 'El PIN inicial ya fue configurado.', status: 409 };
  }
  return { ok: true };
}

export async function verifyAdminPin(pin: string): Promise<boolean> {
  const envPin = (process.env.ADMIN_PIN || '').trim();
  if (envPin.length > 0) {
    const a = crypto.createHash('sha256').update(pin).digest();
    const b = crypto.createHash('sha256').update(envPin).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const db = await getDb();
  const row = db.prepare('SELECT admin_pin_hash FROM spa_config WHERE id = 1').get() as {
    admin_pin_hash: string | null;
  };
  if (!row.admin_pin_hash) return false;
  return verifyPinHash(pin, row.admin_pin_hash);
}

export async function updateSpaConfig(input: {
  reward5Hearts: string;
  rewardBirthday: string;
  welcomeMessage?: string;
  whatsappNumber?: string;
  whatsappTemplateWelcome?: string;
  whatsappTemplateBirthday?: string;
  whatsappTemplateReminder?: string;
  alertEmailPrimary?: string;
  alertEmailSecondary?: string;
  requireLoginApproval?: boolean;
  services: string[];
  newPin?: string;
}): Promise<{ ok: true; config: SpaConfigPublic } | { ok: false; error: string }> {
  const reward5 = input.reward5Hearts.trim();
  const rewardBday = input.rewardBirthday.trim();
  const welcomeMessage = (input.welcomeMessage ?? '').trim();
  const whatsappNumber = normalizePhone(input.whatsappNumber ?? '');
  const whatsappTemplateWelcome = (input.whatsappTemplateWelcome ?? '').trim();
  const whatsappTemplateBirthday = (input.whatsappTemplateBirthday ?? '').trim();
  const whatsappTemplateReminder = (input.whatsappTemplateReminder ?? '').trim();
  const services = input.services.map((s) => s.trim()).filter((s) => s.length > 0).slice(0, 12);

  if (reward5.length > 500) {
    return { ok: false, error: 'El mensaje del premio de 10 corazones no puede superar 500 caracteres.' };
  }
  if (rewardBday.length > 500) {
    return { ok: false, error: 'El mensaje del regalo de cumpleaños no puede superar 500 caracteres.' };
  }
  if (welcomeMessage.length > 500) {
    return { ok: false, error: 'El mensaje de bienvenida no puede superar 500 caracteres.' };
  }
  if (whatsappNumber.length > 0 && (whatsappNumber.length < 7 || whatsappNumber.length > 15)) {
    return {
      ok: false,
      error: 'El número de WhatsApp del spa debe tener entre 7 y 15 dígitos (incluye el código de país, ej. 593991234567).',
    };
  }
  if (services.length === 0) {
    return { ok: false, error: 'Agrega al menos un servicio disponible.' };
  }

  const db = await getDb();
  const currentSec = await getAdminSecurityConfig();
  const alertEmailPrimary =
    input.alertEmailPrimary !== undefined ? input.alertEmailPrimary.trim().toLowerCase() : currentSec.alertEmailPrimary;
  const alertEmailSecondary =
    input.alertEmailSecondary !== undefined ? input.alertEmailSecondary.trim().toLowerCase() : currentSec.alertEmailSecondary;
  const requireLoginApproval =
    input.requireLoginApproval !== undefined ? Boolean(input.requireLoginApproval) : currentSec.requireLoginApproval;

  if (alertEmailPrimary && !isValidEmail(alertEmailPrimary)) {
    return { ok: false, error: 'El correo principal de alertas no es válido.' };
  }
  if (alertEmailSecondary && !isValidEmail(alertEmailSecondary)) {
    return { ok: false, error: 'El segundo correo de alertas (respaldo / tía) no es válido.' };
  }
  if (requireLoginApproval && !alertEmailPrimary && !alertEmailSecondary) {
    return { ok: false, error: 'Ingresa al menos un correo de seguridad si deseas exigir aprobación al iniciar sesión.' };
  }

  const now = new Date().toISOString();
  const adminEmail = alertEmailPrimary || alertEmailSecondary || DEFAULT_ALERT_EMAIL_PRIMARY;

  if (input.newPin && input.newPin.trim().length > 0) {
    const pin = input.newPin.trim();
    if (!/^\d{4,6}$/.test(pin)) {
      return { ok: false, error: 'El PIN debe tener entre 4 y 6 dígitos numéricos.' };
    }
    const envPin = (process.env.ADMIN_PIN || '').trim();
    if (envPin.length > 0) {
      return { ok: false, error: 'El PIN está fijado en los secretos del servidor y no puede sobrescribirse desde la app.' };
    }
    const pinHash = hashPin(pin);
    db.prepare(
      'UPDATE spa_config SET reward_5_hearts = ?, reward_birthday = ?, welcome_message = ?, whatsapp_number = ?, whatsapp_template_welcome = ?, whatsapp_template_birthday = ?, whatsapp_template_reminder = ?, admin_email = ?, alert_email_primary = ?, alert_email_secondary = ?, require_login_approval = ?, services_json = ?, admin_pin_hash = ?, updated_at = ? WHERE id = 1'
    ).run(
      reward5,
      rewardBday,
      welcomeMessage,
      whatsappNumber,
      whatsappTemplateWelcome,
      whatsappTemplateBirthday,
      whatsappTemplateReminder,
      adminEmail,
      alertEmailPrimary,
      alertEmailSecondary,
      requireLoginApproval ? 1 : 0,
      JSON.stringify(services),
      pinHash,
      now
    );
  } else {
    db.prepare(
      'UPDATE spa_config SET reward_5_hearts = ?, reward_birthday = ?, welcome_message = ?, whatsapp_number = ?, whatsapp_template_welcome = ?, whatsapp_template_birthday = ?, whatsapp_template_reminder = ?, admin_email = ?, alert_email_primary = ?, alert_email_secondary = ?, require_login_approval = ?, services_json = ?, updated_at = ? WHERE id = 1'
    ).run(
      reward5,
      rewardBday,
      welcomeMessage,
      whatsappNumber,
      whatsappTemplateWelcome,
      whatsappTemplateBirthday,
      whatsappTemplateReminder,
      adminEmail,
      alertEmailPrimary,
      alertEmailSecondary,
      requireLoginApproval ? 1 : 0,
      JSON.stringify(services),
      now
    );
  }

  return { ok: true, config: await getPublicConfig() };
}

export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const db = await getDb();
  const nowMs = Date.now();
  const row = db
    .prepare('SELECT count, window_start, lock_until FROM security_rate_limits WHERE key = ?')
    .get(key) as { count: number; window_start: number; lock_until: number } | undefined;

  if (!row || nowMs - row.window_start >= windowMs) {
    db.prepare(
      `INSERT INTO security_rate_limits (key, count, window_start, lock_until, updated_at)
       VALUES (?, 1, ?, 0, ?)
       ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start, lock_until = 0, updated_at = excluded.updated_at`
    ).run(key, nowMs, new Date(nowMs).toISOString());
    return { allowed: true, retryAfterSec: 0 };
  }

  if (row.count >= maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((row.window_start + windowMs - nowMs) / 1000));
    return { allowed: false, retryAfterSec };
  }

  db.prepare('UPDATE security_rate_limits SET count = count + 1, updated_at = ? WHERE key = ?').run(
    new Date(nowMs).toISOString(),
    key
  );
  return { allowed: true, retryAfterSec: 0 };
}

export async function getFailedLoginState(ip: string): Promise<{ count: number; lockUntil: number }> {
  const db = await getDb();
  const key = `admin_fail:${ip}`;
  const nowMs = Date.now();
  const row = db
    .prepare('SELECT count, window_start, lock_until FROM security_rate_limits WHERE key = ?')
    .get(key) as { count: number; window_start: number; lock_until: number } | undefined;

  if (!row) return { count: 0, lockUntil: 0 };
  if (nowMs - row.window_start > 15 * 60_000 && row.lock_until <= nowMs) {
    return { count: 0, lockUntil: 0 };
  }
  return { count: Number(row.count || 0), lockUntil: Number(row.lock_until || 0) };
}

export async function recordFailedLoginAttempt(ip: string): Promise<{ count: number; lockUntil: number }> {
  const db = await getDb();
  const key = `admin_fail:${ip}`;
  const nowMs = Date.now();
  const existing = await getFailedLoginState(ip);
  const nextCount = existing.count + 1;
  const lockUntil = nextCount >= 5 ? nowMs + (nextCount >= 8 ? 5 * 60_000 : 60_000) : 0;

  db.prepare(
    `INSERT INTO security_rate_limits (key, count, window_start, lock_until, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = excluded.count,
       window_start = CASE WHEN ? - security_rate_limits.window_start > 900000 THEN excluded.window_start ELSE security_rate_limits.window_start END,
       lock_until = excluded.lock_until,
       updated_at = excluded.updated_at`
  ).run(key, nextCount, nowMs, lockUntil, new Date(nowMs).toISOString(), nowMs);

  return { count: nextCount, lockUntil };
}

export async function clearFailedLoginAttempts(ip: string): Promise<void> {
  const db = await getDb();
  db.prepare('DELETE FROM security_rate_limits WHERE key = ?').run(`admin_fail:${ip}`);
}

export async function createLoginRequest(input: {
  ipAddress: string;
  userAgent: string;
  deviceSummary: string;
  requestSecretHash: string;
  expiresAt: string;
}): Promise<PendingLoginRequest> {
  const db = await getDb();
  const id = `REQ-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO admin_login_requests (
      id, request_secret_hash, status, ip_address, user_agent, device_summary, approved_by, expires_at, decided_at, consumed_at, created_at
    ) VALUES (?, ?, 'pending', ?, ?, ?, NULL, ?, NULL, NULL, ?)`
  ).run(id, input.requestSecretHash, input.ipAddress, input.userAgent.slice(0, 300), input.deviceSummary, input.expiresAt, nowIso);

  return {
    id,
    status: 'pending',
    ipAddress: input.ipAddress,
    deviceSummary: input.deviceSummary,
    approvedBy: null,
    expiresAt: input.expiresAt,
    createdAt: nowIso,
  };
}

export async function getLoginRequestById(id: string): Promise<LoginRequestRecord | null> {
  const db = await getDb();
  const row = db.prepare('SELECT * FROM admin_login_requests WHERE id = ?').get(id) as
    | {
        id: string;
        request_secret_hash: string;
        status: 'pending' | 'approved' | 'rejected' | 'expired';
        ip_address: string;
        user_agent: string;
        device_summary: string;
        approved_by: string | null;
        expires_at: string;
        decided_at: string | null;
        consumed_at: string | null;
        created_at: string;
      }
    | undefined;
  if (!row) return null;

  let effectiveStatus = row.status;
  if (effectiveStatus === 'pending' && new Date(row.expires_at).getTime() <= Date.now()) {
    effectiveStatus = 'expired';
    db.prepare("UPDATE admin_login_requests SET status = 'expired' WHERE id = ? AND status = 'pending'").run(id);
  }

  return {
    id: row.id,
    requestSecretHash: row.request_secret_hash,
    status: effectiveStatus,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    deviceSummary: row.device_summary,
    approvedBy: row.approved_by,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
    createdAt: row.created_at,
  };
}

export async function decideLoginRequest(
  id: string,
  decision: 'approved' | 'rejected',
  actor: string
): Promise<
  | { ok: true; request: PendingLoginRequest }
  | { ok: false; reason: 'not_found' | 'expired' | 'already_decided'; request?: PendingLoginRequest }
> {
  const existing = await getLoginRequestById(id);
  if (!existing) return { ok: false, reason: 'not_found' };
  if (existing.status === 'expired') return { ok: false, reason: 'expired', request: existing };
  if (existing.status !== 'pending') return { ok: false, reason: 'already_decided', request: existing };

  const db = await getDb();
  const nowIso = new Date().toISOString();
  const res = db
    .prepare(
      "UPDATE admin_login_requests SET status = ?, approved_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'"
    )
    .run(decision, actor.trim().slice(0, 160), nowIso, id);

  if (res.changes === 0) {
    const latest = await getLoginRequestById(id);
    return { ok: false, reason: 'already_decided', request: latest || existing };
  }

  const updated = await getLoginRequestById(id);
  return { ok: true, request: updated! };
}

export async function consumeApprovedLoginRequest(id: string, requestSecretHash: string): Promise<boolean> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const res = db
    .prepare(
      "UPDATE admin_login_requests SET consumed_at = ? WHERE id = ? AND request_secret_hash = ? AND status = 'approved' AND consumed_at IS NULL AND expires_at > ?"
    )
    .run(nowIso, id, requestSecretHash, nowIso);
  return res.changes > 0;
}

export async function recordSecurityLog(input: {
  eventType: SecurityEventType;
  status: 'ok' | 'warning' | 'blocked' | 'pending';
  ipAddress: string;
  userAgent: string;
  deviceSummary: string;
  details: string;
  actor: string;
}): Promise<void> {
  const db = await getDb();
  const id = `SEC-${crypto.randomUUID()}`;
  db.prepare(
    `INSERT INTO security_logs (id, event_type, status, ip_address, user_agent, device_summary, details, actor, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.eventType,
    input.status,
    input.ipAddress.slice(0, 80),
    input.userAgent.slice(0, 300),
    input.deviceSummary.slice(0, 120),
    input.details.slice(0, 300),
    input.actor.slice(0, 160),
    new Date().toISOString()
  );
}

export async function listSecurityOverview(): Promise<AdminSecurityOverview> {
  const db = await getDb();
  const config = await getAdminSecurityConfig();
  const nowIso = new Date().toISOString();
  db.prepare("UPDATE admin_login_requests SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?").run(nowIso);

  const pendingRows = db
    .prepare(
      "SELECT id, status, ip_address, device_summary, approved_by, expires_at, created_at FROM admin_login_requests WHERE status = 'pending' ORDER BY created_at DESC LIMIT 20"
    )
    .all() as Array<{
    id: string;
    status: 'pending' | 'approved' | 'rejected' | 'expired';
    ip_address: string;
    device_summary: string;
    approved_by: string | null;
    expires_at: string;
    created_at: string;
  }>;

  const logRows = db
    .prepare(
      'SELECT id, event_type, status, ip_address, user_agent, device_summary, details, actor, created_at FROM security_logs ORDER BY created_at DESC LIMIT 80'
    )
    .all() as Array<{
    id: string;
    event_type: SecurityEventType;
    status: 'ok' | 'warning' | 'blocked' | 'pending';
    ip_address: string;
    user_agent: string;
    device_summary: string;
    details: string;
    actor: string;
    created_at: string;
  }>;

  return {
    config,
    pendingRequests: pendingRows.map((r) => ({
      id: r.id,
      status: r.status,
      ipAddress: r.ip_address,
      deviceSummary: r.device_summary,
      approvedBy: r.approved_by,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
    })),
    logs: logRows.map((l): SecurityLogEntry => ({
      id: l.id,
      eventType: l.event_type,
      status: l.status,
      ipAddress: l.ip_address,
      userAgent: l.user_agent,
      deviceSummary: l.device_summary,
      details: l.details,
      actor: l.actor,
      createdAt: l.created_at,
    })),
  };
}

export async function findClientPublicByQuery(rawQuery: string): Promise<ClientCardData | null> {
  const cleanCedula = normalizeCedula(rawQuery);
  const cleanPhone = normalizePhone(rawQuery);
  if (!cleanCedula && !cleanPhone) return null;

  const db = await getDb();
  const row = db
    .prepare('SELECT * FROM clientes WHERE cedula = ? OR celular = ? LIMIT 1')
    .get(cleanCedula || '__none__', cleanPhone || '__none__') as RawClientRow | undefined;

  return row ? toClientCardDataSync(db, row) : null;
}

export async function getClientPublicById(id: string): Promise<ClientCardData | null> {
  const db = await getDb();
  const row = db.prepare('SELECT * FROM clientes WHERE id = ? LIMIT 1').get(id) as RawClientRow | undefined;
  return row ? toClientCardDataSync(db, row) : null;
}

export async function getClientAdminById(id: string): Promise<ClientAdminRecord | null> {
  const db = await getDb();
  const row = db.prepare('SELECT * FROM clientes WHERE id = ? LIMIT 1').get(id) as RawClientRow | undefined;
  return row ? toClientAdminRecordSync(db, row) : null;
}

export async function listClientsAdmin(search: string): Promise<ClientAdminRecord[]> {
  const db = await getDb();
  const q = search.trim();
  let rows: RawClientRow[];
  if (!q) {
    rows = db.prepare('SELECT * FROM clientes ORDER BY updated_at DESC LIMIT 250').all() as unknown as RawClientRow[];
  } else {
    const likeName = `%${q}%`;
    const likeCedula = `%${normalizeCedula(q) || q}%`;
    const likePhone = `%${normalizePhone(q) || q}%`;
    rows = db
      .prepare(
        `SELECT * FROM clientes
         WHERE nombre LIKE ? COLLATE NOCASE
            OR cedula LIKE ?
            OR celular LIKE ?
         ORDER BY updated_at DESC
         LIMIT 100`
      )
      .all(likeName, likeCedula, likePhone) as unknown as RawClientRow[];
  }
  return rows.map((r) => toClientAdminRecordSync(db, r));
}

export async function getAdminDashboardStats(): Promise<AdminDashboardStats> {
  const db = await getDb();
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

  const heartsRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM movimientos WHERE delta = 1 AND created_at >= ?')
    .get(startOfDay) as { cnt?: number } | undefined;

  const birthdaysRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM clientes WHERE birth_month = ?')
    .get(currentMonth) as { cnt?: number } | undefined;

  const rewardReadyRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM clientes WHERE corazones >= 10')
    .get() as { cnt?: number } | undefined;

  return {
    heartsToday: Number(heartsRow?.cnt ?? 0),
    birthdaysThisMonth: Number(birthdaysRow?.cnt ?? 0),
    clientsWithRewardReady: Number(rewardReadyRow?.cnt ?? 0),
  };
}

export async function registerClient(input: {
  nombre: string;
  cedula: string;
  celular: string;
  birthDay: number;
  birthMonth: number;
  birthYear: number | null;
}): Promise<{ ok: true; client: ClientCardData } | { ok: false; error: string; status: number }> {
  const nombre = input.nombre.trim().replace(/\s+/g, ' ');
  const cedula = normalizeCedula(input.cedula);
  const celular = normalizePhone(input.celular);

  if (nombre.length < 2 || nombre.length > 80) {
    return { ok: false, error: 'Ingresa tu nombre completo (entre 2 y 80 caracteres).', status: 400 };
  }
  if (cedula.length < 4 || cedula.length > 20) {
    return { ok: false, error: 'Ingresa un número de cédula válido (mínimo 4 caracteres).', status: 400 };
  }
  if (celular.length < 7 || celular.length > 15) {
    return { ok: false, error: 'Ingresa un número de celular válido (entre 7 y 15 dígitos).', status: 400 };
  }

  const dateErr = validateBirthDate(input.birthDay, input.birthMonth, input.birthYear);
  if (dateErr) {
    return { ok: false, error: dateErr, status: 400 };
  }

  const db = await getDb();
  const dupCedula = db.prepare('SELECT id FROM clientes WHERE cedula = ?').get(cedula);
  if (dupCedula) {
    return { ok: false, error: 'Ya existe una tarjeta registrada con esa cédula. Búscala arriba para ver tus corazones.', status: 409 };
  }
  const dupPhone = db.prepare('SELECT id FROM clientes WHERE celular = ?').get(celular);
  if (dupPhone) {
    return { ok: false, error: 'Ya existe una tarjeta registrada con ese celular. Búscala arriba para ver tus corazones.', status: 409 };
  }

  let id = generateShortCardId();
  for (let attempt = 0; attempt < 5; attempt++) {
    const dupId = db.prepare('SELECT 1 FROM clientes WHERE id = ?').get(id);
    if (!dupId) break;
    id = generateShortCardId();
  }
  const now = new Date().toISOString();
  const fechaNac = formatFechaNacimiento(input.birthDay, input.birthMonth, input.birthYear);

  db.prepare(
    `INSERT INTO clientes (
      id, nombre, cedula, celular, fecha_nacimiento, birth_day, birth_month, birth_year,
      corazones, tarjetas_completadas, ultimo_anio_regalo_cumpleanos, last_heart_awarded_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, NULL, 0, ?, ?)`
  ).run(id, nombre, cedula, celular, fechaNac, input.birthDay, input.birthMonth, input.birthYear, now, now);

  const created = await getClientPublicById(id);
  if (!created) {
    return { ok: false, error: 'No se pudo completar el registro.', status: 500 };
  }
  return { ok: true, client: created };
}

export async function updateClientByAdmin(
  id: string,
  input: {
    nombre: string;
    cedula: string;
    celular: string;
    birthDay: number;
    birthMonth: number;
    birthYear: number | null;
  }
): Promise<{ ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number }> {
  const db = await getDb();
  const existing = db.prepare('SELECT * FROM clientes WHERE id = ?').get(id) as RawClientRow | undefined;
  if (!existing) {
    return { ok: false, error: 'Clienta no encontrada.', status: 404 };
  }

  const nombre = input.nombre.trim().replace(/\s+/g, ' ');
  const cedula = normalizeCedula(input.cedula);
  const celular = normalizePhone(input.celular);

  if (nombre.length < 2 || nombre.length > 80) {
    return { ok: false, error: 'El nombre debe tener entre 2 y 80 caracteres.', status: 400 };
  }
  if (cedula.length < 4 || cedula.length > 20) {
    return { ok: false, error: 'Número de cédula inválido.', status: 400 };
  }
  if (celular.length < 7 || celular.length > 15) {
    return { ok: false, error: 'Número de celular inválido.', status: 400 };
  }

  const dateErr = validateBirthDate(input.birthDay, input.birthMonth, input.birthYear);
  if (dateErr) {
    return { ok: false, error: dateErr, status: 400 };
  }

  const dupCedula = db.prepare('SELECT id FROM clientes WHERE cedula = ? AND id != ?').get(cedula, id);
  if (dupCedula) {
    return { ok: false, error: 'Otra clienta ya tiene esa cédula registrada.', status: 409 };
  }
  const dupPhone = db.prepare('SELECT id FROM clientes WHERE celular = ? AND id != ?').get(celular, id);
  if (dupPhone) {
    return { ok: false, error: 'Otra clienta ya tiene ese celular registrado.', status: 409 };
  }

  const now = new Date().toISOString();
  const fechaNac = formatFechaNacimiento(input.birthDay, input.birthMonth, input.birthYear);

  db.prepare(
    `UPDATE clientes
     SET nombre = ?, cedula = ?, celular = ?, fecha_nacimiento = ?, birth_day = ?, birth_month = ?, birth_year = ?, updated_at = ?
     WHERE id = ?`
  ).run(nombre, cedula, celular, fechaNac, input.birthDay, input.birthMonth, input.birthYear, now, id);

  const updated = await getClientAdminById(id);
  if (!updated) {
    return { ok: false, error: 'Error al recargar la clienta.', status: 500 };
  }
  return { ok: true, client: updated };
}

export async function adjustClientHearts(
  id: string,
  delta: 1 | -1,
  servicio: string | null,
  nota: string | null,
  adminActor: string
): Promise<{ ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number }> {
  const db = await getDb();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const client = db.prepare('SELECT * FROM clientes WHERE id = ?').get(id) as RawClientRow | undefined;
    if (!client) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'Clienta no encontrada.', status: 404 };
    }

    if (delta === 1) {
      if (nowMs - client.last_heart_awarded_at < 5000) {
        db.exec('ROLLBACK');
        return {
          ok: false,
          error: 'Espera 5 segundos antes de sumar otro corazón para evitar clics dobles.',
          status: 429,
        };
      }
      if (client.corazones >= 10) {
        db.exec('ROLLBACK');
        return {
          ok: false,
          error: 'La tarjeta ya tiene 10/10 corazones. Canjea el premio primero para iniciar una nueva tarjeta.',
          status: 400,
        };
      }
    } else if (client.corazones <= 0) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'La clienta ya tiene 0 corazones.', status: 400 };
    }

    const nextHearts = client.corazones + delta;
    const nextAwardTs = delta === 1 ? nowMs : client.last_heart_awarded_at;

    db.prepare('UPDATE clientes SET corazones = ?, last_heart_awarded_at = ?, updated_at = ? WHERE id = ?').run(
      nextHearts,
      nextAwardTs,
      nowIso,
      id
    );

    const movId = `MOV-${crypto.randomUUID()}`;
    const cleanServicio = servicio ? servicio.trim().slice(0, 60) : null;
    const cleanNota = nota ? nota.trim().slice(0, 120) : null;

    db.prepare(
      `INSERT INTO movimientos (id, cliente_id, cliente_nombre, delta, servicio, corazones_despues, nota, admin_actor, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(movId, id, client.nombre, delta, cleanServicio, nextHearts, cleanNota, adminActor, nowIso);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = await getClientAdminById(id);
  if (!updated) {
    return { ok: false, error: 'Error al actualizar tarjeta.', status: 500 };
  }
  return { ok: true, client: updated };
}

export async function redeemFiveHeartsReward(
  id: string,
  adminActor: string
): Promise<{ ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number }> {
  const db = await getDb();
  const now = new Date();
  const nowIso = now.toISOString();
  const currentYear = now.getFullYear();
  const config = await getPublicConfig();

  db.exec('BEGIN IMMEDIATE');
  try {
    const client = db.prepare('SELECT * FROM clientes WHERE id = ?').get(id) as RawClientRow | undefined;
    if (!client) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'Clienta no encontrada.', status: 404 };
    }
    if (client.corazones < 10) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'La clienta debe tener 10/10 corazones para canjear el premio.', status: 400 };
    }

    const nextCompleted = client.tarjetas_completadas + 1;
    db.prepare('UPDATE clientes SET corazones = 1, tarjetas_completadas = ?, updated_at = ? WHERE id = ?').run(
      nextCompleted,
      nowIso,
      id
    );

    const canjeId = `CNJ-${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO canjes (id, cliente_id, cliente_nombre, tipo, descripcion_premio, anio, tarjetas_completadas_despues, admin_actor, created_at)
       VALUES (?, ?, ?, 'premio_5_corazones', ?, ?, ?, ?, ?)`
    ).run(canjeId, id, client.nombre, config.reward5Hearts.trim() || 'Premio 10 corazones', currentYear, nextCompleted, adminActor, nowIso);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = await getClientAdminById(id);
  if (!updated) {
    return { ok: false, error: 'Error al canjear premio.', status: 500 };
  }
  return { ok: true, client: updated };
}

export async function redeemBirthdayGift(
  id: string,
  adminActor: string
): Promise<{ ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number }> {
  const db = await getDb();
  const now = new Date();
  const nowIso = now.toISOString();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const config = await getPublicConfig();

  db.exec('BEGIN IMMEDIATE');
  try {
    const client = db.prepare('SELECT * FROM clientes WHERE id = ?').get(id) as RawClientRow | undefined;
    if (!client) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'Clienta no encontrada.', status: 404 };
    }
    if (client.birth_month !== currentMonth) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'El regalo de cumpleaños solo está disponible durante el mes de nacimiento de la clienta.', status: 400 };
    }
    if (client.ultimo_anio_regalo_cumpleanos === currentYear) {
      db.exec('ROLLBACK');
      return { ok: false, error: `El regalo de cumpleaños del año ${currentYear} ya fue canjeado.`, status: 409 };
    }

    db.prepare('UPDATE clientes SET ultimo_anio_regalo_cumpleanos = ?, updated_at = ? WHERE id = ?').run(
      currentYear,
      nowIso,
      id
    );

    const canjeId = `BDY-${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO canjes (id, cliente_id, cliente_nombre, tipo, descripcion_premio, anio, tarjetas_completadas_despues, admin_actor, created_at)
       VALUES (?, ?, ?, 'regalo_cumpleanos', ?, ?, ?, ?, ?)`
    ).run(
      canjeId,
      id,
      client.nombre,
      config.rewardBirthday.trim() || 'Regalo de cumpleaños',
      currentYear,
      client.tarjetas_completadas,
      adminActor,
      nowIso
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = await getClientAdminById(id);
  if (!updated) {
    return { ok: false, error: 'Error al canjear regalo de cumpleaños.', status: 500 };
  }
  return { ok: true, client: updated };
}

export async function listBirthdaysCurrentMonth(): Promise<BirthdayClientRecord[]> {
  const db = await getDb();
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  const rows = db
    .prepare(
      `SELECT c.id,
              (SELECT COUNT(*) FROM clientes c2 WHERE c2.rowid <= c.rowid) AS member_number,
              c.nombre, c.cedula, c.celular, c.birth_day, c.birth_month, c.birth_year,
              c.corazones, c.tarjetas_completadas, c.ultimo_anio_regalo_cumpleanos
       FROM clientes c
       WHERE c.birth_month = ?
       ORDER BY c.birth_day ASC, c.nombre ASC`
    )
    .all(currentMonth) as Array<{
    id: string;
    member_number: number;
    nombre: string;
    cedula: string;
    celular: string;
    birth_day: number;
    birth_month: number;
    birth_year: number | null;
    corazones: number;
    tarjetas_completadas: number;
    ultimo_anio_regalo_cumpleanos: number | null;
  }>;

  return rows.map((r) => ({
    id: r.id,
    memberNumber: Math.max(1, Number(r.member_number ?? 1)),
    nombre: r.nombre,
    cedula: r.cedula,
    celular: r.celular,
    birthDay: r.birth_day,
    birthMonth: r.birth_month,
    birthYear: r.birth_year,
    corazones: r.corazones,
    tarjetasCompletadas: r.tarjetas_completadas,
    ultimoAnioRegaloCumpleanos: r.ultimo_anio_regalo_cumpleanos,
    birthdayGiftRedeemedThisYear: r.ultimo_anio_regalo_cumpleanos === currentYear,
  }));
}

export async function listAuditEntries(filter: 'all' | 'movimientos' | 'canjes'): Promise<AuditEntry[]> {
  const db = await getDb();
  const entries: AuditEntry[] = [];

  if (filter === 'all' || filter === 'movimientos') {
    const movs = db
      .prepare('SELECT * FROM movimientos ORDER BY created_at DESC LIMIT 100')
      .all() as Array<{
      id: string;
      cliente_id: string;
      cliente_nombre: string;
      delta: number;
      servicio: string | null;
      corazones_despues: number;
      nota: string | null;
      admin_actor: string;
      created_at: string;
    }>;

    for (const m of movs) {
      entries.push({
        id: m.id,
        recordKind: 'movimiento',
        clienteId: m.cliente_id,
        clienteNombre: m.cliente_nombre,
        delta: m.delta,
        servicio: m.servicio,
        corazonesDespues: m.corazones_despues,
        nota: m.nota,
        adminActor: m.admin_actor,
        createdAt: m.created_at,
      });
    }
  }

  if (filter === 'all' || filter === 'canjes') {
    const redemptions = db
      .prepare('SELECT * FROM canjes ORDER BY created_at DESC LIMIT 100')
      .all() as Array<{
      id: string;
      cliente_id: string;
      cliente_nombre: string;
      tipo: 'premio_5_corazones' | 'regalo_cumpleanos';
      descripcion_premio: string;
      anio: number;
      tarjetas_completadas_despues: number;
      admin_actor: string;
      created_at: string;
    }>;

    for (const r of redemptions) {
      entries.push({
        id: r.id,
        recordKind: 'canje',
        clienteId: r.cliente_id,
        clienteNombre: r.cliente_nombre,
        tipo: r.tipo,
        descripcionPremio: r.descripcion_premio,
        anio: r.anio,
        tarjetasCompletadasDespues: r.tarjetas_completadas_despues,
        adminActor: r.admin_actor,
        createdAt: r.created_at,
      });
    }
  }

  entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return entries.slice(0, 120);
}
