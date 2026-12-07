'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api, type Movie } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { MovieCard } from '@/components/MovieCard';
import { ErrorBox, MovieGridSkeleton } from '@/components/ui';

export default function FavoritesPage() {
  const { user, ready } = useAuth(); const router = useRouter(); const t = useT();
  useEffect(() => { if (ready && !user) router.replace('/login'); }, [ready, user, router]);
  const q = useQuery({ queryKey: ['favorites', user?.id], queryFn: () => api<Movie[]>('/me/favorites'), enabled: !!user });
  return (
    <div className="pt-8">
      <h1 className="font-display text-3xl font-extrabold">{t('Хочу посмотреть — избранные фильмы')}</h1>
      <div className="mt-6">
        {!user || q.isLoading ? <MovieGridSkeleton /> : q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} />
          : q.data?.length ? <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{q.data.map((m, i) => <MovieCard key={m.id} movie={m} index={i} />)}</div>
          : <div className="glass p-10 text-center text-slate-400"><p>{t('В избранном пока пусто.')}</p><p className="mt-1 text-sm">{t('Нажмите ♡ на карточке фильма, и он появится здесь.')}</p>
              <Link href="/movies" className="btn-primary mt-4 inline-flex">{t('Выбрать фильм')}</Link></div>}
      </div>
    </div>
  );
}
