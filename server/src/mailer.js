import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');
const dataDir = path.resolve(serverRoot, 'data');
const outboxLogPath = path.join(dataDir, 'email_outbox.log');

function loadEnvFile() {
  const envPath = path.join(serverRoot, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // ignore malformed .env
  }
}

loadEnvFile();

export const DEFAULT_SENDER_EMAIL = 'info@agenxu.com';

function createTransport() {
  const host = process.env.SMTP_HOST?.trim();
  const user = (process.env.SMTP_USER || DEFAULT_SENDER_EMAIL).trim();
  const pass = process.env.SMTP_PASS?.trim();
  if (!host || !pass) return null;

  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass }
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatPaymentLabel(booking) {
  if (booking.payment_method === 'transfer') {
    return booking.payment_status === 'paid'
      ? 'Transferencia bancaria (Aprobada)'
      : 'Transferencia bancaria (Comprobante en revisión)';
  }
  return booking.payment_status === 'paid'
    ? `Pago online aprobado${booking.payment_reference ? ` (${booking.payment_reference})` : ''}`
    : 'Pago online pendiente';
}

export async function sendBookingConfirmationEmail(booking, space, settings = {}, kind = 'created') {
  const paymentCfg = settings.paymentSettings || {};
  const brand = settings.brand || {};
  const senderEmail = (process.env.SMTP_FROM || paymentCfg.senderEmail || DEFAULT_SENDER_EMAIL).trim();
  const senderName = (paymentCfg.senderName || brand.name || 'Espacio Coworking').trim();
  const adminRecipients = String(paymentCfg.adminNotificationEmail || '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
  const currency = brand.currencySymbol || '$';

  const spaceName = space?.name || 'Espacio Coworking';
  const dateRange =
    booking.end_date && booking.end_date !== booking.booking_date
      ? `${booking.booking_date} al ${booking.end_date}`
      : booking.booking_date;
  const timeRange = `${booking.start_time} a ${booking.end_time}`;
  const paymentLabel = formatPaymentLabel(booking);

  const subject =
    kind === 'payment_approved'
      ? `Pago aprobado — Reserva ${booking.reference_code} (${spaceName})`
      : `Confirmación de reserva ${booking.reference_code} — ${spaceName}`;

  const headline =
    kind === 'payment_approved'
      ? 'Tu pago por transferencia fue aprobado'
      : booking.payment_status === 'paid'
      ? 'Tu reserva está confirmada y pagada'
      : 'Recibimos tu reserva y comprobante';

  const text = [
    `${headline}`,
    '',
    `Hola ${booking.customer_name},`,
    `Registramos tu reserva con código ${booking.reference_code}.`,
    '',
    `Espacio: ${spaceName} (Unidad #${String(booking.unit_number || 1).padStart(2, '0')})`,
    `Fecha: ${dateRange}`,
    `Horario: ${timeRange}`,
    `Total: ${currency}${booking.total_price}`,
    `Pago: ${paymentLabel}`,
    '',
    `Ante cualquier consulta respondé a ${senderEmail}.`,
    `${senderName}`
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #1c1917; background: #faf8f5; border: 1px solid #e7e2da; padding: 24px;">
      <p style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #78716c; margin: 0 0 8px;">${escapeHtml(senderName)}</p>
      <h2 style="margin: 0 0 12px; font-weight: 500; font-size: 22px;">${escapeHtml(headline)}</h2>
      <p style="margin: 0 0 18px; color: #57534e;">Hola <strong>${escapeHtml(booking.customer_name)}</strong>, estos son los datos de tu reserva:</p>
      <table style="width: 100%; border-collapse: collapse; background: #ffffff; border: 1px solid #e7e2da; margin-bottom: 18px;">
        <tr><td style="padding: 10px 14px; border-bottom: 1px solid #f0ece6; color: #78716c;">Código</td><td style="padding: 10px 14px; border-bottom: 1px solid #f0ece6; font-family: monospace; font-weight: 600;">${escapeHtml(booking.reference_code)}</td></tr>
        <tr><td style="padding: 10px 14px; border-bottom: 1px solid #f0ece6; color: #78716c;">Espacio</td><td style="padding: 10px 14px; border-bottom: 1px solid #f0ece6;">${escapeHtml(spaceName)} (#${String(booking.unit_number || 1).padStart(2, '0')})</td></tr>
        <tr><td style="padding: 10px 14px; border-bottom: 1px solid #f0ece6; color: #78716c;">Fecha</td><td style="padding: 10px 14px; border-bottom: 1px solid #f0ece6;">${escapeHtml(dateRange)}</td></tr>
        <tr><td style="padding: 10px 14px; border-bottom: 1px solid #f0ece6; color: #78716c;">Horario</td><td style="padding: 10px 14px; border-bottom: 1px solid #f0ece6;">${escapeHtml(timeRange)}</td></tr>
        <tr><td style="padding: 10px 14px; border-bottom: 1px solid #f0ece6; color: #78716c;">Pago</td><td style="padding: 10px 14px; border-bottom: 1px solid #f0ece6;">${escapeHtml(paymentLabel)}</td></tr>
        <tr><td style="padding: 10px 14px; color: #78716c;">Total</td><td style="padding: 10px 14px; font-weight: 600;">${escapeHtml(currency)}${escapeHtml(booking.total_price)}</td></tr>
      </table>
      <p style="font-size: 13px; color: #78716c; margin: 0;">Enviado desde ${escapeHtml(senderEmail)}.</p>
    </div>
  `;

  const transport = createTransport();
  if (!transport) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const entry = JSON.stringify({
        timestamp: new Date().toISOString(),
        status: 'logged_no_smtp',
        from: `${senderName} <${senderEmail}>`,
        to: booking.customer_email,
        subject,
        reference_code: booking.reference_code
      });
      fs.appendFileSync(outboxLogPath, `${entry}\n`, 'utf8');
    } catch {
      // ignore log error
    }
    return {
      sent: false,
      status: 'logged',
      from: senderEmail,
      to: booking.customer_email,
      message: `Confirmación preparada desde ${senderEmail} (requiere credenciales SMTP en server/.env para entrega externa).`
    };
  }

  try {
    const info = await transport.sendMail({
      from: `"${senderName}" <${senderEmail}>`,
      to: booking.customer_email,
      replyTo: senderEmail,
      subject,
      text,
      html
    });

    // Correo aparte para el administrador (si tiene correo configurado)
    let adminNotified = false;
    if (kind === 'created' && adminRecipients.length > 0) {
      const adminSubject = `Nueva reserva ${booking.reference_code} — ${spaceName} (${booking.customer_name})`;
      const adminText = [
        `Nueva reserva registrada (${booking.reference_code})`,
        '',
        `Cliente: ${booking.customer_name}`,
        `Email cliente: ${booking.customer_email}`,
        booking.customer_phone ? `Teléfono: ${booking.customer_phone}` : null,
        booking.company_name ? `Empresa: ${booking.company_name}` : null,
        `Espacio: ${spaceName} (Unidad #${String(booking.unit_number || 1).padStart(2, '0')})`,
        `Fecha: ${dateRange}`,
        `Horario: ${timeRange}`,
        `Personas: ${booking.guests || 1}`,
        `Total: ${currency}${booking.total_price}`,
        `Pago: ${paymentLabel}`,
        booking.payment_receipt_url ? `Comprobante adjunto: ${booking.payment_receipt_url}` : null,
        booking.notes ? `Notas del cliente: ${booking.notes}` : null
      ]
        .filter(Boolean)
        .join('\n');

      const adminHtml = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 580px; margin: 0 auto; color: #1c1917; background: #faf8f5; border: 1px solid #e7e2da; padding: 24px;">
          <p style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #b45309; margin: 0 0 8px;">Notificación de nueva reserva · ${escapeHtml(senderName)}</p>
          <h2 style="margin: 0 0 14px; font-weight: 500; font-size: 21px;">Nueva reserva ${escapeHtml(booking.reference_code)}</h2>
          <table style="width: 100%; border-collapse: collapse; background: #ffffff; border: 1px solid #e7e2da; margin-bottom: 16px;">
            <tr><td style="padding: 9px 14px; border-bottom: 1px solid #f0ece6; color: #78716c;">Cliente</td><td style="padding: 9px 14px; border-bottom: 1px solid #f0ece6;"><strong>${escapeHtml(booking.customer_name)}</strong> (${escapeHtml(booking.customer_email)})</td></tr>
            ${booking.customer_phone ? `<tr><td style="padding: 9px 14px; border-bottom: 1px solid #f0ece6; color: #78716c;">Teléfono</td><td style="padding: 9px 14px; border-bottom: 1px solid #f0ece6;">${escapeHtml(booking.customer_phone)}</td></tr>` : ''}
            ${booking.company_name ? `<tr><td style="padding: 9px 14px; border-bottom: 1px solid #f0ece6; color: #78716c;">Empresa</td><td style="padding: 9px 14px; border-bottom: 1px solid #f0ece6;">${escapeHtml(booking.company_name)}</td></tr>` : ''}
            <tr><td style="padding: 9px 14px; border-bottom: 1px solid #f0ece6; color: #78716c;">Espacio</td><td style="padding: 9px 14px; border-bottom: 1px solid #f0ece6;">${escapeHtml(spaceName)} (#${String(booking.unit_number || 1).padStart(2, '0')})</td></tr>
            <tr><td style="padding: 9px 14px; border-bottom: 1px solid #f0ece6; color: #78716c;">Fecha y horario</td><td style="padding: 9px 14px; border-bottom: 1px solid #f0ece6;">${escapeHtml(dateRange)} · ${escapeHtml(timeRange)}</td></tr>
            <tr><td style="padding: 9px 14px; border-bottom: 1px solid #f0ece6; color: #78716c;">Pago</td><td style="padding: 9px 14px; border-bottom: 1px solid #f0ece6;">${escapeHtml(paymentLabel)}</td></tr>
            <tr><td style="padding: 9px 14px; color: #78716c;">Total</td><td style="padding: 9px 14px; font-weight: 600;">${escapeHtml(currency)}${escapeHtml(booking.total_price)}</td></tr>
          </table>
          ${booking.notes ? `<p style="font-size: 13px; color: #44403c; margin: 0 0 12px;"><strong>Notas:</strong> ${escapeHtml(booking.notes)}</p>` : ''}
          <p style="font-size: 12px; color: #78716c; margin: 0;">Podés responder directamente a este correo para escribirle al cliente (${escapeHtml(booking.customer_email)}).</p>
        </div>
      `;

      try {
        await transport.sendMail({
          from: `"${senderName}" <${senderEmail}>`,
          to: adminRecipients.join(', '),
          replyTo: booking.customer_email,
          subject: adminSubject,
          text: adminText,
          html: adminHtml
        });
        adminNotified = true;
      } catch (adminErr) {
        console.error('[mailer] Error enviando notificación al admin:', adminErr.message);
      }
    }

    return {
      sent: true,
      status: 'sent',
      from: senderEmail,
      to: booking.customer_email,
      adminNotified,
      adminRecipients,
      messageId: info.messageId,
      message: `Confirmación enviada desde ${senderEmail} a ${booking.customer_email}.`
    };
  } catch (err) {
    console.error('[mailer] Error enviando confirmación:', err.message);
    return {
      sent: false,
      status: 'failed',
      from: senderEmail,
      to: booking.customer_email,
      error: err.message,
      message: `No se pudo enviar el correo desde ${senderEmail}: ${err.message}`
    };
  }
}

export async function sendTestNotificationEmail(targetEmail, settings = {}) {
  const paymentCfg = settings.paymentSettings || {};
  const brand = settings.brand || {};
  const senderEmail = (process.env.SMTP_FROM || paymentCfg.senderEmail || DEFAULT_SENDER_EMAIL).trim();
  const senderName = (paymentCfg.senderName || brand.name || 'Espacio Coworking').trim();
  const recipients = String(targetEmail || paymentCfg.adminNotificationEmail || '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);

  if (recipients.length === 0) {
    throw new Error('Ingresá al menos un correo de destino para recibir las reservas.');
  }

  const transport = createTransport();
  if (!transport) {
    throw new Error('SMTP no configurado en server/.env.');
  }

  const info = await transport.sendMail({
    from: `"${senderName}" <${senderEmail}>`,
    to: recipients.join(', '),
    replyTo: senderEmail,
    subject: `Prueba de notificaciones de reservas — ${senderName}`,
    text: `Este es un correo de prueba de ${senderName}. A partir de ahora recibirás aquí una copia detallada de cada reserva realizada, aparte de la confirmación que recibe el cliente.`,
    html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; padding: 20px; background: #faf8f5; border: 1px solid #e7e2da; color: #1c1917;">
      <p style="font-size: 12px; text-transform: uppercase; color: #78716c; margin: 0 0 8px;">${escapeHtml(senderName)}</p>
      <h2 style="margin: 0 0 10px; font-weight: 500;">Notificaciones de reservas activas</h2>
      <p style="margin: 0; color: #57534e;">Este correo confirma que las nuevas reservas llegarán correctamente a <strong>${escapeHtml(recipients.join(', '))}</strong> (aparte del correo que se envía al cliente).</p>
    </div>`
  });

  return { sent: true, from: senderEmail, to: recipients.join(', '), messageId: info.messageId };
}
