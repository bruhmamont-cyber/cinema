'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api, type Movie, type ShowLite } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateLong, dayKey, duration, langLabel, money, timeOf } from '@/lib/format';
import { Poster } from '@/components/Poster';
import { Rating } from '@/components/MovieCard';
import { Badge, ErrorBox, Skeleton, useToast } from '@/components/ui';
import { TrailerModal } from '@/components/TrailerModal';
import { VideoPlayer } from '@/components/VideoPlayer';
import { youtubeId } from '@/lib/youtube';
import { useT } from '@/lib/i18n';
import { FavoriteButton } from '@/components/FavoriteButton';
import { Backdrop } from '@/components/Poster';

type Data = { movie: Movie; shows: (ShowLite & { hallId: number; freeSeats: number })[]; reviews: { id: number; author: string; rating: number; body: string; createdAt: string }[]; reviewAvg: number | null; canReview: boolean; hasReviewed: boolean };

export default function MoviePage() {
  const { slug } = useParams<{ slug: string }>(); const t = useT();
  const q = useQuery({ queryKey: ['movie', slug], queryFn: () => api<Data>(`/movies/${slug}`) });
  const [trailer, setTrailer] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  const days = useMemo(() => [...new Set(q.data?.shows.map((s) => dayKey(s.startsAt)) ?? [])], [q.data]);
  const activeDay = day ?? days[0];

  if (q.isLoading) return <div className="space-y-4 pt-8"><Skeleton className="h-80 w-full" /><Skeleton className="h-40 w-full" /></div>;
  if (q.error || !q.data) return <div className="pt-8"><ErrorBox error={q.error ?? new Error(t('Фильм не найден'))} /></div>;
  const { movie: m, shows, reviews, reviewAvg, canReview, hasReviewed } = q.data;

  // сеансы выбранного дня, сгруппированные по формату → залу
  const dayShows = shows.filter((s) => dayKey(s.startsAt) === activeDay);
  const groups = new Map<string, Map<string, typeof dayShows>>();
  for (const s of dayShows) {
    const g = groups.get(s.format) ?? new Map(); const arr = g.get(s.hall) ?? []; arr.push(s); g.set(s.hall, arr); groups.set(s.format, g);
  }

  return (
    <div className="-mx-4 sm:mx-0">
      <section className="relative overflow-hidden sm:rounded-3xl sm:border sm:border-white/10 sm:mt-4">
        <div className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${m.accent}66, #0E1116 65%)` }}>
          {m.trailer_url && !youtubeId(m.trailer_url) ? <VideoPlayer src={m.trailer_url} background className="h-full w-full object-cover opacity-40" /> : (
            <><div className="animate-aurora absolute -left-20 -top-20 h-96 w-96 rounded-full opacity-50 blur-3xl" style={{ background: m.accent }} />
              <div className="animate-aurora absolute -bottom-24 right-0 h-96 w-96 rounded-full opacity-30 blur-3xl [animation-delay:-5s]" style={{ background: m.accent2 }} /><Backdrop url={m.poster_url} /></>)}
          <div className="absolute inset-0 bg-gradient-to-t from-graphite via-graphite/60 to-graphite/20" />
        </div>
        <div className="relative grid gap-8 p-6 sm:p-10 md:grid-cols-[240px_1fr]">
          <div className="mx-auto aspect-[2/3] w-48 overflow-hidden rounded-2xl border border-white/15 shadow-2xl md:w-full"><Poster movie={m} /></div>
          <div>
            <div className="mb-3 flex flex-wrap gap-2"><Badge tone="accent">{m.age_rating}+</Badge>{m.is_premiere && <Badge tone="warn">{t('Премьера')}</Badge>}{m.genres.map((g) => <Badge key={g}>{g}</Badge>)}</div>
            <h1 className="font-display text-4xl font-extrabold sm:text-5xl">{m.title}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-4"><Rating label={t('Кинопоиск')} v={m.rating_kp} /><Rating label="IMDb" v={m.rating_imdb} />
              <span className="text-sm text-slate-400">{duration(m.duration_min)}</span>{m.year && <span className="text-sm text-slate-400">{m.year}</span>}</div>
            <p className="mt-4 max-w-2xl text-slate-300">{m.synopsis}</p>
            <dl className="mt-5 grid max-w-2xl gap-3 text-sm sm:grid-cols-[110px_1fr]">
              <dt className="text-slate-500">{t('Режиссёр')}</dt><dd>{m.director || '—'}</dd>
              <dt className="text-slate-500">{t('В ролях')}</dt><dd>{m.cast_list.join(', ') || '—'}</dd>
            </dl>
            <div className="mt-6 flex flex-wrap items-center gap-3"><button className="btn-primary !px-6 !py-3" onClick={() => setTrailer(true)}>▶ {t('Смотреть трейлер')}</button>
              <FavoriteButton movieId={m.id} label /></div>
          </div>
        </div>
      </section>

      <section className="mt-10 px-4 sm:px-0" aria-labelledby="sessions">
        <h2 id="sessions" className="font-display text-2xl font-extrabold">{t('Сеансы')}</h2>
        {!days.length ? <p className="glass mt-4 p-6 text-slate-400">{t('Ближайших сеансов нет.')}</p> : (
          <>
            <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label={t('Дата сеанса')}>
              {days.map((d) => (
                <button key={d} role="tab" aria-selected={d === activeDay} onClick={() => setDay(d)} className={`chip shrink-0 ${d === activeDay ? 'chip-on' : ''}`}>
                  {dateLong(d + 'T12:00:00+05:00')}
                </button>))}
            </div>
            <div className="mt-4 space-y-4">
              {[...groups].map(([fmt, halls]) => (
                <div key={fmt} className="glass p-4">
                  <div className="mb-3 flex items-center gap-2"><Badge tone="accent">{fmt}</Badge></div>
                  {[...halls].map(([hall, list]) => (
                    <div key={hall} className="mb-3 last:mb-0">
                      <p className="mb-2 text-sm text-slate-400">{hall}</p>
                      <div className="flex flex-wrap gap-2">
                        {list.map((s) => (
                          <Link key={s.id} href={`/shows/${s.id}`} aria-label={`${timeOf(s.startsAt)}, ${langLabel(s.language, s.dubbed)}, ${t('от')} ${s.minPrice} ₸`}
                            className="min-w-[104px] rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-center transition hover:border-accent hover:bg-accent/20 hover:shadow-glow">
                            <div className="text-lg font-bold">{timeOf(s.startsAt)}</div>
                            <div className="text-[11px] text-slate-400">{langLabel(s.language, s.dubbed)}{s.dubbed ? ` · ${t('дубляж')}` : ''}</div>
                            <div className="mt-0.5 text-xs text-neon">{t('от')} {money(s.minPrice ?? 0)}</div>
                            <div className="text-[10px] text-slate-500">{s.freeSeats} {t('мест')}</div>
                          </Link>))}
                      </div>
                    </div>))}
                </div>))}
            </div>
          </>)}
      </section>

      <Reviews movieId={m.id} slug={slug} reviews={reviews} avg={reviewAvg} canReview={canReview} hasReviewed={hasReviewed} />
      <TrailerModal movie={m} open={trailer} onClose={() => setTrailer(false)} />
    </div>
  );
}

function Reviews({ movieId, slug, reviews, avg, canReview, hasReviewed }: { movieId: number; slug: string; reviews: Data['reviews']; avg: number | null; canReview: boolean; hasReviewed: boolean }) {
  const user = useAuth((s) => s.user); const toast = useToast(); const qc = useQueryClient(); const t = useT();
  const [rating, setRating] = useState(8); const [body, setBody] = useState('');
  const send = useMutation({
    mutationFn: () => api(`/movies/${movieId}/reviews`, { method: 'POST', body: { rating, body } }),
    onSuccess: () => { setBody(''); toast(t('Спасибо за отзыв!'), 'ok'); void qc.invalidateQueries({ queryKey: ['movie', slug] }); },
    onError: (e: Error) => toast(e.message),
  });
  return (
    <section className="mt-12 px-4 sm:px-0" aria-labelledby="reviews">
      <div className="flex items-baseline gap-3"><h2 id="reviews" className="font-display text-2xl font-extrabold">{t('Отзывы зрителей')}</h2>
        {avg != null && <span className="text-sm text-slate-400">{t('средняя оценка')} <b className="text-white">{avg.toFixed(1)}</b> {t('из 10')}</span>}</div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {reviews.length === 0 && <p className="glass p-5 text-slate-400">{t('Пока нет отзывов.')}</p>}
        {reviews.map((r) => (
          <article key={r.id} className="glass p-4"><div className="flex items-center justify-between"><b>{r.author}</b><Badge tone={r.rating >= 7 ? 'ok' : 'warn'}>{r.rating}/10</Badge></div><p className="mt-2 text-sm text-slate-300">{r.body}</p></article>))}
      </div>
      <form className="glass mt-6 grid gap-3 p-4 md:max-w-xl" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
        <h3 className="font-semibold">{t('Оставить отзыв')}</h3>
        {!user ? <p className="text-sm text-slate-400"><Link href="/login" className="text-neon underline">{t('Войдите')}</Link>, {t('чтобы оставить отзыв. Отзыв можно написать после посещения сеанса.')}</p>
          : hasReviewed ? <p className="text-sm text-slate-400">{t('Вы уже оставили отзыв на этот фильм. Спасибо!')}</p>
          : !canReview ? <p className="text-sm text-slate-400">{t('Отзыв можно оставить после посещения сеанса на этот фильм: когда билет погашен на входе или сеанс уже закончился.')}</p> : (
          <>
            <div><label className="label" htmlFor="rt">{t('Оценка')}: {rating}</label><input id="rt" type="range" min={1} max={10} value={rating} onChange={(e) => setRating(+e.target.value)} className="w-full accent-[#7C5CFF]" /></div>
            <textarea className="input min-h-24" placeholder={t('Что вам понравилось или не понравилось?')} value={body} onChange={(e) => setBody(e.target.value)} minLength={3} maxLength={2000} required aria-label={t('Текст отзыва')} />
            <button className="btn-primary justify-self-start" disabled={send.isPending}>{t('Отправить')}</button>
          </>)}
      </form>
    </section>
  );
}
