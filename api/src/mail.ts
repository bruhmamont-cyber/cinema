import nodemailer from 'nodemailer';
import { pool } from './db';

// Без SMTP письма не уходят наружу: они складываются в таблицу outbox и пишутся в лог.
// Для реальной отправки задайте SMTP_URL (например smtps://user:pass@smtp.example.com).
const transport = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null;

export async function sendMail(opts: {
  to: string; subject: string; text: string; html?: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}) {
  await pool.query('INSERT INTO outbox (kind, to_addr, subject, body, attachments) VALUES ($1,$2,$3,$4,$5)', [
    transport ? 'smtp' : 'dev-log', opts.to, opts.subject, opts.text, (opts.attachments ?? []).map((a) => a.filename),
  ]);
  if (!transport) {
    console.log(`[mail:dev] → ${opts.to} | ${opts.subject} | вложения: ${(opts.attachments ?? []).map((a) => a.filename).join(', ') || '—'}`);
    return;
  }
  await transport.sendMail({ from: process.env.MAIL_FROM ?? 'Кинотеатр <no-reply@cinema.local>', ...opts });
}
