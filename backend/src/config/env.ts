import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  APP_NAME: z.string().min(1).default('Igreja em Crescimento'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4020),
  APP_URL: z
    .string()
    .url()
    .default(
      process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        : process.env.VERCEL_URL
          ? `https://${process.env.VERCEL_URL}`
          : 'http://localhost:5175'
    ),
  API_URL: z
    .string()
    .url()
    .default(
      process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        : process.env.VERCEL_URL
          ? `https://${process.env.VERCEL_URL}`
          : 'http://localhost:4020'
    ),
  VIVA_VIDA_URL: z.string().optional().default('https://viva-vida-one.vercel.app'),
  SSO_SECRET: z.string().optional().default(''),
  CRON_SECRET: z.string().optional().default(''),
  DATABASE_URL: z.string().min(1),
  ALLOWED_EMAIL_DOMAINS: z.string().default('adventistas.org'),
  SESSION_COOKIE_NAME: z.string().min(1).default('aviva_session'),
  CSRF_COOKIE_NAME: z.string().min(1).default('aviva_csrf'),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  STORAGE_DIR: z.string().min(1).default('./storage'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().default(1025),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z
    .string()
    .default('Igreja em Crescimento <nao-responder@igrejaemcrescimento.local>'),
  DEFAULT_TIMEZONE: z.string().default('America/Campo_Grande'),
  DEFAULT_INITIAL_YEAR: z.coerce.number().int().min(2020).max(2100).default(2027),
  DEFAULT_ASSOCIATION: z.string().default('Sul-Mato-Grossense'),
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().optional().default('mailto:suporte@igrejaemcrescimento.local'),
  WAHA_URL: z.string().optional().default(''),
  WAHA_API_KEY: z.string().optional().default(''),
  WAHA_SESSION: z.string().optional().default('default'),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .min(16)
    .default('dev_default_encryption_key_replace_in_production_2027'),
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_REDIRECT_URI: z
    .string()
    .optional()
    .default('http://localhost:4020/api/google-calendar/callback'),
});

const parsed = envSchema.parse(process.env);

export const env = {
  ...parsed,
  allowedEmailDomains: parsed.ALLOWED_EMAIL_DOMAINS.split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean),
  ssoSecret: parsed.SSO_SECRET || parsed.TOKEN_ENCRYPTION_KEY,
  storageRoot: path.resolve(process.cwd(), parsed.STORAGE_DIR),
  cookieSecure: parsed.COOKIE_SECURE || parsed.NODE_ENV === 'production',
};
