import nodemailer from 'nodemailer';
import { config } from './config.js';

const TYPE_LABELS = {
  low_stock: 'Low Stock Alert',
  predicted_shortage: 'ML Predicted Shortage',
  expiring_soon: 'Upcoming Expiry Warning',
};

function sanitizeHeader(str) {
  return String(str ?? '').replace(/[\r\n]+/g, ' ').trim();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function sendAlertEmail(notification, recipientOverride, customSubject, customMessage) {
  const toEmail = sanitizeHeader(recipientOverride || config.brevoAlertRecipient || '');
  if (!config.brevoApiKey || !toEmail) {
    return {
      sent: false,
      status: 'skipped',
      providerId: null,
      reason: !config.brevoApiKey
        ? 'BREVO_API_KEY not configured on server'
        : 'No recipient email provided',
    };
  }
  if (!EMAIL_RE.test(toEmail)) {
    return {
      sent: false,
      status: 'failed',
      providerId: null,
      reason: 'Invalid recipient email address.',
    };
  }

  const isSmtpKey = config.brevoApiKey.startsWith('xsmtpsib-');
  if (isSmtpKey && !config.brevoSmtpUser) {
    return {
      sent: false,
      status: 'failed',
      providerId: null,
      reason: 'BREVO_API_KEY is an SMTP key (xsmtpsib-...). Set BREVO_SMTP_USER (e.g. ...@smtp-brevo.com) or use a Brevo v3 API key (xkeysib-...).',
    };
  }

  if (!config.brevoSenderEmail || config.brevoSenderEmail.endsWith('.local')) {
    return {
      sent: false,
      status: 'failed',
      providerId: null,
      reason: `BREVO_SENDER_EMAIL (${config.brevoSenderEmail || 'empty'}) is not a verified sender address in Brevo.`,
    };
  }

  const subjectPrefix = TYPE_LABELS[notification.alert_type] || 'MedGrid Alert';
  const severity = (notification.severity || 'info').toUpperCase();
  const facility = notification.facility_id || 'Network';
  const medicine = notification.medicine_id || 'General';
  const subject = sanitizeHeader(customSubject) || `[MedGrid · ${severity}] ${subjectPrefix}: ${medicine} (${facility})`;
  const senderName = sanitizeHeader(config.brevoSenderName);
  const senderEmail = sanitizeHeader(config.brevoSenderEmail);
  const bodyText = customMessage?.trim() || (
    `Hello Team,\n\nAn automated MedGrid alert has been triggered.\n\n` +
    `• Alert Type: ${subjectPrefix}\n` +
    `• Facility: ${facility}\n` +
    `• Medicine: ${medicine}\n` +
    `• Severity: ${severity}\n\n` +
    `Details:\n${notification.message}\n\n` +
    `Recommended Action:\nPlease review this alert in the MedGrid workspace and take appropriate replenishment or redistribution action.\n\n` +
    `Regards,\nMedGrid Inventory Operations`
  );

  const severityColor = severity === 'CRITICAL' ? '#DC2626' : severity === 'WARNING' ? '#D97706' : '#1E50A0';

  const htmlContent = `
    <div style="font-family: Inter, Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #0F172A; background: #F8FAFC; padding: 24px; border-radius: 16px; border: 1px solid #CBD5E1;">
      <div style="border-bottom: 1px solid #E2E8F0; padding-bottom: 14px; margin-bottom: 16px;">
        <h2 style="margin: 0; color: #1E50A0; font-size: 20px;">✚ MedGrid Alert Notification</h2>
        <p style="margin: 4px 0 0; font-size: 13px; color: #64748B;">Automated Supply &amp; Demand Monitoring</p>
      </div>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 14px;">
        <tr>
          <td style="padding: 6px 0; color: #475569; width: 110px;"><strong>Type</strong></td>
          <td style="padding: 6px 0;">${escapeHtml(subjectPrefix)}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #475569;"><strong>Facility</strong></td>
          <td style="padding: 6px 0;">${escapeHtml(facility)}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #475569;"><strong>Medicine</strong></td>
          <td style="padding: 6px 0;">${escapeHtml(medicine)}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #475569;"><strong>Severity</strong></td>
          <td style="padding: 6px 0;">
            <span style="display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; color: #FFFFFF; background: ${severityColor};">
              ${escapeHtml(severity)}
            </span>
          </td>
        </tr>
      </table>
      <div style="background: #FFFFFF; padding: 16px; border-left: 4px solid ${severityColor}; border-radius: 8px; border-top: 1px solid #E2E8F0; border-right: 1px solid #E2E8F0; border-bottom: 1px solid #E2E8F0; font-size: 14px; line-height: 1.55; white-space: pre-line;">${escapeHtml(bodyText)}</div>
      <p style="margin: 16px 0 0; font-size: 12px; color: #64748B;">Sent by MedGrid Stock &amp; ML Monitoring Service.</p>
    </div>
  `;

  const textContent = `${subject}\n\n${bodyText}`;

  try {
    if (isSmtpKey) {
      const transporter = nodemailer.createTransport({
        host: config.brevoSmtpHost,
        port: config.brevoSmtpPort,
        secure: config.brevoSmtpPort === 465,
        auth: {
          user: config.brevoSmtpUser,
          pass: config.brevoApiKey,
        },
      });
      const info = await transporter.sendMail({
        from: `"${senderName}" <${senderEmail}>`,
        to: toEmail,
        subject,
        text: textContent,
        html: htmlContent,
      });
      return {
        sent: true,
        status: 'sent',
        providerId: info.messageId || null,
      };
    }

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': config.brevoApiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: {
          name: senderName,
          email: senderEmail,
        },
        to: [{ email: toEmail }],
        subject,
        htmlContent,
        textContent,
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        sent: false,
        status: 'failed',
        providerId: null,
        reason: data.message || `Brevo HTTP ${response.status}`,
      };
    }

    return {
      sent: true,
      status: 'sent',
      providerId: data.messageId || null,
    };
  } catch (err) {
    return {
      sent: false,
      status: 'failed',
      providerId: null,
      reason: err.message,
    };
  }
}
