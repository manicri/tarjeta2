export interface SpaConfigPublic {
  spaName: string;
  reward5Hearts: string;
  rewardBirthday: string;
  services: string[];
}

export interface ClientHistoryEntry {
  id: string;
  entryType: 'heart' | 'reward' | 'birthday';
  delta?: number;
  servicio?: string | null;
  descripcion: string;
  createdAt: string;
}

export interface ClientCardData {
  id: string;
  nombre: string;
  cedula: string;
  birthDay: number;
  birthMonth: number;
  fechaNacimientoLabel: string;
  corazones: number;
  tarjetasCompletadas: number;
  ultimoAnioRegaloCumpleanos: number | null;
  isBirthdayMonth: boolean;
  birthdayGiftAvailable: boolean;
  birthdayGiftRedeemedThisYear: boolean;
  createdAt: string;
  updatedAt: string;
  history: ClientHistoryEntry[];
}

export interface ClientAdminRecord extends ClientCardData {
  celular: string;
  birthYear: number | null;
}

export interface BirthdayClientRecord {
  id: string;
  nombre: string;
  cedula: string;
  celular: string;
  birthDay: number;
  birthMonth: number;
  birthYear: number | null;
  corazones: number;
  tarjetasCompletadas: number;
  ultimoAnioRegaloCumpleanos: number | null;
  birthdayGiftRedeemedThisYear: boolean;
}

export interface AuditMovement {
  id: string;
  recordKind: 'movimiento';
  clienteId: string;
  clienteNombre: string;
  delta: number;
  servicio: string | null;
  corazonesDespues: number;
  nota: string | null;
  adminActor: string;
  createdAt: string;
}

export interface AuditRedemption {
  id: string;
  recordKind: 'canje';
  clienteId: string;
  clienteNombre: string;
  tipo: 'premio_5_corazones' | 'regalo_cumpleanos';
  descripcionPremio: string;
  anio: number;
  tarjetasCompletadasDespues: number;
  adminActor: string;
  createdAt: string;
}

export type AuditEntry = AuditMovement | AuditRedemption;

export interface AdminAuthStatus {
  pinConfigured: boolean;
  envPinActive: boolean;
  adminEmail: string;
}
