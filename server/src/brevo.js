import { config } from './config.js';

const TYPE_LABELS = {
  low_stock: 'Low Stock Alert',
  predicted_shortage: 'ML Predicted Shortage',
  expiring_soon: 'Upcoming Expiry Warning',
};

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function sendAlertEmail(notification, recipientOverride, customSubject, customMessage) {
  const toEmail = (recipientOverride || config.brevoAlertRecipient || '').trim();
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

  const subjectPrefix = TYPE_LABELS[notification.alert_type] || 'MedGrid Alert';
  const subject = customSubject?.trim() || `[MedGrid · ${(notification.severity || 'info').toUpperCase()}] ${subjectPrefix}: ${notification.medicine_id} (${notification.facility_id})`;
  const bodyText = customMessage?.trim() || notification.message;

  const htmlContent = `
    <div style="font-family: Inter, Arial, sans-serif; color: #0F172A; background: #F3F6FA; padding: 24px; border-radius: 16px; border: 1px solid #CBD5E1;">
      <h2 style="margin-top: 0; color: #1E50A0;">✚ MedGrid Alert Notification</h2>
      <p><strong>Type:</strong> ${escapeHtml(subjectPrefix)}</p>
      <p><strong>Facility:</strong> ${escapeHtml(notification.facility_id || 'Network')}</p>
      <p><strong>Medicine:</strong> ${escapeHtml(notification.medicine_id || 'General')}</p>
      <p><strong>Severity:</strong> ${escapeHtml((notification.severity || 'info').toUpperCase())}</p>
      <p style="background: #fff; padding: 14px; border-left: 4px solid #1E50A0; border-radius: 8px; white-space: pre-line;">
        ${escapeHtml(bodyText)}
      </p>
      <p style="font-size: 12px; color: #64748B;">Sent by MedGrid Stock & ML Monitoring Service.</p>
    </div>
  `;

  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': config.brevoApiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: {
          name: config.brevoSenderName,
          email: config.brevoSenderEmail,
        },
        to: [{ email: toEmail }],
        subject,
        htmlContent,
        textContent: `${subjectPrefix}: ${bodyText}`,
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
