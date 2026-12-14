/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Shield } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminPortal } from './components/AdminPortal';
import { ClientPortal } from './components/ClientPortal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import type { SpaConfigPublic } from './types';

const DEFAULT_CONFIG: SpaConfigPublic = {
  spaName: 'Marobel Beauty Studio',
  reward5Hearts: 'Servicio de Manicure Spa o 50% de descuento en tu ritual favorito',
  rewardBirthday: 'Ritual facial hidratante express de cortesía en tu mes especial',
  whatsappNumber: '',
  services: ['Uñas', 'Cabello', 'Cejas', 'Pestañas', 'Limpieza Facial', 'Masaje', 'Makeup'],
  whatsappTemplateWelcome: '¡Bienvenida a {spaName}, {nombre}! Ya está activa tu tarjeta digital de fidelidad. Con cada visita sumas un corazón y al completar 10 recibes: {reward}. ¡Te esperamos pronto!',
  whatsappTemplateBirthday: '¡Feliz cumpleaños, {nombre}! En {spaName} queremos celebrar contigo tu mes especial. Tienes disponible tu regalo de cumpleaños: {reward}. Escríbenos para agendar tu cita y consentirte.',
  whatsappTemplateReminder: 'Hola {nombre}, gracias por preferir {spaName}. ¡Te esperamos pronto!',
};

const CONFIG_CACHE_KEY = 'marobel_cached_config';

function readCachedConfig(): SpaConfigPublic {
  try {
    const raw = window.localStorage.getItem(CONFIG_CACHE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SpaConfigPublic>;
    if (parsed && typeof parsed.spaName === 'string' && Array.isArray(parsed.services)) {
      return { ...DEFAULT_CONFIG, ...parsed };
    }
  } catch {
    // Ignore invalid storage cache
  }
  return DEFAULT_CONFIG;
}

function saveCachedConfig(cfg: SpaConfigPublic): void {
  try {
    window.localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}

function consumeQrParam(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const qr = url.searchParams.get('qr')?.trim() || '';
    if (qr && /^[A-Za-z0-9_-]{4,40}$/.test(qr)) {
      url.searchParams.delete('qr');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      return qr;
    }
  } catch {
    // Ignore invalid URLs
  }
  return null;
}

export default function App() {
  const [initialQr] = useState<string | null>(() => consumeQrParam());
  const [pendingQrClientId, setPendingQrClientId] = useState<string | null>(initialQr);
  const [mode, setMode] = useState<'client' | 'admin'>(initialQr ? 'admin' : 'client');
  const [config, setConfig] = useState<SpaConfigPublic>(() => readCachedConfig());

  const fetchConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/config/public');
      if (!res.ok) return;
      const data = (await res.json()) as SpaConfigPublic;
      if (data && data.spaName) {
        saveCachedConfig(data);
        setConfig(data);
      }
    } catch {
      // Keep cached/default config when offline
    }
  }, []);

  useEffect(() => {
    void fetchConfig();
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    const source = new EventSource('/api/events');
    source.addEventListener('serverless', () => {
      source.close();
      if (!pollTimer) {
        pollTimer = setInterval(() => {
          void fetchConfig();
        }, 30000);
      }
    });
    source.addEventListener('config_updated', (event) => {
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as { config?: SpaConfigPublic };
        if (parsed.config) {
          setConfig(parsed.config);
        }
      } catch {
        void fetchConfig();
      }
    });
    return () => {
      source.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [fetchConfig]);

  return (
    <div className="min-h-[100dvh] bg-[#F6F0E6] text-[#1E1E1E] flex flex-col">
      {/* Top Bar: Clean 3-zone header */}
      <header className="sticky top-0 z-30 pt-safe border-b border-[#5D3A1A]/12 bg-[#F6F0E6]">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
          <button
            type="button"
            onClick={() => setMode('client')}
            className="inline-flex min-w-0 items-center gap-2 sm:gap-2.5 font-display text-[17px] sm:text-2xl font-semibold tracking-tight text-[#5D3A1A] focus:outline-none"
          >
            <img
              src="/logo-marobel.png?v=5"
              alt={`Logo ${config.spaName}`}
              className="h-7 w-7 sm:h-10 sm:w-10 rounded-lg object-contain shrink-0"
            />
            <span className="truncate">{config.spaName}</span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <PWAInstallButton />
            {mode === 'client' ? (
              <button
                type="button"
                onClick={() => setMode('admin')}
                className="inline-flex min-h-[38px] sm:min-h-[40px] items-center gap-1 sm:gap-1.5 rounded-xl border border-[#5D3A1A]/20 px-2.5 sm:px-3.5 text-[11px] sm:text-xs font-semibold text-[#5D3A1A] transition hover:bg-[#E5D7C5] whitespace-nowrap shrink-0"
              >
                <Shield className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0" aria-hidden="true" />
                <span>Acceso Spa</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setMode('client')}
                className="inline-flex min-h-[38px] sm:min-h-[40px] items-center rounded-xl border border-[#5D3A1A]/20 px-2.5 sm:px-3.5 text-[11px] sm:text-xs font-semibold text-[#5D3A1A] transition hover:bg-[#E5D7C5] whitespace-nowrap shrink-0"
              >
                Vista Clienta
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {mode === 'client' ? (
          <ClientPortal config={config} />
        ) : (
          <AdminPortal
            config={config}
            pendingQrClientId={pendingQrClientId}
            onPendingQrHandled={() => setPendingQrClientId(null)}
            onConfigUpdated={(next) => setConfig(next)}
            onExitAdmin={() => {
              setPendingQrClientId(null);
              setMode('client');
            }}
          />
        )}
      </main>

      <OfflineIndicator />
    </div>
  );
}
