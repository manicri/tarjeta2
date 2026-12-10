import { Gift, Heart, RotateCw, Sparkles } from 'lucide-react';
import { motion } from 'motion/react';
import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';
import type { ClientCardData, SpaConfigPublic } from '../types';

interface LoyaltyWalletCard3DProps {
  client: ClientCardData;
  config: SpaConfigPublic;
}

function getMotivationalMessage(hearts: number): string {
  if (hearts <= 0) {
    return '¡Bienvenida! Con tu próximo servicio sumas tu primer corazón.';
  }
  if (hearts < 4) {
    const remaining = 5 - hearts;
    return `¡Te faltan ${remaining} corazones para tu premio!`;
  }
  if (hearts === 4) {
    return '¡Solo te falta 1 corazón para desbloquear tu premio!';
  }
  return '¡Tarjeta completa! Muestra tu QR en Marobel Studio para reclamar tu premio.';
}

export const LoyaltyWalletCard3D: React.FC<LoyaltyWalletCard3DProps> = ({ client, config }) => {
  const [isFlipped, setIsFlipped] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    const payload = `MAROBEL:${client.id}`;
    QRCode.toDataURL(payload, {
      width: 240,
      margin: 1,
      color: {
        dark: '#5D3A1A',
        light: '#F6F0E6',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [client.id]);

  const toggleFlip = () => setIsFlipped((prev) => !prev);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleFlip();
    }
  };

  return (
    <div className="w-full">
      <div
        className="card-perspective w-full cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9E6B3B] rounded-3xl"
        onClick={toggleFlip}
        onKeyDown={handleKeyDown}
        role="button"
        tabIndex={0}
        aria-pressed={isFlipped}
        aria-label={
          isFlipped
            ? `Reverso de la tarjeta de ${client.nombre}. Toca para ver el frente.`
            : `Frente de la tarjeta de ${client.nombre}. Toca para voltear y ver tus ${client.corazones} corazones y código QR.`
        }
      >
        <motion.div
          className="card-preserve-3d relative w-full min-h-[370px] sm:min-h-[385px]"
          animate={{ rotateY: isFlipped ? 180 : 0 }}
          transition={{ type: 'spring', stiffness: 210, damping: 24, mass: 0.9 }}
        >
          {/* FRENTE DE LA TARJETA (Nombre y Cédula) */}
          <div className="card-backface-hidden absolute inset-0 flex flex-col justify-between overflow-hidden rounded-3xl border border-[#9E6B3B]/45 bg-gradient-to-br from-[#5D3A1A] via-[#4A2D14] to-[#2F1B0B] p-6 sm:p-7 text-[#F6F0E6] shadow-[0_20px_45px_-18px_rgba(93,58,26,0.55)]">
            {/* Subtle warm metallic sheen */}
            <div
              className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-radial from-[#E3B8A8]/20 via-[#9E6B3B]/10 to-transparent blur-xl"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-20 -left-16 h-56 w-56 rounded-full bg-radial from-[#9E6B3B]/25 to-transparent blur-xl"
              aria-hidden="true"
            />

            {/* Header de la Wallet Card */}
            <div className="relative flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-medium tracking-[0.22em] text-[#E3B8A8] uppercase">
                  Tarjeta de Fidelidad
                </p>
                <h2 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-wide text-[#F6F0E6]">
                  {config.spaName}
                </h2>
              </div>

              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#E3B8A8]/30 bg-[#9E6B3B]/25 text-[#E3B8A8] shrink-0">
                <Heart className="h-5 w-5 fill-[#E3B8A8]/80" aria-hidden="true" />
              </div>
            </div>

            {/* Datos principales en el frente: Nombre y Cédula */}
            <div className="relative my-auto py-4">
              <p className="text-xs font-medium text-[#E5D7C5]/75">Titular</p>
              <p className="mt-1 font-display text-3xl sm:text-4xl font-semibold leading-tight text-[#F6F0E6] break-words">
                {client.nombre}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-[#E5D7C5]">
                <div>
                  <span className="block text-[11px] text-[#E5D7C5]/65">Cédula</span>
                  <span className="font-semibold tracking-wide tabular-nums text-[#F6F0E6]">
                    {client.cedula}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#E5D7C5]/65">Cumpleaños</span>
                  <span className="font-medium text-[#F6F0E6]">{client.fechaNacimientoLabel}</span>
                </div>
              </div>
            </div>

            {/* Pie del frente */}
            <div className="relative flex items-center justify-between gap-3 border-t border-[#F6F0E6]/15 pt-4 text-xs text-[#E5D7C5]">
              <div className="flex items-center gap-2 tabular-nums">
                <span>
                  <strong className="font-semibold text-[#E3B8A8]">{client.corazones}/5</strong> corazones
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="font-semibold text-[#F6F0E6]">{client.tarjetasCompletadas}</strong>{' '}
                  {client.tarjetasCompletadas === 1 ? 'tarjeta completada' : 'tarjetas completadas'}
                </span>
              </div>

              <span className="inline-flex items-center gap-1.5 font-medium text-[#E3B8A8] whitespace-nowrap shrink-0">
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Girar</span>
              </span>
            </div>
          </div>

          {/* REVERSO DE LA TARJETA (5 Corazones, Progreso y Código QR) */}
          <div
            className="card-backface-hidden card-rotate-y-180 absolute inset-0 flex flex-col justify-between overflow-hidden rounded-3xl border border-[#9E6B3B]/45 bg-gradient-to-br from-[#F6F0E6] via-[#F3EAE0] to-[#E5D7C5] p-5 sm:p-6 text-[#5D3A1A] shadow-[0_20px_45px_-18px_rgba(93,58,26,0.3)]"
          >
            {/* Encabezado del reverso */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold tracking-[0.18em] text-[#9E6B3B] uppercase">
                  {config.spaName}
                </p>
                <p className="font-display text-xl font-semibold text-[#5D3A1A]">
                  Tus 5 Corazones
                </p>
              </div>
              <span className="text-sm font-semibold tabular-nums text-[#5D3A1A]">
                {client.corazones} / 5
              </span>
            </div>

            {/* Pista de 5 corazones con animación */}
            <div className="my-2 flex items-center justify-between gap-2 sm:gap-3 py-1">
              {[1, 2, 3, 4, 5].map((slot) => {
                const filled = slot <= client.corazones;
                return (
                  <motion.div
                    key={slot}
                    initial={false}
                    animate={{
                      scale: filled ? [1, 1.16, 1] : 1,
                    }}
                    transition={{ duration: 0.4, ease: 'easeOut' }}
                    className={`flex h-12 w-12 sm:h-14 sm:w-14 flex-1 items-center justify-center rounded-2xl border transition-colors ${
                      filled
                        ? 'border-[#9E6B3B]/60 bg-gradient-to-br from-[#E3B8A8] to-[#E3B8A8]/70 shadow-sm'
                        : 'border-dashed border-[#9E6B3B]/35 bg-[#F6F0E6]/70'
                    }`}
                    aria-label={`Espacio ${slot}: ${filled ? 'completado' : 'pendiente'}`}
                  >
                    <Heart
                      className={`h-6 w-6 sm:h-7 sm:w-7 transition-all ${
                        filled
                          ? 'fill-[#9E6B3B] text-[#5D3A1A] drop-shadow-xs'
                          : 'text-[#9E6B3B]/35'
                      }`}
                      aria-hidden="true"
                    />
                  </motion.div>
                );
              })}
            </div>

            {/* Mensaje motivador y premio */}
            <div className="rounded-2xl border border-[#9E6B3B]/20 bg-[#F6F0E6]/80 px-3.5 py-2.5 text-xs leading-snug text-[#1E1E1E]">
              <p className="font-semibold text-[#5D3A1A] flex items-center gap-1.5">
                {client.corazones === 5 ? (
                  <Sparkles className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0" aria-hidden="true" />
                ) : (
                  <Gift className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0" aria-hidden="true" />
                )}
                <span>{getMotivationalMessage(client.corazones)}</span>
              </p>
              <p className="mt-1 text-[11px] text-[#5D3A1A]/80 line-clamp-2">
                Premio 5 corazones: {config.reward5Hearts}
              </p>
            </div>

            {/* Código QR personal + Botón volver */}
            <div className="mt-2 flex items-center justify-between gap-4 border-t border-[#5D3A1A]/15 pt-3">
              <div className="flex items-center gap-3">
                <div className="h-[74px] w-[74px] rounded-xl border border-[#9E6B3B]/30 bg-[#F6F0E6] p-1 shadow-xs shrink-0 flex items-center justify-center">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`Código QR personal de ${client.nombre}`}
                      className="h-full w-full rounded-lg object-contain"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="text-[10px] text-[#5D3A1A]/60">QR</span>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[#5D3A1A]">Tu código QR único</p>
                  <p className="text-[11px] text-[#5D3A1A]/75 tabular-nums">{client.id}</p>
                  <p className="mt-0.5 text-[10px] text-[#9E6B3B]">Muéstralo en recepción</p>
                </div>
              </div>

              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5D3A1A] whitespace-nowrap shrink-0">
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Frente</span>
              </span>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
