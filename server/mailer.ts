import nodemailer from 'nodemailer';
import { isValidEmail } from './shared.ts';

function getSmtpConfig() {
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const portRaw = Number((process.env.SMTP_PORT || '465').trim());
  const port = Number.isInteger(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 465;
  const secureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv ? secureEnv === 'true' || secureEnv === '1' : port === 465;
  const from = (process.env.SMTP_FROM || user || 'Marobel Beauty Studio <no-reply@marobel.studio>').trim();

  return { host, port, secure, user, pass, from };
}

export function isSmtpConfigured(): boolean {
  const cfg = getSmtpConfig();
  return Boolean(cfg.host && cfg.user && cfg.pass);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateEs(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-CO', {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone: 'America/Bogota',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

async function sendMail(to: string, subject: string, html: string, text: string): Promise<void> {
  const cfg = getSmtpConfig();
  if (!cfg.host || !cfg.user || !cfg.pass) {
    throw new Error('SMTP no está configurado en las variables de entorno.');
  }
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });

  await transporter.sendMail({
    from: cfg.from,
    to,
    subject,
    text,
    html,
  });
}

export async function sendFailedAttemptAlerts(params: {
  recipients: string[];
  spaName: string;
  ipAddress: string;
  deviceSummary: string;
  userAgent: string;
  attemptCount: number;
  locked: boolean;
  timestampIso: string;
}): Promise<{ sentTo: string[]; failedTo: string[]; errorMessage?: string }> {
  const validRecipients = Array.from(
    new Set(params.recipients.map((e) => e.trim().toLowerCase()).filter(isValidEmail))
  );
  if (validRecipients.length === 0 || !isSmtpConfigured()) {
    return { sentTo: [], failedTo: validRecipients };
  }

  const when = formatDateEs(params.timestampIso);
  const subject = params.locked
    ? `[ALERTA] Acceso bloqueado en ${params.spaName} (${params.attemptCount} intentos fallidos)`
    : `[Aviso de Seguridad] ${params.attemptCount} intentos fallidos de PIN en ${params.spaName}`;

  const text = [
    `Alerta de seguridad en ${params.spaName}`,
    '',
    `Alguien intentó ingresar al panel de administradora con un PIN incorrecto.`,
    `Intentos fallidos recientes: ${params.attemptCount}`,
    params.locked ? 'Estado: IP bloqueada temporalmente por seguridad.' : 'Estado: Intento rechazado.',
    `Dirección IP: ${params.ipAddress}`,
    `Dispositivo: ${params.deviceSummary}`,
    `Navegador: ${params.userAgent || 'No especificado'}`,
    `Fecha y hora: ${when}`,
  ].join('\n');

  const html = `
  <div style="font-family:Arial,sans-serif;background:#F6F0E6;padding:24px;color:#1E1E1E;">
    <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #9E6B3B;border-radius:16px;padding:24px;">
      <p style="margin:0 0 8px;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#9E6B3B;">
        ${escapeHtml(params.spaName)} · Seguridad
      </p>
      <h2 style="margin:0 0 12px;font-size:20px;color:#5D3A1A;">
        ${params.locked ? 'Intentos reiterados bloqueados' : 'Alerta de intentos fallidos de PIN'}
      </h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#333;">
        Detectamos varios intentos fallidos para ingresar al panel de administradora.
      </p>
      <table style="width:100%;border-collapse:collapse;background:#F6F0E6;border-radius:12px;font-size:13px;">
        <tr><td style="padding:8px 12px;font-weight:bold;color:#5D3A1A;">Intentos fallidos</td><td style="padding:8px 12px;">${params.attemptCount}</td></tr>
        <tr><td style="padding:8px 12px;font-weight:bold;color:#5D3A1A;">Dirección IP</td><td style="padding:8px 12px;">${escapeHtml(params.ipAddress)}</td></tr>
        <tr><td style="padding:8px 12px;font-weight:bold;color:#5D3A1A;">Dispositivo</td><td style="padding:8px 12px;">${escapeHtml(params.deviceSummary)}</td></tr>
        <tr><td style="padding:8px 12px;font-weight:bold;color:#5D3A1A;">Fecha y hora</td><td style="padding:8px 12px;">${escapeHtml(when)}</td></tr>
        <tr><td style="padding:8px 12px;font-weight:bold;color:#5D3A1A;">Navegador</td><td style="padding:8px 12px;word-break:break-word;">${escapeHtml(params.userAgent || 'No especificado')}</td></tr>
      </table>
    </div>
  </div>`;

  const sentTo: string[] = [];
  const failedTo: string[] = [];
  let lastError: string | undefined;

  for (const email of validRecipients) {
    try {
      await sendMail(email, subject, html, text);
      sentTo.push(email);
    } catch (err) {
      failedTo.push(email);
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return { sentTo, failedTo, errorMessage: lastError };
}

export async function sendLoginApprovalEmails(params: {
  recipientActions: Array<{
    email: string;
    approveUrl: string;
    rejectUrl: string;
  }>;
  spaName: string;
  requestId: string;
  ipAddress: string;
  deviceSummary: string;
  userAgent: string;
  timestampIso: string;
}): Promise<{ sentTo: string[]; failedTo: string[]; errorMessage?: string }> {
  const validActions = params.recipientActions.filter((item) => isValidEmail(item.email));
  if (validActions.length === 0 || !isSmtpConfigured()) {
    return { sentTo: [], failedTo: validActions.map((a) => a.email) };
  }

  const when = formatDateEs(params.timestampIso);
  const subject = `[Permiso requerido] Nuevo acceso al panel de ${params.spaName}`;

  const sentTo: string[] = [];
  const failedTo: string[] = [];
  let lastError: string | undefined;

  for (const target of validActions) {
    const text = [
      `Solicitud de ingreso al panel de ${params.spaName}`,
      '',
      'Alguien ingresó el PIN correcto y necesita que tú o tu socia/tía aprueben el acceso.',
      `Código de solicitud: ${params.requestId}`,
      `Dirección IP: ${params.ipAddress}`,
      `Dispositivo: ${params.deviceSummary}`,
      `Fecha y hora: ${when}`,
      '',
      `Permitir acceso: ${target.approveUrl}`,
      `Rechazar intento: ${target.rejectUrl}`,
      '',
      'Si no reconoces este dispositivo, rechaza el acceso de inmediato y cambia tu PIN.',
    ].join('\n');

    const html = `
    <div style="font-family:Arial,sans-serif;background:#F6F0E6;padding:24px;color:#1E1E1E;">
      <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #9E6B3B;border-radius:16px;padding:24px;">
        <p style="margin:0 0 8px;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#9E6B3B;">
          ${escapeHtml(params.spaName)} · Verificación de Acceso
        </p>
        <h2 style="margin:0 0 12px;font-size:20px;color:#5D3A1A;">
          ¿Permitir ingreso al panel de administradora?
        </h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#333;">
          Se ingresó el PIN correcto. Por seguridad, el panel permanecerá bloqueado hasta que uno de los dos correos autorizados apruebe el acceso.
        </p>
        <table style="width:100%;border-collapse:collapse;background:#F6F0E6;border-radius:12px;font-size:13px;margin-bottom:20px;">
          <tr><td style="padding:8px 12px;font-weight:bold;color:#5D3A1A;">Solicitud</td><td style="padding:8px 12px;">${escapeHtml(params.requestId)}</td></tr>
          <tr><td style="padding:8px 12px;font-weight:bold;color:#5D3A1A;">Dirección IP</td><td style="padding:8px 12px;">${escapeHtml(params.ipAddress)}</td></tr>
          <tr><td style="padding:8px 12px;font-weight:bold;color:#5D3A1A;">Dispositivo</td><td style="padding:8px 12px;">${escapeHtml(params.deviceSummary)}</td></tr>
          <tr><td style="padding:8px 12px;font-weight:bold;color:#5D3A1A;">Fecha y hora</td><td style="padding:8px 12px;">${escapeHtml(when)}</td></tr>
          <tr><td style="padding:8px 12px;font-weight:bold;color:#5D3A1A;">Navegador</td><td style="padding:8px 12px;word-break:break-word;">${escapeHtml(params.userAgent || 'No especificado')}</td></tr>
        </table>
        <div style="text-align:center;">
          <a href="${escapeHtml(target.approveUrl)}" style="display:inline-block;background:#5D3A1A;color:#F6F0E6;text-decoration:none;font-weight:bold;font-size:14px;padding:12px 22px;border-radius:10px;margin:4px 6px;">
            Permitir acceso
          </a>
          <a href="${escapeHtml(target.rejectUrl)}" style="display:inline-block;background:#FCECEC;color:#8A1C1C;border:1px solid #E5B4B4;text-decoration:none;font-weight:bold;font-size:14px;padding:12px 22px;border-radius:10px;margin:4px 6px;">
            Rechazar
          </a>
        </div>
        <p style="margin:18px 0 0;font-size:12px;color:#666;line-height:1.4;">
          Este enlace vence en 10 minutos y solo funciona una vez. Si no fuiste tú o tu tía, presiona Rechazar.
        </p>
      </div>
    </div>`;

    try {
      await sendMail(target.email.trim(), subject, html, text);
      sentTo.push(target.email.trim());
    } catch (err) {
      failedTo.push(target.email.trim());
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return { sentTo, failedTo, errorMessage: lastError };
}

export async function sendTestSecurityEmail(params: {
  recipients: string[];
  spaName: string;
}): Promise<{ sentTo: string[]; failedTo: string[]; errorMessage?: string }> {
  const validRecipients = Array.from(
    new Set(params.recipients.map((e) => e.trim().toLowerCase()).filter(isValidEmail))
  );
  if (validRecipients.length === 0 || !isSmtpConfigured()) {
    return { sentTo: [], failedTo: validRecipients };
  }

  const subject = `[Prueba] Alertas y aprobaciones activas en ${params.spaName}`;
  const text = `Este es un correo de prueba de seguridad de ${params.spaName}. Las notificaciones por intentos fallidos y las aprobaciones de ingreso están funcionando correctamente.`;
  const html = `
  <div style="font-family:Arial,sans-serif;background:#F6F0E6;padding:24px;color:#1E1E1E;">
    <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #9E6B3B;border-radius:16px;padding:24px;">
      <p style="margin:0 0 8px;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#9E6B3B;">
        ${escapeHtml(params.spaName)} · Prueba de Seguridad
      </p>
      <h2 style="margin:0 0 10px;font-size:18px;color:#5D3A1A;">Correos de alerta configurados correctamente</h2>
      <p style="margin:0;font-size:14px;line-height:1.5;color:#333;">
        A partir de ahora recibirás aquí las solicitudes de permiso para ingresar al panel y los avisos de intentos fallidos con su dirección IP.
      </p>
    </div>
  </div>`;

  const sentTo: string[] = [];
  const failedTo: string[] = [];
  let lastError: string | undefined;

  for (const email of validRecipients) {
    try {
      await sendMail(email, subject, html, text);
      sentTo.push(email);
    } catch (err) {
      failedTo.push(email);
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return { sentTo, failedTo, errorMessage: lastError };
}
