import { getLang, localeOf, tr } from './i18n';

const TZ = 'Asia/Almaty';
export const money = (n: number, cur = '₸') => `${new Intl.NumberFormat('ru-RU').format(n)} ${cur}`;
export const timeOf = (iso: string) => new Intl.DateTimeFormat(localeOf(), { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
export const dateLong = (iso: string) => new Intl.DateTimeFormat(localeOf(), { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));
export const dateTime = (iso: string) => new Intl.DateTimeFormat(localeOf(), { timeZone: TZ, day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
export const dayKey = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
export const duration = (min: number) => (getLang() === 'kk' ? `${Math.floor(min / 60)} сағ ${String(min % 60).padStart(2, '0')} мин` : `${Math.floor(min / 60)} ч ${String(min % 60).padStart(2, '0')} мин`);
export const langLabel = (l: string, dubbed: boolean) => ({ ru: 'Русский', kk: 'Қазақша', en: 'English' } as Record<string, string>)[l] ?? l + (dubbed ? ' · дубляж' : '');
export const ageLabel = (a: number) => `${a}+`;

/** Ближайшие N дней как YYYY-MM-DD в часовом поясе кинотеатра */
export function nextDays(n: number) {
  const out: { key: string; label: string; sub: string }[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.now() + i * 864e5);
    const key = dayKey(d.toISOString());
    const label = i === 0 ? tr('Сегодня') : i === 1 ? tr('Завтра') : new Intl.DateTimeFormat(localeOf(), { timeZone: TZ, weekday: 'short' }).format(d);
    const sub = new Intl.DateTimeFormat(localeOf(), { timeZone: TZ, day: 'numeric', month: 'short' }).format(d);
    out.push({ key, label, sub });
  }
  return out;
}
