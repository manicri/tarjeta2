import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  Cake,
  Calendar,
  CheckCircle2,
  Gift,
  Heart,
  Search,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientCardData, SpaConfigPublic } from '../types';
import { LoyaltyWalletCard3D } from './LoyaltyWalletCard3D';

interface ClientPortalProps {
  config: SpaConfigPublic;
}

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

export const ClientPortal: React.FC<ClientPortalProps> = ({ config }) => {
  const [queryInput, setQueryInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [restoringSession, setRestoringSession] = useState(true);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [showRegister, setShowRegister] = useState(false);
  const [client, setClient] = useState<ClientCardData | null>(null);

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

  const triggerCelebrationIfNeeded = useCallback((card: ClientCardData) => {
    const key = `${card.id}:${card.corazones}:${card.birthdayGiftAvailable}`;
    if (celebratedKeyRef.current === key) return;
    if (card.corazones === 5 || card.birthdayGiftAvailable) {
      celebratedKeyRef.current = key;
      fireSpaConfetti();
    }
  }, []);

  // Restore saved client card session on mount (server HttpOnly cookie, zero localStorage)
  useEffect(() => {
    let active = true;
    fetch('/api/clients/session', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : { client: null }))
      .then((data: { client?: ClientCardData | null }) => {
        if (!active) return;
        if (data.client) {
          setClient(data.client);
          triggerCelebrationIfNeeded(data.client);
        }
      })
      .catch(() => {
        // Ignore network failure and show lookup form
      })
      .finally(() => {
        if (active) setRestoringSession(false);
      });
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
          setClient(data.client);
          triggerCelebrationIfNeeded(data.client);
        }
      } catch {
        // Ignore transient network failures during background sync
      }
    },
    [triggerCelebrationIfNeeded]
  );

  // Real-time SSE listener for the active client card
  useEffect(() => {
    if (!client?.id) return;
    const source = new EventSource(`/api/events?clientId=${encodeURIComponent(client.id)}`);
    source.addEventListener('client_updated', () => {
      void refreshClientById(client.id);
    });
    return () => {
      source.close();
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
        // Pre-fill registration helper based on input length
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
      setClient(data.client);
      setShowRegister(false);
      triggerCelebrationIfNeeded(data.client);
    } catch {
      setRegError('Error de conexión al guardar tu registro.');
    } finally {
      setRegSubmitting(false);
    }
  };

  const handleResetView = async () => {
    setClient(null);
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
        <div className="w-full rounded-3xl border border-[#9E6B3B]/20 bg-white/60 p-8 text-center">
          <Heart className="mx-auto h-7 w-7 animate-pulse text-[#9E6B3B] fill-[#E3B8A8]" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-[#5D3A1A]">Cargando tu tarjeta...</p>
        </div>
      </div>
    );
  }

  // Active Client Card View
  if (client) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 pb-12 pt-5 sm:px-6 lg:pt-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleResetView}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-[#5D3A1A] transition hover:bg-[#E5D7C5]/70 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Consultar otra tarjeta</span>
          </button>

          <p className="text-xs font-medium text-[#5D3A1A]/75">
            Toca tu tarjeta para girarla y ver tu QR
          </p>
        </div>

        <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-start">
          {/* Columna Izquierda: Tarjeta 3D + Banner de Cumpleaños */}
          <div className="space-y-5 lg:col-span-6">
            {client.isBirthdayMonth && (
              <div
                className={`rounded-3xl border p-5 transition ${
                  client.birthdayGiftAvailable
                    ? 'border-[#9E6B3B]/45 bg-gradient-to-br from-[#E3B8A8]/55 via-[#E3B8A8]/30 to-[#F6F0E6] shadow-sm'
                    : 'border-[#5D3A1A]/15 bg-[#E5D7C5]/60'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-2xl shrink-0 ${
                      client.birthdayGiftAvailable
                        ? 'bg-[#9E6B3B] text-[#F6F0E6]'
                        : 'bg-[#5D3A1A]/15 text-[#5D3A1A]'
                    }`}
                  >
                    {client.birthdayGiftAvailable ? (
                      <Cake className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    {client.birthdayGiftAvailable ? (
                      <>
                        <p className="font-display text-xl font-semibold leading-snug text-[#5D3A1A]">
                          ¡Feliz Cumpleaños, {client.nombre}!
                        </p>
                        <p className="mt-1 text-sm text-[#1E1E1E]">
                          Tienes un regalo especial esperando por ti en el spa:
                        </p>
                        <p className="mt-1.5 text-sm font-semibold text-[#5D3A1A]">
                          {config.rewardBirthday}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-semibold text-[#5D3A1A]">
                          Regalo de cumpleaños de este año canjeado
                        </p>
                        <p className="mt-0.5 text-xs text-[#5D3A1A]/75">
                          Gracias por celebrar tu mes especial con {config.spaName}.
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            <LoyaltyWalletCard3D client={client} config={config} />

            {client.corazones === 5 && (
              <div className="rounded-2xl border border-[#9E6B3B]/40 bg-[#E3B8A8]/35 px-4 py-3.5 text-sm text-[#5D3A1A] flex items-center gap-3">
                <Sparkles className="h-5 w-5 text-[#9E6B3B] shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">¡Completaste tus 5 corazones!</p>
                  <p className="text-xs text-[#1E1E1E]/85 mt-0.5">
                    Presenta el código QR del reverso en recepción para disfrutar: {config.reward5Hearts}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Columna Derecha: Historial de Visitas */}
          <div className="space-y-6 lg:col-span-6">
            <section className="rounded-3xl border border-[#5D3A1A]/12 bg-white/60 p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-2xl font-semibold text-[#5D3A1A]">
                  Historial de Visitas
                </h3>
                <span className="text-xs font-medium text-[#5D3A1A]/70 tabular-nums">
                  {client.history.length} {client.history.length === 1 ? 'registro' : 'registros'}
                </span>
              </div>

              {client.history.length === 0 ? (
                <div className="mt-5 rounded-2xl bg-[#F6F0E6] p-5 text-center text-sm text-[#5D3A1A]/80">
                  Aún no tienes movimientos registrados. Presenta tu código QR en tu próxima visita para sumar tu primer corazón.
                </div>
              ) : (
                <ul className="mt-4 divide-y divide-[#5D3A1A]/10">
                  {client.history.map((item) => (
                    <li key={item.id} className="flex items-start gap-3 py-3.5 first:pt-1 last:pb-1">
                      <div
                        className={`mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl shrink-0 ${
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
                        <p className="text-sm font-medium text-[#1E1E1E]">{item.descripcion}</p>
                        <p className="mt-0.5 text-xs text-[#5D3A1A]/70 tabular-nums">
                          {formatDateTime(item.createdAt)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </div>
    );
  }

  // Lookup or Self-Registration Screen
  return (
    <div className="mx-auto w-full max-w-lg px-4 pb-16 pt-8 sm:px-6 lg:pt-14">
      <div className="mb-6 text-center space-y-2">
        <p className="text-xs font-semibold tracking-[0.2em] text-[#9E6B3B] uppercase">
          Club de Fidelidad · {config.spaName}
        </p>
        <h1 className="font-display text-4xl sm:text-5xl font-semibold leading-[1.08] text-[#5D3A1A] text-balance">
          Tu tarjeta digital
        </h1>
      </div>

      {/* Tarjeta de Consulta / Auto-Registro */}
      <div className="rounded-3xl border border-[#9E6B3B]/25 bg-white/75 p-6 sm:p-8 shadow-[0_18px_40px_-24px_rgba(93,58,26,0.35)]">
        {!showRegister ? (
          <>
            <h2 className="font-display text-3xl font-semibold text-[#5D3A1A]">
              Consulta tu tarjeta
            </h2>
            <p className="mt-1 text-sm text-[#5D3A1A]/80">
              Ingresa tu celular o cédula.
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

                <div className="mt-6 border-t border-[#5D3A1A]/10 pt-5 flex items-center justify-between gap-3">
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
