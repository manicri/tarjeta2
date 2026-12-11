import type { ClientCardData, SpaConfigPublic } from '../types';

export interface LoyaltyTierInfo {
  label: 'Clienta Esencia' | 'Clienta Consentida' | 'Clienta VIP';
  isVip: boolean;
  isConsentida: boolean;
}

export function getLoyaltyTier(tarjetasCompletadas: number): LoyaltyTierInfo {
  if (tarjetasCompletadas >= 5) {
    return { label: 'Clienta VIP', isVip: true, isConsentida: false };
  }
  if (tarjetasCompletadas >= 2) {
    return { label: 'Clienta Consentida', isVip: false, isConsentida: true };
  }
  return { label: 'Clienta Esencia', isVip: false, isConsentida: false };
}

export function formatMemberNumber(memberNumber: number): string {
  const safeNum = Math.max(1, Math.floor(memberNumber || 1));
  return `SOCIA N.º ${String(safeNum).padStart(4, '0')}`;
}

export function daysSinceDate(isoDate: string): number {
  const ts = new Date(isoDate).getTime();
  if (!Number.isFinite(ts)) return 0;
  const diffMs = Date.now() - ts;
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

export function normalizeWhatsAppDigits(rawPhone: string): string {
  const digits = rawPhone.replace(/[^0-9]/g, '');
  if (!digits) return '';
  // If 10-digit mobile without country code (e.g. 3001234567), prepend Colombia 57
  if (digits.length === 10 && digits.startsWith('3')) {
    return `57${digits}`;
  }
  return digits;
}

export function buildWhatsAppLink(rawPhone: string, message: string): string {
  const phone = normalizeWhatsAppDigits(rawPhone);
  const encoded = encodeURIComponent(message);
  return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildClientClaimWhatsAppUrl(
  client: ClientCardData,
  config: SpaConfigPublic
): string {
  const firstName = client.nombre.trim().split(/\s+/)[0] || client.nombre;
  const memberCode = formatMemberNumber(client.memberNumber);
  const has5Hearts = client.corazones >= 5;
  const hasBirthday = client.birthdayGiftAvailable;

  let benefitText = '';
  if (has5Hearts && hasBirthday) {
    benefitText = `tengo disponibles mi premio de 5 corazones (${config.reward5Hearts}) y mi regalo de cumpleaños (${config.rewardBirthday})`;
  } else if (has5Hearts) {
    benefitText = `completé mis 5 corazones y quiero reclamar mi premio: ${config.reward5Hearts}`;
  } else {
    benefitText = `estoy en mi mes de cumpleaños y quiero reclamar mi regalo especial: ${config.rewardBirthday}`;
  }

  const message = `Hola ${config.spaName}, soy ${firstName} (${memberCode}). ¡Qué alegría! Ya ${benefitText}. Me gustaría agendar mi cita.`;
  return buildWhatsAppLink(config.whatsappNumber, message);
}

export type AdminWhatsAppTemplate = 'bienvenida' | 'cumpleanos' | 'recordatorio';

export function buildAdminClientWhatsAppUrl(
  celular: string,
  nombre: string,
  config: SpaConfigPublic,
  template: AdminWhatsAppTemplate
): string {
  const firstName = nombre.trim().split(/\s+/)[0] || nombre;
  let message = '';

  if (template === 'cumpleanos') {
    message = `¡Feliz cumpleaños, ${firstName}! En ${config.spaName} queremos celebrar contigo tu mes especial. Tienes disponible tu regalo de cumpleaños: ${config.rewardBirthday}. Escríbenos para agendar tu cita y consentirte.`;
  } else if (template === 'recordatorio') {
    message = `Hola ${firstName}, ¡te extrañamos en ${config.spaName}! Han pasado varios días desde tu última visita y queremos invitarte a consentirte de nuevo para seguir sumando corazones en tu tarjeta de fidelidad. ¿Te agendamos una cita esta semana?`;
  } else {
    message = `¡Bienvenida a ${config.spaName}, ${firstName}! Ya está activa tu tarjeta digital de fidelidad. Con cada visita sumas un corazón y al completar 5 recibes: ${config.reward5Hearts}. ¡Te esperamos pronto!`;
  }

  return buildWhatsAppLink(celular, message);
}
