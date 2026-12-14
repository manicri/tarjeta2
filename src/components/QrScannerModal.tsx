import jsQR from 'jsqr';
import { Camera, QrCode, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScanSuccess: (clientId: string) => void;
}

function extractClientId(rawValue: string): string | null {
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  // Support full URLs like https://domain/?qr=MRB-XXXX
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?qr=') || trimmed.includes('&qr=')) {
    try {
      const url = trimmed.startsWith('http') ? new URL(trimmed) : new URL(trimmed, 'https://marobel.local');
      const qrParam = url.searchParams.get('qr')?.trim();
      if (qrParam && /^[A-Za-z0-9_-]{4,40}$/.test(qrParam)) {
        return qrParam;
      }
    } catch {
      // Fall through to other formats
    }
  }

  if (trimmed.toUpperCase().startsWith('MAROBEL:')) {
    const id = trimmed.slice('MAROBEL:'.length).trim();
    return /^[A-Za-z0-9_-]{4,40}$/.test(id) ? id : null;
  }

  if (/^MRB-[A-Za-z0-9_-]{4,32}$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  return null;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  isOpen,
  onClose,
  onScanSuccess,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onScanSuccessRef = useRef(onScanSuccess);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    onScanSuccessRef.current = onScanSuccess;
  }, [onScanSuccess]);

  useEffect(() => {
    if (!isOpen) return;

    let stream: MediaStream | null = null;
    let rafId = 0;
    let stopped = false;
    let lastDecodeTime = 0;

    const startCamera = async () => {
      setCameraError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Tu navegador no permite acceso directo a la cámara. Ingresa el código ID manualmente.');
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          try {
            const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
              focusMode?: string[];
              zoom?: { min: number; max: number; step?: number };
            };
            const advancedConstraints: Array<Record<string, unknown>> = [];
            if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
              advancedConstraints.push({ focusMode: 'continuous' });
            }
            if (
              caps.zoom &&
              typeof caps.zoom.min === 'number' &&
              typeof caps.zoom.max === 'number' &&
              caps.zoom.min <= 1 &&
              caps.zoom.max >= 1
            ) {
              advancedConstraints.push({ zoom: 1 });
            }
            if (advancedConstraints.length > 0) {
              await videoTrack.applyConstraints({
                advanced: advancedConstraints as MediaTrackConstraintSet[],
              });
            }
          } catch {
            // Ignore unsupported camera zoom/focus constraints cleanly
          }
        }

        const video = videoRef.current;
        if (!video) return;
        video.setAttribute('playsinline', 'true');
        video.setAttribute('webkit-playsinline', 'true');
        video.muted = true;
        video.srcObject = stream;
        await video.play();

        const tryDecodeCanvas = (ctx: CanvasRenderingContext2D, w: number, h: number): string | null => {
          const imageData = ctx.getImageData(0, 0, w, h);
          const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'attemptBoth',
          });
          return decoded?.data ? extractClientId(decoded.data) : null;
        };

        const scanFrame = (now: number) => {
          if (stopped) return;
          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (v && canvas && v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0 && now - lastDecodeTime >= 110) {
            lastDecodeTime = now;
            const maxDim = 720;
            const scale = Math.min(1, maxDim / Math.max(v.videoWidth, v.videoHeight));
            const targetW = Math.max(1, Math.round(v.videoWidth * scale));
            const targetH = Math.max(1, Math.round(v.videoHeight * scale));
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, targetW, targetH);
              let clientId = tryDecodeCanvas(ctx, targetW, targetH);

              // Auto digital center-zoom pass for small QRs on Android & iOS
              if (!clientId && Math.min(v.videoWidth, v.videoHeight) >= 480) {
                const cropSize = Math.round(Math.min(v.videoWidth, v.videoHeight) * 0.58);
                const sx = Math.round((v.videoWidth - cropSize) / 2);
                const sy = Math.round((v.videoHeight - cropSize) / 2);
                const zoomDim = Math.min(540, cropSize);
                canvas.width = zoomDim;
                canvas.height = zoomDim;
                ctx.drawImage(v, sx, sy, cropSize, cropSize, 0, 0, zoomDim, zoomDim);
                clientId = tryDecodeCanvas(ctx, zoomDim, zoomDim);
              }

              if (clientId) {
                stopped = true;
                onScanSuccessRef.current(clientId);
                return;
              }
            }
          }
          rafId = requestAnimationFrame(scanFrame);
        };

        rafId = requestAnimationFrame(scanFrame);
      } catch {
        setCameraError('No pudimos activar la cámara. Verifica los permisos o ingresa el código de la tarjeta abajo.');
      }
    };

    void startCamera();

    return () => {
      stopped = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractClientId(manualCode) || manualCode.trim().toUpperCase();
    if (id.length >= 4) {
      onScanSuccessRef.current(id);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1E1E1E]/65 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-scanner-title"
    >
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto scroll-ios rounded-t-3xl sm:rounded-3xl border border-[#9E6B3B]/30 bg-[#F6F0E6] p-5 pb-safe sm:p-6 shadow-2xl">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#5D3A1A]/20 sm:hidden" aria-hidden="true" />

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E5D7C5] text-[#5D3A1A]">
              <QrCode className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 id="qr-scanner-title" className="font-display text-2xl font-semibold text-[#5D3A1A]">
                Escanear Tarjeta QR
              </h3>
              <p className="text-xs text-[#5D3A1A]/75">Enfoca el reverso de la tarjeta de tu clienta</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#5D3A1A] hover:bg-[#E5D7C5]"
            aria-label="Cerrar escáner QR"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl border border-[#9E6B3B]/30 bg-[#1E1E1E] relative aspect-[4/3] sm:aspect-square max-h-[260px] sm:max-h-[300px] w-full flex items-center justify-center">
          {cameraError ? (
            <div className="p-6 text-center text-sm text-[#F6F0E6]/90">
              <Camera className="mx-auto h-8 w-8 text-[#E3B8A8] mb-2" aria-hidden="true" />
              <p>{cameraError}</p>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              <canvas ref={canvasRef} className="hidden" />
              <div
                className="pointer-events-none absolute inset-6 sm:inset-10 rounded-2xl border-2 border-[#E3B8A8]/80 shadow-[0_0_0_9999px_rgba(30,30,30,0.35)]"
                aria-hidden="true"
              />
            </>
          )}
        </div>

        <form onSubmit={handleManualSubmit} className="mt-4 flex items-center gap-2">
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="O escribe el ID (ej. MRB-7K4P)"
            className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[#9E6B3B]/35 bg-white/80 px-3 text-sm text-[#1E1E1E] placeholder:text-[#5D3A1A]/45 focus:border-[#5D3A1A] focus:outline-none"
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-xl bg-[#5D3A1A] px-4 text-sm font-semibold text-[#F6F0E6] transition hover:bg-[#1E1E1E] whitespace-nowrap shrink-0"
          >
            Abrir
          </button>
        </form>
      </div>
    </div>
  );
};
