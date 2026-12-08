'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, type Movie, type ShowLite } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { timeOf, money } from '@/lib/format';
import { useNextDays } from '@/lib/useDays';

/** Быстрая покупка: фильм → дата → время → схема зала */
export function QuickBuy() {
  const t = useT();
  const days = useNextDays(7);
  const [movieId, setMovieId] = useState<number | null>(null);
  const [picked, setDay] = useState('');
  const day = picked || days[0]?.key || '';
  const movies = useQuery({ queryKey: ['movies', 'quick'], queryFn: () => api<Movie[]>('/movies') });
  const shows = useQuery({
    queryKey: ['shows', movieId, day], enabled: movieId != null && !!day,
    queryFn: () => api<ShowLite[]>('/shows', { query: { movieId: movieId!, date: day } }),
  });
  return (
    <section className="glass-strong relative z-10 mt-4 p-4 sm:-mt-8 sm:mx-8 sm:p-5" aria-label={t('Быстрая покупка билета')}>
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1.4fr_1.5fr]">
        <div className="min-w-0">
          <label className="label" htmlFor="qb-movie">{t('1. Фильм')}</label>
          <select id="qb-movie" className="input" value={movieId ?? ''} onChange={(e) => setMovieId(e.target.value ? Number(e.target.value) : null)} disabled={movies.isLoading}>
            <option value="">{movies.isLoading ? t('Загрузка…') : t('Выберите фильм')}</option>
            {movies.data?.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
          </select>
        </div>
        <div className="min-w-0">
          <span className="label">{t('2. Дата')}</span>
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label={t('Дата')}>
            {days.map((d) => (
              <button key={d.key} onClick={() => setDay(d.key)} aria-pressed={day === d.key} className={`chip shrink-0 flex-col !rounded-xl !py-1 ${day === d.key ? 'chip-on' : ''}`}>
                <span className="font-semibold capitalize">{d.label}</span><span className="text-[10px] opacity-70">{d.sub}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="min-w-0">
          <span className="label">{t('3. Время')}</span>
          <div className="flex min-h-[42px] flex-wrap items-center gap-1.5">
            {movieId == null ? <span className="text-sm text-slate-500">{t('Сначала выберите фильм')}</span>
              : shows.isLoading ? <div className="skeleton h-9 w-full" />
              : shows.data?.length ? shows.data.map((s) => (
                <Link key={s.id} href={`/shows/${s.id}`} className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-sm transition hover:border-accent hover:bg-accent/25">
                  <b>{timeOf(s.startsAt)}</b> <span className="text-xs text-slate-400">{s.format}{s.minPrice ? ` · ${money(s.minPrice)}` : ''}</span>
                </Link>))
              : <span className="text-sm text-slate-400">{t('На эту дату сеансов нет')}</span>}
          </div>
        </div>
      </div>
    </section>
  );
}
