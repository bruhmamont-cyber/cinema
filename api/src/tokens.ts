import { createHmac, timingSafeEqual, randomInt } from 'node:crypto';
import { config } from './config';

const WINDOW_MS = 30_000;
const mac = (s: string) => createHmac('sha256', config.ticketSecret).update(s).digest('base64url').slice(0, 22);

/** Динамический токен для QR: меняется каждые 30 секунд, скриншот быстро устаревает */
export function dynamicToken(ticketId: string, now = Date.now()) {
  const w = Math.floor(now / WINDOW_MS);
  return `${ticketId}.${w}.${mac(`${ticketId}:${w}`)}`;
}

/** Статический токен для печатной версии/PDF: гасится при первом проходе */
export function staticToken(ticketId: string) {
  return `${ticketId}.s.${mac(`${ticketId}:s`)}`;
}

const eq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function verifyToken(token: string, now = Date.now()): { ticketId: string; kind: 'dynamic' | 'static' } | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  const [id, w, sig] = parts;
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  if (w === 's') return eq(sig, mac(`${id}:s`)) ? { ticketId: id, kind: 'static' } : null;
  const win = Number(w);
  const cur = Math.floor(now / WINDOW_MS);
  if (!Number.isInteger(win) || win > cur + 1 || win < cur - 1) return null;
  return eq(sig, mac(`${id}:${win}`)) ? { ticketId: id, kind: 'dynamic' } : null;
}

export const shortCode = () => String(randomInt(0, 10 ** 10)).padStart(10, '0');
