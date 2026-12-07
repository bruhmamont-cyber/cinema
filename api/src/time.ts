import { config } from './config';

const parts = (d: Date) => {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(d);
  const g = (t: string) => Number(f.find((p) => p.type === t)!.value);
  return { y: g('year'), m: g('month'), d: g('day'), h: g('hour') % 24, mi: g('minute'), s: g('second') };
};

/** Смещение часового пояса кинотеатра от UTC в мс на момент d */
export function tzOffsetMs(d: Date) {
  const p = parts(d);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(d.getTime() / 1000) * 1000;
}

/** Начало локального дня (в TZ кинотеатра) для момента d, сдвинутого на `plusDays` */
export function startOfLocalDay(d: Date, plusDays = 0) {
  const p = parts(d);
  const utcMidnight = Date.UTC(p.y, p.m - 1, p.d + plusDays);
  const guess = new Date(utcMidnight - tzOffsetMs(d));
  return new Date(utcMidnight - tzOffsetMs(guess));
}

export function localWeekday(d: Date) {
  const p = parts(d);
  return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); // 0 = вс
}

export const localYmd = (d: Date) => {
  const p = parts(d);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
};

/** today | tomorrow | weekend | YYYY-MM-DD → [from, to) */
export function dateRange(spec: string | undefined, now = new Date()): [Date, Date] | null {
  if (!spec) return null;
  if (spec === 'today') return [now, startOfLocalDay(now, 1)];
  if (spec === 'tomorrow') return [startOfLocalDay(now, 1), startOfLocalDay(now, 2)];
  if (spec === 'weekend') {
    const wd = localWeekday(now); // 0 вс .. 6 сб
    if (wd === 0) return [now, startOfLocalDay(now, 1)];
    if (wd === 6) return [now, startOfLocalDay(now, 2)];
    const toSat = 6 - wd;
    return [startOfLocalDay(now, toSat), startOfLocalDay(now, toSat + 2)];
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(spec);
  if (!m) return null;
  const noon = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  const start = startOfLocalDay(noon);
  const end = startOfLocalDay(noon, 1);
  return [start < now ? now : start, end];
}
