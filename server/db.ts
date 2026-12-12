import type {
  AdminAuthStatus,
  AdminDashboardStats,
  AuditEntry,
  BirthdayClientRecord,
  ClientAdminRecord,
  ClientCardData,
  SpaConfigPublic,
} from '../src/types.ts';
import { StoreConfigurationError } from './shared.ts';
import * as supabaseStore from './supabase-store.ts';

export { StoreConfigurationError };

export interface LoyaltyStore {
  getPublicConfig: () => Promise<SpaConfigPublic>;
  getAdminAuthMeta: () => Promise<AdminAuthStatus>;
  claimInitialPin: (pin: string) => Promise<{ ok: true } | { ok: false; error: string; status: number }>;
  verifyAdminPin: (pin: string) => Promise<boolean>;
  updateSpaConfig: (input: {
    reward5Hearts: string;
    rewardBirthday: string;
    whatsappNumber?: string;
    whatsappTemplateWelcome?: string;
    whatsappTemplateBirthday?: string;
    whatsappTemplateReminder?: string;
    services: string[];
    newPin?: string;
  }) => Promise<{ ok: true; config: SpaConfigPublic } | { ok: false; error: string }>;
  findClientPublicByQuery: (rawQuery: string) => Promise<ClientCardData | null>;
  getClientPublicById: (id: string) => Promise<ClientCardData | null>;
  getClientAdminById: (id: string) => Promise<ClientAdminRecord | null>;
  listClientsAdmin: (search: string) => Promise<ClientAdminRecord[]>;
  getAdminDashboardStats: () => Promise<AdminDashboardStats>;
  registerClient: (input: {
    nombre: string;
    cedula: string;
    celular: string;
    birthDay: number;
    birthMonth: number;
    birthYear: number | null;
  }) => Promise<{ ok: true; client: ClientCardData } | { ok: false; error: string; status: number }>;
  updateClientByAdmin: (
    id: string,
    input: {
      nombre: string;
      cedula: string;
      celular: string;
      birthDay: number;
      birthMonth: number;
      birthYear: number | null;
    }
  ) => Promise<{ ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number }>;
  adjustClientHearts: (
    id: string,
    delta: 1 | -1,
    servicio: string | null,
    nota: string | null,
    adminActor: string
  ) => Promise<{ ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number }>;
  redeemFiveHeartsReward: (
    id: string,
    adminActor: string
  ) => Promise<{ ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number }>;
  redeemBirthdayGift: (
    id: string,
    adminActor: string
  ) => Promise<{ ok: true; client: ClientAdminRecord } | { ok: false; error: string; status: number }>;
  listBirthdaysCurrentMonth: () => Promise<BirthdayClientRecord[]>;
  listAuditEntries: (filter: 'all' | 'movimientos' | 'canjes') => Promise<AuditEntry[]>;
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    (process.env.SUPABASE_URL || '').trim() &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  );
}

export async function getStore(requireSupabase = false): Promise<LoyaltyStore> {
  if (isSupabaseConfigured()) {
    return supabaseStore;
  }
  if (requireSupabase) {
    throw new StoreConfigurationError(
      'Falta configurar SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en las variables de entorno de Netlify.'
    );
  }
  const sqliteStore = await import('./sqlite-store.ts');
  return sqliteStore;
}
