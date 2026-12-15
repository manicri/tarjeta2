import {
  AlertTriangle,
  Award,
  Cake,
  Check,
  ClipboardList,
  Clock,
  Crown,
  Edit3,
  Gift,
  Heart,
  Lock,
  LockOpen,
  Mail,
  MessageCircle,
  Minus,
  Plus,
  QrCode,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AdminAuthStatus,
  AdminDashboardStats,
  AdminSecurityOverview,
  AuditEntry,
  BirthdayClientRecord,
  ClientAdminRecord,
  PendingLoginRequest,
  SecurityLogEntry,
  SpaConfigPublic,
} from '../types';
import {
  buildAdminClientWhatsAppUrl,
  daysSinceDate,
  formatMemberNumber,
  formatNombreYPrimerApellido,
  getLoyaltyTier,
  type AdminWhatsAppTemplate,
} from '../utils/loyalty';
import { TierBadge } from './LoyaltyWalletCard3D';
import { QrScannerModal } from './QrScannerModal';

interface AdminPortalProps {
  config: SpaConfigPublic;
  pendingQrClientId?: string | null;
  onPendingQrHandled?: () => void;
  onConfigUpdated: (nextConfig: SpaConfigPublic) => void;
  onExitAdmin: () => void;
}

interface PendingApprovalState {
  requestId: string;
  pollSecret: string;
  expiresAt: string;
  ipAddress: string;
  deviceSummary: string;
  recipientsMasked: string[];
}

type AdminTab = 'clientes' | 'cumpleanos' | 'auditoria' | 'ajustes';
type ClientListFilter = 'todas' | 'premio_listo' | 'te_extranamos';
type AuditFilter = 'all' | 'movimientos' | 'canjes' | 'seguridad';

const MONTHS_ES = [
  { value: 1, label: 'Enero' },
  { value: 2, label: 'Febrero' },
  { value: 3, label: 'Marzo' },
  { value: 4, label: 'Abril' },
  { value: 5, label: 'Mayo' },
  { value: 6, label: 'Junio' },
  { value: 7, label: 'Julio' },
  { value: 8, label: 'Agosto' },
  { value: 9, label: 'Septiembre' },
  { value: 10, label: 'Octubre' },
  { value: 11, label: 'Noviembre' },
  { value: 12, label: 'Diciembre' },
];

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-CO', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const AdminPortal: React.FC<AdminPortalProps> = ({
  config,
  pendingQrClientId = null,
  onPendingQrHandled,
  onConfigUpdated,
  onExitAdmin,
}) => {
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<PendingApprovalState | null>(null);
  const [smtpSetupNotice, setSmtpSetupNotice] = useState(false);

  // Admin workspace state
  const [activeTab, setActiveTab] = useState<AdminTab>('clientes');
  const [searchQuery, setSearchQuery] = useState('');
  const [clientFilter, setClientFilter] = useState<ClientListFilter>('todas');
  const [clients, setClients] = useState<ClientAdminRecord[]>([]);
  const [stats, setStats] = useState<AdminDashboardStats>({
    heartsToday: 0,
    birthdaysThisMonth: 0,
    clientsWithRewardReady: 0,
  });
  const [clientsLoading, setClientsLoading] = useState(false);
  const [selectedClient, setSelectedClient] = useState<ClientAdminRecord | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  // One-step heart action + 5-second safety cooldown
  const [customService, setCustomService] = useState('');
  const [heartLockSeconds, setHeartLockSeconds] = useState(0);
  const [confirmRemoveHeart, setConfirmRemoveHeart] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [scanBannerError, setScanBannerError] = useState<string | null>(null);

  // Create / Edit Client Modal
  const [clientModalMode, setClientModalMode] = useState<'create' | 'edit' | null>(null);
  const [formNombre, setFormNombre] = useState('');
  const [formCedula, setFormCedula] = useState('');
  const [formCelular, setFormCelular] = useState('');
  const [formDay, setFormDay] = useState('1');
  const [formMonth, setFormMonth] = useState('1');
  const [formYear, setFormYear] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSaving, setFormSaving] = useState(false);

  // Birthdays, Audit & Security
  const [birthdays, setBirthdays] = useState<BirthdayClientRecord[]>([]);
  const [birthdaysLoading, setBirthdaysLoading] = useState(false);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all');
  const [auditLoading, setAuditLoading] = useState(false);
  const [securityLogs, setSecurityLogs] = useState<SecurityLogEntry[]>([]);
  const [pendingRequests, setPendingRequests] = useState<PendingLoginRequest[]>([]);
  const [securityLoading, setSecurityLoading] = useState(false);
  const [decidingRequestId, setDecidingRequestId] = useState<string | null>(null);

  // Spa & Security Settings
  const [cfgReward5, setCfgReward5] = useState(config.reward5Hearts);
  const [cfgRewardBirthday, setCfgRewardBirthday] = useState(config.rewardBirthday);
  const [cfgWelcomeMessage, setCfgWelcomeMessage] = useState(config.welcomeMessage || '');
  const [cfgWhatsappNumber, setCfgWhatsappNumber] = useState(config.whatsappNumber || '');
  const [cfgServicesText, setCfgServicesText] = useState(config.services.join(', '));
  const [cfgTplWelcome, setCfgTplWelcome] = useState(config.whatsappTemplateWelcome || '');
  const [cfgTplBirthday, setCfgTplBirthday] = useState(config.whatsappTemplateBirthday || '');
  const [cfgTplReminder, setCfgTplReminder] = useState(config.whatsappTemplateReminder || '');
  const [cfgAlertEmailPrimary, setCfgAlertEmailPrimary] = useState('adridel2300@gmail.com');
  const [cfgAlertEmailSecondary, setCfgAlertEmailSecondary] = useState('');
  const [cfgRequireApproval, setCfgRequireApproval] = useState(true);
  const [cfgSmtpConfigured, setCfgSmtpConfigured] = useState(false);
  const [cfgTestingEmail, setCfgTestingEmail] = useState(false);
  const [cfgNewPin, setCfgNewPin] = useState('');
  const [cfgSaving, setCfgSaving] = useState(false);
  const [cfgNotice, setCfgNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setCfgReward5(config.reward5Hearts);
    setCfgRewardBirthday(config.rewardBirthday);
    setCfgWelcomeMessage(config.welcomeMessage || '');
    setCfgWhatsappNumber(config.whatsappNumber || '');
    setCfgServicesText(config.services.join(', '));
    setCfgTplWelcome(config.whatsappTemplateWelcome || '');
    setCfgTplBirthday(config.whatsappTemplateBirthday || '');
    setCfgTplReminder(config.whatsappTemplateReminder || '');
  }, [config]);

  useEffect(() => {
    let active = true;
    setAuthLoading(true);
    try {
      window.localStorage.removeItem('marobel_admin_token');
    } catch {
      // Ignore cleanup errors
    }

    Promise.all([
      fetch('/api/admin/auth-status', { credentials: 'include' }).then(async (r) => ({
        ok: r.ok,
        data: (await r.json()) as AdminAuthStatus & { error?: string },
      })),
      fetch('/api/admin/session', { credentials: 'include' })
        .then(
          async (r): Promise<{ authenticated?: boolean; token?: string }> =>
            r.ok
              ? ((await r.json()) as { authenticated?: boolean; token?: string })
              : { authenticated: false }
        )
        .catch((): { authenticated?: boolean; token?: string } => ({ authenticated: false })),
    ])
      .then(([statusRes, sessionRes]) => {
        if (!active) return;
        if (!statusRes.ok) {
          setAuthError(statusRes.data.error || 'No pudimos verificar el estado de acceso.');
          return;
        }
        setAuthStatus(statusRes.data);
        setCfgSmtpConfigured(Boolean(statusRes.data.smtpConfigured));
        if (sessionRes.authenticated && sessionRes.token) {
          setAdminToken(sessionRes.token);
        }
      })
      .catch(() => {
        if (active) setAuthError('No pudimos verificar el estado de acceso.');
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Poll pending 1-of-2 owner email approval when waiting after correct PIN
  useEffect(() => {
    if (!pendingApproval || adminToken) return;
    let active = true;

    const pollOnce = async () => {
      try {
        const res = await fetch(`/api/admin/login-status/${encodeURIComponent(pendingApproval.requestId)}`, {
          credentials: 'include',
          headers: {
            'x-request-secret': pendingApproval.pollSecret,
          },
        });
        const data = (await res.json()) as {
          status?: 'pending' | 'approved' | 'rejected' | 'expired';
          token?: string;
          error?: string;
        };
        if (!active) return;

        if (res.ok && data.status === 'approved' && data.token) {
          setAdminToken(data.token);
          setPendingApproval(null);
          setPinInput('');
          setAuthError(null);
          return;
        }
        if (data.status === 'rejected' || data.status === 'expired' || res.status === 403 || res.status === 410) {
          setPendingApproval(null);
          setAuthError(data.error || 'La autorización fue rechazada o expiró.');
        }
      } catch {
        // Keep polling on transient network blip
      }
    };

    const timer = setInterval(() => {
      void pollOnce();
    }, 2500);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [pendingApproval, adminToken]);

  useEffect(() => {
    if (heartLockSeconds <= 0) return;
    const timer = setTimeout(() => {
      setHeartLockSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [heartLockSeconds]);

  const adminFetch = useCallback(
    async (url: string, options: RequestInit = {}): Promise<Response> => {
      const headers = new Headers(options.headers);
      if (adminToken) {
        headers.set('Authorization', `Bearer ${adminToken}`);
      }
      if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(url, { ...options, credentials: 'include', headers });
      if (res.status === 401) {
        setAdminToken(null);
        setAuthError('Tu sesión expiró. Ingresa tu PIN nuevamente.');
      }
      return res;
    },
    [adminToken]
  );

  const loadClients = useCallback(
    async (query: string) => {
      if (!adminToken) return;
      setClientsLoading(true);
      try {
        const res = await adminFetch(`/api/admin/clients?q=${encodeURIComponent(query)}`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          clients?: ClientAdminRecord[];
          stats?: AdminDashboardStats;
        };
        if (data.clients) setClients(data.clients);
        if (data.stats) setStats(data.stats);
      } finally {
        setClientsLoading(false);
      }
    },
    [adminFetch, adminToken]
  );

  const loadBirthdays = useCallback(async () => {
    if (!adminToken) return;
    setBirthdaysLoading(true);
    try {
      const res = await adminFetch('/api/admin/birthdays');
      if (!res.ok) return;
      const data = (await res.json()) as { birthdays?: BirthdayClientRecord[] };
      if (data.birthdays) setBirthdays(data.birthdays);
    } finally {
      setBirthdaysLoading(false);
    }
  }, [adminFetch, adminToken]);

  const loadSecurity = useCallback(async () => {
    if (!adminToken) return;
    setSecurityLoading(true);
    try {
      const res = await adminFetch('/api/admin/security');
      if (!res.ok) return;
      const data = (await res.json()) as AdminSecurityOverview;
      if (data.config) {
        setCfgAlertEmailPrimary(data.config.alertEmailPrimary || '');
        setCfgAlertEmailSecondary(data.config.alertEmailSecondary || '');
        setCfgRequireApproval(Boolean(data.config.requireLoginApproval));
        setCfgSmtpConfigured(Boolean(data.config.smtpConfigured));
      }
      if (Array.isArray(data.pendingRequests)) setPendingRequests(data.pendingRequests);
      if (Array.isArray(data.logs)) setSecurityLogs(data.logs);
    } finally {
      setSecurityLoading(false);
    }
  }, [adminFetch, adminToken]);

  const loadAudit = useCallback(
    async (filter: AuditFilter) => {
      if (!adminToken) return;
      if (filter === 'seguridad') {
        await loadSecurity();
        return;
      }
      setAuditLoading(true);
      try {
        const res = await adminFetch(`/api/admin/audit?filter=${filter}`);
        if (!res.ok) return;
        const data = (await res.json()) as { entries?: AuditEntry[] };
        if (data.entries) setAuditEntries(data.entries);
      } finally {
        setAuditLoading(false);
      }
    },
    [adminFetch, adminToken, loadSecurity]
  );

  useEffect(() => {
    if (!adminToken) return;
    void loadSecurity();
  }, [adminToken, loadSecurity]);

  useEffect(() => {
    if (!adminToken) return;
    if (activeTab === 'clientes') {
      const timer = setTimeout(() => {
        void loadClients(searchQuery);
      }, 150);
      return () => clearTimeout(timer);
    }
    if (activeTab === 'cumpleanos') {
      void loadBirthdays();
    }
    if (activeTab === 'auditoria') {
      void loadAudit(auditFilter);
    }
    if (activeTab === 'ajustes') {
      void loadSecurity();
    }
  }, [activeTab, adminToken, auditFilter, loadAudit, loadBirthdays, loadClients, loadSecurity, searchQuery]);

  // Real-time SSE updates (with serverless polling fallback)
  useEffect(() => {
    if (!adminToken) return;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    const refreshActiveTab = () => {
      if (activeTab === 'clientes') void loadClients(searchQuery);
      if (activeTab === 'cumpleanos') void loadBirthdays();
      if (activeTab === 'auditoria') void loadAudit(auditFilter);
    };
    const source = new EventSource('/api/events');
    source.addEventListener('serverless', () => {
      source.close();
      if (!pollTimer) {
        pollTimer = setInterval(refreshActiveTab, 15000);
      }
    });
    source.addEventListener('clients_changed', refreshActiveTab);
    return () => {
      source.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [activeTab, adminToken, auditFilter, loadAudit, loadBirthdays, loadClients, searchQuery]);

  const filteredClients = useMemo(() => {
    if (clientFilter === 'premio_listo') {
      return clients.filter((c) => c.corazones >= 10);
    }
    if (clientFilter === 'te_extranamos') {
      return clients.filter((c) => daysSinceDate(c.lastVisitAt) > 30);
    }
    return clients;
  }, [clients, clientFilter]);

  const handleSetupPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!/^\d{4,6}$/.test(pinInput.trim())) {
      setAuthError('El PIN debe tener entre 4 y 6 dígitos numéricos.');
      return;
    }
    if (pinInput.trim() !== confirmPinInput.trim()) {
      setAuthError('Los códigos PIN no coinciden.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/admin/setup-pin', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput.trim() }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'No se pudo guardar el PIN inicial.');
        return;
      }
      setAdminToken(data.token);
      setPinInput('');
      setConfirmPinInput('');
      setAuthStatus((prev) => (prev ? { ...prev, pinConfigured: true } : prev));
    } catch {
      setAuthError('Error de conexión con el servidor.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput.trim() }),
      });
      const data = (await res.json()) as {
        status?: 'authenticated' | 'pending_approval';
        token?: string;
        smtpWarning?: boolean;
        requestId?: string;
        pollSecret?: string;
        expiresAt?: string;
        ipAddress?: string;
        deviceSummary?: string;
        recipientsMasked?: string[];
        error?: string;
      };

      if (res.status === 202 && data.status === 'pending_approval' && data.requestId && data.pollSecret) {
        setPendingApproval({
          requestId: data.requestId,
          pollSecret: data.pollSecret,
          expiresAt: data.expiresAt || '',
          ipAddress: data.ipAddress || '',
          deviceSummary: data.deviceSummary || '',
          recipientsMasked: data.recipientsMasked || [],
        });
        setPinInput('');
        return;
      }

      if (!res.ok || !data.token) {
        setAuthError(data.error || 'PIN incorrecto.');
        return;
      }
      setSmtpSetupNotice(Boolean(data.smtpWarning));
      setAdminToken(data.token);
      setPinInput('');
    } catch {
      setAuthError('Error de conexión con el servidor.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const lockAdminPanel = useCallback(async () => {
    setAdminToken(null);
    setSelectedClient(null);
    setPendingApproval(null);
    try {
      await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' });
    } catch {
      // Ignore network errors during lock
    }
  }, []);

  const openClientById = useCallback(
    async (clientId: string) => {
      setScannerOpen(false);
      setActionFeedback(null);
      setScanBannerError(null);
      setConfirmRemoveHeart(false);
      setCustomService('');
      try {
        const res = await adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}`);
        const data = (await res.json()) as { client?: ClientAdminRecord; error?: string };
        if (!res.ok || !data.client) {
          setScanBannerError(data.error || 'No encontramos esa tarjeta QR.');
          return;
        }
        setSelectedClient(data.client);
        setActiveTab('clientes');
      } catch {
        setScanBannerError('No pudimos cargar la ficha de la clienta.');
      }
    },
    [adminFetch]
  );

  useEffect(() => {
    if (!adminToken || !pendingQrClientId) return;
    const idToOpen = pendingQrClientId;
    onPendingQrHandled?.();
    void openClientById(idToOpen);
  }, [adminToken, pendingQrClientId, onPendingQrHandled, openClientById]);

  const handleOneStepHeart = async (delta: 1 | -1, serviceName?: string) => {
    if (!selectedClient || actionBusy) return;
    if (delta === 1 && heartLockSeconds > 0) return;

    const servicioFinal =
      delta === 1 ? (serviceName ?? customService.trim()) || 'Visita Spa' : null;

    setActionBusy(true);
    setActionFeedback(null);
    try {
      const res = await adminFetch(`/api/admin/clients/${encodeURIComponent(selectedClient.id)}/hearts`, {
        method: 'POST',
        body: JSON.stringify({
          delta,
          servicio: servicioFinal,
          nota: delta === -1 ? 'Corrección manual desde panel' : null,
        }),
      });
      const data = (await res.json()) as { client?: ClientAdminRecord; error?: string };
      if (!res.ok || !data.client) {
        setActionFeedback({ type: 'err', text: data.error || 'No se pudo actualizar los corazones.' });
        return;
      }
      setSelectedClient(data.client);
      setConfirmRemoveHeart(false);
      if (delta === 1) {
        setHeartLockSeconds(5);
        setCustomService('');
        setActionFeedback({
          type: 'ok',
          text: `+1 corazón (${servicioFinal}) · Total ${data.client.corazones}/10.`,
        });
      } else {
        setActionFeedback({
          type: 'ok',
          text: `-1 corazón ajustado (${data.client.corazones}/10).`,
        });
      }
      void loadClients(searchQuery);
    } catch {
      setActionFeedback({ type: 'err', text: 'Error de conexión al guardar movimiento.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRedeemReward = async () => {
    if (!selectedClient || actionBusy || selectedClient.corazones < 10) return;
    setActionBusy(true);
    setActionFeedback(null);
    try {
      const res = await adminFetch(`/api/admin/clients/${encodeURIComponent(selectedClient.id)}/redeem-reward`, {
        method: 'POST',
      });
      const data = (await res.json()) as { client?: ClientAdminRecord; error?: string };
      if (!res.ok || !data.client) {
        setActionFeedback({ type: 'err', text: data.error || 'No se pudo canjear el premio.' });
        return;
      }
      setSelectedClient(data.client);
      setActionFeedback({
        type: 'ok',
        text: `¡Premio canjeado! Nueva tarjeta iniciada con corazón #1 de regalo (${data.client.tarjetasCompletadas} completadas).`,
      });
      void loadClients(searchQuery);
    } catch {
      setActionFeedback({ type: 'err', text: 'Error de conexión al canjear premio.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRedeemBirthday = async () => {
    if (!selectedClient || actionBusy || !selectedClient.birthdayGiftAvailable) return;
    setActionBusy(true);
    setActionFeedback(null);
    try {
      const res = await adminFetch(`/api/admin/clients/${encodeURIComponent(selectedClient.id)}/redeem-birthday`, {
        method: 'POST',
      });
      const data = (await res.json()) as { client?: ClientAdminRecord; error?: string };
      if (!res.ok || !data.client) {
        setActionFeedback({ type: 'err', text: data.error || 'No se pudo canjear el regalo de cumpleaños.' });
        return;
      }
      setSelectedClient(data.client);
      setActionFeedback({
        type: 'ok',
        text: '¡Regalo de cumpleaños registrado como canjeado para este año!',
      });
      void loadClients(searchQuery);
      void loadBirthdays();
    } catch {
      setActionFeedback({ type: 'err', text: 'Error de conexión al registrar regalo.' });
    } finally {
      setActionBusy(false);
    }
  };

  const openCreateModal = () => {
    setClientModalMode('create');
    setFormNombre('');
    setFormCedula('');
    setFormCelular('');
    setFormDay('1');
    setFormMonth('1');
    setFormYear('');
    setFormError(null);
  };

  const openEditModal = (c: ClientAdminRecord) => {
    setClientModalMode('edit');
    setFormNombre(c.nombre);
    setFormCedula(c.cedula);
    setFormCelular(c.celular);
    setFormDay(String(c.birthDay));
    setFormMonth(String(c.birthMonth));
    setFormYear(c.birthYear ? String(c.birthYear) : '');
    setFormError(null);
  };

  const handleSaveClientModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormSaving(true);
    setFormError(null);
    const payload = {
      nombre: formNombre,
      cedula: formCedula,
      celular: formCelular,
      birthDay: Number(formDay),
      birthMonth: Number(formMonth),
      birthYear: formYear.trim() ? Number(formYear.trim()) : null,
    };

    try {
      const isEdit = clientModalMode === 'edit' && selectedClient;
      const url = isEdit ? `/api/admin/clients/${encodeURIComponent(selectedClient.id)}` : '/api/admin/clients';
      const method = isEdit ? 'PUT' : 'POST';

      const res = await adminFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { client?: ClientAdminRecord; error?: string };
      if (!res.ok || !data.client) {
        setFormError(data.error || 'No se pudo guardar la información.');
        return;
      }
      setSelectedClient(data.client);
      setClientModalMode(null);
      setActionFeedback({
        type: 'ok',
        text: isEdit ? 'Datos actualizados correctamente.' : 'Clienta registrada con éxito.',
      });
      void loadClients(searchQuery);
    } catch {
      setFormError('Error de conexión al guardar.');
    } finally {
      setFormSaving(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setCfgSaving(true);
    setCfgNotice(null);
    try {
      const services = cfgServicesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await adminFetch('/api/admin/config', {
        method: 'PUT',
        body: JSON.stringify({
          reward5Hearts: cfgReward5,
          rewardBirthday: cfgRewardBirthday,
          welcomeMessage: cfgWelcomeMessage,
          whatsappNumber: cfgWhatsappNumber,
          whatsappTemplateWelcome: cfgTplWelcome,
          whatsappTemplateBirthday: cfgTplBirthday,
          whatsappTemplateReminder: cfgTplReminder,
          alertEmailPrimary: cfgAlertEmailPrimary.trim(),
          alertEmailSecondary: cfgAlertEmailSecondary.trim(),
          requireLoginApproval: cfgRequireApproval,
          services,
          newPin: cfgNewPin.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        config?: SpaConfigPublic;
        securityConfig?: {
          alertEmailPrimary: string;
          alertEmailSecondary: string;
          requireLoginApproval: boolean;
          smtpConfigured: boolean;
        };
        error?: string;
      };
      if (!res.ok || !data.config) {
        setCfgNotice({ type: 'err', text: data.error || 'No se pudo guardar la configuración.' });
        return;
      }
      onConfigUpdated(data.config);
      if (data.securityConfig) {
        setCfgAlertEmailPrimary(data.securityConfig.alertEmailPrimary);
        setCfgAlertEmailSecondary(data.securityConfig.alertEmailSecondary);
        setCfgRequireApproval(data.securityConfig.requireLoginApproval);
        setCfgSmtpConfigured(data.securityConfig.smtpConfigured);
      }
      setCfgNewPin('');
      setCfgNotice({ type: 'ok', text: 'Configuración guardada y sincronizada en tiempo real.' });
    } catch {
      setCfgNotice({ type: 'err', text: 'Error de conexión al guardar configuración.' });
    } finally {
      setCfgSaving(false);
    }
  };

  const handleTestSecurityEmail = async () => {
    setCfgTestingEmail(true);
    setCfgNotice(null);
    try {
      const res = await adminFetch('/api/admin/security/test-email', { method: 'POST' });
      const data = (await res.json()) as { ok?: boolean; sentTo?: string[]; error?: string };
      if (!res.ok || !data.ok) {
        setCfgNotice({ type: 'err', text: data.error || 'No se pudo enviar el correo de prueba.' });
        return;
      }
      setCfgNotice({
        type: 'ok',
        text: `Correo de prueba enviado a: ${(data.sentTo || []).join(', ')}. Revisa tu bandeja (o spam).`,
      });
      void loadSecurity();
    } catch {
      setCfgNotice({ type: 'err', text: 'Error de conexión al enviar correo de prueba.' });
    } finally {
      setCfgTestingEmail(false);
    }
  };

  const handleDecideRequestInApp = async (requestId: string, action: 'approve' | 'reject') => {
    setDecidingRequestId(requestId);
    try {
      const res = await adminFetch(`/api/admin/security/requests/${encodeURIComponent(requestId)}/decide`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        void loadSecurity();
      }
    } finally {
      setDecidingRequestId(null);
    }
  };

  // PIN Auth Gate Screen
  if (!adminToken) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10">
        <div className="rounded-3xl border border-[#9E6B3B]/30 bg-white/85 p-6 sm:p-8 shadow-xl">
          <div className="flex items-center justify-between gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#5D3A1A] text-[#F6F0E6]">
              <ShieldCheck className="h-6 w-6" aria-hidden="true" />
            </div>
            <button
              type="button"
              onClick={onExitAdmin}
              className="min-h-[40px] rounded-xl px-3 text-xs font-semibold text-[#5D3A1A] hover:bg-[#E5D7C5]"
            >
              Volver a clienta
            </button>
          </div>

          {authLoading ? (
            <p className="mt-6 text-sm text-[#5D3A1A]/75">Verificando acceso...</p>
          ) : pendingApproval ? (
            <div className="mt-5 space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#9E6B3B]">
                <Mail className="h-4 w-4" aria-hidden="true" />
                <span>Autorización en curso</span>
              </div>
              <h1 className="font-display text-3xl font-semibold text-[#5D3A1A]">
                Esperando permiso
              </h1>
              <p className="text-sm leading-relaxed text-[#5D3A1A]/85">
                Tu PIN es correcto. Por seguridad, enviamos un enlace de confirmación a{' '}
                <strong>{pendingApproval.recipientsMasked.join(' y ')}</strong>. Cuando tú o tu tía presionen{' '}
                <strong>Permitir acceso</strong>, entrarás automáticamente.
              </p>

              <div className="rounded-2xl border border-[#9E6B3B]/30 bg-[#F6F0E6] p-4 text-xs text-[#5D3A1A] space-y-1.5 tabular-nums">
                <p>
                  <strong>Solicitud:</strong> {pendingApproval.requestId}
                </p>
                <p>
                  <strong>IP detectada:</strong> {pendingApproval.ipAddress}
                </p>
                <p>
                  <strong>Dispositivo:</strong> {pendingApproval.deviceSummary}
                </p>
              </div>

              <div className="flex items-center gap-2.5 rounded-xl bg-[#E3B8A8]/30 px-4 py-3 text-xs font-medium text-[#5D3A1A]">
                <Clock className="h-4 w-4 animate-pulse text-[#9E6B3B] shrink-0" aria-hidden="true" />
                <span>Comprobando aprobación automáticamente...</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setPendingApproval(null);
                  setAuthError(null);
                }}
                className="min-h-[44px] w-full rounded-2xl border border-[#5D3A1A]/25 text-xs font-semibold text-[#5D3A1A] hover:bg-[#E5D7C5]"
              >
                Cancelar solicitud
              </button>
            </div>
          ) : authStatus && !authStatus.pinConfigured ? (
            <>
              <h1 className="mt-5 font-display text-3xl font-semibold text-[#5D3A1A]">
                Configurar PIN del Spa
              </h1>
              <p className="mt-1.5 text-sm text-[#5D3A1A]/80">
                Crea tu PIN privado de 4 a 6 dígitos para proteger el panel de administradora ({authStatus.adminEmail}).
              </p>

              <form onSubmit={handleSetupPin} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="setup-pin" className="block text-xs font-semibold text-[#5D3A1A] mb-1">
                    Nuevo PIN numérico (4 a 6 dígitos)
                  </label>
                  <input
                    id="setup-pin"
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]{4,6}"
                    maxLength={6}
                    required
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="••••"
                    className="min-h-[48px] w-full rounded-2xl border border-[#9E6B3B]/35 bg-[#F6F0E6] px-4 text-center text-xl tracking-[0.4em] text-[#1E1E1E] focus:border-[#5D3A1A] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="setup-pin-confirm" className="block text-xs font-semibold text-[#5D3A1A] mb-1">
                    Confirmar PIN
                  </label>
                  <input
                    id="setup-pin-confirm"
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]{4,6}"
                    maxLength={6}
                    required
                    value={confirmPinInput}
                    onChange={(e) => setConfirmPinInput(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="••••"
                    className="min-h-[48px] w-full rounded-2xl border border-[#9E6B3B]/35 bg-[#F6F0E6] px-4 text-center text-xl tracking-[0.4em] text-[#1E1E1E] focus:border-[#5D3A1A] focus:outline-none"
                  />
                </div>

                {authError && (
                  <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="min-h-[48px] w-full rounded-2xl bg-[#5D3A1A] text-sm font-semibold text-[#F6F0E6] transition hover:bg-[#1E1E1E] disabled:opacity-60"
                >
                  {authSubmitting ? 'Guardando PIN...' : 'Guardar PIN y entrar'}
                </button>
              </form>
            </>
          ) : (
            <>
              <h1 className="mt-5 font-display text-3xl font-semibold text-[#5D3A1A]">
                Acceso Administradora
              </h1>
              <p className="mt-1.5 text-sm text-[#5D3A1A]/80">
                Ingresa tu PIN de seguridad de {config.spaName} para otorgar corazones y gestionar premios.
              </p>

              {pendingQrClientId && (
                <div className="mt-4 rounded-2xl border border-[#9E6B3B]/45 bg-[#E3B8A8]/35 px-4 py-3 text-xs font-semibold text-[#5D3A1A]">
                  Código QR escaneado. Solo la administradora con PIN puede abrir esta ficha y sumar corazones.
                </div>
              )}

              <form onSubmit={handleLogin} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="login-pin" className="block text-xs font-semibold text-[#5D3A1A] mb-1.5">
                    PIN de seguridad
                  </label>
                  <input
                    id="login-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    autoFocus
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="••••"
                    className="min-h-[52px] w-full rounded-2xl border border-[#9E6B3B]/35 bg-[#F6F0E6] px-4 text-center text-2xl tracking-[0.45em] text-[#1E1E1E] focus:border-[#5D3A1A] focus:outline-none"
                  />
                </div>

                {authError && (
                  <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="min-h-[48px] w-full rounded-2xl bg-[#5D3A1A] text-sm font-semibold text-[#F6F0E6] transition hover:bg-[#1E1E1E] disabled:opacity-60"
                >
                  {authSubmitting ? 'Verificando...' : 'Desbloquear panel'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    );
  }

  const currentMonthName = MONTHS_ES[new Date().getMonth()]?.label || '';

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 lg:pb-12">
      {/* Desktop Top Sub-Navigation */}
      <div className="mb-6 hidden lg:flex items-center justify-between gap-6 border-b border-[#5D3A1A]/12 pb-3">
        <div className="flex items-center gap-2">
          {(
            [
              { id: 'clientes', label: 'Clientas y QR', icon: Users },
              { id: 'cumpleanos', label: 'Cumpleaños del Mes', icon: Cake },
              { id: 'auditoria', label: 'Auditoría', icon: ClipboardList },
              { id: 'ajustes', label: 'Configuración del Spa', icon: Settings },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-sm font-medium transition whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#5D3A1A] text-[#F6F0E6]'
                    : 'text-[#5D3A1A] hover:bg-[#E5D7C5]/75'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void lockAdminPanel()}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#5D3A1A]/20 px-3.5 text-xs font-semibold text-[#5D3A1A] hover:bg-[#E5D7C5]"
        >
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Bloquear PIN</span>
        </button>
      </div>

      {pendingRequests.length > 0 && (
        <div className="mb-4 rounded-2xl border border-[#9E6B3B]/45 bg-[#E3B8A8]/35 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#5D3A1A]">
            <ShieldAlert className="h-4 w-4 text-[#9E6B3B]" aria-hidden="true" />
            <span>Solicitud de acceso pendiente de aprobación</span>
          </div>
          {pendingRequests.map((reqItem) => (
            <div
              key={reqItem.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-white/85 px-4 py-3 text-xs text-[#5D3A1A]"
            >
              <div className="space-y-0.5 min-w-0">
                <p className="font-semibold">
                  {reqItem.id} · IP: {reqItem.ipAddress}
                </p>
                <p className="text-[#5D3A1A]/75 truncate">
                  {reqItem.deviceSummary} · {formatDateTime(reqItem.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={decidingRequestId === reqItem.id}
                  onClick={() => void handleDecideRequestInApp(reqItem.id, 'approve')}
                  className="min-h-[38px] rounded-xl bg-[#5D3A1A] px-3.5 text-xs font-semibold text-[#F6F0E6] hover:bg-[#1E1E1E] disabled:opacity-50"
                >
                  Permitir acceso
                </button>
                <button
                  type="button"
                  disabled={decidingRequestId === reqItem.id}
                  onClick={() => void handleDecideRequestInApp(reqItem.id, 'reject')}
                  className="min-h-[38px] rounded-xl border border-red-800/25 bg-red-50 px-3.5 text-xs font-semibold text-red-900 hover:bg-red-100 disabled:opacity-50"
                >
                  Rechazar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {smtpSetupNotice && !cfgSmtpConfigured && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-[#9E6B3B]/35 bg-[#F6F0E6] px-4 py-3 text-xs text-[#5D3A1A]">
          <span>
            <strong>Falta activar el correo del servidor:</strong> configura tus correos en{' '}
            <button
              type="button"
              onClick={() => setActiveTab('ajustes')}
              className="font-bold underline underline-offset-2"
            >
              Configuración del Spa
            </button>{' '}
            y agrega las variables SMTP en Netlify para recibir alertas de intentos fallidos y aprobar accesos por correo.
          </span>
          <button
            type="button"
            onClick={() => setSmtpSetupNotice(false)}
            className="rounded-lg p-1 hover:bg-[#E5D7C5]"
            aria-label="Cerrar aviso"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {scanBannerError && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-red-800/20 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
          <span>{scanBannerError}</span>
          <button
            type="button"
            onClick={() => setScanBannerError(null)}
            className="rounded-lg p-1 hover:bg-red-100"
            aria-label="Cerrar aviso"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* TAB 1: DASHBOARD + CLIENTAS + ESCÁNER QR */}
      {activeTab === 'clientes' && (
        <div className="space-y-5">
          {/* 3 Tarjetas de Resumen del Dashboard */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
            <div className="rounded-2xl border border-[#9E6B3B]/25 bg-white/80 p-3.5 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] sm:text-xs font-medium text-[#5D3A1A]/75 leading-tight">
                  Corazones hoy
                </p>
                <Heart className="h-4 w-4 text-[#9E6B3B] fill-[#E3B8A8] shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-2xl sm:text-4xl font-semibold text-[#5D3A1A] tabular-nums">
                {stats.heartsToday}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('cumpleanos')}
              className="rounded-2xl border border-[#9E6B3B]/25 bg-white/80 p-3.5 sm:p-5 text-left transition hover:border-[#9E6B3B]/60 hover:bg-white"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] sm:text-xs font-medium text-[#5D3A1A]/75 leading-tight">
                  Cumples del mes
                </p>
                <Cake className="h-4 w-4 text-[#9E6B3B] shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-2xl sm:text-4xl font-semibold text-[#5D3A1A] tabular-nums">
                {stats.birthdaysThisMonth}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setClientFilter((prev) => (prev === 'premio_listo' ? 'todas' : 'premio_listo'))}
              className={`rounded-2xl border p-3.5 sm:p-5 text-left transition ${
                clientFilter === 'premio_listo'
                  ? 'border-[#9E6B3B] bg-[#E5D7C5]/75'
                  : 'border-[#9E6B3B]/25 bg-white/80 hover:border-[#9E6B3B]/60 hover:bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] sm:text-xs font-medium text-[#5D3A1A]/75 leading-tight">
                  Premio listo (10/10)
                </p>
                <Gift className="h-4 w-4 text-[#9E6B3B] shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-2xl sm:text-4xl font-semibold text-[#5D3A1A] tabular-nums">
                {stats.clientsWithRewardReady}
              </p>
            </button>
          </div>

          {/* Controles principales: Escáner QR + Nueva Clienta + Buscador + Filtros */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2 sm:w-auto">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="inline-flex min-h-[46px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-2xl bg-[#9E6B3B] px-4 sm:px-5 text-sm font-semibold text-[#F6F0E6] shadow-sm transition hover:bg-[#5D3A1A] active:scale-[0.99] whitespace-nowrap"
              >
                <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Escanear QR</span>
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-2xl bg-[#5D3A1A] px-4 text-sm font-semibold text-[#F6F0E6] transition hover:bg-[#1E1E1E] whitespace-nowrap shrink-0"
              >
                <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Nueva</span>
              </button>
            </div>

            <div className="relative flex-1 sm:max-w-sm">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9E6B3B]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nombre, celular o cédula..."
                className="min-h-[48px] w-full rounded-2xl border border-[#9E6B3B]/30 bg-white/85 pl-10 pr-4 text-sm text-[#1E1E1E] placeholder:text-[#5D3A1A]/50 focus:border-[#5D3A1A] focus:outline-none"
              />
            </div>
          </div>

          {/* Filtros segmentados incluyendo "Te extrañamos (+30 días)" */}
          <div className="scroll-ios flex items-center gap-1.5 overflow-x-auto pb-1">
            {(
              [
                { id: 'todas', label: 'Todas las clientas' },
                { id: 'premio_listo', label: 'Premio listo (10/10)' },
                { id: 'te_extranamos', label: 'Te extrañamos (+30 días)' },
              ] as const
            ).map((f) => {
              const active = clientFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setClientFilter(f.id)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#5D3A1A] text-[#F6F0E6]'
                      : 'border border-[#9E6B3B]/25 bg-white/70 text-[#5D3A1A] hover:bg-[#E5D7C5]/75'
                  }`}
                >
                  {f.id === 'te_extranamos' && <Clock className="h-3.5 w-3.5" aria-hidden="true" />}
                  {f.id === 'premio_listo' && <Gift className="h-3.5 w-3.5" aria-hidden="true" />}
                  <span>{f.label}</span>
                </button>
              );
            })}
          </div>

          {/* Lista de Clientas */}
          <div className="rounded-3xl border border-[#5D3A1A]/12 bg-white/80 overflow-hidden">
            {clientsLoading ? (
              <p className="p-8 text-center text-sm text-[#5D3A1A]/75">Cargando clientas...</p>
            ) : filteredClients.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-[#5D3A1A]">
                  {clientFilter === 'te_extranamos'
                    ? '¡Excelente! No tienes clientas con más de 30 días sin visitarte.'
                    : clientFilter === 'premio_listo'
                      ? 'No hay clientas con 10/10 corazones pendientes por canjear.'
                      : searchQuery
                        ? 'No hay clientas que coincidan con tu búsqueda.'
                        : 'Aún no hay clientas registradas.'}
                </p>
                {clientFilter === 'todas' && !searchQuery && (
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="mt-3 inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#E5D7C5] px-4 text-xs font-semibold text-[#5D3A1A] hover:bg-[#E3B8A8]/70"
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Registrar primera clienta</span>
                  </button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-[#5D3A1A]/10">
                {filteredClients.map((item) => {
                  const tier = getLoyaltyTier(item.corazones);
                  const inactiveDays = daysSinceDate(item.lastVisitAt);
                  const isMissYou = inactiveDays > 30;
                  const waTemplate: AdminWhatsAppTemplate = item.birthdayGiftAvailable
                    ? 'cumpleanos'
                    : isMissYou
                      ? 'recordatorio'
                      : 'bienvenida';
                  const waUrl = buildAdminClientWhatsAppUrl(
                    item.celular,
                    item.nombre,
                    config,
                    waTemplate
                  );

                  return (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2.5 px-4 py-3.5 sm:px-5 hover:bg-[#F6F0E6]/75 transition"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedClient(item);
                          setActionFeedback(null);
                          setConfirmRemoveHeart(false);
                          setCustomService('');
                        }}
                        className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left min-h-[48px]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="font-semibold text-sm sm:text-base text-[#5D3A1A] truncate">
                              {item.nombre}
                            </p>
                            {tier.isVip && (
                              <Crown
                                className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0"
                                aria-label="Marobel VIP"
                              />
                            )}
                            {tier.isGold && (
                              <Award
                                className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0"
                                aria-label="Marobel Gold"
                              />
                            )}
                            {tier.isClassic && (
                              <Star
                                className="h-3.5 w-3.5 fill-[#E3B8A8] text-[#9E6B3B] shrink-0"
                                aria-label="Marobel Classic"
                              />
                            )}
                            {item.birthdayGiftAvailable && (
                              <Cake
                                className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0"
                                aria-label="Cumpleañera con regalo disponible"
                              />
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#5D3A1A]/75 tabular-nums truncate">
                            {formatMemberNumber(item.memberNumber)} · {item.celular}
                            {isMissYou ? ` · Hace ${inactiveDays} días` : ` · ${tier.label}`}
                          </p>
                        </div>

                        <div className="text-right shrink-0 tabular-nums">
                          <span className="inline-flex items-center gap-1 text-sm font-semibold text-[#5D3A1A]">
                            <Heart className="h-3.5 w-3.5 fill-[#E3B8A8] text-[#9E6B3B]" aria-hidden="true" />
                            {item.corazones}/10
                          </span>
                          <p className="text-[11px] text-[#5D3A1A]/65">
                            {item.tarjetasCompletadas} compl.
                          </p>
                        </div>
                      </button>

                      {/* Botón directo de WhatsApp junto a cada clienta */}
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={
                          waTemplate === 'cumpleanos'
                            ? 'Enviar felicitación de cumpleaños por WhatsApp'
                            : waTemplate === 'recordatorio'
                              ? 'Enviar recordatorio de visita por WhatsApp'
                              : 'Enviar saludo de bienvenida por WhatsApp'
                        }
                        aria-label={`Enviar WhatsApp a ${item.nombre}`}
                        className="inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#9E6B3B]/30 bg-[#F6F0E6] px-3 text-xs font-semibold text-[#5D3A1A] transition hover:bg-[#E5D7C5] shrink-0"
                      >
                        <MessageCircle className="h-4 w-4 text-[#9E6B3B]" aria-hidden="true" />
                        <span className="hidden sm:inline">
                          {waTemplate === 'recordatorio' ? 'Invitar' : 'WhatsApp'}
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CUMPLEAÑOS DEL MES */}
      {activeTab === 'cumpleanos' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-3xl font-semibold text-[#5D3A1A]">
                Cumpleaños de {currentMonthName}
              </h2>
              <p className="text-sm text-[#5D3A1A]/80">
                Envía un mensaje por WhatsApp invitando a tus clientas a reclamar su regalo especial.
              </p>
            </div>
            <span className="text-sm font-semibold text-[#9E6B3B] tabular-nums">
              {birthdays.length} {birthdays.length === 1 ? 'cumpleañera' : 'cumpleañeras'}
            </span>
          </div>

          <div className="rounded-3xl border border-[#5D3A1A]/12 bg-white/80 overflow-hidden">
            {birthdaysLoading ? (
              <p className="p-8 text-center text-sm text-[#5D3A1A]/75">Cargando cumpleañeras...</p>
            ) : birthdays.length === 0 ? (
              <div className="p-10 text-center">
                <Cake className="mx-auto h-9 w-9 text-[#9E6B3B]/65" aria-hidden="true" />
                <p className="mt-3 text-sm font-medium text-[#5D3A1A]">
                  No hay clientas registradas que cumplan años en {currentMonthName}.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#5D3A1A]/10">
                {birthdays.map((b) => (
                  <li
                    key={b.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:px-6"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-base text-[#5D3A1A] flex items-center gap-2">
                        <span>{b.nombre}</span>
                        <span className="text-xs font-medium text-[#9E6B3B] tabular-nums">
                          · Día {b.birthDay}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-[#5D3A1A]/75 tabular-nums">
                        {formatMemberNumber(b.memberNumber)} · Cel. {b.celular} ·{' '}
                        {b.birthdayGiftRedeemedThisYear
                          ? 'Regalo de este año ya canjeado'
                          : 'Regalo disponible este mes'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void openClientById(b.id)}
                        className="min-h-[44px] rounded-xl border border-[#9E6B3B]/30 px-3.5 text-xs font-semibold text-[#5D3A1A] hover:bg-[#E5D7C5] whitespace-nowrap shrink-0"
                      >
                        Abrir ficha
                      </button>
                      <a
                        href={buildAdminClientWhatsAppUrl(b.celular, b.nombre, config, 'cumpleanos')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#5D3A1A] px-4 text-xs font-semibold text-[#F6F0E6] transition hover:bg-[#1E1E1E] whitespace-nowrap shrink-0"
                      >
                        <MessageCircle className="h-4 w-4" aria-hidden="true" />
                        <span>Felicitar WhatsApp</span>
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PANEL DE AUDITORÍA Y SEGURIDAD */}
      {activeTab === 'auditoria' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-3xl font-semibold text-[#5D3A1A]">
                Auditoría y Seguridad
              </h2>
              <p className="text-sm text-[#5D3A1A]/80">
                Historial de corazones, canjes, accesos permitidos e intentos fallidos con dirección IP.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#E5D7C5]/75 p-1">
              {(
                [
                  { id: 'all', label: 'Todo' },
                  { id: 'movimientos', label: 'Corazones' },
                  { id: 'canjes', label: 'Canjes' },
                  { id: 'seguridad', label: 'Seguridad e IPs' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAuditFilter(f.id)}
                  className={`min-h-[38px] rounded-lg px-3.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                    auditFilter === f.id
                      ? 'bg-[#5D3A1A] text-[#F6F0E6]'
                      : 'text-[#5D3A1A] hover:bg-white/60'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {auditFilter === 'seguridad' ? (
            <div className="rounded-3xl border border-[#5D3A1A]/12 bg-white/80 overflow-hidden">
              {securityLoading ? (
                <p className="p-8 text-center text-sm text-[#5D3A1A]/75">Cargando registro de seguridad...</p>
              ) : securityLogs.length === 0 ? (
                <p className="p-10 text-center text-sm text-[#5D3A1A]/75">
                  Aún no hay eventos de acceso o seguridad registrados.
                </p>
              ) : (
                <ul className="divide-y divide-[#5D3A1A]/10">
                  {securityLogs.map((log) => (
                    <li key={log.id} className="flex items-start justify-between gap-4 p-4 sm:px-6">
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl shrink-0 ${
                            log.status === 'blocked'
                              ? 'bg-red-100 text-red-900'
                              : log.status === 'warning'
                                ? 'bg-amber-100 text-amber-900'
                                : log.status === 'pending'
                                  ? 'bg-[#E3B8A8]/55 text-[#5D3A1A]'
                                  : 'bg-[#E5D7C5] text-[#5D3A1A]'
                          }`}
                        >
                          {log.status === 'blocked' ? (
                            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                          ) : log.status === 'warning' ? (
                            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                          ) : log.status === 'pending' ? (
                            <Clock className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-semibold text-[#5D3A1A]">{log.details}</p>
                          <p className="text-xs text-[#1E1E1E]/80 tabular-nums">
                            <strong>IP:</strong> {log.ipAddress}
                            {log.deviceSummary ? ` · ${log.deviceSummary}` : ''}
                            {log.actor ? ` · Por: ${log.actor}` : ''}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs text-[#5D3A1A]/70 tabular-nums shrink-0">
                        {formatDateTime(log.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="rounded-3xl border border-[#5D3A1A]/12 bg-white/80 overflow-hidden">
              {auditLoading ? (
                <p className="p-8 text-center text-sm text-[#5D3A1A]/75">Cargando auditoría...</p>
              ) : auditEntries.length === 0 ? (
                <p className="p-10 text-center text-sm text-[#5D3A1A]/75">
                  Aún no hay movimientos o canjes registrados en la auditoría.
                </p>
              ) : (
                <ul className="divide-y divide-[#5D3A1A]/10">
                  {auditEntries.map((entry) => (
                    <li key={entry.id} className="flex items-start justify-between gap-4 p-4 sm:px-6">
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl shrink-0 ${
                            entry.recordKind === 'canje'
                              ? entry.tipo === 'regalo_cumpleanos'
                                ? 'bg-[#E3B8A8]/55 text-[#5D3A1A]'
                                : 'bg-[#9E6B3B] text-[#F6F0E6]'
                              : entry.delta > 0
                                ? 'bg-[#E3B8A8]/35 text-[#9E6B3B]'
                                : 'bg-[#E5D7C5] text-[#5D3A1A]'
                          }`}
                        >
                          {entry.recordKind === 'canje' ? (
                            entry.tipo === 'regalo_cumpleanos' ? (
                              <Cake className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Gift className="h-4 w-4" aria-hidden="true" />
                            )
                          ) : (
                            <Heart className="h-4 w-4 fill-current" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#5D3A1A] truncate">
                            {entry.clienteNombre}
                          </p>
                          {entry.recordKind === 'movimiento' ? (
                            <p className="text-xs text-[#1E1E1E]/85 mt-0.5">
                              {entry.delta > 0 ? '+1 corazón' : '-1 corazón'}
                              {entry.servicio ? ` · ${entry.servicio}` : ''}
                              {entry.nota ? ` · ${entry.nota}` : ''}
                              {` · Quedó en ${entry.corazonesDespues}/10`}
                            </p>
                          ) : (
                            <p className="text-xs text-[#1E1E1E]/85 mt-0.5">
                              {entry.tipo === 'regalo_cumpleanos'
                                ? `Regalo de cumpleaños ${entry.anio}`
                                : `Premio 10 corazones (Tarjeta #${entry.tarjetasCompletadasDespues})`}
                              {` · ${entry.descripcionPremio}`}
                            </p>
                          )}
                        </div>
                      </div>

                      <span className="text-xs text-[#5D3A1A]/70 tabular-nums shrink-0">
                        {formatDateTime(entry.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: CONFIGURACIÓN DEL SPA */}
      {activeTab === 'ajustes' && (
        <div className="mx-auto max-w-2xl space-y-6">
          <div className="rounded-3xl border border-[#9E6B3B]/25 bg-white/85 p-6 sm:p-7">
            <h2 className="font-display text-3xl font-semibold text-[#5D3A1A]">
              Configuración del Spa
            </h2>
            <p className="mt-1 text-sm text-[#5D3A1A]/80">
              Edita los premios visibles en las tarjetas digitales, tus correos de seguridad y los permisos de ingreso.
            </p>

            <form onSubmit={handleSaveConfig} className="mt-6 space-y-4">
              <div className="space-y-4 rounded-2xl border border-[#9E6B3B]/25 bg-[#F6F0E6]/65 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#5D3A1A] uppercase tracking-wide">
                      Mensajes de la Tarjeta (100% Editables)
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#5D3A1A]/75">
                      Todo lo que escribas aquí se mostrará tal cual en la tarjeta del cliente. Tokens opcionales: {`{nombre}`}, {`{spaName}`}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCfgWelcomeMessage('');
                      setCfgReward5('');
                      setCfgRewardBirthday('');
                      setCfgTplWelcome('');
                      setCfgTplBirthday('');
                      setCfgTplReminder('');
                      setCfgNotice({
                        type: 'ok',
                        text: 'Mensajes vaciados. Escribe los nuevos textos y presiona Guardar cambios.',
                      });
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[#9E6B3B]/35 bg-white px-3 text-[11px] font-semibold text-[#5D3A1A] hover:bg-[#E5D7C5] shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#9E6B3B]" aria-hidden="true" />
                    <span>Vaciar mensajes</span>
                  </button>
                </div>

                <div>
                  <label htmlFor="cfg-welcome" className="block text-xs font-semibold text-[#5D3A1A] mb-1.5">
                    Mensaje de bienvenida (al crear nuevo usuario)
                  </label>
                  <textarea
                    id="cfg-welcome"
                    rows={3}
                    maxLength={500}
                    value={cfgWelcomeMessage}
                    onChange={(e) => setCfgWelcomeMessage(e.target.value)}
                    placeholder="Escribe aquí el mensaje completo que verá la clienta al crear su tarjeta..."
                    className="w-full rounded-xl border border-[#9E6B3B]/35 bg-white/85 p-3 text-xs sm:text-sm text-[#1E1E1E] placeholder:text-[#5D3A1A]/40 focus:border-[#5D3A1A] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-reward5" className="block text-xs font-semibold text-[#5D3A1A] mb-1.5">
                    Mensaje del premio al completar los 10 corazones
                  </label>
                  <textarea
                    id="cfg-reward5"
                    rows={3}
                    maxLength={500}
                    value={cfgReward5}
                    onChange={(e) => setCfgReward5(e.target.value)}
                    placeholder="Escribe aquí el mensaje completo que aparecerá al completar los 10 corazones..."
                    className="w-full rounded-xl border border-[#9E6B3B]/35 bg-white/85 p-3 text-xs sm:text-sm text-[#1E1E1E] placeholder:text-[#5D3A1A]/40 focus:border-[#5D3A1A] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-bday" className="block text-xs font-semibold text-[#5D3A1A] mb-1.5">
                    Mensaje del regalo de cumpleaños
                  </label>
                  <textarea
                    id="cfg-bday"
                    rows={3}
                    maxLength={500}
                    value={cfgRewardBirthday}
                    onChange={(e) => setCfgRewardBirthday(e.target.value)}
                    placeholder="Escribe aquí el mensaje completo del regalo de cumpleaños..."
                    className="w-full rounded-xl border border-[#9E6B3B]/35 bg-white/85 p-3 text-xs sm:text-sm text-[#1E1E1E] placeholder:text-[#5D3A1A]/40 focus:border-[#5D3A1A] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cfg-whatsapp" className="block text-xs font-semibold text-[#5D3A1A] mb-1.5">
                  Número de WhatsApp del negocio (con código de país)
                </label>
                <input
                  id="cfg-whatsapp"
                  type="tel"
                  inputMode="tel"
                  value={cfgWhatsappNumber}
                  onChange={(e) => setCfgWhatsappNumber(e.target.value.replace(/[^0-9+\s-]/g, ''))}
                  placeholder="Ej. 573001234567"
                  className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-3.5 text-sm text-[#1E1E1E] tabular-nums focus:border-[#5D3A1A] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#5D3A1A]/70">
                  Las clientas usarán este número cuando presionen "Reclamar y agendar por WhatsApp".
                </p>
              </div>

              <div>
                <label htmlFor="cfg-services" className="block text-xs font-semibold text-[#5D3A1A] mb-1.5">
                  Botones rápidos de servicios (separados por coma)
                </label>
                <input
                  id="cfg-services"
                  type="text"
                  required
                  value={cfgServicesText}
                  onChange={(e) => setCfgServicesText(e.target.value)}
                  className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-3.5 text-sm text-[#1E1E1E] focus:border-[#5D3A1A] focus:outline-none"
                />
              </div>

              {/* Seguridad, Correos de Alerta y Permiso de 2 Propietarias */}
              <div className="space-y-4 pt-3 border-t border-[#5D3A1A]/12">
                <div>
                  <p className="text-xs font-bold text-[#5D3A1A] uppercase tracking-wide flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-[#9E6B3B]" aria-hidden="true" />
                    <span>Seguridad, Correos de Alerta y Aprobación de Acceso</span>
                  </p>
                  <p className="mt-1 text-xs text-[#5D3A1A]/75">
                    Si alguien falla el PIN varias veces o intenta entrar con el PIN correcto, enviaremos la dirección IP y el aviso a estos dos correos.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="cfg-email-1" className="block text-xs font-semibold text-[#5D3A1A] mb-1">
                      Correo principal
                    </label>
                    <input
                      id="cfg-email-1"
                      type="email"
                      value={cfgAlertEmailPrimary}
                      onChange={(e) => setCfgAlertEmailPrimary(e.target.value)}
                      placeholder="tucorreo@gmail.com"
                      className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-3.5 text-sm text-[#1E1E1E] focus:border-[#5D3A1A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfg-email-2" className="block text-xs font-semibold text-[#5D3A1A] mb-1">
                      Correo secundario
                    </label>
                    <input
                      id="cfg-email-2"
                      type="email"
                      value={cfgAlertEmailSecondary}
                      onChange={(e) => setCfgAlertEmailSecondary(e.target.value)}
                      placeholder="correo.secundario@gmail.com"
                      className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-3.5 text-sm text-[#1E1E1E] focus:border-[#5D3A1A] focus:outline-none"
                    />
                  </div>
                </div>

                <label className="flex items-start gap-3 rounded-2xl border border-[#9E6B3B]/25 bg-[#F6F0E6]/70 p-3.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfgRequireApproval}
                    onChange={(e) => setCfgRequireApproval(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#5D3A1A]"
                  />
                  <span className="text-xs text-[#5D3A1A] leading-relaxed">
                    <strong>Exigir autorización por correo al ingresar:</strong> incluso con el PIN correcto, el panel no abrirá hasta que tú o tu tía (una de las dos) presionen <em>Permitir acceso</em>.
                  </span>
                </label>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#5D3A1A]/12 bg-[#F6F0E6]/50 px-4 py-3 text-xs text-[#5D3A1A]">
                  <span className="leading-relaxed">
                    {cfgSmtpConfigured
                      ? 'Envío de correos listo (variables SMTP configuradas en el servidor).'
                      : 'Para enviar correos reales, agrega SMTP_HOST, SMTP_PORT, SMTP_USER y SMTP_PASS en Netlify.'}
                  </span>
                  <button
                    type="button"
                    disabled={cfgTestingEmail || !cfgSmtpConfigured}
                    onClick={() => void handleTestSecurityEmail()}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#9E6B3B]/40 bg-white px-3.5 text-xs font-semibold text-[#5D3A1A] hover:bg-[#E5D7C5] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Send className="h-3.5 w-3.5 text-[#9E6B3B]" aria-hidden="true" />
                    <span>{cfgTestingEmail ? 'Enviando...' : 'Probar correo'}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-4 pt-2 border-t border-[#5D3A1A]/12">
                <p className="text-xs font-bold text-[#5D3A1A] uppercase tracking-wide">
                  Plantillas de Mensajes de WhatsApp (Personalizables)
                </p>

                <div>
                  <label htmlFor="cfg-tpl-welcome" className="block text-xs font-semibold text-[#5D3A1A] mb-1">
                    Plantilla WhatsApp: Bienvenida y Registro
                  </label>
                  <textarea
                    id="cfg-tpl-welcome"
                    rows={3}
                    value={cfgTplWelcome}
                    onChange={(e) => setCfgTplWelcome(e.target.value)}
                    placeholder="Opcional: texto personalizado para el botón de WhatsApp de bienvenida..."
                    className="w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 p-3 text-xs sm:text-sm text-[#1E1E1E] placeholder:text-[#5D3A1A]/40 focus:border-[#5D3A1A] focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-[#5D3A1A]/70">
                    Tokens disponibles: {`{spaName}`}, {`{nombre}`}, {`{reward}`}
                  </p>
                </div>

                <div>
                  <label htmlFor="cfg-tpl-bday" className="block text-xs font-semibold text-[#5D3A1A] mb-1">
                    Plantilla WhatsApp: Cumpleaños del Mes
                  </label>
                  <textarea
                    id="cfg-tpl-bday"
                    rows={3}
                    value={cfgTplBirthday}
                    onChange={(e) => setCfgTplBirthday(e.target.value)}
                    placeholder="Opcional: texto personalizado para felicitar por WhatsApp..."
                    className="w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 p-3 text-xs sm:text-sm text-[#1E1E1E] placeholder:text-[#5D3A1A]/40 focus:border-[#5D3A1A] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-tpl-reminder" className="block text-xs font-semibold text-[#5D3A1A] mb-1">
                    Plantilla WhatsApp: Te extrañamos / Recordatorio de visita
                  </label>
                  <textarea
                    id="cfg-tpl-reminder"
                    rows={3}
                    value={cfgTplReminder}
                    onChange={(e) => setCfgTplReminder(e.target.value)}
                    placeholder="Opcional: texto personalizado para recordar visita por WhatsApp..."
                    className="w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 p-3 text-xs sm:text-sm text-[#1E1E1E] placeholder:text-[#5D3A1A]/40 focus:border-[#5D3A1A] focus:outline-none"
                  />
                </div>
              </div>

              {!authStatus?.envPinActive && (
                <div>
                  <label htmlFor="cfg-pin" className="block text-xs font-semibold text-[#5D3A1A] mb-1.5">
                    Cambiar PIN de administradora (opcional, 4 a 6 dígitos)
                  </label>
                  <input
                    id="cfg-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={cfgNewPin}
                    onChange={(e) => setCfgNewPin(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="Dejar vacío para conservar el PIN actual"
                    className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-3.5 text-sm text-[#1E1E1E] focus:border-[#5D3A1A] focus:outline-none"
                  />
                </div>
              )}

              {cfgNotice && (
                <p
                  className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${
                    cfgNotice.type === 'ok'
                      ? 'bg-[#E3B8A8]/35 text-[#5D3A1A]'
                      : 'bg-red-50 text-red-900'
                  }`}
                >
                  {cfgNotice.text}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="submit"
                  disabled={cfgSaving}
                  className="min-h-[46px] rounded-2xl bg-[#5D3A1A] px-6 text-sm font-semibold text-[#F6F0E6] transition hover:bg-[#1E1E1E] disabled:opacity-60"
                >
                  {cfgSaving ? 'Guardando...' : 'Guardar cambios'}
                </button>

                <button
                  type="button"
                  onClick={() => void lockAdminPanel()}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-2xl border border-[#5D3A1A]/25 px-4 text-sm font-semibold text-[#5D3A1A] hover:bg-[#E5D7C5]"
                >
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  <span>Bloquear panel</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Barra de Navegación Inferior Móvil */}
      <nav
        aria-label="Navegación de administradora"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#5D3A1A]/15 bg-[#F6F0E6]/95 backdrop-blur-md lg:hidden pb-safe"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4 items-center min-h-[56px]">
          {(
            [
              { id: 'clientes', label: 'Clientas', icon: Users },
              { id: 'cumpleanos', label: 'Cumples', icon: Cake },
              { id: 'auditoria', label: 'Auditoría', icon: ClipboardList },
              { id: 'ajustes', label: 'Config.', icon: Settings },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 py-1 text-[11px] leading-tight font-medium transition ${
                  active ? 'text-[#5D3A1A] font-semibold' : 'text-[#5D3A1A]/60'
                }`}
              >
                <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-[#9E6B3B]' : ''}`} aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* BOTTOM SHEET / MODAL AL ESCANEAR QR O SELECCIONAR CLIENTA */}
      {selectedClient && (
        <div
          className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-[#1E1E1E]/60 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="selected-client-sheet-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedClient(null);
          }}
        >
          <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto scroll-ios rounded-t-3xl sm:rounded-3xl border border-[#9E6B3B]/35 bg-[#F6F0E6] p-5 pb-safe sm:p-6 shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#5D3A1A]/20 sm:hidden" aria-hidden="true" />

            {/* Encabezado de Ficha en Bottom Sheet */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#9E6B3B] uppercase tracking-wider tabular-nums">
                  <span>{formatMemberNumber(selectedClient.memberNumber)}</span>
                  <span aria-hidden="true">·</span>
                  <TierBadge hearts={selectedClient.corazones} compact />
                </div>
                <h2
                  id="selected-client-sheet-title"
                  className="mt-0.5 font-display text-2xl sm:text-3xl font-semibold text-[#5D3A1A] break-words"
                >
                  {formatNombreYPrimerApellido(selectedClient.nombre)}
                </h2>
                <p className="mt-0.5 text-xs text-[#5D3A1A]/80 tabular-nums">
                  C.C. {selectedClient.cedula} · Cel. {selectedClient.celular} · Cumple {selectedClient.fechaNacimientoLabel}
                  {selectedClient.birthYear ? ` (${selectedClient.birthYear})` : ''}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditModal(selectedClient)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#9E6B3B]/30 bg-white/80 text-[#5D3A1A] hover:bg-[#E5D7C5]"
                  aria-label="Editar datos de la clienta"
                >
                  <Edit3 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedClient(null)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#E5D7C5]/75 text-[#5D3A1A] hover:bg-[#E5D7C5]"
                  aria-label="Cerrar ficha"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Alerta Cumpleañera del Mes */}
            {selectedClient.isBirthdayMonth && (
              <div
                className={`mt-4 rounded-2xl border p-3.5 ${
                  selectedClient.birthdayGiftAvailable
                    ? 'border-[#9E6B3B]/50 bg-[#E3B8A8]/40'
                    : 'border-[#5D3A1A]/15 bg-[#E5D7C5]/60'
                }`}
              >
                {selectedClient.birthdayGiftAvailable ? (
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="flex items-start gap-2.5">
                      <Cake className="mt-0.5 h-4 w-4 text-[#9E6B3B] shrink-0" aria-hidden="true" />
                      <div>
                        <p className="text-xs font-bold text-[#5D3A1A]">
                          Cumpleañera del mes · Regalo disponible
                        </p>
                        <p className="text-xs text-[#1E1E1E]/80">
                          {config.rewardBirthday.trim() || 'Sin mensaje configurado en Ajustes'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleRedeemBirthday()}
                      className="min-h-[42px] rounded-xl bg-[#9E6B3B] px-3.5 text-xs font-semibold text-[#F6F0E6] transition hover:bg-[#5D3A1A] disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      Canjear Regalo
                    </button>
                  </div>
                ) : (
                  <p className="text-xs font-semibold text-[#5D3A1A] flex items-center gap-2">
                    <Check className="h-4 w-4 text-[#9E6B3B]" aria-hidden="true" />
                    <span>Regalo de cumpleaños de este año ya canjeado.</span>
                  </p>
                )}
              </div>
            )}

            {/* Barra de 10 Corazones (#1 Regalo + #10 Candado en 9na visita) */}
            <div className="mt-4 rounded-2xl border border-[#9E6B3B]/25 bg-white/80 p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#5D3A1A] mb-2.5">
                <span>Progreso ({Math.max(0, selectedClient.corazones - 1)}/9 visitas)</span>
                <span className="tabular-nums text-[#9E6B3B]">
                  {selectedClient.corazones}/10 corazones · {selectedClient.tarjetasCompletadas} compl.
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => {
                  const filled = n <= selectedClient.corazones;
                  const isGift = n === 1;
                  const isVault = n === 10;
                  return (
                    <div
                      key={n}
                      className={`relative flex h-9 items-center justify-center rounded-xl border transition-all duration-200 ${
                        isVault
                          ? filled
                            ? 'badge-gold-sheen border-[#9E6B3B] text-[#F6F0E6]'
                            : 'border-[#9E6B3B]/55 bg-[#EFE1CA]'
                          : filled
                            ? 'border-[#9E6B3B]/65 bg-[#E3B8A8]/70'
                            : 'border-dashed border-[#9E6B3B]/30 bg-[#F6F0E6]/60'
                      }`}
                    >
                      {isGift && (
                        <span className="absolute -top-1.5 right-0.5 rounded bg-[#5D3A1A] px-1 py-[1px] text-[7px] font-bold uppercase text-[#F6F0E6] leading-none">
                          Regalo
                        </span>
                      )}
                      {isVault ? (
                        filled ? (
                          <LockOpen className="h-4 w-4 text-[#F6F0E6]" aria-hidden="true" />
                        ) : (
                          <Lock className="h-4 w-4 text-[#5D3A1A]" aria-hidden="true" />
                        )
                      ) : (
                        <Heart
                          className={`h-4 w-4 transition-transform ${
                            filled ? 'fill-[#9E6B3B] text-[#5D3A1A] scale-105' : 'text-[#9E6B3B]/30'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {actionFeedback && (
              <div
                className={`mt-3 rounded-xl px-4 py-2.5 text-xs font-semibold ${
                  actionFeedback.type === 'ok'
                    ? 'bg-[#E3B8A8]/40 text-[#5D3A1A] border border-[#9E6B3B]/35'
                    : 'bg-red-50 text-red-900 border border-red-800/20'
                }`}
              >
                {actionFeedback.text}
              </div>
            )}

            {/* Canje de Premio 10/10 o Botonera Táctil de Servicios en 1 Paso */}
            {selectedClient.corazones >= 10 ? (
              <div className="mt-4 space-y-3 rounded-2xl border border-[#9E6B3B]/55 bg-white/90 p-4">
                <div className="flex items-center gap-2">
                  <span className="badge-gold-sheen inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#F6F0E6] uppercase">
                    <Gift className="h-3 w-3" aria-hidden="true" />
                    <span>Premio Desbloqueado</span>
                  </span>
                </div>
                <p className="text-xs text-[#5D3A1A]">
                  {config.reward5Hearts.trim() ? (
                    <strong>{config.reward5Hearts}</strong>
                  ) : (
                    'Premio de 10 corazones listo para canjear (puedes redactar el mensaje en Configuración del Spa).'
                  )}
                </p>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleRedeemReward()}
                  className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#5D3A1A] px-4 text-sm font-semibold text-[#F6F0E6] shadow-sm transition hover:bg-[#1E1E1E] disabled:opacity-50"
                >
                  <Gift className="h-4 w-4" aria-hidden="true" />
                  <span>Canjear Premio (Nueva tarjeta con #1 regalo)</span>
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#5D3A1A]">
                    Toca el servicio para sumar +1 corazón al instante
                  </p>
                  {heartLockSeconds > 0 && (
                    <span className="text-[11px] font-semibold text-[#9E6B3B] tabular-nums">
                      Espera {heartLockSeconds}s
                    </span>
                  )}
                </div>

                {/* Botones táctiles grandes en 1 paso */}
                <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                  {config.services.map((srv) => (
                    <button
                      key={srv}
                      type="button"
                      disabled={actionBusy || heartLockSeconds > 0}
                      onClick={() => void handleOneStepHeart(1, srv)}
                      className="flex min-h-[52px] items-center justify-between gap-2 rounded-2xl border border-[#9E6B3B]/35 bg-white/90 px-3 py-2 text-left text-xs sm:text-sm font-semibold text-[#5D3A1A] shadow-2xs transition hover:border-[#9E6B3B] hover:bg-[#E5D7C5]/60 active:scale-[0.98] disabled:opacity-45"
                    >
                      <span className="leading-tight break-words line-clamp-2">{srv}</span>
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-[#9E6B3B] text-[#F6F0E6] shrink-0">
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </span>
                    </button>
                  ))}
                </div>

                {/* Otro servicio personalizado */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={customService}
                    onChange={(e) => setCustomService(e.target.value)}
                    placeholder="Otro servicio o producto..."
                    className="min-h-[46px] min-w-0 flex-1 rounded-xl border border-[#9E6B3B]/30 bg-white/85 px-3 text-xs sm:text-sm text-[#1E1E1E] placeholder:text-[#5D3A1A]/45 focus:border-[#5D3A1A] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={actionBusy || heartLockSeconds > 0 || !customService.trim()}
                    onClick={() => void handleOneStepHeart(1, customService.trim())}
                    className="inline-flex min-h-[46px] items-center gap-1.5 rounded-xl bg-[#9E6B3B] px-4 text-xs font-semibold text-[#F6F0E6] transition hover:bg-[#5D3A1A] disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>+1</span>
                  </button>
                </div>
              </div>
            )}

            {/* Mensajes rápidos de WhatsApp */}
            <div className="mt-4 border-t border-[#5D3A1A]/10 pt-3.5">
              <p className="text-[11px] font-semibold text-[#5D3A1A]/75 mb-2">
                Enviar mensaje por WhatsApp
              </p>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'bienvenida', label: 'Bienvenida' },
                    { id: 'cumpleanos', label: 'Cumpleaños' },
                    { id: 'recordatorio', label: 'Te extrañamos' },
                  ] as const
                ).map((tpl) => (
                  <a
                    key={tpl.id}
                    href={buildAdminClientWhatsAppUrl(
                      selectedClient.celular,
                      selectedClient.nombre,
                      config,
                      tpl.id
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] flex-1 basis-[calc(33.333%-0.4rem)] min-w-[98px] items-center justify-center gap-1 rounded-xl border border-[#9E6B3B]/30 bg-white/80 px-2.5 text-[11px] font-semibold text-[#5D3A1A] hover:bg-[#E5D7C5] whitespace-nowrap"
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0" aria-hidden="true" />
                    <span>{tpl.label}</span>
                  </a>
                ))}
              </div>
            </div>

            {/* Corrección -1 Corazón + ID */}
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#5D3A1A]/10 pt-3">
              {!confirmRemoveHeart ? (
                <button
                  type="button"
                  disabled={actionBusy || selectedClient.corazones <= 0}
                  onClick={() => setConfirmRemoveHeart(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-[#1E1E1E]/75 hover:bg-[#E5D7C5] disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>-1 Corazón</span>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-[#5D3A1A]">¿Restar 1?</span>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleOneStepHeart(-1)}
                    className="min-h-[38px] rounded-xl bg-[#1E1E1E] px-3 text-xs font-semibold text-[#F6F0E6]"
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRemoveHeart(false)}
                    className="min-h-[38px] rounded-xl px-2.5 text-xs font-medium text-[#5D3A1A]"
                  >
                    Cancelar
                  </button>
                </div>
              )}

              <span className="text-[11px] text-[#5D3A1A]/65 tabular-nums">ID: {selectedClient.id}</span>
            </div>

            {/* Últimos movimientos */}
            {selectedClient.history.length > 0 && (
              <div className="mt-3 border-t border-[#5D3A1A]/10 pt-3">
                <p className="text-[11px] font-semibold text-[#5D3A1A]/75 mb-1.5">
                  Actividad reciente
                </p>
                <ul className="divide-y divide-[#5D3A1A]/10">
                  {selectedClient.history.slice(0, 4).map((h) => (
                    <li key={h.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                      <span className="text-[#1E1E1E] truncate">{h.descripcion}</span>
                      <span className="text-[#5D3A1A]/70 tabular-nums shrink-0">
                        {formatDateTime(h.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Escáner QR Modal */}
      <QrScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanSuccess={(clientId) => void openClientById(clientId)}
      />

      {/* Modal Crear / Editar Clienta */}
      {clientModalMode && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1E1E1E]/55 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto scroll-ios rounded-t-3xl sm:rounded-3xl border border-[#9E6B3B]/30 bg-[#F6F0E6] p-6 pb-safe shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#5D3A1A]/20 sm:hidden" aria-hidden="true" />
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-2xl font-semibold text-[#5D3A1A]">
                {clientModalMode === 'edit' ? 'Editar Clienta' : 'Registrar Nueva Clienta'}
              </h3>
              <button
                type="button"
                onClick={() => setClientModalMode(null)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[#5D3A1A] hover:bg-[#E5D7C5]"
                aria-label="Cerrar formulario"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveClientModal} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#5D3A1A] mb-1">Nombre completo</label>
                <input
                  type="text"
                  required
                  value={formNombre}
                  onChange={(e) => setFormNombre(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#9E6B3B]/35 bg-white/80 px-3 text-sm text-[#1E1E1E] focus:border-[#5D3A1A] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#5D3A1A] mb-1">Cédula</label>
                  <input
                    type="text"
                    required
                    value={formCedula}
                    onChange={(e) => setFormCedula(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#9E6B3B]/35 bg-white/80 px-3 text-sm text-[#1E1E1E] tabular-nums focus:border-[#5D3A1A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5D3A1A] mb-1">Celular</label>
                  <input
                    type="tel"
                    required
                    value={formCelular}
                    onChange={(e) => setFormCelular(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#9E6B3B]/35 bg-white/80 px-3 text-sm text-[#1E1E1E] tabular-nums focus:border-[#5D3A1A] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5D3A1A] mb-1">
                  Fecha de nacimiento
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={formDay}
                    onChange={(e) => setFormDay(e.target.value)}
                    className="min-h-[44px] rounded-xl border border-[#9E6B3B]/35 bg-white/80 px-2 text-sm text-[#1E1E1E]"
                  >
                    {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        Día {d}
                      </option>
                    ))}
                  </select>
                  <select
                    value={formMonth}
                    onChange={(e) => setFormMonth(e.target.value)}
                    className="min-h-[44px] rounded-xl border border-[#9E6B3B]/35 bg-white/80 px-2 text-sm text-[#1E1E1E]"
                  >
                    {MONTHS_ES.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1920}
                    max={new Date().getFullYear()}
                    value={formYear}
                    onChange={(e) => setFormYear(e.target.value)}
                    placeholder="Año opc."
                    className="min-h-[44px] rounded-xl border border-[#9E6B3B]/35 bg-white/80 px-2.5 text-sm text-[#1E1E1E] tabular-nums"
                  />
                </div>
              </div>

              {formError && (
                <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
                  {formError}
                </p>
              )}

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setClientModalMode(null)}
                  className="min-h-[46px] flex-1 rounded-xl border border-[#5D3A1A]/20 text-sm font-semibold text-[#5D3A1A]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  className="min-h-[46px] flex-1 rounded-xl bg-[#5D3A1A] text-sm font-semibold text-[#F6F0E6] disabled:opacity-60"
                >
                  {formSaving ? 'Guardando...' : 'Guardar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
