import type { Q } from './db';
import { config } from './config';

export const BASE_PRICES = { standard: 2000, vip: 3500, sofa: 5500 } as const;
export type Category = keyof typeof BASE_PRICES;

type Rule = {
  weekdays: number[] | null;
  time_from: string | null;
  time_to: string | null;
  hall_format: string | null;
  multiplier: number;
};

/** Локальные день недели (0=вс) и минуты от полуночи в часовом поясе кинотеатра */
function localParts(d: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: config.timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  const minutes = (Number(get('hour')) % 24) * 60 + Number(get('minute'));
  return { wd, minutes };
}
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export function multiplierFor(rules: Rule[], startsAt: Date, hallFormat: string): number {
  const { wd, minutes } = localParts(startsAt);
  let m = 1;
  for (const r of rules) {
    if (r.weekdays && !r.weekdays.includes(wd)) continue;
    if (r.hall_format && r.hall_format !== hallFormat) continue;
    if (r.time_from && minutes < toMin(r.time_from)) continue;
    if (r.time_to && minutes >= toMin(r.time_to)) continue;
    m *= Number(r.multiplier);
  }
  return m;
}

/** Цены по категориям: базовая цена × применимые правила, округление до 50 */
export async function computePrices(db: Q, startsAt: Date, hallFormat: string): Promise<Record<Category, number>> {
  const { rows } = await db.query('SELECT weekdays, time_from, time_to, hall_format, multiplier FROM pricing_rules');
  const m = multiplierFor(rows as Rule[], startsAt, hallFormat);
  const out = {} as Record<Category, number>;
  for (const c of Object.keys(BASE_PRICES) as Category[]) out[c] = Math.max(0, Math.round((BASE_PRICES[c] * m) / 50) * 50);
  return out;
}
