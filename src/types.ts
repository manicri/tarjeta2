export interface SpaConfigPublic {
  spaName: string;
  reward5Hearts: string;
  rewardBirthday: string;
  welcomeMessage: string;
  whatsappNumber: string;
  services: string[];
  whatsappTemplateWelcome: string;
  whatsappTemplateBirthday: string;
  whatsappTemplateReminder: string;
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
  memberNumber: number;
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
  lastVisitAt: string;
  createdAt: string;
  updatedAt: string;
  history: ClientHistoryEntry[];
}

export interface ClientAdminRecord extends ClientCardData {
  celular: string;
  birthYear: number | null;
}

export interface AdminDashboardStats {
  heartsToday: number;
  birthdaysThisMonth: number;
  clientsWithRewardReady: number;
}

export interface BirthdayClientRecord {
  id: string;
  memberNumber: number;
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
  requireLoginApproval?: boolean;
  smtpConfigured?: boolean;
  alertEmailsConfigured?: number;
}

export interface AdminSecurityConfig {
  alertEmailPrimary: string;
  alertEmailSecondary: string;
  requireLoginApproval: boolean;
  smtpConfigured: boolean;
}

export type SecurityEventType =
  | 'login_success'
  | 'login_failed'
  | 'login_locked'
  | 'login_pending'
  | 'login_approved'
  | 'login_rejected'
  | 'alert_email_sent'
  | 'alert_email_failed'
  | 'config_changed';

export interface SecurityLogEntry {
  id: string;
  eventType: SecurityEventType;
  status: 'ok' | 'warning' | 'blocked' | 'pending';
  ipAddress: string;
  userAgent: string;
  deviceSummary: string;
  details: string;
  actor: string;
  createdAt: string;
}

export interface PendingLoginRequest {
  id: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  ipAddress: string;
  deviceSummary: string;
  approvedBy: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface AdminSecurityOverview {
  config: AdminSecurityConfig;
  pendingRequests: PendingLoginRequest[];
  logs: SecurityLogEntry[];
}

