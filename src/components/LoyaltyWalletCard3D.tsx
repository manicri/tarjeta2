import { Award, Crown, Gift, Heart, Lock, LockOpen, RotateCw, Star } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';
import type { ClientCardData, SpaConfigPublic } from '../types';
import { formatCustomMessage, formatMemberNumber, getLoyaltyTier } from '../utils/loyalty';

interface LoyaltyWalletCard3DProps {
  client: ClientCardData;
  config: SpaConfigPublic;
}

function getMotivationalMessage(hearts: number): string {
  if (hearts <= 1) {
    return '¡Corazón #1 de regalo! Completa 9 visitas para abrir el candado #10.';
  }
  if (hearts < 9) {
    const visitsDone = Math.max(0, hearts - 1);
    const visitsLeft = 9 - visitsDone;
    return `Llevas ${visitsDone}/9 visitas · Faltan ${visitsLeft} para abrir el #10.`;
  }
  if (hearts === 9) {
    return '¡En tu 9na visita desbloqueas el candado #10 y tu premio!';
  }
  return '¡Candado #10 desbloqueado! Muestra tu QR para reclamar.';
}

export const TierBadge: React.FC<{
  hearts: number;
  compact?: boolean;
}> = ({ hearts, compact = false }) => {
  const tier = getLoyaltyTier(hearts);
  const sizeClass = compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[10px]';

  if (tier.isVip) {
    return (
      <span
        className={`badge-gold-sheen inline-flex items-center gap-1 rounded-lg font-bold tracking-wider text-[#F6F0E6] uppercase shadow-xs shrink-0 ${sizeClass}`}
      >
        <Crown className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{tier.label}</span>
      </span>
    );
  }

  if (tier.isGold) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-lg border border-[#9E6B3B]/55 bg-gradient-to-r from-[#DFB772] via-[#F2D399] to-[#CFA052] font-bold tracking-wider text-[#3A220A] uppercase shadow-xs shrink-0 ${sizeClass}`}
      >
        <Award className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{tier.label}</span>
      </span>
    );
  }

  if (tier.isClassic) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-lg border border-[#9E6B3B]/45 bg-[#5D3A1A] font-bold tracking-wider text-[#F6F0E6] uppercase shadow-xs shrink-0 ${sizeClass}`}
      >
        <Star className="h-3 w-3 fill-[#E3B8A8] text-[#E3B8A8] shrink-0" aria-hidden="true" />
        <span>{tier.label}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg border border-[#9E6B3B]/30 bg-[#F6F0E6]/80 font-semibold tracking-wide text-[#9E6B3B] whitespace-nowrap shrink-0 ${sizeClass}`}
    >
      <span>{tier.label}</span>
    </span>
  );
};

export const LoyaltyWalletCard3D: React.FC<LoyaltyWalletCard3DProps> = ({ client, config }) => {
  const [isFlipped, setIsFlipped] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const shouldReduceMotion = useReducedMotion();

  const tier = getLoyaltyTier(client.corazones);
  const memberCode = formatMemberNumber(client.memberNumber);
  const rewardUnlocked = client.corazones >= 10;
  const visitsDone = Math.max(0, client.corazones - 1);

  const cardSurfaceClass = tier.isVip
    ? 'border-[#9E6B3B] bg-gradient-to-br from-[#FBF4E4] via-[#EFE0C2] to-[#DEC295]'
    : tier.isGold
      ? 'border-[#B6843E]/85 bg-gradient-to-br from-[#FAF2E3] via-[#F0E3CA] to-[#E5CFA9]'
      : 'border-[#9E6B3B]/70 bg-gradient-to-br from-[#F6F0E6] via-[#EFE5D6] to-[#E5D7C5]';

  useEffect(() => {
    let active = true;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const payload = origin ? `${origin}/?qr=${encodeURIComponent(client.id)}` : `MAROBEL:${client.id}`;
    QRCode.toDataURL(payload, {
      width: 320,
      margin: 1,
      color: {
        dark: '#3D240E',
        light: '#FFFFFF',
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
          className="card-preserve-3d relative w-full h-[304px] sm:h-[328px]"
          whileTap={shouldReduceMotion ? undefined : { scale: 0.985 }}
          animate={{ rotateY: isFlipped ? 180 : 0 }}
          transition={
            shouldReduceMotion
              ? { duration: 0.15 }
              : { type: 'spring', stiffness: 260, damping: 26, mass: 0.75 }
          }
        >
          {/* FRENTE DE LA TARJETA: DISEÑO CREMA/ARENA ORIGINAL CON LOGO ADAPTADO EN ESPRESSO */}
          <div
            className={`card-backface-hidden card-face-front absolute inset-0 flex flex-col justify-between overflow-hidden rounded-3xl border p-4 sm:p-5 text-[#5D3A1A] shadow-[0_20px_42px_-18px_rgba(93,58,26,0.28)] ${cardSurfaceClass}`}
          >
            {/* Línea interior dorada de acabado boutique */}
            <div
              className="pointer-events-none absolute inset-2 rounded-[20px] border border-[#9E6B3B]/20"
              aria-hidden="true"
            />

            {/* Encabezado: SOCIA N.º + Nivel de Tarjeta */}
            <div className="relative flex items-center justify-between gap-2.5">
              <p className="text-[10px] font-semibold tracking-[0.16em] text-[#9E6B3B] uppercase tabular-nums">
                {memberCode}
              </p>

              <TierBadge hearts={client.corazones} />
            </div>

            {/* Logo adaptado en color espresso (#5D3A1A) con acabado suavemente desvanecido en el frente */}
            <div className="relative flex h-[84px] sm:h-[96px] w-full items-center justify-center my-0.5">
              <img
                src="/logo-card-espresso.png"
                alt={config.spaName}
                className="h-full max-w-full object-contain opacity-75 mix-blend-multiply pointer-events-none select-none [mask-image:linear-gradient(to_bottom,rgba(0,0,0,0.95)_30%,rgba(0,0,0,0.58)_100%)] [-webkit-mask-image:linear-gradient(to_bottom,rgba(0,0,0,0.95)_30%,rgba(0,0,0,0.58)_100%)]"
              />
            </div>

            {/* Datos de la clienta + barra de progreso */}
            <div className="relative space-y-1.5">
              <div>
                <p className="font-display text-[23px] sm:text-[27px] font-semibold leading-tight text-[#5D3A1A] truncate">
                  {client.nombre}
                </p>

                <div className="mt-0.5 flex items-center gap-2 text-xs text-[#5D3A1A]/80 truncate">
                  <span className="tabular-nums">
                    C.C. <strong className="font-semibold text-[#5D3A1A]">{client.cedula}</strong>
                  </span>
                  <span aria-hidden="true" className="text-[#9E6B3B]">·</span>
                  <span className="truncate">{client.fechaNacimientoLabel}</span>
                </div>
              </div>

              <div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#5D3A1A]/12">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#E3B8A8] via-[#9E6B3B] to-[#5D3A1A] transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(10, client.corazones * 10))}%` }}
                  />
                </div>
                <p className="mt-1 text-[10px] font-medium text-[#5D3A1A]/75 tabular-nums truncate">
                  {tier.nextTierLabel
                    ? `Faltan ${tier.heartsToNextTier} ${tier.heartsToNextTier === 1 ? 'corazón' : 'corazones'} para ${tier.nextTierLabel}`
                    : rewardUnlocked
                      ? '¡Candado #10 abierto! Premio listo'
                      : `${visitsDone}/9 visitas · Candado #10 en tu 9na visita`}
                </p>
              </div>
            </div>

            {/* Pie: Progreso / Premio desbloqueado + Girar */}
            <div className="relative flex items-center justify-between gap-2 border-t border-[#9E6B3B]/20 pt-2 text-[11px] sm:text-xs">
              {rewardUnlocked ? (
                <motion.span
                  animate={shouldReduceMotion ? undefined : { scale: [1, 1.03, 1] }}
                  transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                  className="badge-gold-sheen inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#F6F0E6] uppercase shadow-xs truncate"
                >
                  <Gift className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Premio Desbloqueado</span>
                </motion.span>
              ) : (
                <div className="flex items-center gap-2 tabular-nums text-[#5D3A1A]/85 truncate">
                  <span>
                    <strong className="font-semibold text-[#9E6B3B]">{client.corazones}/10</strong> corazones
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

          {/* REVERSO DE LA TARJETA (DISEÑO CREMA ORIGINAL + CANDADO SOLO + QR GRANDE, SIN LOGO) */}
          <div
            className={`card-backface-hidden card-face-back absolute inset-0 flex flex-col justify-between overflow-hidden rounded-3xl border p-3.5 sm:p-4.5 text-[#5D3A1A] shadow-[0_20px_42px_-18px_rgba(93,58,26,0.28)] ${cardSurfaceClass}`}
          >
            <div
              className="pointer-events-none absolute inset-2 rounded-[20px] border border-[#9E6B3B]/20"
              aria-hidden="true"
            />

            {/* Encabezado reverso */}
            <div className="relative flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <p className="font-display text-base sm:text-lg font-semibold text-[#5D3A1A] truncate">
                  Tus 10 Corazones
                </p>
                <span className="text-[11px] font-semibold tabular-nums text-[#9E6B3B] shrink-0">
                  {client.corazones}/10
                </span>
              </div>

              <TierBadge hearts={client.corazones} compact />
            </div>

            {/* Pista de 10 corazones en 2 filas de 5 */}
            <div className="relative grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((slot) => {
                const filled = slot <= client.corazones;
                const isGiftSlot = slot === 1;
                const isVaultSlot = slot === 10;
                const isNextVaultUnlock = isVaultSlot && client.corazones === 9;

                return (
                  <motion.div
                    key={slot}
                    initial={false}
                    animate={
                      shouldReduceMotion
                        ? undefined
                        : isNextVaultUnlock
                          ? { scale: [1, 1.06, 1] }
                          : { scale: filled ? [1, 1.12, 1] : 1 }
                    }
                    transition={
                      isNextVaultUnlock
                        ? { duration: 1.6, repeat: Infinity, ease: 'easeInOut' }
                        : { duration: 0.35, ease: [0.16, 1, 0.3, 1] }
                    }
                    className={`relative flex h-8 sm:h-9 items-center justify-center rounded-xl border transition-all duration-300 ${
                      isVaultSlot
                        ? filled
                          ? 'badge-gold-sheen border-[#9E6B3B] text-[#F6F0E6] shadow-xs'
                          : isNextVaultUnlock
                            ? 'border-[#9E6B3B] bg-gradient-to-br from-[#F3D8B4] to-[#E5C28E] ring-2 ring-[#9E6B3B]/35 shadow-xs'
                            : 'border-[#9E6B3B]/55 bg-gradient-to-br from-[#EFE1CA] to-[#E5D7C5]'
                        : isGiftSlot && filled
                          ? 'border-[#9E6B3B] bg-gradient-to-br from-[#E3B8A8] via-[#EED0BA] to-[#E5C28E]/80 shadow-xs'
                          : filled
                            ? 'border-[#9E6B3B]/75 bg-gradient-to-br from-[#E3B8A8] to-[#E3B8A8]/70 shadow-xs'
                            : 'border-dashed border-[#9E6B3B]/35 bg-[#F6F0E6]/75'
                    }`}
                    aria-label={
                      isGiftSlot
                        ? 'Espacio 1: Corazón de regalo'
                        : isVaultSlot
                          ? filled
                            ? 'Espacio 10: Candado desbloqueado y premio listo'
                            : 'Espacio 10: Candado, se desbloquea en la 9na visita'
                          : `Espacio ${slot}: ${filled ? 'completado' : 'pendiente'}`
                    }
                  >
                    {isGiftSlot ? (
                      <>
                        <Heart
                          className={`h-4 w-4 transition-all ${
                            filled ? 'fill-[#9E6B3B] text-[#5D3A1A]' : 'text-[#9E6B3B]/35'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="absolute -top-1.5 right-0.5 rounded bg-[#5D3A1A] px-1 py-[1px] text-[7px] font-bold uppercase tracking-wider text-[#F6F0E6] leading-none shadow-2xs">
                          Regalo
                        </span>
                      </>
                    ) : isVaultSlot ? (
                      filled ? (
                        <div className="flex items-center gap-0.5">
                          <LockOpen className="h-3.5 w-3.5 text-[#F6F0E6]" aria-hidden="true" />
                          <Heart className="h-3.5 w-3.5 fill-[#F6F0E6] text-[#F6F0E6]" aria-hidden="true" />
                        </div>
                      ) : (
                        <Lock className="h-4 w-4 text-[#5D3A1A]" aria-hidden="true" />
                      )
                    ) : (
                      <>
                        <Heart
                          className={`h-3.5 w-3.5 sm:h-4 sm:w-4 transition-all duration-300 ${
                            filled
                              ? 'fill-[#9E6B3B] text-[#5D3A1A] scale-105'
                              : 'text-[#9E6B3B]/30 scale-95'
                          }`}
                          aria-hidden="true"
                        />
                        {!filled && (
                          <span className="absolute bottom-0.5 right-1 text-[8px] font-semibold text-[#9E6B3B]/55 tabular-nums leading-none">
                            {slot}
                          </span>
                        )}
                      </>
                    )}
                  </motion.div>
                );
              })}
            </div>

            {/* Mensaje motivador */}
            <p className="relative text-[10.5px] sm:text-[11px] font-semibold text-[#5D3A1A] flex items-center gap-1.5 truncate">
              {rewardUnlocked ? (
                <Gift className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5 text-[#9E6B3B] shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{getMotivationalMessage(client.corazones)}</span>
            </p>

            {/* QR grande sobre blanco + Datos + Botón frente */}
            <div className="relative flex items-center justify-between gap-3 border-t border-[#9E6B3B]/20 pt-2">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="h-24 w-24 sm:h-28 sm:w-28 rounded-2xl border-2 border-[#9E6B3B]/55 bg-white p-1.5 shadow-sm shrink-0 flex items-center justify-center">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`Código QR personal de ${client.nombre}`}
                      className="h-full w-full rounded-lg object-contain"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="text-xs font-semibold text-[#5D3A1A]/60">QR</span>
                  )}
                </div>

                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-bold text-[#5D3A1A] tabular-nums truncate">
                    {client.id}
                  </p>
                  <p className="text-[10px] font-semibold text-[#9E6B3B] tabular-nums truncate">
                    {memberCode}
                  </p>
                  {config.reward5Hearts.trim() && (
                    <p className="text-[10.5px] leading-snug text-[#5D3A1A]/85 line-clamp-2">
                      {formatCustomMessage(config.reward5Hearts, client, config)}
                    </p>
                  )}
                  <span className="inline-flex items-center gap-1 pt-0.5 text-[11px] font-semibold text-[#9E6B3B] whitespace-nowrap">
                    <RotateCw className="h-3 w-3" aria-hidden="true" />
                    <span>Toca para ver frente</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
