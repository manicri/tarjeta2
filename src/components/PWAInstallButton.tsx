import { Compass, Download, PlusSquare, Share, WifiOff, X } from 'lucide-react';
import React, { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface IOSInstallGuideModalProps {
  isOpen: boolean;
  isInAppBrowser?: boolean;
  onClose: () => void;
}

export const IOSInstallGuideModal: React.FC<IOSInstallGuideModalProps> = ({
  isOpen,
  isInAppBrowser = false,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1E1E1E]/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ios-install-title"
    >
      <div className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl border border-[#9E6B3B]/25 bg-[#F6F0E6] p-6 pb-safe shadow-2xl">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#5D3A1A]/20 sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/apple-touch-icon.png?v=5"
              alt="Marobel App"
              className="h-11 w-11 rounded-2xl border border-[#9E6B3B]/30 shrink-0"
            />
            <div>
              <h3 id="ios-install-title" className="font-display text-2xl font-semibold text-[#5D3A1A] leading-tight">
                Instalar en iPhone / iPad
              </h3>
              <p className="text-[11px] text-[#9E6B3B] font-semibold">Acceso rápido tipo app</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#5D3A1A]/70 hover:bg-[#E5D7C5]"
            aria-label="Cerrar guía de instalación"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isInAppBrowser && (
          <div className="mt-4 flex items-start gap-2 rounded-2xl border border-[#9E6B3B]/35 bg-[#E3B8A8]/35 p-3 text-xs text-[#5D3A1A]">
            <Compass className="mt-0.5 h-4 w-4 text-[#9E6B3B] shrink-0" aria-hidden="true" />
            <span>
              Si abriste este enlace desde WhatsApp o Instagram, toca primero <strong className="font-semibold">Abrir en Safari</strong> para poder instalarla.
            </span>
          </div>
        )}

        <ol className="mt-4 space-y-3 text-sm leading-relaxed text-[#1E1E1E]">
          <li className="flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#E5D7C5] text-xs font-bold text-[#5D3A1A] shrink-0">1</span>
            <span>
              En Safari (o Chrome en iOS), toca <strong className="inline-flex items-center gap-1 font-semibold text-[#5D3A1A]">Compartir <Share className="inline h-3.5 w-3.5 text-[#9E6B3B]" /></strong> en la barra inferior o superior.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#E5D7C5] text-xs font-bold text-[#5D3A1A] shrink-0">2</span>
            <span>
              Desliza y elige <strong className="inline-flex items-center gap-1 font-semibold text-[#5D3A1A]">Agregar a inicio <PlusSquare className="inline h-3.5 w-3.5 text-[#9E6B3B]" /></strong>.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#E5D7C5] text-xs font-bold text-[#5D3A1A] shrink-0">3</span>
            <span>
              Toca <strong className="font-semibold text-[#5D3A1A]">Agregar</strong> arriba a la derecha. ¡Listo!
            </span>
          </li>
        </ol>
        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full min-h-[46px] rounded-xl bg-[#5D3A1A] py-2.5 text-sm font-semibold text-[#F6F0E6] transition hover:bg-[#1E1E1E]"
        >
          Entendido
        </button>
      </div>
    </div>
  );
};

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isIOSInAppBrowser, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[38px] sm:min-h-[40px] items-center gap-1 sm:gap-1.5 rounded-xl bg-[#9E6B3B] px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-[#F6F0E6] shadow-sm transition hover:bg-[#5D3A1A] active:scale-[0.98] whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="sm:hidden">Instalar</span>
        <span className="hidden sm:inline">Instalar App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[38px] sm:min-h-[40px] items-center gap-1 sm:gap-1.5 rounded-xl border border-[#9E6B3B]/40 bg-[#E5D7C5]/60 px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-[#5D3A1A] transition hover:bg-[#E5D7C5] whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="sm:hidden">Instalar</span>
          <span className="hidden sm:inline">Instalar iOS</span>
        </button>

        <IOSInstallGuideModal
          isOpen={showIOSGuide}
          isInAppBrowser={isIOSInAppBrowser}
          onClose={() => setShowIOSGuide(false)}
        />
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
