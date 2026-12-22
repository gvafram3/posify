import 'dotenv/config';

const need = (key) => {
  if (!process.env[key]) throw new Error(`Missing required env var ${key}`);
  return process.env[key];
};

const cloud = {
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || '',
  api_key: process.env.CLOUDINARY_API_KEY || '',
  api_secret: process.env.CLOUDINARY_API_SECRET || '',
};

// Credit-sale messages (lib/messenger.js). Each one is off until its keys are set.
const env = (key, fallback = '') => (process.env[key] || fallback).trim();
const sms = { apiKey: env('MNOTIFY_API_KEY'), sender: env('SMS_SENDER', 'Posify'), url: env('MNOTIFY_URL', 'https://api.mnotify.com/api/sms/quick') };
const whatsapp = {
  token: env('WHATSAPP_TOKEN'), phoneNumberId: env('WHATSAPP_PHONE_NUMBER_ID'), template: env('WHATSAPP_TEMPLATE'),
  templateLang: env('WHATSAPP_TEMPLATE_LANG', 'en'), url: env('WHATSAPP_URL', 'https://graph.facebook.com/v27.0'),
};

export const config = {
  port: Number(process.env.PORT) || 4000,
  mongoUri: need('MONGODB_URI'),
  jwtSecret: need('JWT_SECRET'),
  clientOrigins: (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()),
  // Number of reverse proxies in front of the server (Render, Nginx...). Needed so the login limit sees real client IPs.
  trustProxy: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) : false,
  maxCashierDiscountPct: Number(process.env.MAX_CASHIER_DISCOUNT_PCT ?? 10),
  messaging: {
    sms: { ...sms, enabled: Boolean(sms.apiKey) },
    whatsapp: { ...whatsapp, enabled: Boolean(whatsapp.token && whatsapp.phoneNumberId && whatsapp.template) },
  },
  cloudinary: cloud,
  cloudinaryEnabled: Boolean(cloud.cloud_name && cloud.api_key && cloud.api_secret),
};

if (config.jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
