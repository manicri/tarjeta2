import { Crown, Gift, Heart, RotateCw, Sparkles } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';
import type { ClientCardData, SpaConfigPublic } from '../types';
import { formatMemberNumber, getLoyaltyTier } from '../utils/loyalty';

interface LoyaltyWalletCard3DProps {
  client: ClientCardData;
  config: SpaConfigPublic;
}

function getMotivationalMessage(hearts: number): string {
  if (hearts <= 0) {
    return 'Suma tu primer corazón en tu próxima visita.';
  }
  if (hearts < 4) {
    const remaining = 5 - hearts;
    return `¡Te faltan ${remaining} corazones para tu premio!`;
  }
  if (hearts === 4) {
    return '¡Solo te falta 1 corazón para tu premio!';
  }
  return '¡Tarjeta completa! Muestra tu QR para reclamar.';
}

const BoutiqueMonogramCrest: React.FC = () => (
  <svg
    viewBox="0 0 120 120"
    className="pointer-events-none absolute -right-4 top-1/2 h-40 w-40 -translate-y-1/2 text-[#9E6B3B] opacity-[0.09]"
    fill="none"
    aria-hidden="true"
  >
    <circle cx="60" cy="60" r="52" stroke="currentColor" strokeWidth="1.2" />
    <circle cx="60" cy="60" r="44" stroke="currentColor" strokeWidth="0.7" strokeDasharray="2 3" />
    <path
      d="M34 78V42L60 66L86 42V78"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M60 22C63 29 67 33 74 35C67 37 63 41 60 48C57 41 53 37 46 35C53 33 57 29 60 22Z"
      fill="currentColor"
    />
  </svg>
);

export const LoyaltyWalletCard3D: React.FC<LoyaltyWalletCard3DProps> = ({ client, config }) => {
  const [isFlipped, setIsFlipped] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const shouldReduceMotion = useReducedMotion();

  const tier = getLoyaltyTier(client.tarjetasCompletadas);
  const memberCode = formatMemberNumber(client.memberNumber);
  const rewardUnlocked = client.corazones >= 5;

  useEffect(() => {
    let active = true;
    const payload = `MAROBEL:${client.id}`;
    QRCode.toDataURL(payload, {
      width: 220,
      margin: 1,
      color: {
        dark: '#5D3A1A',
        light: '#00000000',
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
        className="card-perspective w-full cursor-pointer select-none rounded-3xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9E6B3B]"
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
          className="card-preserve-3d relative w-full h-[228px] sm:h-[252px]"
          whileTap={shouldReduceMotion ? undefined : { scale: 0.985 }}
          animate={{ rotateY: isFlipped ? 180 : 0 }}
          transition={
            shouldReduceMotion
              ? { duration: 0.15 }
              : { type: 'spring', stiffness: 260, damping: 26, mass: 0.75 }
          }
        >
          {/* FRENTE DE LA TARJETA VIP ESTILO MEMBRESÍA */}
          <div className="card-backface-hidden card-face-front absolute inset-0 flex flex-col justify-between overflow-hidden rounded-3xl border border-[#9E6B3B]/70 bg-gradient-to-br from-[#F6F0E6] via-[#EFE5D6] to-[#E5D7C5] p-4 sm:p-5 text-[#5D3A1A] shadow-[0_20px_42px_-18px_rgba(93,58,26,0.28)]">
            {/* Línea interior dorada de acabado boutique */}
            <div
              className="pointer-events-none absolute inset-2 rounded-[20px] border border-[#9E6B3B]/20"
              aria-hidden="true"
            />
            <BoutiqueMonogramCrest />

            {/* Encabezado: Marca + SOCIA N.º 0001 */}
            <div className="relative flex items-start justify-between gap-2.5">
              <div className="min-w-0">
                <p className="font-display text-lg sm:text-xl font-semibold tracking-wide text-[#5D3A1A] truncate leading-none">
                  {config.spaName}
                </p>
                <p className="mt-1 text-[10px] font-semibold tracking-[0.16em] text-[#9E6B3B] uppercase tabular-nums">
                  {memberCode}
                </p>
              </div>

              {tier.isVip ? (
                <span className="badge-gold-sheen inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold tracking-wider text-[#F6F0E6] uppercase shadow-xs shrink-0">
                  <Crown className="h-3 w-3" aria-hidden="true" />
                  <span>Clienta VIP</span>
                </span>
              ) : (
                <span className="text-[11px] font-semibold text-[#9E6B3B] whitespace-nowrap shrink-0">
                  {tier.label}
                </span>
              )}
            </div>

            {/* Centro: Nombre de la clienta + Cédula + Cumpleaños */}
            <div className="relative my-auto py-1">
              <p className="font-display text-2xl sm:text-[29px] font-semibold leading-tight text-[#5D3A1A] truncate">
                {client.nombre}
              </p>

              <div className="mt-1 flex items-center gap-2 text-xs text-[#5D3A1A]/80 truncate">
                <span className="tabular-nums">
                  C.C. <strong className="font-semibold text-[#5D3A1A]">{client.cedula}</strong>
                </span>
                <span aria-hidden="true" className="text-[#9E6B3B]">·</span>
                <span className="truncate">{client.fechaNacimientoLabel}</span>
              </div>
            </div>

            {/* Pie: Progreso / Premio desbloqueado + Girar */}
            <div className="relative flex items-center justify-between gap-2 border-t border-[#9E6B3B]/20 pt-2.5 text-[11px] sm:text-xs">
              {rewardUnlocked ? (
                <motion.span
                  animate={shouldReduceMotion ? undefined : { scale: [1, 1.03, 1] }}
                  transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                  className="badge-gold-sheen inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#F6F0E6] uppercase shadow-xs truncate"
                >
                  <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Premio Desbloqueado</span>
                </motion.span>
              ) : (
                <div className="flex items-center gap-2 tabular-nums text-[#5D3A1A]/85 truncate">
                  <span>
                    <strong className="font-semibold text-[#9E6B3B]">{client.corazones}/5</strong> corazones
                  </span>
                  <span aria-hidden="true" className="text-[#9E6B3B]">·</span>
                  <span>
                    <strong className="font-semibold text-[#5D3A1A]">{client.tarjetasCompletadas}</strong> compl.
                  </span>
                </div>
              )}

              <span className="inline-flex items-center gap-1 font-semibold text-[#9E6B3B] whitespace-nowrap shrink-0">
                <RotateCw className="h-3 w-3" aria-hidden="true" />
                <span>Ver QR</span>
              </span>
            </div>
          </div>

          {/* REVERSO DE LA TARJETA (5 Corazones, Premio Desbloqueado y QR Espresso) */}
          <div className="card-backface-hidden card-face-back absolute inset-0 flex flex-col justify-between overflow-hidden rounded-3xl border border-[#9E6B3B]/70 bg-gradient-to-br from-[#F6F0E6] via-[#EFE5D6] to-[#E5D7C5] p-3.5 sm:p-5 text-[#5D3A1A] shadow-[0_20px_42px_-18px_rgba(93,58,26,0.28)]">
            <div
              className="pointer-events-none absolute inset-2 rounded-[20px] border border-[#9E6B3B]/20"
              aria-hidden="true"
            />

            {/* Encabezado reverso */}
            <div className="relative flex items-center justify-between gap-2">
              <p className="font-display text-base sm:text-lg font-semibold text-[#5D3A1A]">
                Tus 5 Corazones
              </p>

              {rewardUnlocked ? (
                <motion.span
                  animate={shouldReduceMotion ? undefined : { scale: [1, 1.04, 1] }}
                  transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                  className="badge-gold-sheen inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-bold tracking-wider text-[#F6F0E6] uppercase shadow-xs shrink-0"
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>Premio Desbloqueado</span>
                </motion.span>
              ) : (
                <span className="text-xs font-semibold tabular-nums text-[#9E6B3B]">
                  {client.corazones} / 5
                </span>
              )}
            </div>

            {/* Pista de 5 corazones con transición suave */}
            <div className="relative grid grid-cols-5 gap-1.5 sm:gap-2">
              {[1, 2, 3, 4, 5].map((slot) => {
                const filled = slot <= client.corazones;
                return (
                  <motion.div
                    key={slot}
                    initial={false}
                    animate={
                      shouldReduceMotion
                        ? undefined
                        : {
                            scale: filled ? [1, 1.15, 1] : 1,
                          }
                    }
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                    className={`flex h-10 sm:h-11 items-center justify-center rounded-xl border transition-all duration-300 ${
                      filled
                        ? 'border-[#9E6B3B]/75 bg-gradient-to-br from-[#E3B8A8] to-[#E3B8A8]/70 shadow-xs'
                        : 'border-dashed border-[#9E6B3B]/35 bg-[#F6F0E6]/70'
                    }`}
                    aria-label={`Espacio ${slot}: ${filled ? 'completado' : 'pendiente'}`}
                  >
                    <Heart
                      className={`h-4 w-4 sm:h-5 sm:w-5 transition-all duration-300 ${
                        filled
                          ? 'fill-[#9E6B3B] text-[#5D3A1A] scale-105'
                          : 'text-[#9E6B3B]/35 scale-95'
                      }`}
                      aria-hidden="true"
                    />
                  </motion.div>
                );
              })}
            </div>

            {/* Mensaje motivador */}
            <p className="relative text-[11px] font-semibold text-[#5D3A1A] flex items-center gap-1.5 truncate">
              {rewardUnlocked ? (
                <Sparkles className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0" aria-hidden="true" />
              ) : (
                <Gift className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{getMotivationalMessage(client.corazones)}</span>
            </p>

            {/* QR estilizado en espresso (#5D3A1A) sobre crema + Datos + Botón frente */}
            <div className="relative flex items-center justify-between gap-2.5 border-t border-[#9E6B3B]/20 pt-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-14 w-14 rounded-xl border border-[#9E6B3B]/55 bg-[#F6F0E6] p-1 shadow-xs shrink-0 flex items-center justify-center">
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
                  <p className="text-[11px] font-semibold text-[#5D3A1A] tabular-nums truncate">
                    {memberCode} · {client.id}
                  </p>
                  <p className="text-[10px] text-[#5D3A1A]/80 truncate">
                    Premio: {config.reward5Hearts}
                  </p>
                </div>
              </div>

              <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-[#9E6B3B] whitespace-nowrap shrink-0">
                <RotateCw className="h-3 w-3" aria-hidden="true" />
                <span>Frente</span>
              </span>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
