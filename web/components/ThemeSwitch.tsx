'use client';
import { useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';

type Theme = 'dark' | 'light';

/** Переключатель тёмной/светлой темы. Выбор хранится в localStorage; начальная тема ставится скриптом в <head> (без мигания) */
export function ThemeSwitch({ className = '' }: { className?: string }) {
  const t = useT();
  const [theme, setTheme] = useState<Theme>('dark');
  useEffect(() => { setTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'); }, []);
  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('cinema.theme', next); } catch {}
    setTheme(next);
  };
  const label = theme === 'dark' ? t('Включить светлую тему') : t('Включить тёмную тему');
  return (
    <button type="button" onClick={toggle} aria-label={label} title={label}
      className={`grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/5 text-base transition hover:bg-white/10 ${className}`}>
      <span aria-hidden>{theme === 'dark' ? '☀' : '☾'}</span>
    </button>
  );
}
