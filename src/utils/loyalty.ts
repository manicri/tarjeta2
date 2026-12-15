import type { ClientCardData, SpaConfigPublic } from '../types';

export type LoyaltyTierId = 'inicial' | 'classic' | 'gold' | 'vip';

export interface LoyaltyTierInfo {
  id: LoyaltyTierId;
  label: 'Socia Inicial' | 'Marobel Classic' | 'Marobel Gold' | 'Marobel VIP';
  shortLabel: string;
  isClassic: boolean;
  isGold: boolean;
  isVip: boolean;
  minHearts: number;
  nextTierLabel: string | null;
  heartsToNextTier: number;
}

export function getLoyaltyTier(corazones: number): LoyaltyTierInfo {
  const h = Math.max(0, Math.min(10, Math.floor(corazones || 0)));
  if (h >= 7) {
    return {
      id: 'vip',
      label: 'Marobel VIP',
      shortLabel: 'VIP',
      isClassic: false,
      isGold: false,
      isVip: true,
      minHearts: 7,
      nextTierLabel: null,
      heartsToNextTier: 0,
    };
  }
  if (h >= 6) {
    return {
      id: 'gold',
      label: 'Marobel Gold',
      shortLabel: 'Gold',
      isClassic: false,
      isGold: true,
      isVip: false,
      minHearts: 6,
      nextTierLabel: 'Marobel VIP',
      heartsToNextTier: 1,
    };
  }
  if (h >= 3) {
    return {
      id: 'classic',
      label: 'Marobel Classic',
      shortLabel: 'Classic',
      isClassic: true,
      isGold: false,
      isVip: false,
      minHearts: 3,
      nextTierLabel: 'Marobel Gold',
      heartsToNextTier: 6 - h,
    };
  }
  return {
    id: 'inicial',
    label: 'Socia Inicial',
    shortLabel: 'Inicial',
    isClassic: false,
    isGold: false,
    isVip: false,
    minHearts: 0,
    nextTierLabel: 'Marobel Classic',
    heartsToNextTier: 3 - h,
  };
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
  // If already starts with 593 and has correct length
  if (digits.startsWith('593') && digits.length >= 11) {
    return digits;
  }
  // Ecuador mobile 10 digits starting with 09 (e.g. 0991234567) -> 593991234567
  if (digits.length === 10 && digits.startsWith('09')) {
    return `593${digits.slice(1)}`;
  }
  // Ecuador mobile 9 digits starting with 9 (e.g. 991234567) -> 593991234567
  if (digits.length === 9 && digits.startsWith('9')) {
    return `593${digits}`;
  }
  // Generic 10 digits without country code starting with 3 (Colombia) or other
  if (digits.length === 10 && digits.startsWith('3')) {
    return `57${digits}`;
  }
  return digits;
}

export function formatNombreYPrimerApellido(nombreCompleto: string): string {
  const parts = nombreCompleto.trim().replace(/\s+/g, ' ').split(' ');
  if (parts.length <= 1) return parts[0] || '';
  if (parts.length === 2) return `${parts[0]} ${parts[1]}`;
  // For 3+ parts (e.g. Ana Maria Perez Gomez), return first name and first last name (parts[0] + parts[2] or parts[1])
  // Let's take parts[0] and parts[1] (or parts[2] if parts[1] is a middle name like Maria).
  // A clean approach for LatAm: if parts length >= 3, parts[0] + ' ' + parts[parts.length - 2] (penultimate is often father's last name) or parts[1].
  // Let's use: parts[0] and parts[parts.length === 3 ? 2 : 1] or simply parts[0] + ' ' + parts[1]. Let's do parts[0] + ' ' + (parts.length >= 3 ? parts[2] : parts[1]).
  return `${parts[0]} ${parts.length >= 3 ? parts[2] : parts[1]}`;
}

export function buildWhatsAppLink(rawPhone: string, message: string): string {
  const phone = normalizeWhatsAppDigits(rawPhone);
  const encoded = encodeURIComponent(message);
  return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function formatCustomMessage(
  template: string,
  client: Pick<ClientCardData, 'nombre' | 'corazones'>,
  config: Pick<SpaConfigPublic, 'spaName'>
): string {
  const fullName = client.nombre.trim().replace(/\s+/g, ' ');
  const firstName = fullName.split(/\s+/)[0] || fullName;
  return template
    .replace(/\{spaName\}/g, config.spaName)
    .replace(/\{nombreCompleto\}/g, fullName)
    .replace(/\{nombre\}/g, firstName)
    .replace(/\{corazones\}/g, String(client.corazones));
}

export function buildClientClaimWhatsAppUrl(
  client: ClientCardData,
  config: SpaConfigPublic
): string {
  const firstName = client.nombre.trim().split(/\s+/)[0] || client.nombre;
  const memberCode = formatMemberNumber(client.memberNumber);
  const has10Hearts = client.corazones >= 10;
  const hasBirthday = client.birthdayGiftAvailable;
  const reward10Text = config.reward5Hearts.trim()
    ? formatCustomMessage(config.reward5Hearts.trim(), client, config)
    : '';
  const rewardBdayText = config.rewardBirthday.trim()
    ? formatCustomMessage(config.rewardBirthday.trim(), client, config)
    : '';

  let benefitText = '';
  if (has10Hearts && hasBirthday) {
    const r10 = reward10Text ? ` (${reward10Text})` : '';
    const rBday = rewardBdayText ? ` (${rewardBdayText})` : '';
    benefitText = `tengo disponibles mi premio de 10 corazones${r10} y mi regalo de cumpleaños${rBday}`;
  } else if (has10Hearts) {
    benefitText = reward10Text
      ? `completé mis 10 corazones y quiero reclamar mi premio: ${reward10Text}`
      : 'completé mis 10 corazones y quiero reclamar mi premio';
  } else {
    benefitText = rewardBdayText
      ? `estoy en mi mes de cumpleaños y quiero reclamar mi regalo: ${rewardBdayText}`
      : 'estoy en mi mes de cumpleaños y quiero reclamar mi regalo';
  }

  const message = `Hola ${config.spaName}, soy ${firstName} (${memberCode}). Ya ${benefitText}. Me gustaría agendar mi cita.`;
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
  let rawTemplate = '';

  if (template === 'cumpleanos') {
    rawTemplate =
      config.whatsappTemplateBirthday.trim() ||
      config.rewardBirthday.trim() ||
      '¡Feliz cumpleaños, {nombre}! Te esperamos en {spaName}.';
  } else if (template === 'recordatorio') {
    rawTemplate =
      config.whatsappTemplateReminder.trim() ||
      'Hola {nombre}, te esperamos pronto en {spaName}.';
  } else {
    rawTemplate =
      config.whatsappTemplateWelcome.trim() ||
      config.welcomeMessage.trim() ||
      '¡Hola {nombre}, bienvenida a {spaName}!';
  }

  const message = rawTemplate
    .replace(/\{spaName\}/g, config.spaName)
    .replace(/\{nombreCompleto\}/g, nombre.trim())
    .replace(/\{nombre\}/g, firstName)
    .replace(/\{reward\}/g, template === 'cumpleanos' ? config.rewardBirthday : config.reward5Hearts);

  return buildWhatsAppLink(celular, message);
}
