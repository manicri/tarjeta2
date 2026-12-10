import {
  ArrowLeft,
  Cake,
  Check,
  ClipboardList,
  Edit3,
  Gift,
  Heart,
  Lock,
  MessageCircle,
  Minus,
  Plus,
  QrCode,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import type {
  AdminAuthStatus,
  AuditEntry,
  BirthdayClientRecord,
  ClientAdminRecord,
  SpaConfigPublic,
} from '../types';
import { QrScannerModal } from './QrScannerModal';

interface AdminPortalProps {
  config: SpaConfigPublic;
  onConfigUpdated: (nextConfig: SpaConfigPublic) => void;
  onExitAdmin: () => void;
}

type AdminTab = 'clientes' | 'cumpleanos' | 'auditoria' | 'ajustes';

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

function formatWhatsAppUrl(celular: string, nombre: string, spaName: string, rewardBirthday: string): string {
  const digits = celular.replace(/[^0-9]/g, '');
  // If 10-digit local Colombian-style mobile without country code, prepend 57; otherwise keep digits
  const phone = digits.length === 10 && digits.startsWith('3') ? `57${digits}` : digits;
  const firstName = nombre.trim().split(' ')[0] || nombre;
  const message = `¡Feliz cumpleaños, ${firstName}! En ${spaName} queremos celebrar contigo tu mes especial. Tienes disponible tu regalo de cumpleaños: ${rewardBirthday}. ¡Escríbenos para agendar tu cita y consentirte!`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export const AdminPortal: React.FC<AdminPortalProps> = ({
  config,
  onConfigUpdated,
  onExitAdmin,
}) => {
  // Token kept strictly in React memory (never localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Admin workspace state
  const [activeTab, setActiveTab] = useState<AdminTab>('clientes');
  const [searchQuery, setSearchQuery] = useState('');
  const [clients, setClients] = useState<ClientAdminRecord[]>([]);
  const [clientsLoading, setClientsLoading] = useState(false);
  const [selectedClient, setSelectedClient] = useState<ClientAdminRecord | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Heart action state + 5-second anti-double-click cooldown
  const [selectedService, setSelectedService] = useState<string>(config.services[0] || 'Uñas');
  const [customService, setCustomService] = useState('');
  const [heartLockSeconds, setHeartLockSeconds] = useState(0);
  const [confirmRemoveHeart, setConfirmRemoveHeart] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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

  // Birthdays & Audit
  const [birthdays, setBirthdays] = useState<BirthdayClientRecord[]>([]);
  const [birthdaysLoading, setBirthdaysLoading] = useState(false);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [auditFilter, setAuditFilter] = useState<'all' | 'movimientos' | 'canjes'>('all');
  const [auditLoading, setAuditLoading] = useState(false);

  // Settings
  const [cfgReward5, setCfgReward5] = useState(config.reward5Hearts);
  const [cfgRewardBirthday, setCfgRewardBirthday] = useState(config.rewardBirthday);
  const [cfgServicesText, setCfgServicesText] = useState(config.services.join(', '));
  const [cfgNewPin, setCfgNewPin] = useState('');
  const [cfgSaving, setCfgSaving] = useState(false);
  const [cfgNotice, setCfgNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setCfgReward5(config.reward5Hearts);
    setCfgRewardBirthday(config.rewardBirthday);
    setCfgServicesText(config.services.join(', '));
    if (config.services.length > 0 && !config.services.includes(selectedService)) {
      setSelectedService(config.services[0]);
    }
  }, [config, selectedService]);

  // Load initial auth status
  useEffect(() => {
    let active = true;
    setAuthLoading(true);
    fetch('/api/admin/auth-status')
      .then((r) => r.json())
      .then((data: AdminAuthStatus) => {
        if (active) setAuthStatus(data);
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

  // 5-second lock timer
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
      const res = await fetch(url, { ...options, headers });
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
        const data = (await res.json()) as { clients?: ClientAdminRecord[] };
        if (data.clients) setClients(data.clients);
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

  const loadAudit = useCallback(
    async (filter: 'all' | 'movimientos' | 'canjes') => {
      if (!adminToken) return;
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
    [adminFetch, adminToken]
  );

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
  }, [activeTab, adminToken, auditFilter, loadAudit, loadBirthdays, loadClients, searchQuery]);

  // Listen to SSE client updates while admin panel is open
  useEffect(() => {
    if (!adminToken) return;
    const source = new EventSource('/api/events');
    source.addEventListener('clients_changed', () => {
      if (activeTab === 'clientes') void loadClients(searchQuery);
      if (activeTab === 'cumpleanos') void loadBirthdays();
      if (activeTab === 'auditoria') void loadAudit(auditFilter);
    });
    return () => {
      source.close();
    };
  }, [activeTab, adminToken, auditFilter, loadAudit, loadBirthdays, loadClients, searchQuery]);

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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput.trim() }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'PIN incorrecto.');
        return;
      }
      setAdminToken(data.token);
      setPinInput('');
    } catch {
      setAuthError('Error de conexión con el servidor.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const openClientById = async (clientId: string) => {
    setScannerOpen(false);
    setActionFeedback(null);
    setConfirmRemoveHeart(false);
    try {
      const res = await adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}`);
      const data = (await res.json()) as { client?: ClientAdminRecord; error?: string };
      if (!res.ok || !data.client) {
        setActionFeedback({ type: 'err', text: data.error || 'No encontramos esa tarjeta QR.' });
        return;
      }
      setSelectedClient(data.client);
      setActiveTab('clientes');
    } catch {
      setActionFeedback({ type: 'err', text: 'No pudimos cargar la ficha de la clienta.' });
    }
  };

  const handleHeartAction = async (delta: 1 | -1) => {
    if (!selectedClient || actionBusy) return;
    if (delta === 1 && heartLockSeconds > 0) return;

    const servicioFinal =
      delta === 1
        ? customService.trim() || selectedService
        : null;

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
          text: `+1 corazón sumado (${data.client.corazones}/5). Bloqueo de seguridad activo 5s.`,
        });
      } else {
        setActionFeedback({
          type: 'ok',
          text: `-1 corazón ajustado (${data.client.corazones}/5).`,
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
    if (!selectedClient || actionBusy || selectedClient.corazones < 5) return;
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
        text: `¡Premio canjeado! Tarjeta reiniciada a 0/5 (${data.client.tarjetasCompletadas} completadas).`,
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
          services,
          newPin: cfgNewPin.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { config?: SpaConfigPublic; error?: string };
      if (!res.ok || !data.config) {
        setCfgNotice({ type: 'err', text: data.error || 'No se pudo guardar la configuración.' });
        return;
      }
      onConfigUpdated(data.config);
      setCfgNewPin('');
      setCfgNotice({ type: 'ok', text: 'Configuración guardada y sincronizada en tiempo real.' });
    } catch {
      setCfgNotice({ type: 'err', text: 'Error de conexión al guardar configuración.' });
    } finally {
      setCfgSaving(false);
    }
  };

  // PIN Auth Gate Screen
  if (!adminToken) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10">
        <div className="rounded-3xl border border-[#9E6B3B]/30 bg-white/80 p-6 sm:p-8 shadow-xl">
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
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-4 sm:px-6 lg:pb-12">
      {/* Desktop Top Sub-Navigation */}
      <div className="mb-6 hidden lg:flex items-center justify-between gap-6 border-b border-[#5D3A1A]/12 pb-3">
        <div className="flex items-center gap-2">
          {(
            [
              { id: 'clientes', label: 'Clientas y QR', icon: Users },
              { id: 'cumpleanos', label: 'Cumpleaños del Mes', icon: Cake },
              { id: 'auditoria', label: 'Auditoría', icon: ClipboardList },
              { id: 'ajustes', label: 'Premios y PIN', icon: Settings },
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
          onClick={() => {
            setAdminToken(null);
            setSelectedClient(null);
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#5D3A1A]/20 px-3.5 text-xs font-semibold text-[#5D3A1A] hover:bg-[#E5D7C5]"
        >
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Bloquear PIN</span>
        </button>
      </div>

      {/* TAB 1: CLIENTAS Y ESCÁNER QR */}
      {activeTab === 'clientes' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Lista + Buscador + Botón Escáner QR */}
          <div className={`space-y-4 lg:col-span-5 ${selectedClient ? 'hidden lg:block' : 'block'}`}>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#9E6B3B] px-4 text-sm font-semibold text-[#F6F0E6] shadow-sm transition hover:bg-[#5D3A1A] active:scale-[0.99] whitespace-nowrap shrink-0"
              >
                <QrCode className="h-4 w-4" aria-hidden="true" />
                <span>Escanear QR</span>
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl bg-[#5D3A1A] px-4 text-sm font-semibold text-[#F6F0E6] transition hover:bg-[#1E1E1E] whitespace-nowrap shrink-0"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                <span>Nueva</span>
              </button>
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9E6B3B]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nombre, celular o cédula..."
                className="min-h-[46px] w-full rounded-2xl border border-[#9E6B3B]/30 bg-white/80 pl-10 pr-4 text-sm text-[#1E1E1E] placeholder:text-[#5D3A1A]/50 focus:border-[#5D3A1A] focus:outline-none"
              />
            </div>

            <div className="rounded-3xl border border-[#5D3A1A]/12 bg-white/70 overflow-hidden">
              {clientsLoading ? (
                <p className="p-6 text-center text-sm text-[#5D3A1A]/75">Cargando clientas...</p>
              ) : clients.length === 0 ? (
                <div className="p-7 text-center">
                  <p className="text-sm font-medium text-[#5D3A1A]">
                    {searchQuery ? 'No hay clientas que coincidan con tu búsqueda.' : 'Aún no hay clientas registradas.'}
                  </p>
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="mt-3 inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#E5D7C5] px-4 text-xs font-semibold text-[#5D3A1A] hover:bg-[#E3B8A8]/70"
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Registrar primera clienta</span>
                  </button>
                </div>
              ) : (
                <ul className="divide-y divide-[#5D3A1A]/10">
                  {clients.map((item) => {
                    const isSelected = selectedClient?.id === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedClient(item);
                            setActionFeedback(null);
                            setConfirmRemoveHeart(false);
                          }}
                          className={`flex w-full min-h-[64px] items-center justify-between gap-3 px-4 py-3 text-left transition ${
                            isSelected ? 'bg-[#E5D7C5]/80' : 'hover:bg-[#F6F0E6]/80'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-[#5D3A1A] truncate flex items-center gap-1.5">
                              <span>{item.nombre}</span>
                              {item.birthdayGiftAvailable && (
                                <Cake className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0" aria-label="Cumpleañera con regalo disponible" />
                              )}
                            </p>
                            <p className="mt-0.5 text-xs text-[#5D3A1A]/75 tabular-nums truncate">
                              {item.celular} · C.C. {item.cedula}
                            </p>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            <span className="inline-flex items-center gap-1 text-sm font-semibold text-[#5D3A1A]">
                              <Heart className="h-3.5 w-3.5 fill-[#E3B8A8] text-[#9E6B3B]" aria-hidden="true" />
                              {item.corazones}/5
                            </span>
                            <p className="text-[11px] text-[#5D3A1A]/65">
                              {item.tarjetasCompletadas} compl.
                            </p>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Ficha Activa de Clienta */}
          <div className={`lg:col-span-7 ${selectedClient ? 'block' : 'hidden lg:block'}`}>
            {!selectedClient ? (
              <div className="rounded-3xl border border-dashed border-[#9E6B3B]/35 bg-[#E5D7C5]/30 p-10 text-center">
                <QrCode className="mx-auto h-10 w-10 text-[#9E6B3B]/70" aria-hidden="true" />
                <p className="mt-3 font-display text-2xl font-semibold text-[#5D3A1A]">
                  Selecciona o escanea una clienta
                </p>
                <p className="mt-1 text-sm text-[#5D3A1A]/75">
                  Elige una clienta de la lista o escanea el código QR de su tarjeta 3D para sumar corazones o canjear premios.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <button
                  type="button"
                  onClick={() => setSelectedClient(null)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-[#5D3A1A] hover:bg-[#E5D7C5] lg:hidden"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Volver a la lista</span>
                </button>

                {/* Encabezado de ficha */}
                <div className="rounded-3xl border border-[#9E6B3B]/25 bg-white/80 p-5 sm:p-6 shadow-sm">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="font-display text-3xl font-semibold text-[#5D3A1A] break-words">
                        {selectedClient.nombre}
                      </h2>
                      <p className="mt-1 text-xs text-[#5D3A1A]/80 tabular-nums">
                        C.C. {selectedClient.cedula} · Cel. {selectedClient.celular} · Cumpleaños {selectedClient.fechaNacimientoLabel}
                        {selectedClient.birthYear ? ` (${selectedClient.birthYear})` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedClient)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#9E6B3B]/30 px-3 text-xs font-semibold text-[#5D3A1A] hover:bg-[#E5D7C5] whitespace-nowrap shrink-0"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Editar</span>
                    </button>
                  </div>

                  {/* Alerta de Cumpleaños */}
                  {selectedClient.isBirthdayMonth && (
                    <div
                      className={`mt-4 rounded-2xl border p-4 ${
                        selectedClient.birthdayGiftAvailable
                          ? 'border-[#9E6B3B]/45 bg-[#E3B8A8]/40'
                          : 'border-[#5D3A1A]/15 bg-[#E5D7C5]/50'
                      }`}
                    >
                      {selectedClient.birthdayGiftAvailable ? (
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div className="flex items-start gap-2.5">
                            <Cake className="mt-0.5 h-5 w-5 text-[#9E6B3B] shrink-0" aria-hidden="true" />
                            <div>
                              <p className="text-sm font-bold text-[#5D3A1A]">
                                Cumpleañera del mes - Regalo disponible
                              </p>
                              <p className="text-xs text-[#1E1E1E]/80 mt-0.5">{config.rewardBirthday}</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void handleRedeemBirthday()}
                            className="min-h-[44px] rounded-xl bg-[#9E6B3B] px-4 text-xs font-semibold text-[#F6F0E6] shadow-sm transition hover:bg-[#5D3A1A] disabled:opacity-60 whitespace-nowrap shrink-0"
                          >
                            Canjear Regalo de Cumpleaños
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs font-semibold text-[#5D3A1A] flex items-center gap-2">
                          <Check className="h-4 w-4 text-[#9E6B3B]" aria-hidden="true" />
                          <span>Regalo de cumpleaños de este año ya fue canjeado.</span>
                        </p>
                      )}
                    </div>
                  )}

                  {/* Progreso de 5 Corazones */}
                  <div className="mt-5 rounded-2xl bg-[#F6F0E6] p-4 border border-[#5D3A1A]/10">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#5D3A1A] mb-3">
                      <span>Progreso de tarjeta actual</span>
                      <span className="tabular-nums">
                        {selectedClient.corazones}/5 corazones · {selectedClient.tarjetasCompletadas} completadas
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-2">
                      {[1, 2, 3, 4, 5].map((n) => {
                        const filled = n <= selectedClient.corazones;
                        return (
                          <div
                            key={n}
                            className={`flex h-12 items-center justify-center rounded-xl border ${
                              filled
                                ? 'border-[#9E6B3B]/60 bg-[#E3B8A8]/70'
                                : 'border-dashed border-[#9E6B3B]/30 bg-white/50'
                            }`}
                          >
                            <Heart
                              className={`h-5 w-5 ${
                                filled ? 'fill-[#9E6B3B] text-[#5D3A1A]' : 'text-[#9E6B3B]/30'
                              }`}
                              aria-hidden="true"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Selector de Servicio + Acciones */}
                  <div className="mt-5 space-y-4">
                    <div>
                      <p className="text-xs font-semibold text-[#5D3A1A] mb-2">
                        Servicio realizado (opcional para +1 corazón)
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {config.services.map((srv) => {
                          const active = selectedService === srv && !customService.trim();
                          return (
                            <button
                              key={srv}
                              type="button"
                              onClick={() => {
                                setSelectedService(srv);
                                setCustomService('');
                              }}
                              className={`min-h-[38px] rounded-xl px-3 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                                active
                                  ? 'bg-[#5D3A1A] text-[#F6F0E6]'
                                  : 'bg-[#E5D7C5]/75 text-[#5D3A1A] hover:bg-[#E5D7C5]'
                              }`}
                            >
                              {srv}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="text"
                        value={customService}
                        onChange={(e) => setCustomService(e.target.value)}
                        placeholder="Otro servicio o producto (opcional)..."
                        className="mt-2.5 min-h-[42px] w-full rounded-xl border border-[#9E6B3B]/25 bg-[#F6F0E6]/60 px-3 text-xs text-[#1E1E1E] placeholder:text-[#5D3A1A]/45 focus:border-[#5D3A1A] focus:outline-none"
                      />
                    </div>

                    {actionFeedback && (
                      <div
                        className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${
                          actionFeedback.type === 'ok'
                            ? 'bg-[#E3B8A8]/35 text-[#5D3A1A] border border-[#9E6B3B]/35'
                            : 'bg-red-50 text-red-900 border border-red-800/20'
                        }`}
                      >
                        {actionFeedback.text}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        disabled={actionBusy || heartLockSeconds > 0 || selectedClient.corazones >= 5}
                        onClick={() => void handleHeartAction(1)}
                        className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#9E6B3B] px-4 text-sm font-semibold text-[#F6F0E6] shadow-sm transition hover:bg-[#5D3A1A] disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {heartLockSeconds > 0
                            ? `Bloqueado ${heartLockSeconds}s...`
                            : selectedClient.corazones >= 5
                              ? 'Tarjeta llena (5/5)'
                              : '+1 Corazón'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={actionBusy || selectedClient.corazones < 5}
                        onClick={() => void handleRedeemReward()}
                        className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#5D3A1A] px-4 text-sm font-semibold text-[#F6F0E6] shadow-sm transition hover:bg-[#1E1E1E] disabled:opacity-35 whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                        <span>Canjear Premio (5 Corazones)</span>
                      </button>
                    </div>

                    {/* -1 Corazón con confirmación anti-error */}
                    <div className="flex items-center justify-between border-t border-[#5D3A1A]/10 pt-3">
                      {!confirmRemoveHeart ? (
                        <button
                          type="button"
                          disabled={actionBusy || selectedClient.corazones <= 0}
                          onClick={() => setConfirmRemoveHeart(true)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-[#1E1E1E]/75 hover:bg-[#E5D7C5] disabled:opacity-40"
                        >
                          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>-1 Corazón (corregir)</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-[#5D3A1A]">¿Restar 1 corazón?</span>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void handleHeartAction(-1)}
                            className="min-h-[38px] rounded-xl bg-[#1E1E1E] px-3 text-xs font-semibold text-[#F6F0E6]"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveHeart(false)}
                            className="min-h-[38px] rounded-xl px-3 text-xs font-medium text-[#5D3A1A]"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                      <span className="text-[11px] text-[#5D3A1A]/65 tabular-nums">ID: {selectedClient.id}</span>
                    </div>
                  </div>
                </div>

                {/* Historial reciente de la clienta */}
                <div className="rounded-3xl border border-[#5D3A1A]/12 bg-white/65 p-5">
                  <h3 className="font-display text-xl font-semibold text-[#5D3A1A]">
                    Actividad Reciente
                  </h3>
                  {selectedClient.history.length === 0 ? (
                    <p className="mt-2 text-xs text-[#5D3A1A]/75">Sin movimientos todavía.</p>
                  ) : (
                    <ul className="mt-3 divide-y divide-[#5D3A1A]/10">
                      {selectedClient.history.slice(0, 8).map((h) => (
                        <li key={h.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                          <span className="text-[#1E1E1E] font-medium">{h.descripcion}</span>
                          <span className="text-[#5D3A1A]/70 tabular-nums shrink-0">
                            {formatDateTime(h.createdAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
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

          <div className="rounded-3xl border border-[#5D3A1A]/12 bg-white/75 overflow-hidden">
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
                        Cel. {b.celular} ·{' '}
                        {b.birthdayGiftRedeemedThisYear
                          ? 'Regalo de este año ya canjeado'
                          : 'Regalo disponible este mes'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void openClientById(b.id)}
                        className="min-h-[42px] rounded-xl border border-[#9E6B3B]/30 px-3.5 text-xs font-semibold text-[#5D3A1A] hover:bg-[#E5D7C5] whitespace-nowrap shrink-0"
                      >
                        Abrir ficha
                      </button>
                      <a
                        href={formatWhatsAppUrl(b.celular, b.nombre, config.spaName, config.rewardBirthday)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#5D3A1A] px-4 text-xs font-semibold text-[#F6F0E6] transition hover:bg-[#1E1E1E] whitespace-nowrap shrink-0"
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

      {/* TAB 3: PANEL DE AUDITORÍA */}
      {activeTab === 'auditoria' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-3xl font-semibold text-[#5D3A1A]">
                Panel de Auditoría
              </h2>
              <p className="text-sm text-[#5D3A1A]/80">
                Registro histórico con fecha y hora de corazones, premios y regalos entregados.
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-xl bg-[#E5D7C5]/75 p-1">
              {(
                [
                  { id: 'all', label: 'Todo' },
                  { id: 'movimientos', label: 'Corazones' },
                  { id: 'canjes', label: 'Canjes' },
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

          <div className="rounded-3xl border border-[#5D3A1A]/12 bg-white/75 overflow-hidden">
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
                            {` · Quedó en ${entry.corazonesDespues}/5`}
                          </p>
                        ) : (
                          <p className="text-xs text-[#1E1E1E]/85 mt-0.5">
                            {entry.tipo === 'regalo_cumpleanos'
                              ? `Regalo de cumpleaños ${entry.anio}`
                              : `Premio 5 corazones (Tarjeta #${entry.tarjetasCompletadasDespues})`}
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
        </div>
      )}

      {/* TAB 4: AJUSTES DE PREMIOS Y PIN */}
      {activeTab === 'ajustes' && (
        <div className="mx-auto max-w-2xl space-y-6">
          <div className="rounded-3xl border border-[#9E6B3B]/25 bg-white/80 p-6 sm:p-7">
            <h2 className="font-display text-3xl font-semibold text-[#5D3A1A]">
              Recompensas y Seguridad
            </h2>
            <p className="mt-1 text-sm text-[#5D3A1A]/80">
              Personaliza los premios visibles en la tarjeta de tus clientas y administra el PIN del spa.
            </p>

            <form onSubmit={handleSaveConfig} className="mt-6 space-y-4">
              <div>
                <label htmlFor="cfg-reward5" className="block text-xs font-semibold text-[#5D3A1A] mb-1.5">
                  Premio al completar 5 corazones
                </label>
                <input
                  id="cfg-reward5"
                  type="text"
                  required
                  value={cfgReward5}
                  onChange={(e) => setCfgReward5(e.target.value)}
                  className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-3.5 text-sm text-[#1E1E1E] focus:border-[#5D3A1A] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="cfg-bday" className="block text-xs font-semibold text-[#5D3A1A] mb-1.5">
                  Regalo de cumpleaños (1 vez al año durante su mes)
                </label>
                <input
                  id="cfg-bday"
                  type="text"
                  required
                  value={cfgRewardBirthday}
                  onChange={(e) => setCfgRewardBirthday(e.target.value)}
                  className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-3.5 text-sm text-[#1E1E1E] focus:border-[#5D3A1A] focus:outline-none"
                />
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
                  onClick={() => {
                    setAdminToken(null);
                    setSelectedClient(null);
                  }}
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

      {/* Barra de Navegación Inferior Móvil (<= 15% altura viewport) */}
      <nav
        aria-label="Navegación de administradora"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#5D3A1A]/15 bg-[#F6F0E6]/95 backdrop-blur-md lg:hidden pb-safe"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4 items-center h-14">
          {(
            [
              { id: 'clientes', label: 'Clientas', icon: Users },
              { id: 'cumpleanos', label: 'Cumples', icon: Cake },
              { id: 'auditoria', label: 'Auditoría', icon: ClipboardList },
              { id: 'ajustes', label: 'Ajustes', icon: Settings },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
                  active ? 'text-[#5D3A1A] font-semibold' : 'text-[#5D3A1A]/60'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'text-[#9E6B3B]' : ''}`} aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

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
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-[#9E6B3B]/30 bg-[#F6F0E6] p-6 shadow-2xl">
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
