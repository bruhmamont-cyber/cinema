'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useT } from '@/lib/i18n';
import { api, type Movie } from '@/lib/api';
import { HeroCarousel } from '@/components/HeroCarousel';
import { QuickBuy } from '@/components/QuickBuy';
import { MovieCard } from '@/components/MovieCard';
import { ErrorBox, MovieGridSkeleton, Skeleton } from '@/components/ui';

export default function Home() {
  const t = useT();
  const hero = useQuery({ queryKey: ['hero'], queryFn: () => api<Movie[]>('/hero') });
  const today = useQuery({ queryKey: ['movies', 'today'], queryFn: () => api<Movie[]>('/movies', { query: { date: 'today' } }) });
  const week = useQuery({ queryKey: ['movies', 'all'], queryFn: () => api<Movie[]>('/movies') });
  return (
    <>
      {hero.isLoading ? <Skeleton className="mt-4 h-[480px] w-full !rounded-3xl" /> : hero.error ? <ErrorBox error={hero.error} retry={() => hero.refetch()} /> : <HeroCarousel movies={hero.data ?? []} />}
      <QuickBuy />
      <section className="mt-14" aria-labelledby="today">
        <div className="mb-5 flex items-end justify-between"><h2 id="today" className="font-display text-2xl font-extrabold">{t('Сегодня в кино')}</h2><Link href="/movies" className="text-sm text-neon hover:underline">{t('Вся афиша →')}</Link></div>
        {today.isLoading ? <MovieGridSkeleton n={4} /> : today.error ? <ErrorBox error={today.error} retry={() => today.refetch()} />
          : today.data?.length ? <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{today.data.slice(0, 4).map((m, i) => <MovieCard key={m.id} movie={m} index={i} />)}</div>
          : <p className="glass p-6 text-slate-400">{t('Сегодня сеансов больше нет — загляните в афишу на завтра.')}</p>}
      </section>
      <section className="mt-14" aria-labelledby="week">
        <h2 id="week" className="mb-5 font-display text-2xl font-extrabold">{t('В прокате на этой неделе')}</h2>
        {week.isLoading ? <MovieGridSkeleton n={4} /> : <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{week.data?.map((m, i) => <MovieCard key={m.id} movie={m} index={i} />)}</div>}
      </section>
    </>
  );
}
