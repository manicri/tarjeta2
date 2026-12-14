import { Download, Share, WifiOff, X } from 'lucide-react';
import React, { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#9E6B3B] px-3.5 py-2 text-xs font-semibold text-[#F6F0E6] shadow-sm transition hover:bg-[#5D3A1A] active:scale-[0.98] whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Instalar App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#9E6B3B]/40 bg-[#E5D7C5]/60 px-3 py-2 text-xs font-semibold text-[#5D3A1A] transition hover:bg-[#E5D7C5] whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Instalar App</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1E1E1E]/50 backdrop-blur-sm p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl border border-[#9E6B3B]/25 bg-[#F6F0E6] p-6 pb-safe shadow-2xl">
              <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#5D3A1A]/20 sm:hidden" aria-hidden="true" />
              <div className="flex items-start justify-between gap-4">
                <h3 id="ios-install-title" className="font-display text-2xl font-semibold text-[#5D3A1A]">
                  Instalar Marobel en iPhone o iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#5D3A1A]/70 hover:bg-[#E5D7C5]"
                  aria-label="Cerrar guía de instalación"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm leading-relaxed text-[#1E1E1E]">
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 font-semibold text-[#9E6B3B]">1.</span>
                  <span>
                    En Safari (o Chrome en iOS), toca el botón <strong className="inline-flex items-center gap-1 font-semibold text-[#5D3A1A]">Compartir <Share className="inline h-3.5 w-3.5" /></strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 font-semibold text-[#9E6B3B]">2.</span>
                  <span>
                    Desliza hacia abajo y elige <strong className="font-semibold text-[#5D3A1A]">Agregar a inicio</strong> para abrir tu tarjeta como app nativa.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full min-h-[46px] rounded-xl bg-[#5D3A1A] py-2.5 text-sm font-semibold text-[#F6F0E6] transition hover:bg-[#1E1E1E]"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 right-4 sm:right-auto sm:max-w-xs z-50 flex items-center gap-2.5 rounded-xl border border-[#9E6B3B]/40 bg-[#1E1E1E] px-4 py-2.5 text-xs font-medium text-[#F6F0E6] shadow-lg"
      role="status"
    >
      <WifiOff className="h-4 w-4 text-[#E3B8A8] shrink-0" aria-hidden="true" />
      <span>Sin conexión a internet — mostrando datos en caché.</span>
    </div>
  );
};
