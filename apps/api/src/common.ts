import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { createHmac } from 'crypto';
import { z, ZodTypeAny } from 'zod';
import { config } from './config';

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new BadRequestException({
      message: 'Некорректные данные',
      issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return r.data;
}

export const tooMany = () => new HttpException('Слишком много запросов, попробуйте позже', HttpStatus.TOO_MANY_REQUESTS);

export const uuid = z.string().uuid();

export function hmac(secret: string, data: string): string {
  return createHmac('sha256', secret).update(data).digest('hex');
}

/** Локальная дата (YYYY-MM-DD) в часовом поясе кинотеатра. */
export function localDate(d = new Date(), tz = config.tz): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Преобразует today/tomorrow/weekend/YYYY-MM-DD в полуинтервал [from, to) локальных дат. */
export function dateRange(input?: string): { from: string; to: string } | null {
  if (!input) return null;
  const today = localDate();
  if (input === 'today') return { from: today, to: addDays(today, 1) };
  if (input === 'tomorrow') return { from: addDays(today, 1), to: addDays(today, 2) };
  if (input === 'weekend') {
    const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0=вс
    if (dow === 0) return { from: today, to: addDays(today, 1) };
    const toSat = (6 - dow + 7) % 7;
    const sat = addDays(today, toSat);
    return { from: dow === 6 ? today : sat, to: addDays(sat, 2) };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(input)) return { from: input, to: addDays(input, 1) };
  return null;
}

export function localParts(d: Date, tz = config.tz) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { weekday: wd, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}
