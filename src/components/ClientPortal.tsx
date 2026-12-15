import confetti from 'canvas-confetti';
import {
  Award,
  Cake,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crown,
  Download,
  Gift,
  Heart,
  Lock,
  LockOpen,
  LogOut,
  MessageCircle,
  Search,
  Smartphone,
  Sparkles,
  Star,
  UserPlus,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { ClientCardData, SpaConfigPublic } from '../types';
import {
  buildClientClaimWhatsAppUrl,
  formatCustomMessage,
  formatMemberNumber,
  getLoyaltyTier,
  type LoyaltyTierId,
  type LoyaltyTierInfo,
} from '../utils/loyalty';
import { LoyaltyWalletCard3D, TierBadge } from './LoyaltyWalletCard3D';
import { IOSInstallGuideModal } from './PWAInstallButton';

interface ClientPortalProps {
  config: SpaConfigPublic;
}

const LOOKUP_STORAGE_KEY = 'marobel_lookup_id';
const CARD_CACHE_KEY = 'marobel_cached_card';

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
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function fireSpaConfetti(): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  void confetti({
    particleCount: 65,
    spread: 70,
    origin: { y: 0.6 },
    colors: ['#9E6B3B', '#E3B8A8', '#5D3A1A', '#F6F0E6'],
    disableForReducedMotion: true,
  });
}

function saveLookupId(id: string): void {
  try {
    window.localStorage.setItem(LOOKUP_STORAGE_KEY, id);
  } catch {
    // Ignore storage restriction errors
  }
}

function readLookupId(): string | null {
  try {
    const val = window.localStorage.getItem(LOOKUP_STORAGE_KEY);
    return val && /^[A-Za-z0-9_-]{4,40}$/.test(val) ? val : null;
  } catch {
    return null;
  }
}

function clearLookupId(): void {
  try {
    window.localStorage.removeItem(LOOKUP_STORAGE_KEY);
    window.localStorage.removeItem(CARD_CACHE_KEY);
  } catch {
    // Ignore storage restriction errors
  }
}

function saveCachedCard(card: ClientCardData): void {
  try {
    window.localStorage.setItem(CARD_CACHE_KEY, JSON.stringify(card));
  } catch {
    // Ignore storage quota errors
  }
}

function readCachedCard(): ClientCardData | null {
  try {
    const raw = window.localStorage.getItem(CARD_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ClientCardData;
    return parsed && typeof parsed.id === 'string' && typeof parsed.nombre === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function getSeenTiersStorageKey(clientId: string, completedCards: number): string {
  return `marobel_seen_tiers_${clientId}_${completedCards}`;
}

function readSeenTierIds(clientId: string, completedCards: number): LoyaltyTierId[] {
  try {
    const raw = window.localStorage.getItem(getSeenTiersStorageKey(clientId, completedCards));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function markTierAsSeen(clientId: string, completedCards: number, tierId: LoyaltyTierId): void {
  try {
    const existing = readSeenTierIds(clientId, completedCards);
    if (!existing.includes(tierId)) {
      window.localStorage.setItem(
        getSeenTiersStorageKey(clientId, completedCards),
        JSON.stringify([...existing, tierId])
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

function getWelcomeSeenStorageKey(clientId: string): string {
  return `marobel_welcome_seen_${clientId}`;
}

function hasSeenWelcomeMessage(clientId: string): boolean {
  try {
    return window.localStorage.getItem(getWelcomeSeenStorageKey(clientId)) === '1';
  } catch {
    return false;
  }
}

function markWelcomeMessageSeen(clientId: string): void {
  try {
    window.localStorage.setItem(getWelcomeSeenStorageKey(clientId), '1');
  } catch {
    // Ignore storage quota errors
  }
}

export const ClientPortal: React.FC<ClientPortalProps> = ({ config }) => {
  const [queryInput, setQueryInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [restoringSession, setRestoringSession] = useState(true);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [showRegister, setShowRegister] = useState(false);
  const [client, setClient] = useState<ClientCardData | null>(null);
  const [unlockedTierBanner, setUnlockedTierBanner] = useState<LoyaltyTierInfo | null>(null);
  const [showWelcomeBanner, setShowWelcomeBanner] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);

  // Discrete PWA install banner state
  const { isInstallable, isInstalled, isIOS, isIOSInAppBrowser, install } = usePWAInstall();
  const [pwaBannerDismissed, setPwaBannerDismissed] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Registration form fields
  const [regNombre, setRegNombre] = useState('');
  const [regCedula, setRegCedula] = useState('');
  const [regCelular, setRegCelular] = useState('');
  const [regDay, setRegDay] = useState('1');
  const [regMonth, setRegMonth] = useState('1');
  const [regYear, setRegYear] = useState('');
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);

  const celebratedKeyRef = useRef<string | null>(null);

  const triggerCelebrationIfNeeded = useCallback(
    (card: ClientCardData, isNewAccount = false) => {
      const tier = getLoyaltyTier(card.corazones);
      const seenTiers = readSeenTierIds(card.id, card.tarjetasCompletadas);
      const hasUnseenTier = tier.id !== 'inicial' && !seenTiers.includes(tier.id);

      if (hasUnseenTier) {
        setUnlockedTierBanner(tier);
      } else if (tier.id === 'inicial') {
        setUnlockedTierBanner(null);
      }

      const isFreshUser = isNewAccount || (card.history.length === 0 && card.tarjetasCompletadas === 0 && !hasSeenWelcomeMessage(card.id));
      if (isFreshUser) {
        setShowWelcomeBanner(true);
      }

      const key = `${card.id}:${card.corazones}:${card.tarjetasCompletadas}:${card.birthdayGiftAvailable}:${isNewAccount ? 'new' : 'load'}`;
      if (celebratedKeyRef.current === key) return;
      if (
        card.corazones >= 10 ||
        card.birthdayGiftAvailable ||
        hasUnseenTier ||
        (isNewAccount && config.welcomeMessage.trim().length > 0)
      ) {
        celebratedKeyRef.current = key;
        fireSpaConfetti();
      }
    },
    [config.welcomeMessage]
  );

  // Auto-login: restore via server HttpOnly cookie, saved lookup ID, or offline cache
  useEffect(() => {
    let active = true;
    const restore = async () => {
      const cachedCard = readCachedCard();
      if (cachedCard && active) {
        setClient(cachedCard);
        setRestoringSession(false);
      }

      try {
        const res = await fetch('/api/clients/session', { credentials: 'include' });
        if (res.ok) {
          const data = (await res.json()) as { client?: ClientCardData | null };
          if (active && data.client) {
            saveLookupId(data.client.id);
            saveCachedCard(data.client);
            setClient(data.client);
            triggerCelebrationIfNeeded(data.client);
            return;
          }
        }
        const savedId = readLookupId() || cachedCard?.id || null;
        if (savedId) {
          const fallbackRes = await fetch(`/api/clients/${encodeURIComponent(savedId)}`);
          if (fallbackRes.ok) {
            const data = (await fallbackRes.json()) as { client?: ClientCardData };
            if (active && data.client) {
              saveLookupId(data.client.id);
              saveCachedCard(data.client);
              setClient(data.client);
              triggerCelebrationIfNeeded(data.client);
              return;
            }
          } else if (fallbackRes.status === 404) {
            clearLookupId();
            if (active) setClient(null);
          }
        }
      } catch {
        // Keep cachedCard when offline in iOS standalone mode
      } finally {
        if (active) setRestoringSession(false);
      }
    };

    void restore();
    return () => {
      active = false;
    };
  }, [triggerCelebrationIfNeeded]);

  const refreshClientById = useCallback(
    async (clientId: string) => {
      try {
        const res = await fetch(`/api/clients/${encodeURIComponent(clientId)}`);
        if (!res.ok) return;
        const data = (await res.json()) as { client?: ClientCardData };
        if (data.client) {
          saveCachedCard(data.client);
          setClient(data.client);
          triggerCelebrationIfNeeded(data.client);
        }
      } catch {
        // Ignore transient network failures during background sync
      }
    },
    [triggerCelebrationIfNeeded]
  );

  // Real-time SSE listener for the active client card (with serverless polling fallback)
  useEffect(() => {
    if (!client?.id) return;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    const source = new EventSource(`/api/events?clientId=${encodeURIComponent(client.id)}`);
    source.addEventListener('serverless', () => {
      source.close();
      if (!pollTimer) {
        pollTimer = setInterval(() => {
          void refreshClientById(client.id);
        }, 10000);
      }
    });
    source.addEventListener('client_updated', () => {
      void refreshClientById(client.id);
    });
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshClientById(client.id);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      source.close();
      if (pollTimer) clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [client?.id, refreshClientById]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = queryInput.trim();
    if (!q) {
      setLookupError('Ingresa tu número de celular o cédula.');
      return;
    }
    setSearching(true);
    setLookupError(null);

    try {
      const res = await fetch(`/api/clients/lookup?q=${encodeURIComponent(q)}`, {
        credentials: 'include',
      });
      const data = (await res.json()) as { client?: ClientCardData; error?: string };
      if (!res.ok || !data.client) {
        setLookupError(data.error || 'No encontramos una tarjeta con ese número.');
        const digits = q.replace(/[^0-9]/g, '');
        if (digits.length >= 10) {
          setRegCelular(digits);
          setRegCedula('');
        } else {
          setRegCedula(q.toUpperCase());
          setRegCelular('');
        }
        return;
      }
      saveLookupId(data.client.id);
      saveCachedCard(data.client);
      setClient(data.client);
      setShowRegister(false);
      triggerCelebrationIfNeeded(data.client);
    } catch {
      setLookupError('No pudimos conectar con el servidor. Intenta de nuevo.');
    } finally {
      setSearching(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegSubmitting(true);
    setRegError(null);

    try {
      const res = await fetch('/api/clients/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: regNombre,
          cedula: regCedula,
          celular: regCelular,
          birthDay: Number(regDay),
          birthMonth: Number(regMonth),
          birthYear: regYear.trim() ? Number(regYear.trim()) : null,
        }),
      });
      const data = (await res.json()) as { client?: ClientCardData; error?: string };
      if (!res.ok || !data.client) {
        setRegError(data.error || 'Revisa tus datos e intenta nuevamente.');
        return;
      }
      saveLookupId(data.client.id);
      saveCachedCard(data.client);
      setClient(data.client);
      setShowRegister(false);
      setHistoryExpanded(false);
      triggerCelebrationIfNeeded(data.client, true);
    } catch {
      setRegError('Error de conexión al guardar tu registro.');
    } finally {
      setRegSubmitting(false);
    }
  };

  const handleResetView = async () => {
    clearLookupId();
    setClient(null);
    setShowWelcomeBanner(false);
    setHistoryExpanded(false);
    setLookupError(null);
    setQueryInput('');
    celebratedKeyRef.current = null;
    try {
      await fetch('/api/clients/forget', { method: 'POST', credentials: 'include' });
    } catch {
      // Ignore network errors when clearing local state
    }
  };

  if (restoringSession) {
    return (
      <div className="mx-auto flex min-h-[55vh] w-full max-w-md items-center justify-center px-4">
        <div className="w-full rounded-3xl border border-[#9E6B3B]/25 bg-white/65 p-8 text-center">
          <Heart className="mx-auto h-7 w-7 animate-pulse text-[#9E6B3B] fill-[#E3B8A8]" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-[#5D3A1A]">Cargando tu tarjeta...</p>
        </div>
      </div>
    );
  }

  // Active Client Card View
  if (client) {
    const tier = getLoyaltyTier(client.corazones);
    const hasClaimableBenefit = client.corazones >= 10 || client.birthdayGiftAvailable;
    const claimWhatsAppUrl = buildClientClaimWhatsAppUrl(client, config);
    const visitsDone = Math.max(0, client.corazones - 1);
    const vaultUnlocked = client.corazones >= 10;

    const handleDismissTierCelebration = () => {
      if (unlockedTierBanner) {
        markTierAsSeen(client.id, client.tarjetasCompletadas, unlockedTierBanner.id);
      }
      setUnlockedTierBanner(null);
    };

    const tierCelebrationCopy =
      unlockedTierBanner?.id === 'vip'
        ? 'A partir de tu 7.º corazón ya disfrutas nuestra categoría máxima Marobel VIP en tu tarjeta.'
        : unlockedTierBanner?.id === 'gold'
          ? 'Completaste 6 corazones (incluido tu corazón de regalo) y subiste a la categoría Marobel Gold.'
          : 'Alcanzaste tus primeros 3 corazones y desbloqueaste la categoría Marobel Classic en tu tarjeta.';

    return (
      <div className="mx-auto w-full max-w-5xl px-4 pb-[calc(3rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 lg:pt-8">
        {/* Top utility bar: Tier info + Discrete switch account button */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-[#5D3A1A]/80 min-w-0">
            <span className="font-semibold text-[#9E6B3B] tabular-nums whitespace-nowrap">
              {formatMemberNumber(client.memberNumber)}
            </span>
            <span aria-hidden="true">·</span>
            <TierBadge hearts={client.corazones} compact />
          </div>

          <button
            type="button"
            onClick={handleResetView}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[#5D3A1A]/80 transition hover:bg-[#E5D7C5]/75 hover:text-[#5D3A1A] whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0" aria-hidden="true" />
            <span>Cambiar cuenta</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-start">
          {/* Columna Izquierda: Bienvenida + Animación Nivel + Cumpleaños + Tarjeta VIP 3D + Beneficios + WhatsApp + Banner PWA */}
          <div className="space-y-4 lg:col-span-6">
            {showWelcomeBanner && config.welcomeMessage.trim().length > 0 && (
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: -8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 260, damping: 22 }}
                className="rounded-3xl border border-[#9E6B3B]/45 bg-gradient-to-br from-[#FAF2E3] via-[#F6F0E6] to-[#E5D7C5]/75 p-4 sm:p-5 shadow-sm"
                role="status"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#5D3A1A] text-[#F6F0E6] shrink-0">
                    <Sparkles className="h-5 w-5 text-[#E3B8A8]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs sm:text-sm font-medium text-[#5D3A1A] leading-relaxed whitespace-pre-line">
                        {formatCustomMessage(config.welcomeMessage, client, config)}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          markWelcomeMessageSeen(client.id);
                          setShowWelcomeBanner(false);
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5D3A1A]/70 hover:bg-[#5D3A1A]/10 shrink-0"
                        aria-label="Cerrar mensaje de bienvenida"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {unlockedTierBanner && (
              <motion.div
                initial={{ opacity: 0, scale: 0.94, y: -10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 280, damping: 22 }}
                className={`rounded-3xl border p-4 sm:p-5 shadow-md ${
                  unlockedTierBanner.isVip
                    ? 'border-[#9E6B3B] bg-gradient-to-br from-[#FBF4E4] via-[#EFE0C2] to-[#DEC295]'
                    : unlockedTierBanner.isGold
                      ? 'border-[#B6843E] bg-gradient-to-br from-[#FAF2E3] via-[#F2E0BE] to-[#E5C690]'
                      : 'border-[#9E6B3B]/60 bg-gradient-to-br from-[#E3B8A8]/45 via-[#F6F0E6] to-[#E5D7C5]/75'
                }`}
                role="status"
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-2xl shrink-0 shadow-xs ${
                      unlockedTierBanner.isVip
                        ? 'badge-gold-sheen text-[#F6F0E6]'
                        : unlockedTierBanner.isGold
                          ? 'bg-gradient-to-br from-[#DFB772] to-[#B68038] text-[#3A220A]'
                          : 'bg-[#5D3A1A] text-[#F6F0E6]'
                    }`}
                  >
                    {unlockedTierBanner.isVip ? (
                      <Crown className="h-5 w-5" aria-hidden="true" />
                    ) : unlockedTierBanner.isGold ? (
                      <Award className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <Star className="h-5 w-5 fill-[#E3B8A8] text-[#E3B8A8]" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9E6B3B]">
                          ¡Nivel Desbloqueado!
                        </p>
                        <p className="font-display text-xl sm:text-2xl font-semibold leading-snug text-[#5D3A1A]">
                          ¡Bienvenida a {unlockedTierBanner.label}!
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleDismissTierCelebration}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5D3A1A]/70 hover:bg-[#5D3A1A]/10 shrink-0"
                        aria-label="Cerrar aviso de nivel desbloqueado"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="mt-1 text-xs sm:text-sm text-[#1E1E1E]/85 leading-relaxed">
                      {tierCelebrationCopy}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#5D3A1A]">
                        Ya aparece activo en tu tarjeta digital
                      </span>
                      <button
                        type="button"
                        onClick={handleDismissTierCelebration}
                        className="inline-flex min-h-[34px] items-center rounded-xl bg-[#5D3A1A] px-3.5 text-xs font-semibold text-[#F6F0E6] transition hover:bg-[#1E1E1E]"
                      >
                        ¡Qué emoción!
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {client.isBirthdayMonth &&
              (client.birthdayGiftAvailable ? (
                config.rewardBirthday.trim().length > 0 && (
                  <div className="rounded-3xl border border-[#9E6B3B]/50 bg-gradient-to-br from-[#E3B8A8]/45 via-[#F6F0E6] to-[#E5D7C5]/60 p-4 sm:p-5 shadow-sm transition">
                    <div className="flex items-start gap-3.5">
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#9E6B3B] text-[#F6F0E6] shrink-0">
                        <Cake className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-medium text-[#5D3A1A] leading-relaxed whitespace-pre-line">
                          {formatCustomMessage(config.rewardBirthday, client, config)}
                        </p>
                      </div>
                    </div>
                  </div>
                )
              ) : (
                <div className="rounded-3xl border border-[#5D3A1A]/15 bg-[#E5D7C5]/60 p-4 sm:p-5 transition">
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#5D3A1A]/15 text-[#5D3A1A] shrink-0">
                      <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#5D3A1A]">
                        Regalo de cumpleaños de este año canjeado
                      </p>
                    </div>
                  </div>
                </div>
              ))}

            <LoyaltyWalletCard3D client={client} config={config} />

            <p className="text-center text-xs text-[#5D3A1A]/70">
              Toca tu tarjeta para girarla, ver tus 10 corazones y mostrar tu código QR en recepción
            </p>

            {/* Premio 10 Corazones Desbloqueado (100% editable desde Admin) */}
            {client.corazones >= 10 && config.reward5Hearts.trim().length > 0 && (
              <div className="rounded-3xl border border-[#9E6B3B]/55 bg-gradient-to-br from-[#F6F0E6] to-[#E5D7C5]/80 p-4 sm:p-5 text-sm text-[#5D3A1A] shadow-xs">
                <div className="flex items-start gap-3">
                  <div className="badge-gold-sheen flex h-10 w-10 items-center justify-center rounded-2xl text-[#F6F0E6] shrink-0">
                    <Gift className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-medium text-[#5D3A1A] leading-relaxed whitespace-pre-line">
                      {formatCustomMessage(config.reward5Hearts, client, config)}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Botón directo de WhatsApp cuando tiene 5/5 corazones o regalo de cumpleaños */}
            {hasClaimableBenefit && (
              <a
                href={claimWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#5D3A1A] px-5 py-3 text-sm font-semibold text-[#F6F0E6] shadow-sm transition hover:bg-[#1E1E1E] active:scale-[0.99]"
              >
                <MessageCircle className="h-4 w-4 text-[#E3B8A8]" aria-hidden="true" />
                <span>Reclamar y agendar por WhatsApp</span>
              </a>
            )}

            {/* Banner discreto de instalación PWA */}
            {!isInstalled && !pwaBannerDismissed && (
              <div className="rounded-2xl border border-[#9E6B3B]/25 bg-white/60 px-4 py-3 text-xs text-[#5D3A1A]">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Smartphone className="h-4 w-4 text-[#9E6B3B] shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="font-semibold text-[#5D3A1A]">Guarda tu tarjeta en tu celular</p>
                      <p className="text-[11px] text-[#5D3A1A]/75 truncate">
                        {isIOS
                          ? 'En Safari toca Compartir y elige "Agregar a inicio".'
                          : isInstallable
                            ? 'Instálala como app para abrir tu QR en un toque.'
                            : 'Desde el menú de tu navegador elige "Agregar a pantalla de inicio".'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isInstallable ? (
                      <button
                        type="button"
                        onClick={() => void install()}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[#E5D7C5] px-3 text-[11px] font-semibold text-[#5D3A1A] hover:bg-[#E3B8A8]/70 whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Guardar</span>
                      </button>
                    ) : isIOS ? (
                      <button
                        type="button"
                        onClick={() => setShowIOSGuide(true)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[#E5D7C5] px-3 text-[11px] font-semibold text-[#5D3A1A] hover:bg-[#E3B8A8]/70 whitespace-nowrap"
                      >
                        <span>Cómo</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setPwaBannerDismissed(true)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[#5D3A1A]/60 hover:bg-[#E5D7C5]/60"
                      aria-label="Ocultar aviso de instalación"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Columna Derecha: Ruta de Niveles + Candado #10 + Historial de Visitas */}
          <div className="space-y-5 lg:col-span-6">
            <section className="rounded-2xl sm:rounded-3xl border border-[#9E6B3B]/25 bg-white/75 p-3.5 sm:p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-display text-lg sm:text-xl font-semibold text-[#5D3A1A] leading-tight">
                    Niveles y Candado #10
                  </h3>
                  <p className="text-[11px] text-[#5D3A1A]/75 leading-snug">
                    Corazón #1 de regalo · 9 visitas para abrir el premio
                  </p>
                </div>
                <TierBadge hearts={client.corazones} compact />
              </div>

              {/* Estado visual del Candado #10 */}
              <div
                className={`flex items-center gap-2.5 rounded-xl border p-2.5 transition ${
                  vaultUnlocked
                    ? 'border-[#9E6B3B] bg-gradient-to-r from-[#FBF4E4] to-[#E5D7C5]/75'
                    : 'border-[#9E6B3B]/35 bg-[#F6F0E6]/85'
                }`}
              >
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-lg shrink-0 ${
                    vaultUnlocked
                      ? 'badge-gold-sheen text-[#F6F0E6]'
                      : 'bg-[#E5D7C5] text-[#5D3A1A]'
                  }`}
                >
                  {vaultUnlocked ? (
                    <LockOpen className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Lock className="h-4 w-4" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold text-[#5D3A1A] leading-tight">
                    {vaultUnlocked
                      ? '¡Candado #10 desbloqueado!'
                      : client.corazones === 9
                        ? '¡A 1 visita de abrir el candado!'
                        : 'Corazón #10 con candado de premio'}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-[#5D3A1A]/80 leading-snug tabular-nums">
                    {vaultUnlocked
                      ? `9 visitas listas · Premio: ${config.reward5Hearts}`
                      : `${visitsDone}/9 visitas (${client.corazones}/10 corazones) · Se abre en tu 9na visita.`}
                  </p>
                </div>
              </div>

              {/* Escalera compacta de 3 Niveles Marobel */}
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                {[
                  {
                    id: 'classic',
                    title: 'Marobel Classic',
                    req: '3 corazones',
                    unlocked: client.corazones >= 3,
                    icon: Star,
                  },
                  {
                    id: 'gold',
                    title: 'Marobel Gold',
                    req: '6 corazones',
                    unlocked: client.corazones >= 6,
                    icon: Award,
                  },
                  {
                    id: 'vip',
                    title: 'Marobel VIP',
                    req: '+7 corazones',
                    unlocked: client.corazones >= 7,
                    icon: Crown,
                  },
                ].map((lvl) => {
                  const Icon = lvl.icon;
                  const isCurrent = tier.id === lvl.id;
                  return (
                    <div
                      key={lvl.id}
                      className={`min-w-0 rounded-xl border p-2 sm:p-2.5 transition ${
                        isCurrent
                          ? 'border-[#9E6B3B] bg-gradient-to-br from-[#FAF2E3] to-[#E5D7C5]/70 shadow-2xs'
                          : lvl.unlocked
                            ? 'border-[#9E6B3B]/45 bg-[#F6F0E6]/80'
                            : 'border-dashed border-[#5D3A1A]/15 bg-[#F6F0E6]/40 opacity-75'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`inline-flex h-5 w-5 sm:h-6 sm:w-6 items-center justify-center rounded-md shrink-0 ${
                            lvl.unlocked
                              ? 'bg-[#5D3A1A] text-[#F6F0E6]'
                              : 'bg-[#E5D7C5] text-[#5D3A1A]/60'
                          }`}
                        >
                          <Icon className="h-3 w-3" aria-hidden="true" />
                        </span>
                        {lvl.unlocked ? (
                          <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold text-[#9E6B3B]">
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span className="hidden sm:inline">Activo</span>
                          </span>
                        ) : (
                          <Lock className="h-2.5 w-2.5 text-[#5D3A1A]/40 shrink-0" aria-hidden="true" />
                        )}
                      </div>
                      <p className="mt-1.5 text-[10.5px] sm:text-xs font-bold leading-tight text-[#5D3A1A]">
                        {lvl.title}
                      </p>
                      <p className="mt-0.5 text-[9.5px] sm:text-[10.5px] leading-tight text-[#5D3A1A]/75">
                        {lvl.req}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-2xl sm:rounded-3xl border border-[#9E6B3B]/20 bg-white/65 p-4 sm:p-5">
              <button
                type="button"
                onClick={() => setHistoryExpanded((prev) => !prev)}
                aria-expanded={historyExpanded}
                className="flex w-full items-center justify-between gap-3 text-left focus:outline-none"
              >
                <div className="min-w-0">
                  <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#5D3A1A] leading-tight">
                    Historial de Visitas
                  </h3>
                  <p className="text-[11px] text-[#5D3A1A]/70 tabular-nums">
                    {client.history.length} {client.history.length === 1 ? 'registro' : 'registros'}
                  </p>
                </div>
                <span className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#9E6B3B]/25 bg-[#F6F0E6] px-3 text-xs font-semibold text-[#5D3A1A] shrink-0">
                  <span>{historyExpanded ? 'Recoger' : 'Ver'}</span>
                  {historyExpanded ? (
                    <ChevronUp className="h-3.5 w-3.5 text-[#9E6B3B]" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-[#9E6B3B]" aria-hidden="true" />
                  )}
                </span>
              </button>

              {historyExpanded && (
                <div className="mt-3 border-t border-[#5D3A1A]/10 pt-3">
                  {client.history.length === 0 ? (
                    <div className="rounded-2xl bg-[#F6F0E6] p-4 text-center text-xs sm:text-sm text-[#5D3A1A]/80">
                      Aún no tienes visitas registradas en tu historial.
                    </div>
                  ) : (
                    <ul className="max-h-72 overflow-y-auto scroll-ios divide-y divide-[#5D3A1A]/10 pr-1">
                      {client.history.map((item) => (
                        <li key={item.id} className="flex items-start gap-3 py-3 first:pt-1 last:pb-1">
                          <div
                            className={`mt-0.5 flex h-8 w-8 items-center justify-center rounded-xl shrink-0 ${
                              item.entryType === 'birthday'
                                ? 'bg-[#E3B8A8]/55 text-[#5D3A1A]'
                                : item.entryType === 'reward'
                                  ? 'bg-[#9E6B3B] text-[#F6F0E6]'
                                  : item.delta && item.delta < 0
                                    ? 'bg-[#E5D7C5] text-[#5D3A1A]'
                                    : 'bg-[#E3B8A8]/35 text-[#9E6B3B]'
                            }`}
                          >
                            {item.entryType === 'birthday' ? (
                              <Cake className="h-4 w-4" aria-hidden="true" />
                            ) : item.entryType === 'reward' ? (
                              <Gift className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Heart className="h-4 w-4 fill-current" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-medium text-[#1E1E1E]">{item.descripcion}</p>
                            <p className="mt-0.5 text-[11px] text-[#5D3A1A]/70 tabular-nums">
                              {formatDateTime(item.createdAt)}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Guía rápida iOS */}
        <IOSInstallGuideModal
          isOpen={showIOSGuide}
          isInAppBrowser={isIOSInAppBrowser}
          onClose={() => setShowIOSGuide(false)}
        />
      </div>
    );
  }

  // Lookup or Self-Registration Screen
  return (
    <div className="mx-auto w-full max-w-lg px-4 pb-[calc(4rem+env(safe-area-inset-bottom))] pt-8 sm:px-6 lg:pt-14">
      <div className="mb-6 text-center space-y-2">
        <p className="text-xs font-semibold tracking-[0.2em] text-[#9E6B3B] uppercase">
          Club de Fidelidad · {config.spaName}
        </p>
        <h1 className="font-display text-4xl sm:text-5xl font-semibold leading-[1.08] text-[#5D3A1A] text-balance">
          Tu tarjeta digital
        </h1>
      </div>

      {/* Tarjeta de Consulta / Auto-Registro */}
      <div className="rounded-3xl border border-[#9E6B3B]/30 bg-white/80 p-6 sm:p-8 shadow-[0_20px_44px_-24px_rgba(93,58,26,0.3)]">
        {!showRegister ? (
          <>
            <h2 className="font-display text-3xl font-semibold text-[#5D3A1A]">
              Consulta tu tarjeta
            </h2>
            <p className="mt-1 text-sm text-[#5D3A1A]/80">
              Ingresa tu celular o cédula para abrir tu membresía.
            </p>

            <form onSubmit={handleLookup} className="mt-5 space-y-4">
              <div>
                <label htmlFor="client-lookup-input" className="block text-xs font-semibold text-[#5D3A1A] mb-1.5">
                  Celular o Cédula
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9E6B3B]"
                    aria-hidden="true"
                  />
                  <input
                    id="client-lookup-input"
                    type="text"
                    inputMode="text"
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                    placeholder="Ej. 3001234567 o 1020304050"
                    className="min-h-[48px] w-full rounded-2xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/65 pl-10 pr-4 text-base text-[#1E1E1E] placeholder:text-[#5D3A1A]/45 focus:border-[#5D3A1A] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {lookupError && (
                <div className="rounded-2xl border border-[#9E6B3B]/35 bg-[#E3B8A8]/30 px-4 py-3 text-sm text-[#5D3A1A]">
                  <p>{lookupError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setShowRegister(true);
                      setRegError(null);
                    }}
                    className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-[#5D3A1A] underline underline-offset-4 hover:text-[#9E6B3B]"
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>¿Es tu primera vez? Crea tu tarjeta aquí</span>
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={searching}
                className="min-h-[48px] w-full rounded-2xl bg-[#5D3A1A] px-5 text-sm font-semibold text-[#F6F0E6] shadow-sm transition hover:bg-[#1E1E1E] disabled:opacity-60 active:scale-[0.99]"
              >
                {searching ? 'Buscando tarjeta...' : 'Ver mi tarjeta'}
              </button>
            </form>

            <div className="mt-6 border-t border-[#5D3A1A]/10 pt-5 flex flex-wrap items-center justify-between gap-2.5">
              <span className="text-xs text-[#5D3A1A]/80">¿Aún no tienes tarjeta digital?</span>
              <button
                type="button"
                onClick={() => {
                  setShowRegister(true);
                  setRegError(null);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#E5D7C5] px-3.5 text-xs font-semibold text-[#5D3A1A] transition hover:bg-[#E3B8A8]/65 whitespace-nowrap shrink-0"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Registrarme</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-3xl font-semibold text-[#5D3A1A]">
                  Crear mi tarjeta
                </h2>
                <p className="mt-1 text-xs text-[#5D3A1A]/75">
                  Sin contraseñas. Solo tus datos para identificarte en el spa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRegister(false)}
                className="min-h-[40px] rounded-xl px-3 text-xs font-semibold text-[#5D3A1A] hover:bg-[#E5D7C5]"
              >
                Volver
              </button>
            </div>

            <form onSubmit={handleRegister} className="mt-5 space-y-4">
              <div>
                <label htmlFor="reg-nombre" className="block text-xs font-semibold text-[#5D3A1A] mb-1">
                  Nombre completo
                </label>
                <input
                  id="reg-nombre"
                  type="text"
                  required
                  value={regNombre}
                  onChange={(e) => setRegNombre(e.target.value)}
                  placeholder="Ej. Laura Gómez"
                  className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-3.5 text-sm text-[#1E1E1E] focus:border-[#5D3A1A] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="reg-cedula" className="block text-xs font-semibold text-[#5D3A1A] mb-1">
                    Cédula / Documento
                  </label>
                  <input
                    id="reg-cedula"
                    type="text"
                    required
                    value={regCedula}
                    onChange={(e) => setRegCedula(e.target.value)}
                    placeholder="Ej. 1020304050"
                    className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-3.5 text-sm text-[#1E1E1E] tabular-nums focus:border-[#5D3A1A] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="reg-celular" className="block text-xs font-semibold text-[#5D3A1A] mb-1">
                    Número de celular
                  </label>
                  <input
                    id="reg-celular"
                    type="tel"
                    required
                    value={regCelular}
                    onChange={(e) => setRegCelular(e.target.value)}
                    placeholder="Ej. 3001234567"
                    className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-3.5 text-sm text-[#1E1E1E] tabular-nums focus:border-[#5D3A1A] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#5D3A1A] mb-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#9E6B3B]" aria-hidden="true" />
                  <span>Fecha de cumpleaños (para tu regalo anual)</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="reg-day" className="sr-only">Día</label>
                    <select
                      id="reg-day"
                      value={regDay}
                      onChange={(e) => setRegDay(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-2.5 text-sm text-[#1E1E1E] focus:border-[#5D3A1A] focus:outline-none"
                    >
                      {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                        <option key={d} value={d}>
                          Día {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="reg-month" className="sr-only">Mes</label>
                    <select
                      id="reg-month"
                      value={regMonth}
                      onChange={(e) => setRegMonth(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-2.5 text-sm text-[#1E1E1E] focus:border-[#5D3A1A] focus:outline-none"
                    >
                      {MONTHS_ES.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="reg-year" className="sr-only">Año opcional</label>
                    <input
                      id="reg-year"
                      type="number"
                      min={1920}
                      max={new Date().getFullYear()}
                      value={regYear}
                      onChange={(e) => setRegYear(e.target.value)}
                      placeholder="Año (opc.)"
                      className="min-h-[46px] w-full rounded-xl border border-[#9E6B3B]/35 bg-[#F6F0E6]/60 px-2.5 text-sm text-[#1E1E1E] tabular-nums focus:border-[#5D3A1A] focus:outline-none"
                    />
                  </div>
                </div>
                <p className="mt-1.5 text-[11px] text-[#5D3A1A]/75">
                  Por seguridad, una vez guardada tu fecha de cumpleaños solo puede editarla el equipo del spa.
                </p>
              </div>

              {regError && (
                <div className="rounded-xl border border-red-800/20 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900">
                  {regError}
                </div>
              )}

              <button
                type="submit"
                disabled={regSubmitting}
                className="min-h-[48px] w-full rounded-2xl bg-[#9E6B3B] px-5 text-sm font-semibold text-[#F6F0E6] shadow-sm transition hover:bg-[#5D3A1A] disabled:opacity-60 active:scale-[0.99]"
              >
                {regSubmitting ? 'Creando tu tarjeta...' : 'Activar mi tarjeta'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
