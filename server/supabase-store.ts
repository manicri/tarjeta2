import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AdminAuthStatus,
  AdminDashboardStats,
  AuditEntry,
  BirthdayClientRecord,
  ClientAdminRecord,
  ClientCardData,
  ClientHistoryEntry,
  SpaConfigPublic,
} from '../src/types.ts';
import {
  buildHistoryEntries,
  DEFAULT_SERVICES,
  DEFAULT_WHATSAPP_TEMPLATE_BIRTHDAY,
  DEFAULT_WHATSAPP_TEMPLATE_REMINDER,
  DEFAULT_WHATSAPP_TEMPLATE_WELCOME,
  formatFechaNacimiento,
  generateShortCardId,
  hashPin,
  mapRawClientToCardData,
  normalizeCedula,
  normalizePhone,
  type RawClientRow,
  StoreConfigurationError,
  validateBirthDate,
  verifyPinHash,
} from './shared.ts';

interface SupabaseConfigRow {
  id: number;
  spa_name: string;
  reward_5_hearts: string;
  reward_birthday: string;
  whatsapp_number: string | null;
  services_json: unknown;
  admin_email: string;
  admin_pin_hash: string | null;
  whatsapp_template_welcome: string | null;
  whatsapp_template_birthday: string | null;
  whatsapp_template_reminder: string | null;
  updated_at: string;
}

interface SupabaseMovRow {
  id: string;
  cliente_id: string;
  cliente_nombre: string;
  delta: number;
  servicio: string | null;
  corazones_despues: number;
  nota: string | null;
  admin_actor: string;
  created_at: string;
}

interface SupabaseCanjeRow {
  id: string;
  cliente_id: string;
  cliente_nombre: string;
  tipo: 'premio_5_corazones' | 'regalo_cumpleanos';
  descripcion_premio: string;
  anio: number;
  tarjetas_completadas_despues: number;
  admin_actor: string;
  created_at: string;
}

let cachedClient: SupabaseClient | null = null;
let cachedCredKey = '';

function getSupabase(): SupabaseClient {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) {
    throw new StoreConfigurationError(
      'Falta configurar SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en las variables de entorno.'
    );
  }
  if (!/^https:\/\/[a-zA-Z0-9.-]+/.test(url)) {
    throw new StoreConfigurationError(
      'SUPABASE_URL no es válida. Debe ser la Project URL de Supabase (https://tu-proyecto.supabase.co), no la URL de Postgres.'
    );
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new StoreConfigurationError(
      'SUPABASE_URL no tiene un formato de URL válido (ej. https://tu-proyecto.supabase.co).'
    );
  }
  if (parsedUrl.hostname === 'supabase.com' || parsedUrl.pathname.includes('/dashboard')) {
    throw new StoreConfigurationError(
      'SUPABASE_URL apunta al panel web de Supabase. Usa la Project URL de Data API (https://tu-proyecto.supabase.co).'
    );
  }
  const effectiveUrl = parsedUrl.hostname.endsWith('.supabase.co') ? parsedUrl.origin : url;
  if (key.startsWith('sb_publishable_')) {
    throw new StoreConfigurationError(
      'SUPABASE_SERVICE_ROLE_KEY contiene una clave pública (publishable/anon). Usa la clave secreta service_role.'
    );
  }
  if (/[\r\n\s]/.test(key)) {
    throw new StoreConfigurationError(
      'SUPABASE_SERVICE_ROLE_KEY contiene espacios o saltos de línea. Pégala exactamente como aparece en Supabase.'
    );
  }
  const credKey = `${effectiveUrl}:${key.slice(0, 12)}`;
  if (!cachedClient || cachedCredKey !== credKey) {
    try {
      cachedClient = createClient(effectiveUrl, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      cachedCredKey = credKey;
    } catch {
      throw new StoreConfigurationError(
        'No se pudo inicializar el cliente de Supabase. Revisa SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.'
      );
    }
  }
  return cachedClient;
}

function throwClassifiedSupabaseError(
  err: { code?: string; message?: string; details?: string; hint?: string },
  isBootstrapCheck = false
): never {
  const combined = `${err.message || ''} ${err.details || ''} ${err.hint || ''}`.toLowerCase();
  const code = (err.code || '').toUpperCase();
  if (combined.includes('invalid path specified in request url')) {
    throw new StoreConfigurationError(
      'SUPABASE_URL incluye una ruta adicional (por ejemplo /rest/v1). Déjala únicamente como https://tu-proyecto.supabase.co.'
    );
  }
  if (
    code === 'PGRST205' ||
    code === '42P01' ||
    combined.includes('schema cache') ||
    combined.includes('does not exist') ||
    combined.includes('relation')
  ) {
    throw new StoreConfigurationError(
      'Las tablas aún no existen en Supabase. Ejecuta el archivo supabase/schema.sql en Supabase -> SQL Editor.'
    );
  }
  if (
    combined.includes('invalid api key') ||
    combined.includes('apikey') ||
    combined.includes('jwt') ||
    combined.includes('row-level security') ||
    combined.includes('permission denied') ||
    combined.includes('legacy api keys') ||
    combined.includes('unauthorized') ||
    combined.includes('forbidden') ||
    code === '42501'
  ) {
    throw new StoreConfigurationError(
      'Verifica que SUPABASE_SERVICE_ROLE_KEY sea la clave secreta service_role válida de Supabase (no la clave anon/publishable).'
    );
  }
  if (
    combined.includes('unexpected token') ||
    combined.includes('<!doctype') ||
    combined.includes('<html') ||
    combined.includes('json')
  ) {
    throw new StoreConfigurationError(
      'SUPABASE_URL devolvió una página web en lugar de la API. Asegúrate de usar la Project URL (https://tu-proyecto.supabase.co).'
    );
  }
  if (
    combined.includes('fetch failed') ||
    combined.includes('enotfound') ||
    combined.includes('econnrefused') ||
    combined.includes('etimedout') ||
    combined.includes('eai_again') ||
    combined.includes('invalid url') ||
    combined.includes('headers') ||
    combined.includes('certificate') ||
    combined.includes('network') ||
    combined.includes('timeout')
  ) {
    throw new StoreConfigurationError(
      'No se pudo conectar con Supabase. Verifica que SUPABASE_URL sea correcta y que el proyecto en Supabase no esté pausado.'
    );
  }
  if (isBootstrapCheck) {
    const shortDetail = (err.message || err.details || code || 'error de conexión').slice(0, 90);
    throw new StoreConfigurationError(
      `No se pudo inicializar la conexión con Supabase (${shortDetail}). Revisa SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY y que hayas ejecutado supabase/schema.sql.`
    );
  }
  throw new Error(`Supabase error: ${err.message || code || 'unknown'}`);
}

async function ensureConfigRow(supabase: SupabaseClient): Promise<SupabaseConfigRow> {
  let res: {
    data: unknown;
    error: { code?: string; message?: string; details?: string; hint?: string } | null;
  };
  try {
    res = await supabase.from('spa_config').select('*').eq('id', 1).maybeSingle();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throwClassifiedSupabaseError({ message }, true);
  }

  if (res.error) {
    throwClassifiedSupabaseError(res.error, true);
  }

  if (res.data) {
    return res.data as SupabaseConfigRow;
  }

  const seed = {
    id: 1,
    spa_name: 'Marobel Studio',
    reward_5_hearts: 'Servicio de Manicure Spa o 50% de descuento en tu ritual favorito',
    reward_birthday: 'Ritual facial hidratante express de cortesía en tu mes especial',
    whatsapp_number: '',
    services_json: DEFAULT_SERVICES,
    admin_email: 'adridel2300@gmail.com',
    admin_pin_hash: null,
    whatsapp_template_welcome: DEFAULT_WHATSAPP_TEMPLATE_WELCOME,
    whatsapp_template_birthday: DEFAULT_WHATSAPP_TEMPLATE_BIRTHDAY,
    whatsapp_template_reminder: DEFAULT_WHATSAPP_TEMPLATE_REMINDER,
    updated_at: new Date().toISOString(),
  };

  let insertRes: {
    data: unknown;
    error: { code?: string; message?: string; details?: string; hint?: string } | null;
  };
  try {
    insertRes = await supabase
      .from('spa_config')
      .upsert(seed, { onConflict: 'id' })
      .select('*')
      .single();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throwClassifiedSupabaseError({ message }, true);
  }

  if (insertRes.error || !insertRes.data) {
    if (insertRes.error) throwClassifiedSupabaseError(insertRes.error, true);
    throw new StoreConfigurationError(
      'No se pudo leer ni inicializar la configuración en Supabase. Verifica que ejecutaste supabase/schema.sql.'
    );
  }
  return insertRes.data as SupabaseConfigRow;
}

function parseServices(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    const clean = raw.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
    if (clean.length > 0) return clean;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const clean = parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
        if (clean.length > 0) return clean;
      }
    } catch {
      return DEFAULT_SERVICES;
    }
  }
  return DEFAULT_SERVICES;
}

async function getClientHistory(supabase: SupabaseClient, clienteId: string): Promise<ClientHistoryEntry[]> {
  const [movRes, canjeRes] = await Promise.all([
    supabase
      .from('movimientos')
      .select('id, delta, servicio, nota, created_at')
      .eq('cliente_id', clienteId)
      .order('created_at', { ascending: false })
      .limit(30),
    supabase
      .from('canjes')
      .select('id, tipo, descripcion_premio, anio, created_at')
      .eq('cliente_id', clienteId)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  if (movRes.error) throwClassifiedSupabaseError(movRes.error);
  if (canjeRes.error) throwClassifiedSupabaseError(canjeRes.error);

  return buildHistoryEntries(
    (movRes.data || []) as Array<{
      id: string;
      delta: number;
      servicio: string | null;
      nota: string | null;
      created_at: string;
    }>,
    (canjeRes.data || []) as Array<{
      id: string;
      tipo: 'premio_5_corazones' | 'regalo_cumpleanos';
      descripcion_premio: string;
      anio: number;
      created_at: string;
    }>
  );
}

async function getClientLastVisitAt(
  supabase: SupabaseClient,
  clienteId: string,
  fallbackCreatedAt: string
): Promise<string> {
  const { data, error } = await supabase
    .from('movimientos')
    .select('created_at')
    .eq('cliente_id', clienteId)
    .eq('delta', 1)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throwClassifiedSupabaseError(error);
  return (data as { created_at?: string } | null)?.created_at || fallbackCreatedAt;
}

async function hydrateClientPublic(supabase: SupabaseClient, row: RawClientRow): Promise<ClientCardData> {
  const [history, lastVisitAt] = await Promise.all([
    getClientHistory(supabase, row.id),
    getClientLastVisitAt(supabase, row.id, row.created_at),
  ]);
  return mapRawClientToCardData(row, Number(row.member_number ?? 1), lastVisitAt, history);
}

async function hydrateClientAdmin(supabase: SupabaseClient, row: RawClientRow): Promise<ClientAdminRecord> {
  const card = await hydrateClientPublic(supabase, row);
  return {
    ...card,
    celular: row.celular,
    birthYear: row.birth_year,
  };
}

export async function getPublicConfig(): Promise<SpaConfigPublic> {
  const supabase = getSupabase();
  const row = await ensureConfigRow(supabase);
  return {
    spaName: row.spa_name,
    reward5Hearts: row.reward_5_hearts,
    rewardBirthday: row.reward_birthday,
    whatsappNumber: row.whatsapp_number || '',
    services: parseServices(row.services_json),
    whatsappTemplateWelcome: row.whatsapp_template_welcome || DEFAULT_WHATSAPP_TEMPLATE_WELCOME,
    whatsappTemplateBirthday: row.whatsapp_template_birthday || DEFAULT_WHATSAPP_TEMPLATE_BIRTHDAY,
    whatsappTemplateReminder: row.whatsapp_template_reminder || DEFAULT_WHATSAPP_TEMPLATE_REMINDER,
  };
}

export async function getAdminAuthMeta(): Promise<AdminAuthStatus> {
  const supabase = getSupabase();
  const row = await ensureConfigRow(supabase);
  const envPin = (process.env.ADMIN_PIN || '').trim();
  return {
    pinConfigured: envPin.length > 0 || Boolean(row.admin_pin_hash),
    envPinActive: envPin.length > 0,
    adminEmail: row.admin_email,
  };
}

export async function claimInitialPin(
  pin: string
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const envPin = (process.env.ADMIN_PIN || '').trim();
  if (envPin.length > 0) {
    return { ok: false, error: 'El PIN administrativo ya está configurado por variable de entorno.', status: 409 };
  }
  const supabase = getSupabase();
  const row = await ensureConfigRow(supabase);
  if (row.admin_pin_hash) {
    return { ok: false, error: 'El PIN inicial ya fue configurado anteriormente.', status: 409 };
  }
  const pinHash = hashPin(pin);
  const { data, error } = await supabase
    .from('spa_config')
    .update({ admin_pin_hash: pinHash, updated_at: new Date().toISOString() })
    .eq('id', 1)
    .is('admin_pin_hash', null)
    .select('id');

  if (error) throwClassifiedSupabaseError(error);
  if (!data || data.length === 0) {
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
  const supabase = getSupabase();
  const row = await ensureConfigRow(supabase);
  if (!row.admin_pin_hash) return false;
  return verifyPinHash(pin, row.admin_pin_hash);
}

export async function updateSpaConfig(input: {
  reward5Hearts: string;
  rewardBirthday: string;
  whatsappNumber?: string;
  whatsappTemplateWelcome?: string;
  whatsappTemplateBirthday?: string;
  whatsappTemplateReminder?: string;
  services: string[];
  newPin?: string;
}): Promise<{ ok: true; config: SpaConfigPublic } | { ok: false; error: string }> {
  const reward5 = input.reward5Hearts.trim();
  const rewardBday = input.rewardBirthday.trim();
  const whatsappNumber = normalizePhone(input.whatsappNumber ?? '');
  const whatsappTemplateWelcome = (input.whatsappTemplateWelcome ?? '').trim();
  const whatsappTemplateBirthday = (input.whatsappTemplateBirthday ?? '').trim();
  const whatsappTemplateReminder = (input.whatsappTemplateReminder ?? '').trim();
  const services = input.services.map((s) => s.trim()).filter((s) => s.length > 0).slice(0, 12);

  if (reward5.length < 3 || reward5.length > 180) {
    return { ok: false, error: 'La descripción del premio de 10 corazones debe tener entre 3 y 180 caracteres.' };
  }
  if (rewardBday.length < 3 || rewardBday.length > 180) {
    return { ok: false, error: 'La descripción del regalo de cumpleaños debe tener entre 3 y 180 caracteres.' };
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

  const supabase = getSupabase();
  await ensureConfigRow(supabase);

  const patch: Record<string, unknown> = {
    reward_5_hearts: reward5,
    reward_birthday: rewardBday,
    whatsapp_number: whatsappNumber,
    whatsapp_template_welcome: whatsappTemplateWelcome || DEFAULT_WHATSAPP_TEMPLATE_WELCOME,
    whatsapp_template_birthday: whatsappTemplateBirthday || DEFAULT_WHATSAPP_TEMPLATE_BIRTHDAY,
    whatsapp_template_reminder: whatsappTemplateReminder || DEFAULT_WHATSAPP_TEMPLATE_REMINDER,
    services_json: services,
    updated_at: new Date().toISOString(),
  };

  if (input.newPin && input.newPin.trim().length > 0) {
    const pin = input.newPin.trim();
    if (!/^\d{4,6}$/.test(pin)) {
      return { ok: false, error: 'El PIN debe tener entre 4 y 6 dígitos numéricos.' };
    }
    const envPin = (process.env.ADMIN_PIN || '').trim();
    if (envPin.length > 0) {
      return { ok: false, error: 'El PIN está fijado en los secretos del servidor y no puede sobrescribirse desde la app.' };
    }
    patch.admin_pin_hash = hashPin(pin);
  }

  const { error } = await supabase.from('spa_config').update(patch).eq('id', 1);
  if (error) throwClassifiedSupabaseError(error);

  return { ok: true, config: await getPublicConfig() };
}

export async function findClientPublicByQuery(rawQuery: string): Promise<ClientCardData | null> {
  const cleanCedula = normalizeCedula(rawQuery);
  const cleanPhone = normalizePhone(rawQuery);
  if (!cleanCedula && !cleanPhone) return null;

  const supabase = getSupabase();

  if (cleanCedula) {
    const byCedula = await supabase
      .from('clientes')
      .select('*')
      .eq('cedula', cleanCedula)
      .limit(1)
      .maybeSingle();
    if (byCedula.error) throwClassifiedSupabaseError(byCedula.error);
    if (byCedula.data) {
      return hydrateClientPublic(supabase, byCedula.data as RawClientRow);
    }
  }

  if (cleanPhone) {
    const byPhone = await supabase
      .from('clientes')
      .select('*')
      .eq('celular', cleanPhone)
      .limit(1)
      .maybeSingle();
    if (byPhone.error) throwClassifiedSupabaseError(byPhone.error);
    if (byPhone.data) {
      return hydrateClientPublic(supabase, byPhone.data as RawClientRow);
    }
  }

  return null;
}

export async function getClientPublicById(id: string): Promise<ClientCardData | null> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('clientes')
    .select('*')
    .eq('id', id)
    .limit(1)
    .maybeSingle();
  if (error) throwClassifiedSupabaseError(error);
  return data ? hydrateClientPublic(supabase, data as RawClientRow) : null;
}

export async function getClientAdminById(id: string): Promise<ClientAdminRecord | null> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('clientes')
    .select('*')
    .eq('id', id)
    .limit(1)
    .maybeSingle();
  if (error) throwClassifiedSupabaseError(error);
  return data ? hydrateClientAdmin(supabase, data as RawClientRow) : null;
}

export async function listClientsAdmin(search: string): Promise<ClientAdminRecord[]> {
  const supabase = getSupabase();
  const { data: rowsData, error } = await supabase
    .from('clientes')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(250);

  if (error) throwClassifiedSupabaseError(error);
  let rows = (rowsData || []) as RawClientRow[];

  const q = search.trim();
  if (q) {
    const lowerQ = q.toLowerCase();
    const qCedula = normalizeCedula(q);
    const qPhone = normalizePhone(q);
    rows = rows.filter(
      (r) =>
        r.nombre.toLowerCase().includes(lowerQ) ||
        (qCedula && r.cedula.includes(qCedula)) ||
        (qPhone && r.celular.includes(qPhone))
    );
  }

  if (rows.length === 0) return [];

  const clientIds = rows.map((r) => r.id);
  const [movRes, canjeRes] = await Promise.all([
    supabase
      .from('movimientos')
      .select('id, cliente_id, delta, servicio, nota, created_at')
      .in('cliente_id', clientIds)
      .order('created_at', { ascending: false })
      .limit(1000),
    supabase
      .from('canjes')
      .select('id, cliente_id, tipo, descripcion_premio, anio, created_at')
      .in('cliente_id', clientIds)
      .order('created_at', { ascending: false })
      .limit(500),
  ]);

  if (movRes.error) throwClassifiedSupabaseError(movRes.error);
  if (canjeRes.error) throwClassifiedSupabaseError(canjeRes.error);

  const movsByClient = new Map<string, Array<{ id: string; delta: number; servicio: string | null; nota: string | null; created_at: string }>>();
  const lastVisitByClient = new Map<string, string>();
  for (const m of (movRes.data || []) as Array<{ id: string; cliente_id: string; delta: number; servicio: string | null; nota: string | null; created_at: string }>) {
    const arr = movsByClient.get(m.cliente_id) || [];
    if (arr.length < 30) arr.push(m);
    movsByClient.set(m.cliente_id, arr);
    if (m.delta === 1 && !lastVisitByClient.has(m.cliente_id)) {
      lastVisitByClient.set(m.cliente_id, m.created_at);
    }
  }

  const canjesByClient = new Map<string, Array<{ id: string; tipo: 'premio_5_corazones' | 'regalo_cumpleanos'; descripcion_premio: string; anio: number; created_at: string }>>();
  for (const c of (canjeRes.data || []) as Array<{ id: string; cliente_id: string; tipo: 'premio_5_corazones' | 'regalo_cumpleanos'; descripcion_premio: string; anio: number; created_at: string }>) {
    const arr = canjesByClient.get(c.cliente_id) || [];
    if (arr.length < 20) arr.push(c);
    canjesByClient.set(c.cliente_id, arr);
  }

  return rows.map((row) => {
    const history = buildHistoryEntries(
      movsByClient.get(row.id) || [],
      canjesByClient.get(row.id) || []
    );
    const lastVisitAt = lastVisitByClient.get(row.id) || row.created_at;
    return {
      ...mapRawClientToCardData(row, Number(row.member_number ?? 1), lastVisitAt, history),
      celular: row.celular,
      birthYear: row.birth_year,
    };
  });
}

export async function getAdminDashboardStats(): Promise<AdminDashboardStats> {
  const supabase = getSupabase();
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

  const [heartsRes, bdayRes, rewardRes] = await Promise.all([
    supabase
      .from('movimientos')
      .select('id', { count: 'exact', head: true })
      .eq('delta', 1)
      .gte('created_at', startOfDay),
    supabase
      .from('clientes')
      .select('id', { count: 'exact', head: true })
      .eq('birth_month', currentMonth),
    supabase
      .from('clientes')
      .select('id', { count: 'exact', head: true })
      .gte('corazones', 10),
  ]);

  if (heartsRes.error) throwClassifiedSupabaseError(heartsRes.error);
  if (bdayRes.error) throwClassifiedSupabaseError(bdayRes.error);
  if (rewardRes.error) throwClassifiedSupabaseError(rewardRes.error);

  return {
    heartsToday: heartsRes.count ?? 0,
    birthdaysThisMonth: bdayRes.count ?? 0,
    clientsWithRewardReady: rewardRes.count ?? 0,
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

  const supabase = getSupabase();

  const [dupCedula, dupPhone] = await Promise.all([
    supabase.from('clientes').select('id').eq('cedula', cedula).maybeSingle(),
    supabase.from('clientes').select('id').eq('celular', celular).maybeSingle(),
  ]);

  if (dupCedula.error) throwClassifiedSupabaseError(dupCedula.error);
  if (dupPhone.error) throwClassifiedSupabaseError(dupPhone.error);

  if (dupCedula.data) {
    return { ok: false, error: 'Ya existe una tarjeta registrada con esa cédula. Búscala arriba para ver tus corazones.', status: 409 };
  }
  if (dupPhone.data) {
    return { ok: false, error: 'Ya existe una tarjeta registrada con ese celular. Búscala arriba para ver tus corazones.', status: 409 };
  }

  let id = generateShortCardId();
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: dupId, error: dupIdErr } = await supabase
      .from('clientes')
      .select('id')
      .eq('id', id)
      .maybeSingle();
    if (dupIdErr) throwClassifiedSupabaseError(dupIdErr);
    if (!dupId) break;
    id = generateShortCardId();
  }
  const now = new Date().toISOString();
  const fechaNac = formatFechaNacimiento(input.birthDay, input.birthMonth, input.birthYear);

  const { data: inserted, error: insertErr } = await supabase
    .from('clientes')
    .insert({
      id,
      nombre,
      cedula,
      celular,
      fecha_nacimiento: fechaNac,
      birth_day: input.birthDay,
      birth_month: input.birthMonth,
      birth_year: input.birthYear,
      corazones: 0,
      tarjetas_completadas: 0,
      ultimo_anio_regalo_cumpleanos: null,
      last_heart_awarded_at: 0,
      created_at: now,
      updated_at: now,
    })
    .select('*')
    .single();

  if (insertErr || !inserted) {
    if (insertErr?.code === '23505') {
      return { ok: false, error: 'Ya existe una tarjeta registrada con esa cédula o celular.', status: 409 };
    }
    if (insertErr) throwClassifiedSupabaseError(insertErr);
    throw new Error('Error al crear clienta.');
  }

  const row = inserted as RawClientRow;
  return {
    ok: true,
    client: mapRawClientToCardData(row, Number(row.member_number ?? 1), row.created_at, []),
  };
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
  const supabase = getSupabase();
  const { data: existing, error: findErr } = await supabase
    .from('clientes')
    .select('id')
    .eq('id', id)
    .maybeSingle();

  if (findErr) throwClassifiedSupabaseError(findErr);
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

  const [dupCedula, dupPhone] = await Promise.all([
    supabase.from('clientes').select('id').eq('cedula', cedula).neq('id', id).maybeSingle(),
    supabase.from('clientes').select('id').eq('celular', celular).neq('id', id).maybeSingle(),
  ]);

  if (dupCedula.error) throwClassifiedSupabaseError(dupCedula.error);
  if (dupPhone.error) throwClassifiedSupabaseError(dupPhone.error);

  if (dupCedula.data) {
    return { ok: false, error: 'Otra clienta ya tiene esa cédula registrada.', status: 409 };
  }
  if (dupPhone.data) {
    return { ok: false, error: 'Otra clienta ya tiene ese celular registrado.', status: 409 };
  }

  const now = new Date().toISOString();
  const fechaNac = formatFechaNacimiento(input.birthDay, input.birthMonth, input.birthYear);

  const { data: updatedRow, error: updErr } = await supabase
    .from('clientes')
    .update({
      nombre,
      cedula,
      celular,
      fecha_nacimiento: fechaNac,
      birth_day: input.birthDay,
      birth_month: input.birthMonth,
      birth_year: input.birthYear,
      updated_at: now,
    })
    .eq('id', id)
    .select('*')
    .single();

  if (updErr || !updatedRow) {
    if (updErr) throwClassifiedSupabaseError(updErr);
    throw new Error('Error al actualizar.');
  }
  return { ok: true, client: await hydrateClientAdmin(supabase, updatedRow as RawClientRow) };
}

export async function adjustClientHearts(
  id: string,
  delta: 1 | -1,
  servicio: string | null,
  nota: string | null,
  adminActor: string
): Promise<{ ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number }> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const supabase = getSupabase();

  const { data: rawClient, error: findErr } = await supabase
    .from('clientes')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (findErr) throwClassifiedSupabaseError(findErr);
  if (!rawClient) {
    return { ok: false, error: 'Clienta no encontrada.', status: 404 };
  }
  const client = rawClient as RawClientRow;

  if (delta === 1) {
    if (nowMs - Number(client.last_heart_awarded_at || 0) < 5000) {
      return {
        ok: false,
        error: 'Espera 5 segundos antes de sumar otro corazón para evitar clics dobles.',
        status: 429,
      };
    }
    if (client.corazones >= 10) {
      return {
        ok: false,
        error: 'La tarjeta ya tiene 10/10 corazones. Canjea el premio primero para iniciar una nueva tarjeta.',
        status: 400,
      };
    }
  } else if (client.corazones <= 0) {
    return { ok: false, error: 'La clienta ya tiene 0 corazones.', status: 400 };
  }

  const nextHearts = client.corazones + delta;
  const nextAwardTs = delta === 1 ? nowMs : Number(client.last_heart_awarded_at || 0);

  const { data: updatedRows, error: updErr } = await supabase
    .from('clientes')
    .update({
      corazones: nextHearts,
      last_heart_awarded_at: nextAwardTs,
      updated_at: nowIso,
    })
    .eq('id', id)
    .eq('corazones', client.corazones)
    .select('*');

  if (updErr) throwClassifiedSupabaseError(updErr);
  if (!updatedRows || updatedRows.length === 0) {
    return { ok: false, error: 'La tarjeta se actualizó en otro dispositivo. Intenta nuevamente.', status: 409 };
  }

  const movId = `MOV-${crypto.randomUUID()}`;
  const cleanServicio = servicio ? servicio.trim().slice(0, 60) : null;
  const cleanNota = nota ? nota.trim().slice(0, 120) : null;

  const { error: movErr } = await supabase.from('movimientos').insert({
    id: movId,
    cliente_id: id,
    cliente_nombre: client.nombre,
    delta,
    servicio: cleanServicio,
    corazones_despues: nextHearts,
    nota: cleanNota,
    admin_actor: adminActor,
    created_at: nowIso,
  });

  if (movErr) throwClassifiedSupabaseError(movErr);

  return { ok: true, client: await hydrateClientAdmin(supabase, updatedRows[0] as RawClientRow) };
}

export async function redeemFiveHeartsReward(
  id: string,
  adminActor: string
): Promise<{ ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number }> {
  const now = new Date();
  const nowIso = now.toISOString();
  const currentYear = now.getFullYear();
  const config = await getPublicConfig();
  const supabase = getSupabase();

  const { data: rawClient, error: findErr } = await supabase
    .from('clientes')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (findErr) throwClassifiedSupabaseError(findErr);
  if (!rawClient) {
    return { ok: false, error: 'Clienta no encontrada.', status: 404 };
  }
  const client = rawClient as RawClientRow;
  if (client.corazones < 10) {
    return { ok: false, error: 'La clienta debe tener 10/10 corazones para canjear el premio.', status: 400 };
  }

  const nextCompleted = client.tarjetas_completadas + 1;
  const { data: updatedRows, error: updErr } = await supabase
    .from('clientes')
    .update({
      corazones: 0,
      tarjetas_completadas: nextCompleted,
      updated_at: nowIso,
    })
    .eq('id', id)
    .gte('corazones', 10)
    .select('*');

  if (updErr) throwClassifiedSupabaseError(updErr);
  if (!updatedRows || updatedRows.length === 0) {
    return { ok: false, error: 'No se pudo completar el canje. Verifica los corazones.', status: 409 };
  }

  const canjeId = `CNJ-${crypto.randomUUID()}`;
  const { error: canjeErr } = await supabase.from('canjes').insert({
    id: canjeId,
    cliente_id: id,
    cliente_nombre: client.nombre,
    tipo: 'premio_5_corazones',
    descripcion_premio: config.reward5Hearts,
    anio: currentYear,
    tarjetas_completadas_despues: nextCompleted,
    admin_actor: adminActor,
    created_at: nowIso,
  });

  if (canjeErr) throwClassifiedSupabaseError(canjeErr);

  return { ok: true, client: await hydrateClientAdmin(supabase, updatedRows[0] as RawClientRow) };
}

export async function redeemBirthdayGift(
  id: string,
  adminActor: string
): Promise<{ ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number }> {
  const now = new Date();
  const nowIso = now.toISOString();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const config = await getPublicConfig();
  const supabase = getSupabase();

  const { data: rawClient, error: findErr } = await supabase
    .from('clientes')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (findErr) throwClassifiedSupabaseError(findErr);
  if (!rawClient) {
    return { ok: false, error: 'Clienta no encontrada.', status: 404 };
  }
  const client = rawClient as RawClientRow;

  if (client.birth_month !== currentMonth) {
    return { ok: false, error: 'El regalo de cumpleaños solo está disponible durante el mes de nacimiento de la clienta.', status: 400 };
  }
  if (client.ultimo_anio_regalo_cumpleanos === currentYear) {
    return { ok: false, error: `El regalo de cumpleaños del año ${currentYear} ya fue canjeado.`, status: 409 };
  }

  const { data: updatedRows, error: updErr } = await supabase
    .from('clientes')
    .update({
      ultimo_anio_regalo_cumpleanos: currentYear,
      updated_at: nowIso,
    })
    .eq('id', id)
    .select('*');

  if (updErr) throwClassifiedSupabaseError(updErr);
  if (!updatedRows || updatedRows.length === 0) {
    return { ok: false, error: 'No se pudo actualizar el regalo de cumpleaños.', status: 409 };
  }

  const canjeId = `BDY-${crypto.randomUUID()}`;
  const { error: canjeErr } = await supabase.from('canjes').insert({
    id: canjeId,
    cliente_id: id,
    cliente_nombre: client.nombre,
    tipo: 'regalo_cumpleanos',
    descripcion_premio: config.rewardBirthday,
    anio: currentYear,
    tarjetas_completadas_despues: client.tarjetas_completadas,
    admin_actor: adminActor,
    created_at: nowIso,
  });

  if (canjeErr) throwClassifiedSupabaseError(canjeErr);

  return { ok: true, client: await hydrateClientAdmin(supabase, updatedRows[0] as RawClientRow) };
}

export async function listBirthdaysCurrentMonth(): Promise<BirthdayClientRecord[]> {
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const supabase = getSupabase();

  const { data, error } = await supabase
    .from('clientes')
    .select('id, member_number, nombre, cedula, celular, birth_day, birth_month, birth_year, corazones, tarjetas_completadas, ultimo_anio_regalo_cumpleanos')
    .eq('birth_month', currentMonth)
    .order('birth_day', { ascending: true })
    .order('nombre', { ascending: true });

  if (error) throwClassifiedSupabaseError(error);

  return ((data || []) as Array<RawClientRow>).map((r) => ({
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
  const supabase = getSupabase();
  const entries: AuditEntry[] = [];

  if (filter === 'all' || filter === 'movimientos') {
    const { data, error } = await supabase
      .from('movimientos')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throwClassifiedSupabaseError(error);

    for (const m of (data || []) as SupabaseMovRow[]) {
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
    const { data, error } = await supabase
      .from('canjes')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throwClassifiedSupabaseError(error);

    for (const r of (data || []) as SupabaseCanjeRow[]) {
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
