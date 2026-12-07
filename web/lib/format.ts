import { getLang, localeOf, tr } from './i18n';

const TZ = 'Asia/Almaty';
const KK_WEEKDAYS_SHORT = ['жек', 'дүй', 'сей', 'сәр', 'бей', 'жұм', 'сен'];
const KK_WEEKDAYS_LONG = ['жексенбі', 'дүйсенбі', 'сейсенбі', 'сәрсенбі', 'бейсенбі', 'жұма', 'сенбі'];
const KK_MONTHS_SHORT = ['қаң', 'ақп', 'нау', 'сәу', 'мам', 'мау', 'шіл', 'там', 'қыр', 'қаз', 'қар', 'жел'];
const KK_MONTHS_LONG = ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'];
export const money = (n: number, cur = '₸') => `${new Intl.NumberFormat('ru-RU').format(n)} ${cur}`;
export const timeOf = (iso: string) => new Intl.DateTimeFormat(localeOf(), { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
export const dayKey = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
function localDateParts(iso: string) {
  const [year, month, day] = dayKey(iso).split('-').map(Number);
  return { year, month, day, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}
export const dateLong = (iso: string) => {
  if (getLang() === 'kk') {
    const { weekday, day, month } = localDateParts(iso);
    return `${KK_WEEKDAYS_LONG[weekday]}, ${day} ${KK_MONTHS_LONG[month - 1]}`;
  }
  return new Intl.DateTimeFormat(localeOf(), { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));
};
export const dateTime = (iso: string) => {
  if (getLang() === 'kk') {
    const { day, month } = localDateParts(iso);
    return `${day} ${KK_MONTHS_LONG[month - 1]}, ${timeOf(iso)}`;
  }
  return new Intl.DateTimeFormat(localeOf(), { timeZone: TZ, day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
};
export const duration = (min: number) => (getLang() === 'kk' ? `${Math.floor(min / 60)} сағ ${String(min % 60).padStart(2, '0')} мин` : `${Math.floor(min / 60)} ч ${String(min % 60).padStart(2, '0')} мин`);
export const langLabel = (l: string, dubbed: boolean) => ({ ru: 'Русский', kk: 'Қазақша', en: 'English' } as Record<string, string>)[l] ?? l + (dubbed ? ' · дубляж' : '');
export const ageLabel = (a: number) => `${a}+`;

/** Ближайшие N дней как YYYY-MM-DD в часовом поясе кинотеатра */
export function nextDays(n: number) {
  const out: { key: string; label: string; sub: string }[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.now() + i * 864e5);
    const key = dayKey(d.toISOString());
    const { month, day, weekday } = localDateParts(d.toISOString());
    const label = i === 0 ? tr('Сегодня') : i === 1 ? tr('Завтра') : getLang() === 'kk' ? KK_WEEKDAYS_SHORT[weekday] : new Intl.DateTimeFormat(localeOf(), { timeZone: TZ, weekday: 'short' }).format(d);
    const sub = getLang() === 'kk' ? `${day} ${KK_MONTHS_SHORT[month - 1]}` : new Intl.DateTimeFormat(localeOf(), { timeZone: TZ, day: 'numeric', month: 'short' }).format(d);
    out.push({ key, label, sub });
  }
  return out;
}
