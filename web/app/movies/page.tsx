'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, type Movie } from '@/lib/api';
import { useNextDays } from '@/lib/useDays';
import { useT } from '@/lib/i18n';
import { MovieCard } from '@/components/MovieCard';
import { ErrorBox, MovieGridSkeleton } from '@/components/ui';

const FORMATS = ['2D', '3D', 'IMAX', 'VIP'];
const LANGS: [string, string][] = [['ru', 'Русский'], ['kk', 'Қазақша'], ['en', 'English']];

export default function MoviesPage() {
  const t = useT();
  const days = useNextDays(10);
  const [date, setDate] = useState<string>('');
  const [genre, setGenre] = useState(''); const [format, setFormat] = useState(''); const [lang, setLang] = useState('');
  const [dubbed, setDubbed] = useState(false); const [age, setAge] = useState(''); const [q, setQ] = useState('');
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api<{ genres: string[] }>('/meta') });
  const list = useQuery({
    queryKey: ['movies', { date, genre, format, lang, dubbed, age, q }],
    queryFn: () => api<Movie[]>('/movies', { query: { date, genre, format, lang, dubbed: dubbed ? '1' : '', age, q } }),
    placeholderData: (prev) => prev,
  });
  const Chip = ({ on, set, children }: { on: boolean; set: () => void; children: React.ReactNode }) => (
    <button className={`chip ${on ? 'chip-on' : ''}`} aria-pressed={on} onClick={set}>{children}</button>
  );
  const reset = () => { setDate(''); setGenre(''); setFormat(''); setLang(''); setDubbed(false); setAge(''); setQ(''); };
  return (
    <div className="pt-8">
      <h1 className="font-display text-3xl font-extrabold">{t('Афиша')}</h1>
      <div className="glass mt-5 space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('Дата')}>
          <Chip on={date === ''} set={() => setDate('')}>{t('Все даты')}</Chip>
          <Chip on={date === 'today'} set={() => setDate('today')}>{t('Сегодня')}</Chip>
          <Chip on={date === 'tomorrow'} set={() => setDate('tomorrow')}>{t('Завтра')}</Chip>
          <Chip on={date === 'weekend'} set={() => setDate('weekend')}>{t('Выходные')}</Chip>
          {days.slice(2).map((d) => <Chip key={d.key} on={date === d.key} set={() => setDate(d.key)}>{d.label} {d.sub}</Chip>)}
          <label className="flex items-center gap-2 text-sm text-slate-400">
            {t('Выбрать дату')}
            <input className="input !w-auto !py-1.5" type="date" aria-label={t('Выбрать дату')}
              value={/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : ''} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        <div className="grid gap-4 md:grid-cols-[1fr_1fr_1fr]">
          <div><span className="label">{t('Жанр')}</span><div className="flex flex-wrap gap-1.5">
            <Chip on={genre === ''} set={() => setGenre('')}>{t('Все')}</Chip>
            {meta.data?.genres.map((g) => <Chip key={g} on={genre === g} set={() => setGenre(g)}>{t(g)}</Chip>)}</div></div>
          <div><span className="label">{t('Формат')}</span><div className="flex flex-wrap gap-1.5">
            <Chip on={format === ''} set={() => setFormat('')}>{t('Все')}</Chip>{FORMATS.map((f) => <Chip key={f} on={format === f} set={() => setFormat(f)}>{f}</Chip>)}</div></div>
          <div><span className="label">{t('Язык')}</span><div className="flex flex-wrap gap-1.5">
            <Chip on={lang === ''} set={() => setLang('')}>{t('Любой')}</Chip>{LANGS.map(([k, v]) => <Chip key={k} on={lang === k} set={() => setLang(k)}>{v}</Chip>)}
            <Chip on={dubbed} set={() => setDubbed(!dubbed)}>{t('Дубляж')}</Chip></div></div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[200px] flex-1"><label className="label" htmlFor="q">{t('Поиск')}</label><input id="q" className="input" placeholder={t('Название фильма')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div><label className="label" htmlFor="age">{t('Возраст')}</label>
            <select id="age" className="input" value={age} onChange={(e) => setAge(e.target.value)}><option value="">{t('Любой')}</option>{[0, 6, 12, 16].map((a) => <option key={a} value={a}>{t('до')} {a}+</option>)}</select></div>
          <button className="btn-ghost" onClick={reset}>{t('Сбросить')}</button>
        </div>
      </div>
      <div className="mt-6">
        {list.isLoading ? <MovieGridSkeleton /> : list.error ? <ErrorBox error={list.error} retry={() => list.refetch()} />
          : list.data?.length ? <div className={`grid grid-cols-2 gap-4 transition-opacity sm:grid-cols-3 lg:grid-cols-4 ${list.isFetching ? 'opacity-60' : ''}`}>{list.data.map((m, i) => <MovieCard key={m.id} movie={m} index={i} />)}</div>
          : <div className="glass p-10 text-center text-slate-400">{t('По выбранным фильтрам сеансов нет.')} <button className="text-neon underline" onClick={reset}>{t('Сбросить фильтры')}</button></div>}
      </div>
    </div>
  );
}
