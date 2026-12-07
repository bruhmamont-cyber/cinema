'use client';
import { useLang, useT, type Lang } from '@/lib/i18n';

export function LangSwitch({ className = '' }: { className?: string }) {
  const { lang, setLang } = useLang(); const t = useT();
  const B = ({ l, children }: { l: Lang; children: string }) => (
    <button type="button" onClick={() => setLang(l)} aria-pressed={lang === l} lang={l}
      className={`rounded-md px-2 py-1 text-xs font-semibold transition ${lang === l ? 'bg-accent text-white' : 'text-slate-300 hover:bg-white/10'}`}>{children}</button>
  );
  return <div role="group" aria-label={t('Язык')} className={`flex gap-0.5 rounded-lg border border-white/10 bg-white/5 p-0.5 ${className}`}><B l="ru">RU</B><B l="kk">ҚАЗ</B></div>;
}
