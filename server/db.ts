import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AdminDashboardStats,
  AuditEntry,
  BirthdayClientRecord,
  ClientAdminRecord,
  ClientCardData,
  ClientHistoryEntry,
  SpaConfigPublic,
} from '../src/types.ts';

const DB_PATH = path.resolve(process.cwd(), 'marobel.db');
const db = new DatabaseSync(DB_PATH);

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
    corazones INTEGER NOT NULL DEFAULT 0 CHECK (corazones >= 0 AND corazones <= 5),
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
    corazones_despues INTEGER NOT NULL CHECK (corazones_despues >= 0 AND corazones_despues <= 5),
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
    reward_5_hearts TEXT NOT NULL,
    reward_birthday TEXT NOT NULL,
    services_json TEXT NOT NULL,
    admin_email TEXT NOT NULL,
    admin_pin_hash TEXT,
    whatsapp_number TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );
`);

// Safe additive migration for existing marobel.db files
const spaConfigCols = db.prepare('PRAGMA table_info(spa_config)').all() as Array<{ name: string }>;
if (!spaConfigCols.some((c) => c.name === 'whatsapp_number')) {
  db.exec("ALTER TABLE spa_config ADD COLUMN whatsapp_number TEXT NOT NULL DEFAULT ''");
}

const DEFAULT_SERVICES = [
  'Uñas',
  'Cabello',
  'Cejas/Pestañas',
  'Limpieza Facial',
  'Masaje',
  'Producto',
];

const existingConfig = db.prepare('SELECT id FROM spa_config WHERE id = 1').get();
if (!existingConfig) {
  db.prepare(
    `INSERT INTO spa_config (
      id, spa_name, reward_5_hearts, reward_birthday, services_json, admin_email, admin_pin_hash, whatsapp_number, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    1,
    'Marobel Studio',
    'Servicio de Manicure Spa o 50% de descuento en tu ritual favorito',
    'Ritual facial hidratante express de cortesía en tu mes especial',
    JSON.stringify(DEFAULT_SERVICES),
    'adridel2300@gmail.com',
    null,
    '',
    new Date().toISOString()
  );
}

interface ClienteRow {
  id: string;
  nombre: string;
  cedula: string;
  celular: string;
  fecha_nacimiento: string;
  birth_day: number;
  birth_month: number;
  birth_year: number | null;
  corazones: number;
  tarjetas_completadas: number;
  ultimo_anio_regalo_cumpleanos: number | null;
  last_heart_awarded_at: number;
  created_at: string;
  updated_at: string;
}

interface ConfigRow {
  id: number;
  spa_name: string;
  reward_5_hearts: string;
  reward_birthday: string;
  services_json: string;
  admin_email: string;
  admin_pin_hash: string | null;
  whatsapp_number: string;
  updated_at: string;
}

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export function normalizeDigits(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

export function normalizeCedula(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizePhone(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

export function validateBirthDate(day: number, month: number, year: number | null): string | null {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return 'Selecciona un mes de nacimiento válido.';
  }
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    return 'Selecciona un día de nacimiento válido.';
  }
  const maxDaysInMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (day > maxDaysInMonth) {
    return `El mes de ${MONTH_NAMES_ES[month - 1]} tiene máximo ${maxDaysInMonth} días.`;
  }
  if (year !== null) {
    const currentYear = new Date().getFullYear();
    if (!Number.isInteger(year) || year < 1920 || year > currentYear) {
      return 'Ingresa un año de nacimiento válido o déjalo vacío.';
    }
    if (month === 2 && day === 29) {
      const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
      if (!isLeap) {
        return `El año ${year} no es bisiesto para el 29 de febrero.`;
      }
    }
  }
  return null;
}

function formatFechaNacimiento(day: number, month: number, year: number | null): string {
  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  return year ? `${dd}/${mm}/${year}` : `${dd}/${mm}`;
}

function formatFechaLabel(day: number, month: number): string {
  return `${day} de ${MONTH_NAMES_ES[month - 1]}`;
}

export function getPublicConfig(): SpaConfigPublic {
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
    reward5Hearts: row.reward_5_hearts,
    rewardBirthday: row.reward_birthday,
    whatsappNumber: row.whatsapp_number || '',
    services,
  };
}

export function getAdminAuthMeta(): { pinConfigured: boolean; envPinActive: boolean; adminEmail: string } {
  const row = db.prepare('SELECT admin_email, admin_pin_hash FROM spa_config WHERE id = 1').get() as {
    admin_email: string;
    admin_pin_hash: string | null;
  };
  const envPin = (process.env.ADMIN_PIN || '').trim();
  return {
    pinConfigured: envPin.length > 0 || Boolean(row.admin_pin_hash),
    envPinActive: envPin.length > 0,
    adminEmail: row.admin_email,
  };
}

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPinHash(pin: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(pin, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function claimInitialPin(pin: string): { ok: true } | { ok: false; error: string; status: number } {
  const envPin = (process.env.ADMIN_PIN || '').trim();
  if (envPin.length > 0) {
    return { ok: false, error: 'El PIN administrativo ya está configurado por variable de entorno.', status: 409 };
  }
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

export function verifyAdminPin(pin: string): boolean {
  const envPin = (process.env.ADMIN_PIN || '').trim();
  if (envPin.length > 0) {
    const a = crypto.createHash('sha256').update(pin).digest();
    const b = crypto.createHash('sha256').update(envPin).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const row = db.prepare('SELECT admin_pin_hash FROM spa_config WHERE id = 1').get() as {
    admin_pin_hash: string | null;
  };
  if (!row.admin_pin_hash) return false;
  return verifyPinHash(pin, row.admin_pin_hash);
}

export function updateSpaConfig(input: {
  reward5Hearts: string;
  rewardBirthday: string;
  whatsappNumber?: string;
  services: string[];
  newPin?: string;
}): { ok: true; config: SpaConfigPublic } | { ok: false; error: string } {
  const reward5 = input.reward5Hearts.trim();
  const rewardBday = input.rewardBirthday.trim();
  const whatsappNumber = normalizePhone(input.whatsappNumber ?? '');
  const services = input.services.map((s) => s.trim()).filter((s) => s.length > 0).slice(0, 12);

  if (reward5.length < 3 || reward5.length > 180) {
    return { ok: false, error: 'La descripción del premio de 5 corazones debe tener entre 3 y 180 caracteres.' };
  }
  if (rewardBday.length < 3 || rewardBday.length > 180) {
    return { ok: false, error: 'La descripción del regalo de cumpleaños debe tener entre 3 y 180 caracteres.' };
  }
  if (whatsappNumber.length > 0 && (whatsappNumber.length < 7 || whatsappNumber.length > 15)) {
    return { ok: false, error: 'El número de WhatsApp del spa debe tener entre 7 y 15 dígitos (incluye el código de país, ej. 573001234567).' };
  }
  if (services.length === 0) {
    return { ok: false, error: 'Agrega al menos un servicio disponible.' };
  }

  const now = new Date().toISOString();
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
      'UPDATE spa_config SET reward_5_hearts = ?, reward_birthday = ?, whatsapp_number = ?, services_json = ?, admin_pin_hash = ?, updated_at = ? WHERE id = 1'
    ).run(reward5, rewardBday, whatsappNumber, JSON.stringify(services), pinHash, now);
  } else {
    db.prepare(
      'UPDATE spa_config SET reward_5_hearts = ?, reward_birthday = ?, whatsapp_number = ?, services_json = ?, updated_at = ? WHERE id = 1'
    ).run(reward5, rewardBday, whatsappNumber, JSON.stringify(services), now);
  }

  return { ok: true, config: getPublicConfig() };
}

function getClientHistory(clienteId: string): ClientHistoryEntry[] {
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

  const entries: ClientHistoryEntry[] = [
    ...movs.map((m) => ({
      id: m.id,
      entryType: 'heart' as const,
      delta: m.delta,
      servicio: m.servicio,
      descripcion:
        m.delta > 0
          ? m.servicio
            ? `+1 corazón · ${m.servicio}`
            : '+1 corazón por visita'
          : m.nota
            ? `-1 corazón · ${m.nota}`
            : '-1 corazón · Ajuste administrativo',
      createdAt: m.created_at,
    })),
    ...redemptions.map((r) => ({
      id: r.id,
      entryType: r.tipo === 'regalo_cumpleanos' ? ('birthday' as const) : ('reward' as const),
      servicio: null,
      descripcion:
        r.tipo === 'regalo_cumpleanos'
          ? `Regalo de cumpleaños ${r.anio} canjeado · ${r.descripcion_premio}`
          : `Premio de 5 corazones canjeado · ${r.descripcion_premio}`,
      createdAt: r.created_at,
    })),
  ];

  entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return entries.slice(0, 30);
}

function getMemberNumber(clienteId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM clientes
       WHERE rowid <= COALESCE((SELECT rowid FROM clientes WHERE id = ?), 0)`
    )
    .get(clienteId) as { cnt?: number } | undefined;
  return Math.max(1, Number(row?.cnt ?? 1));
}

function getClientLastVisitAt(clienteId: string, fallbackCreatedAt: string): string {
  const row = db
    .prepare(
      `SELECT MAX(created_at) AS last_at
       FROM movimientos
       WHERE cliente_id = ? AND delta = 1`
    )
    .get(clienteId) as { last_at?: string | null } | undefined;
  return row?.last_at || fallbackCreatedAt;
}

function toClientCardData(row: ClienteRow): ClientCardData {
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const isBirthdayMonth = row.birth_month === currentMonth;
  const redeemedThisYear = row.ultimo_anio_regalo_cumpleanos === currentYear;

  return {
    id: row.id,
    memberNumber: getMemberNumber(row.id),
    nombre: row.nombre,
    cedula: row.cedula,
    birthDay: row.birth_day,
    birthMonth: row.birth_month,
    fechaNacimientoLabel: formatFechaLabel(row.birth_day, row.birth_month),
    corazones: row.corazones,
    tarjetasCompletadas: row.tarjetas_completadas,
    ultimoAnioRegaloCumpleanos: row.ultimo_anio_regalo_cumpleanos,
    isBirthdayMonth,
    birthdayGiftAvailable: isBirthdayMonth && !redeemedThisYear,
    birthdayGiftRedeemedThisYear: isBirthdayMonth && redeemedThisYear,
    lastVisitAt: getClientLastVisitAt(row.id, row.created_at),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    history: getClientHistory(row.id),
  };
}

function toClientAdminRecord(row: ClienteRow): ClientAdminRecord {
  return {
    ...toClientCardData(row),
    celular: row.celular,
    birthYear: row.birth_year,
  };
}

export function findClientPublicByQuery(rawQuery: string): ClientCardData | null {
  const cleanCedula = normalizeCedula(rawQuery);
  const cleanPhone = normalizePhone(rawQuery);
  if (!cleanCedula && !cleanPhone) return null;

  const row = db
    .prepare('SELECT * FROM clientes WHERE cedula = ? OR celular = ? LIMIT 1')
    .get(cleanCedula || '__none__', cleanPhone || '__none__') as ClienteRow | undefined;

  return row ? toClientCardData(row) : null;
}

export function getClientPublicById(id: string): ClientCardData | null {
  const row = db.prepare('SELECT * FROM clientes WHERE id = ? LIMIT 1').get(id) as ClienteRow | undefined;
  return row ? toClientCardData(row) : null;
}

export function getClientAdminById(id: string): ClientAdminRecord | null {
  const row = db.prepare('SELECT * FROM clientes WHERE id = ? LIMIT 1').get(id) as ClienteRow | undefined;
  return row ? toClientAdminRecord(row) : null;
}

export function listClientsAdmin(search: string): ClientAdminRecord[] {
  const q = search.trim();
  let rows: ClienteRow[];
  if (!q) {
    rows = db.prepare('SELECT * FROM clientes ORDER BY updated_at DESC LIMIT 250').all() as unknown as ClienteRow[];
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
      .all(likeName, likeCedula, likePhone) as unknown as ClienteRow[];
  }
  return rows.map(toClientAdminRecord);
}

export function getAdminDashboardStats(): AdminDashboardStats {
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
    .prepare('SELECT COUNT(*) AS cnt FROM clientes WHERE corazones >= 5')
    .get() as { cnt?: number } | undefined;

  return {
    heartsToday: Number(heartsRow?.cnt ?? 0),
    birthdaysThisMonth: Number(birthdaysRow?.cnt ?? 0),
    clientsWithRewardReady: Number(rewardReadyRow?.cnt ?? 0),
  };
}

export function registerClient(input: {
  nombre: string;
  cedula: string;
  celular: string;
  birthDay: number;
  birthMonth: number;
  birthYear: number | null;
}): { ok: true; client: ClientCardData } | { ok: false; error: string; status: number } {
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

  const dupCedula = db.prepare('SELECT id FROM clientes WHERE cedula = ?').get(cedula);
  if (dupCedula) {
    return { ok: false, error: 'Ya existe una tarjeta registrada con esa cédula. Búscala arriba para ver tus corazones.', status: 409 };
  }
  const dupPhone = db.prepare('SELECT id FROM clientes WHERE celular = ?').get(celular);
  if (dupPhone) {
    return { ok: false, error: 'Ya existe una tarjeta registrada con ese celular. Búscala arriba para ver tus corazones.', status: 409 };
  }

  const id = `MRB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const fechaNac = formatFechaNacimiento(input.birthDay, input.birthMonth, input.birthYear);

  db.prepare(
    `INSERT INTO clientes (
      id, nombre, cedula, celular, fecha_nacimiento, birth_day, birth_month, birth_year,
      corazones, tarjetas_completadas, ultimo_anio_regalo_cumpleanos, last_heart_awarded_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, 0, ?, ?)`
  ).run(id, nombre, cedula, celular, fechaNac, input.birthDay, input.birthMonth, input.birthYear, now, now);

  const created = getClientPublicById(id);
  if (!created) {
    return { ok: false, error: 'No se pudo completar el registro.', status: 500 };
  }
  return { ok: true, client: created };
}

export function updateClientByAdmin(
  id: string,
  input: {
    nombre: string;
    cedula: string;
    celular: string;
    birthDay: number;
    birthMonth: number;
    birthYear: number | null;
  }
): { ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number } {
  const existing = db.prepare('SELECT * FROM clientes WHERE id = ?').get(id) as ClienteRow | undefined;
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

  const updated = getClientAdminById(id);
  if (!updated) {
    return { ok: false, error: 'Error al recargar la clienta.', status: 500 };
  }
  return { ok: true, client: updated };
}

export function adjustClientHearts(
  id: string,
  delta: 1 | -1,
  servicio: string | null,
  nota: string | null,
  adminActor: string
): { ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number } {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const client = db.prepare('SELECT * FROM clientes WHERE id = ?').get(id) as ClienteRow | undefined;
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
      if (client.corazones >= 5) {
        db.exec('ROLLBACK');
        return {
          ok: false,
          error: 'La tarjeta ya tiene 5/5 corazones. Canjea el premio primero para iniciar una nueva tarjeta.',
          status: 400,
        };
      }
    } else {
      if (client.corazones <= 0) {
        db.exec('ROLLBACK');
        return { ok: false, error: 'La clienta ya tiene 0 corazones.', status: 400 };
      }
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

  const updated = getClientAdminById(id);
  if (!updated) {
    return { ok: false, error: 'Error al actualizar tarjeta.', status: 500 };
  }
  return { ok: true, client: updated };
}

export function redeemFiveHeartsReward(
  id: string,
  adminActor: string
): { ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number } {
  const now = new Date();
  const nowIso = now.toISOString();
  const currentYear = now.getFullYear();
  const config = getPublicConfig();

  db.exec('BEGIN IMMEDIATE');
  try {
    const client = db.prepare('SELECT * FROM clientes WHERE id = ?').get(id) as ClienteRow | undefined;
    if (!client) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'Clienta no encontrada.', status: 404 };
    }
    if (client.corazones < 5) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'La clienta debe tener 5/5 corazones para canjear el premio.', status: 400 };
    }

    const nextCompleted = client.tarjetas_completadas + 1;
    db.prepare('UPDATE clientes SET corazones = 0, tarjetas_completadas = ?, updated_at = ? WHERE id = ?').run(
      nextCompleted,
      nowIso,
      id
    );

    const canjeId = `CNJ-${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO canjes (id, cliente_id, cliente_nombre, tipo, descripcion_premio, anio, tarjetas_completadas_despues, admin_actor, created_at)
       VALUES (?, ?, ?, 'premio_5_corazones', ?, ?, ?, ?, ?)`
    ).run(canjeId, id, client.nombre, config.reward5Hearts, currentYear, nextCompleted, adminActor, nowIso);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = getClientAdminById(id);
  if (!updated) {
    return { ok: false, error: 'Error al canjear premio.', status: 500 };
  }
  return { ok: true, client: updated };
}

export function redeemBirthdayGift(
  id: string,
  adminActor: string
): { ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number } {
  const now = new Date();
  const nowIso = now.toISOString();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const config = getPublicConfig();

  db.exec('BEGIN IMMEDIATE');
  try {
    const client = db.prepare('SELECT * FROM clientes WHERE id = ?').get(id) as ClienteRow | undefined;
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
      config.rewardBirthday,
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

  const updated = getClientAdminById(id);
  if (!updated) {
    return { ok: false, error: 'Error al canjear regalo de cumpleaños.', status: 500 };
  }
  return { ok: true, client: updated };
}

export function listBirthdaysCurrentMonth(): BirthdayClientRecord[] {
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

export function listAuditEntries(filter: 'all' | 'movimientos' | 'canjes'): AuditEntry[] {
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
