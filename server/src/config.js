import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function normalizeUrl(value, fallback) {
  const raw = (value || fallback).trim();
  if (raw === '*' || /^https?:\/\//i.test(raw)) return raw;
  if (!raw.includes('.') && !raw.includes(':') && process.env.RENDER) {
    return `https://${raw}.onrender.com`;
  }
  const hostOnly = raw.split('/')[0].split(':')[0];
  const scheme = hostOnly.includes('.') ? 'https://' : 'http://';
  return `${scheme}${raw}`;
}

export const config = {
  port: Number(process.env.PORT || 8000),
  frontendOrigin: normalizeUrl(process.env.FRONTEND_ORIGIN, 'http://localhost:3000'),
  mlServiceUrl: normalizeUrl(process.env.ML_SERVICE_URL, 'http://127.0.0.1:8001'),
  mlServiceSecret: process.env.ML_SERVICE_SECRET || '',
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  brevoApiKey: process.env.BREVO_API_KEY || '',
  brevoSmtpUser: process.env.BREVO_SMTP_USER || '',
  brevoSmtpHost: process.env.BREVO_SMTP_HOST || 'smtp-relay.brevo.com',
  brevoSmtpPort: Number(process.env.BREVO_SMTP_PORT || 587),
  brevoSenderEmail: process.env.BREVO_SENDER_EMAIL || 'alerts@medgrid.local',
  brevoSenderName: process.env.BREVO_SENDER_NAME || 'MedGrid Smart Inventory',
  brevoAlertRecipient: process.env.BREVO_ALERT_RECIPIENT || '',
  expiryWarningDays: Number(process.env.EXPIRY_WARNING_DAYS || 30),
  monitorIntervalMs: Number(process.env.MONITOR_INTERVAL_MS || 60000),
};
