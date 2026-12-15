import crypto from 'node:crypto';
import type { ClientCardData, ClientHistoryEntry } from '../src/types.ts';

export class StoreConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StoreConfigurationError';
  }
}

export const DEFAULT_SERVICES = [
  'Uñas',
  'Cabello',
  'Cejas',
  'Pestañas',
  'Limpieza Facial',
  'Masaje',
  'Makeup',
];

export const LEGACY_DEFAULT_REWARD_5_HEARTS =
  'Servicio de Manicure Spa o 50% de descuento en tu ritual favorito';

export const LEGACY_DEFAULT_REWARD_BIRTHDAY =
  'Ritual facial hidratante express de cortesía en tu mes especial';

export const LEGACY_DEFAULT_WHATSAPP_TEMPLATE_WELCOME =
  '¡Bienvenida a {spaName}, {nombre}! Ya está activa tu tarjeta digital de fidelidad. Con cada visita sumas un corazón y al completar 10 recibes: {reward}. ¡Te esperamos pronto!';

export const LEGACY_DEFAULT_WHATSAPP_TEMPLATE_BIRTHDAY =
  '¡Feliz cumpleaños, {nombre}! En {spaName} queremos celebrar contigo tu mes especial. Tienes disponible tu regalo de cumpleaños: {reward}. Escríbenos para agendar tu cita y consentirte.';

export const LEGACY_DEFAULT_WHATSAPP_TEMPLATE_REMINDER =
  'Hola {nombre}, gracias por preferir {spaName}. ¡Te esperamos pronto!';

export function stripLegacyMessage(value: string | null | undefined, legacyValue: string): string {
  const clean = (value ?? '').trim();
  return clean === legacyValue ? '' : (value ?? '');
}

const WELCOME_ENVELOPE_PREFIX = '{"__v":2,';

export function decodeWelcomeEnvelope(raw: string | null | undefined): {
  welcomeMessage: string;
  whatsappTemplateWelcome: string;
  isEnvelope: boolean;
} {
  const str = raw ?? '';
  if (str.startsWith(WELCOME_ENVELOPE_PREFIX)) {
    try {
      const parsed = JSON.parse(str) as { __v?: number; appWelcome?: unknown; waWelcome?: unknown };
      if (parsed && parsed.__v === 2) {
        return {
          welcomeMessage: typeof parsed.appWelcome === 'string' ? parsed.appWelcome : '',
          whatsappTemplateWelcome:
            typeof parsed.waWelcome === 'string'
              ? stripLegacyMessage(parsed.waWelcome, LEGACY_DEFAULT_WHATSAPP_TEMPLATE_WELCOME)
              : '',
          isEnvelope: true,
        };
      }
    } catch {
      // Fall through to plain text
    }
  }
  return {
    welcomeMessage: '',
    whatsappTemplateWelcome: stripLegacyMessage(str, LEGACY_DEFAULT_WHATSAPP_TEMPLATE_WELCOME),
    isEnvelope: false,
  };
}

export function encodeWelcomeEnvelope(appWelcome: string, waWelcome: string): string {
  return JSON.stringify({
    __v: 2,
    appWelcome,
    waWelcome,
  });
}

export const MONTH_NAMES_ES = [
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

const SHORT_CARD_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateShortCardId(): string {
  const bytes = crypto.randomBytes(4);
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += SHORT_CARD_ALPHABET[bytes[i] % SHORT_CARD_ALPHABET.length];
  }
  return `MRB-${suffix}`;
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

export function formatFechaNacimiento(day: number, month: number, year: number | null): string {
  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  return year ? `${dd}/${mm}/${year}` : `${dd}/${mm}`;
}

export function formatFechaLabel(day: number, month: number): string {
  return `${day} de ${MONTH_NAMES_ES[month - 1]}`;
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

export function buildHistoryEntries(
  movs: Array<{
    id: string;
    delta: number;
    servicio: string | null;
    nota: string | null;
    created_at: string;
  }>,
  redemptions: Array<{
    id: string;
    tipo: 'premio_5_corazones' | 'regalo_cumpleanos';
    descripcion_premio: string;
    anio: number;
    created_at: string;
  }>
): ClientHistoryEntry[] {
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
          : `Premio de 10 corazones canjeado · ${r.descripcion_premio}`,
      createdAt: r.created_at,
    })),
  ];

  entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return entries.slice(0, 30);
}

export interface RawClientRow {
  id: string;
  member_number?: number;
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

export const DEFAULT_ALERT_EMAIL_PRIMARY = 'adridel2300@gmail.com';

export function isValidEmail(value: string): boolean {
  const clean = value.trim().toLowerCase();
  if (!clean || clean.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

export function maskCedula(value: string): string {
  const clean = value.trim();
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

export function maskEmail(email: string): string {
  const clean = email.trim();
  const at = clean.indexOf('@');
  if (at <= 1) return '***';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  return `${local.slice(0, 2)}***@${domain}`;
}

export function parseDeviceSummary(userAgent: string): string {
  const ua = (userAgent || '').trim();
  if (!ua) return 'Dispositivo desconocido';

  let os = 'Equipo';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Navegador';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/CriOS|Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/FxiOS|Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome|Chromium/i.test(ua)) browser = 'Safari';

  return `${os} · ${browser}`;
}

export function mapRawClientToCardData(
  row: RawClientRow,
  memberNumber: number,
  lastVisitAt: string,
  history: ClientHistoryEntry[]
): ClientCardData {
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const isBirthdayMonth = row.birth_month === currentMonth;
  const redeemedThisYear = row.ultimo_anio_regalo_cumpleanos === currentYear;

  return {
    id: row.id,
    memberNumber: Math.max(1, memberNumber),
    nombre: row.nombre,
    cedula: maskCedula(row.cedula),
    birthDay: row.birth_day,
    birthMonth: row.birth_month,
    fechaNacimientoLabel: formatFechaLabel(row.birth_day, row.birth_month),
    corazones: row.corazones,
    tarjetasCompletadas: row.tarjetas_completadas,
    ultimoAnioRegaloCumpleanos: row.ultimo_anio_regalo_cumpleanos,
    isBirthdayMonth,
    birthdayGiftAvailable: isBirthdayMonth && !redeemedThisYear,
    birthdayGiftRedeemedThisYear: isBirthdayMonth && redeemedThisYear,
    lastVisitAt,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    history,
  };
}

