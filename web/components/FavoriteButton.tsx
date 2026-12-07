'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { useToast } from './ui';

/** Сердечко «Хочу посмотреть». id избранных грузится один раз и общий для всех карточек */
export function FavoriteButton({ movieId, label = false, className = '' }: { movieId: number; label?: boolean; className?: string }) {
  const user = useAuth((s) => s.user); const t = useT(); const toast = useToast(); const qc = useQueryClient(); const router = useRouter();
  const ids = useQuery({ queryKey: ['fav-ids', user?.id], queryFn: () => api<number[]>('/me/favorite-ids'), enabled: !!user, staleTime: 60_000 });
  const on = !!ids.data?.includes(movieId);
  const toggle = useMutation({
    mutationFn: () => api<{ favorite: boolean }>(`/movies/${movieId}/favorite`, { method: on ? 'DELETE' : 'PUT' }),
    onMutate: async () => {
      const key = ['fav-ids', user?.id];
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<number[]>(key) ?? [];
      qc.setQueryData(key, on ? prev.filter((x) => x !== movieId) : [...prev, movieId]);
      return { prev };
    },
    onError: (e: Error, _v, ctx) => { qc.setQueryData(['fav-ids', user?.id], ctx?.prev); toast(e.message); },
    onSuccess: (r) => { toast(r.favorite ? t('Добавлено в избранное') : t('Убрано из избранного'), 'ok'); void qc.invalidateQueries({ queryKey: ['favorites'] }); void qc.invalidateQueries({ queryKey: ['movie'] }); },
  });
  const click = (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (!user) { toast(t('Войдите, чтобы добавлять фильмы в избранное')); router.push('/login'); return; }
    toggle.mutate();
  };
  const title = on ? t('Убрать из избранного') : t('Добавить в избранное');
  return (
    <button type="button" onClick={click} aria-pressed={on} aria-label={title} title={title}
      className={label
        ? `btn-ghost !px-5 !py-3 ${on ? '!border-rose-400/60 !text-rose-200' : ''} ${className}`
        : `grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-black/45 text-lg backdrop-blur transition hover:scale-110 ${on ? 'text-rose-400' : 'text-white'} ${className}`}>
      <span aria-hidden>{on ? '♥' : '♡'}</span>{label && <span className="ml-2">{on ? t('В избранном') : t('Хочу посмотреть')}</span>}
    </button>
  );
}
