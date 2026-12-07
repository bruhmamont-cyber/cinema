import { readFileSync } from 'node:fs';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import QRCode from 'qrcode';
import bwipjs from 'bwip-js';
import { pool } from './db';
import { config } from './config';
import { dynamicToken, staticToken } from './tokens';

const font = (n: string) => readFileSync(new URL(`../assets/${n}`, import.meta.url));

export async function qrDataUrl(ticketId: string) {
  const token = dynamicToken(ticketId);
  const url = await QRCode.toDataURL(token, { margin: 1, width: 320, color: { dark: '#0E1116', light: '#FFFFFF' } });
  return { token, url };
}

/** PDF со всеми билетами заказа: статический QR (гасится при первом проходе) + штрих-код Code128 с коротким номером */
export async function buildTicketsPdf(orderId: string): Promise<Buffer> {
  const { rows } = await pool.query(
    `SELECT t.id, t.short_code, t.price, t.status, s.row_label, s.number, s.category,
            m.title, sh.starts_at, sh.format, h.name AS hall
       FROM tickets t JOIN seats s ON s.id = t.seat_id JOIN shows sh ON sh.id = t.show_id
       JOIN movies m ON m.id = sh.movie_id JOIN halls h ON h.id = sh.hall_id
      WHERE t.order_id = $1 ORDER BY s.row_label, s.number`, [orderId],
  );
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const regular = await pdf.embedFont(font('DejaVuSans.ttf'));
  const bold = await pdf.embedFont(font('DejaVuSans-Bold.ttf'));
  const cat: Record<string, string> = { standard: 'Стандарт', vip: 'VIP', sofa: 'Диван для двоих' };

  for (const t of rows) {
    const page = pdf.addPage([420, 640]);
    page.drawRectangle({ x: 0, y: 0, width: 420, height: 640, color: rgb(0.055, 0.067, 0.09) });
    page.drawRectangle({ x: 0, y: 560, width: 420, height: 80, color: rgb(0.486, 0.361, 1) });
    page.drawText('КИНОТЕАТР · ЭЛЕКТРОННЫЙ БИЛЕТ', { x: 24, y: 596, size: 12, font: bold, color: rgb(1, 1, 1) });
    page.drawText(String(t.title).slice(0, 34), { x: 24, y: 520, size: 20, font: bold, color: rgb(1, 1, 1) });
    const when = new Intl.DateTimeFormat('ru-RU', { timeZone: config.timezone, dateStyle: 'long', timeStyle: 'short' }).format(t.starts_at);
    const line = (label: string, v: string, y: number) => {
      page.drawText(label, { x: 24, y, size: 9, font: regular, color: rgb(0.58, 0.64, 0.72) });
      page.drawText(v, { x: 24, y: y - 16, size: 13, font: regular, color: rgb(1, 1, 1) });
    };
    line('СЕАНС', when, 480);
    line('ЗАЛ', `${t.hall} · ${t.format}`, 430);
    line('РЯД / МЕСТО', `Ряд ${t.row_label}, место ${t.number} · ${cat[t.category] ?? t.category}`, 380);
    line('ЦЕНА', `${new Intl.NumberFormat('ru-RU').format(t.price)} ${config.currency}`, 330);

    const qr = await QRCode.toBuffer(staticToken(t.id), { margin: 1, width: 360 });
    const qrImg = await pdf.embedPng(qr);
    page.drawRectangle({ x: 24, y: 70, width: 190, height: 190, color: rgb(1, 1, 1) });
    page.drawImage(qrImg, { x: 29, y: 75, width: 180, height: 180 });

    const bar = await bwipjs.toBuffer({ bcid: 'code128', text: t.short_code, scale: 3, height: 12, includetext: false });
    const barImg = await pdf.embedPng(bar);
    page.drawRectangle({ x: 230, y: 150, width: 170, height: 70, color: rgb(1, 1, 1) });
    page.drawImage(barImg, { x: 236, y: 156, width: 158, height: 58 });
    page.drawText(t.short_code, { x: 262, y: 130, size: 12, font: regular, color: rgb(1, 1, 1) });
    page.drawText('Покажите QR-код или штрих-код', { x: 24, y: 40, size: 9, font: regular, color: rgb(0.58, 0.64, 0.72) });
    page.drawText('на входе. Билет действует один раз.', { x: 24, y: 28, size: 9, font: regular, color: rgb(0.58, 0.64, 0.72) });
    if (t.status !== 'valid') {
      page.drawText(t.status === 'refunded' ? 'ВОЗВРАЩЁН' : 'ИСПОЛЬЗОВАН', { x: 230, y: 250, size: 16, font: bold, color: rgb(0.98, 0.45, 0.45) });
    }
  }
  return Buffer.from(await pdf.save());
}
