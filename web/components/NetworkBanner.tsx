'use client';
import { useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';

/** Плашка состояния сети: «нет интернета» и «сервер просыпается» (бесплатный хостинг засыпает без запросов). */
export function NetworkBanner() {
  const t = useT();
  const [slow, setSlow] = useState(false);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const onSlow = (e: Event) => setSlow(Boolean((e as CustomEvent).detail));
    const off = () => setOffline(true), on = () => setOffline(false);
    setOffline(navigator.onLine === false);
    window.addEventListener('cinema:slow', onSlow); window.addEventListener('offline', off); window.addEventListener('online', on);
    return () => { window.removeEventListener('cinema:slow', onSlow); window.removeEventListener('offline', off); window.removeEventListener('online', on); };
  }, []);
  if (!offline && !slow) return null;
  return (
    <div role="status" aria-live="polite" className={`fixed inset-x-0 top-0 z-[60] flex items-center justify-center gap-2 px-4 py-2 text-center text-sm font-medium text-white shadow-lg ${offline ? 'bg-rose-600' : 'bg-amber-600'}`}>
      {!offline && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />}
      {offline ? t('Нет подключения к интернету') : t('Сервер просыпается на бесплатном хостинге — это занимает до минуты')}
    </div>);
}
