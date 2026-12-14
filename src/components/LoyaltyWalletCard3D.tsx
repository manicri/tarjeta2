import { Award, Crown, Gift, Heart, Lock, LockOpen, RotateCw, Star } from 'lucide-react';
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
  surface?: 'light' | 'dark';
}> = ({ hearts, compact = false, surface = 'light' }) => {
  const tier = getLoyaltyTier(hearts);
  const sizeClass = compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[10px]';

  if (tier.isVip) {
    return (
      <span
        className={`badge-gold-sheen inline-flex items-center gap-1 rounded-lg border border-[#F3D892]/50 font-bold tracking-wider text-[#FBF6EA] uppercase shadow-xs shrink-0 ${sizeClass}`}
      >
        <Crown className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{tier.label}</span>
      </span>
    );
  }

  if (tier.isGold) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-lg border border-[#F3D892]/70 bg-gradient-to-r from-[#DFB772] via-[#F2D399] to-[#CFA052] font-bold tracking-wider text-[#2D2118] uppercase shadow-xs shrink-0 ${sizeClass}`}
      >
        <Award className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{tier.label}</span>
      </span>
    );
  }

  if (tier.isClassic) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-lg border font-bold tracking-wider uppercase shadow-xs shrink-0 ${sizeClass} ${
          surface === 'dark'
            ? 'border-[#D9CAA3]/65 bg-[#463325] text-[#FBF6EA]'
            : 'border-[#9E6B3B]/45 bg-[#5D3A1A] text-[#F6F0E6]'
        }`}
      >
        <Star className="h-3 w-3 fill-[#E3B8A8] text-[#E3B8A8] shrink-0" aria-hidden="true" />
        <span>{tier.label}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg border font-semibold tracking-wide whitespace-nowrap shrink-0 ${sizeClass} ${
        surface === 'dark'
          ? 'border-[#D9CAA3]/45 bg-[#3A2B20] text-[#EDE2C5]'
          : 'border-[#9E6B3B]/30 bg-[#F6F0E6]/80 text-[#9E6B3B]'
      }`}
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

  const cardBorderClass = tier.isVip
    ? 'border-[#F3D892]/85 shadow-[0_22px_48px_-16px_rgba(45,33,24,0.62)]'
    : tier.isGold
      ? 'border-[#E6C27A]/80 shadow-[0_22px_46px_-18px_rgba(45,33,24,0.58)]'
      : tier.isClassic
        ? 'border-[#D9CAA3]/70 shadow-[0_20px_44px_-18px_rgba(45,33,24,0.55)]'
        : 'border-[#D9CAA3]/55 shadow-[0_20px_42px_-18px_rgba(45,33,24,0.52)]';

  useEffect(() => {
    let active = true;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const payload = origin ? `${origin}/?qr=${encodeURIComponent(client.id)}` : `MAROBEL:${client.id}`;
    QRCode.toDataURL(payload, {
      width: 320,
      margin: 1,
      color: {
        dark: '#2D2118',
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
          className="card-preserve-3d relative w-full h-[306px] sm:h-[330px]"
          whileTap={shouldReduceMotion ? undefined : { scale: 0.985 }}
          animate={{ rotateY: isFlipped ? 180 : 0 }}
          transition={
            shouldReduceMotion
              ? { duration: 0.15 }
              : { type: 'spring', stiffness: 260, damping: 26, mass: 0.75 }
          }
        >
          {/* FRENTE DE LA TARJETA: FONDO EXACTO #2D2118 CON IMAGEN MAROBEL BEAUTY STUDIO + CONTRASTE CHAMPAGNE */}
          <div
            className={`card-backface-hidden card-face-front absolute inset-0 flex flex-col justify-between overflow-hidden rounded-3xl border bg-[#2D2118] p-4 sm:p-5 text-[#FBF6EA] ${cardBorderClass}`}
          >
            {/* Resplandor sutil dorado en contraste */}
            <div
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_bottom_right,rgba(217,202,163,0.14),transparent_62%)]"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute inset-2 rounded-[20px] border border-[#D9CAA3]/20"
              aria-hidden="true"
            />

            {/* Encabezado: SOCIA N.º + Nivel de Tarjeta */}
            <div className="relative flex items-center justify-between gap-2.5">
              <p className="text-[10px] font-semibold tracking-[0.18em] text-[#D9CAA3] uppercase tabular-nums">
                {memberCode}
              </p>

              <TierBadge hearts={client.corazones} surface="dark" />
            </div>

            {/* Imagen de fondo/identidad proporcionada por el usuario */}
            <div className="relative flex h-[92px] sm:h-[104px] w-full items-center justify-center my-1">
              <img
                src="/assets/aistudio/image_8e80d291.png"
                alt={config.spaName}
                className="h-full max-w-full object-contain pointer-events-none select-none"
              />
            </div>

            {/* Datos de la clienta en alto contraste sobre #2D2118 */}
            <div className="relative space-y-1.5">
              <div>
                <p className="font-display text-[23px] sm:text-[27px] font-semibold leading-tight text-[#FBF6EA] truncate">
                  {client.nombre}
                </p>

                <div className="mt-0.5 flex items-center gap-2 text-xs text-[#D9CAA3]/90 truncate">
                  <span className="tabular-nums">
                    C.C. <strong className="font-semibold text-[#FBF6EA]">{client.cedula}</strong>
                  </span>
                  <span aria-hidden="true" className="text-[#E6D09E]">·</span>
                  <span className="truncate">{client.fechaNacimientoLabel}</span>
                </div>
              </div>

              {/* Barra de progreso en oro champagne */}
              <div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#D9CAA3]/18">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#E3B8A8] via-[#E6D09E] to-[#F5E4B7] transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(10, client.corazones * 10))}%` }}
                  />
                </div>
                <p className="mt-1 text-[10px] font-medium text-[#D9CAA3]/85 tabular-nums truncate">
                  {tier.nextTierLabel
                    ? `Faltan ${tier.heartsToNextTier} ${tier.heartsToNextTier === 1 ? 'corazón' : 'corazones'} para ${tier.nextTierLabel}`
                    : rewardUnlocked
                      ? '¡Candado #10 abierto! Premio listo'
                      : `${visitsDone}/9 visitas · Candado #10 en tu 9na visita`}
                </p>
              </div>
            </div>

            {/* Pie: Progreso / Premio desbloqueado + Girar */}
            <div className="relative flex items-center justify-between gap-2 border-t border-[#D9CAA3]/20 pt-2 text-[11px] sm:text-xs">
              {rewardUnlocked ? (
                <motion.span
                  animate={shouldReduceMotion ? undefined : { scale: [1, 1.03, 1] }}
                  transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                  className="badge-gold-sheen inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#FBF6EA] uppercase shadow-xs truncate"
                >
                  <Gift className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Premio Desbloqueado</span>
                </motion.span>
              ) : (
                <div className="flex items-center gap-2 tabular-nums text-[#EDE2C5] truncate">
                  <span>
                    <strong className="font-semibold text-[#F3D892]">{client.corazones}/10</strong> corazones
                  </span>
                  <span aria-hidden="true" className="text-[#D9CAA3]/60">·</span>
                  <span>
                    <strong className="font-semibold text-[#FBF6EA]">{client.tarjetasCompletadas}</strong> compl.
                  </span>
                </div>
              )}

              <span className="inline-flex items-center gap-1 font-semibold text-[#E6D09E] whitespace-nowrap shrink-0">
                <RotateCw className="h-3 w-3" aria-hidden="true" />
                <span>Ver QR</span>
              </span>
            </div>
          </div>

          {/* REVERSO DE LA TARJETA (MISMO FONDO #2D2118 EN CONTRASTE CHAMPAGNE + QR BLANCO) */}
          <div
            className={`card-backface-hidden card-face-back absolute inset-0 flex flex-col justify-between overflow-hidden rounded-3xl border bg-gradient-to-br from-[#2D2118] via-[#261B13] to-[#1E150E] p-3.5 sm:p-4.5 text-[#FBF6EA] ${cardBorderClass}`}
          >
            {/* Marca de agua sutil del emblema */}
            <img
              src="/assets/aistudio/image_8e80d291.png"
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute right-2 top-1/2 w-56 -translate-y-1/2 object-contain opacity-[0.06] select-none"
            />
            <div
              className="pointer-events-none absolute inset-2 rounded-[20px] border border-[#D9CAA3]/20"
              aria-hidden="true"
            />

            {/* Encabezado reverso */}
            <div className="relative flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <p className="font-display text-base sm:text-lg font-semibold text-[#FBF6EA] truncate">
                  Tus 10 Corazones
                </p>
                <span className="text-[11px] font-semibold tabular-nums text-[#E6D09E] shrink-0">
                  {client.corazones}/10
                </span>
              </div>

              <TierBadge hearts={client.corazones} compact surface="dark" />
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
                          ? 'badge-gold-sheen border-[#F3D892] text-[#FBF6EA] shadow-xs'
                          : isNextVaultUnlock
                            ? 'border-[#F3D892] bg-[#463322] ring-2 ring-[#E6D09E]/40 shadow-xs'
                            : 'border-[#D9CAA3]/65 bg-[#38291D]'
                        : isGiftSlot && filled
                          ? 'border-[#E6D09E] bg-gradient-to-br from-[#D9CAA3]/35 to-[#9E6B3B]/45 shadow-xs'
                          : filled
                            ? 'border-[#D9CAA3]/80 bg-gradient-to-br from-[#E3B8A8]/30 to-[#D9CAA3]/25 shadow-xs'
                            : 'border-dashed border-[#D9CAA3]/30 bg-[#221811]/70'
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
                            filled ? 'fill-[#F3D892] text-[#FBF6EA]' : 'text-[#D9CAA3]/30'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="absolute -top-1.5 right-0.5 rounded bg-[#E6D09E] px-1 py-[1px] text-[7px] font-bold uppercase tracking-wider text-[#2D2118] leading-none shadow-2xs">
                          Regalo
                        </span>
                      </>
                    ) : isVaultSlot ? (
                      filled ? (
                        <div className="flex items-center gap-0.5">
                          <LockOpen className="h-3.5 w-3.5 text-[#FBF6EA]" aria-hidden="true" />
                          <Heart className="h-3.5 w-3.5 fill-[#FBF6EA] text-[#FBF6EA]" aria-hidden="true" />
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center leading-none">
                          <Lock className="h-3.5 w-3.5 text-[#F3D892]" aria-hidden="true" />
                          <span className="mt-0.5 text-[7px] font-bold uppercase tracking-wider text-[#E6D09E]">
                            9na
                          </span>
                        </div>
                      )
                    ) : (
                      <>
                        <Heart
                          className={`h-3.5 w-3.5 sm:h-4 sm:w-4 transition-all duration-300 ${
                            filled
                              ? 'fill-[#E8C5B5] text-[#FBF6EA] scale-105'
                              : 'text-[#D9CAA3]/30 scale-95'
                          }`}
                          aria-hidden="true"
                        />
                        {!filled && (
                          <span className="absolute bottom-0.5 right-1 text-[8px] font-semibold text-[#D9CAA3]/55 tabular-nums leading-none">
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
            <p className="relative text-[10.5px] sm:text-[11px] font-semibold text-[#EDE2C5] flex items-center gap-1.5 truncate">
              {rewardUnlocked ? (
                <Gift className="h-3.5 w-3.5 text-[#F3D892] shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5 text-[#F3D892] shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{getMotivationalMessage(client.corazones)}</span>
            </p>

            {/* QR grande sobre blanco + Datos en champagne contraste */}
            <div className="relative flex items-center justify-between gap-3 border-t border-[#D9CAA3]/20 pt-2">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="h-24 w-24 sm:h-28 sm:w-28 rounded-2xl border-2 border-[#E6D09E]/85 bg-white p-1.5 shadow-md shrink-0 flex items-center justify-center">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`Código QR personal de ${client.nombre}`}
                      className="h-full w-full rounded-lg object-contain"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="text-xs font-semibold text-[#2D2118]/60">QR</span>
                  )}
                </div>

                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-bold text-[#FBF6EA] tabular-nums truncate">
                    {client.id}
                  </p>
                  <p className="text-[10px] font-semibold text-[#E6D09E] tabular-nums truncate">
                    {memberCode}
                  </p>
                  <p className="text-[10.5px] leading-snug text-[#D9CAA3]/90 line-clamp-2">
                    Premio: {config.reward5Hearts}
                  </p>
                  <span className="inline-flex items-center gap-1 pt-0.5 text-[11px] font-semibold text-[#F3D892] whitespace-nowrap">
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
