import { env } from '../config/env.js';

export interface SentWhatsAppRecord {
  phone: string;
  chatId: string;
  text: string;
  sentAt: Date;
}

export const testWhatsAppOutbox: SentWhatsAppRecord[] = [];

export function clearTestWhatsAppOutbox() {
  testWhatsAppOutbox.length = 0;
}

export function normalizePhoneToWhatsAppChatId(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const normalized = digits.length <= 11 ? `55${digits}` : digits;
  return `${normalized}@c.us`;
}

export function isWahaConfigured(): boolean {
  return Boolean(env.WAHA_URL && env.WAHA_URL.trim().length > 0);
}

export async function sendWhatsAppText(params: { phone: string; text: string }): Promise<void> {
  const chatId = normalizePhoneToWhatsAppChatId(params.phone);
  if (!chatId) {
    throw new Error('Telefone inválido ou não informado para envio via WhatsApp.');
  }

  if (env.NODE_ENV === 'test') {
    testWhatsAppOutbox.push({
      phone: params.phone,
      chatId,
      text: params.text,
      sentAt: new Date(),
    });
    return;
  }

  if (!isWahaConfigured()) {
    throw new Error(
      'WAHA_URL não configurado no servidor. Configure WAHA_URL no .env ou use o envio manual pelo botão WhatsApp.'
    );
  }

  const baseUrl = env.WAHA_URL.replace(/\/+$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (env.WAHA_API_KEY) {
    headers['X-Api-Key'] = env.WAHA_API_KEY;
  }

  const res = await fetch(`${baseUrl}/api/sendText`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      session: env.WAHA_SESSION || 'default',
      chatId,
      text: params.text,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Falha ao enviar WhatsApp via WAHA (${res.status}): ${errText.slice(0, 180)}`);
  }
}
