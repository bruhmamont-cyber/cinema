'use client';
import { useEffect, useState } from 'react';
import { nextDays } from './format';
import { useLang } from './i18n';

/**
 * Ближайшие дни. Считаются только в браузере (после загрузки): страница при сборке сайта
 * отрисовывается заранее, и «сегодня» на сервере и в браузере посетителя может отличаться —
 * иначе React пишет ошибку гидратации (#418).
 */
export function useNextDays(n: number) {
  const lang = useLang((s) => s.lang);
  const [days, setDays] = useState<ReturnType<typeof nextDays>>([]);
  useEffect(() => { setDays(nextDays(n)); }, [n, lang]);
  return days;
}
