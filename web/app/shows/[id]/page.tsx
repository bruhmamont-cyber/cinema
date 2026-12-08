'use client';
import { useT } from '@/lib/i18n';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { sessionId, useAuth } from '@/lib/auth';
import { dateLong, langLabel, money, timeOf } from '@/lib/format';
import { useSeatStatuses } from '@/lib/useSeats';
import { SeatView } from '@/components/SeatView';
import { SeatMap, type Seat, type StatusMap } from '@/components/SeatMap';
import { Badge, ErrorBox, Skeleton, useToast } from '@/components/ui';

type Show = { posterUrl?: string | null; accent?: string; accent2?: string; id: number; startsAt: string; format: string; language: string; dubbed: boolean; hall: string; title: string; slug: string; ageRating: number; prices: Record<string, number>; status: string };
const MAX = 8;

export default function ShowPage() {
  const t = useT();
  const showId = Number(useParams<{ id: string }>().id);
  const router = useRouter(); const toast = useToast();
  const user = useAuth((s) => s.user);
  const [sid, setSid] = useState('');
  useEffect(() => setSid(sessionId()), []);

  const show = useQuery({ queryKey: ['show', showId], queryFn: () => api<Show>(`/shows/${showId}`) });
  const seatsQ = useQuery({
    queryKey: ['seats', showId, sid], enabled: !!sid, staleTime: 0,
    queryFn: async () => ({ ...(await api<{ seats: Seat[]; statuses: StatusMap }>(`/shows/${showId}/seats`, { query: { sessionId: sid } })), hold: await api<{ remainingSec: number }>(`/shows/${showId}/holds`, { query: { sessionId: sid } }) }),
  });
  const { statuses, online } = useSeatStatuses(showId, sid, seatsQ.data?.statuses);

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [deadline, setDeadline] = useState<number | null>(null);
  const [left, setLeft] = useState(0);
  const seeded = useRef(false);

  // после загрузки подхватываем свои брони (например, после перезагрузки страницы)
  useEffect(() => {
    if (!seatsQ.data || seeded.current) return;
    seeded.current = true;
    const mine = Object.entries(seatsQ.data.statuses).filter(([, v]) => v === 'mine').map(([k]) => Number(k));
    if (mine.length) { setSelected(new Set(mine)); setDeadline(Date.now() + seatsQ.data.hold.remainingSec * 1000); }
  }, [seatsQ.data]);

  // место ушло к другому — убираем из корзины
  useEffect(() => {
    setSelected((s) => {
      const lost = [...s].filter((id) => statuses[id] === 'sold' || statuses[id] === 'held');
      if (!lost.length) return s;
      toast(t('Одно из выбранных мест занято другим зрителем')); const n = new Set(s); lost.forEach((id) => n.delete(id)); return n;
    });
  }, [statuses, toast]);

  // таймер брони
  useEffect(() => {
    if (!deadline) { setLeft(0); return; }
    const tick = () => {
      const l = Math.max(0, Math.round((deadline - Date.now()) / 1000)); setLeft(l);
      if (l === 0) { setSelected(new Set()); setDeadline(null); toast(t('Время брони истекло — выберите места заново')); }
    };
    tick(); const iv = setInterval(tick, 1000); return () => clearInterval(iv);
  }, [deadline, toast]);

  // запросы на изменение брони выполняются строго по очереди
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const sync = useCallback((ids: number[]) => {
    chain.current = chain.current.then(async () => {
      try {
        const r = await api<{ heldUntil: number | null }>(`/shows/${showId}/holds`, { method: 'PUT', body: { sessionId: sid, seatIds: ids } });
        setDeadline(r.heldUntil);
      } catch (e) {
        toast(e instanceof ApiError ? e.message : t('Не удалось забронировать место'));
        const fresh = await api<{ statuses: StatusMap }>(`/shows/${showId}/seats`, { query: { sessionId: sid } }).catch(() => null);
        if (fresh) setSelected(new Set(Object.entries(fresh.statuses).filter(([, v]) => v === 'mine').map(([k]) => Number(k))));
      }
    });
  }, [showId, sid, toast]);

  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const i = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(i); }, []);
  const started = !!show.data && now != null && new Date(show.data.startsAt).getTime() <= now;
  const toggle = (id: number) => {
    if (started) return toast(t('Сеанс уже начался — выбор мест недоступен'));
    if (statuses[id] === 'sold' || (statuses[id] === 'held')) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else { if (next.size >= MAX) return toast(t('Не более {n} мест за заказ', { n: MAX })); next.add(id); }
    setSelected(next); sync([...next]); if (next.has(id)) setLastPick(id);
  };

  const seats = seatsQ.data?.seats ?? [];
  const [preview, setPreview] = useState<number | null>(null);
  const [lastPick, setLastPick] = useState<number | null>(null);
  const chosen = useMemo(() => seats.filter((s) => selected.has(s.id)), [seats, selected]);
  const subtotal = chosen.reduce((s, x) => s + (show.data?.prices[x.category] ?? 0), 0);

  // промокод и бонусы
  const [promo, setPromo] = useState(''); const [discount, setDiscount] = useState(0); const [promoOk, setPromoOk] = useState('');
  const [useBonus, setUseBonus] = useState(false); const [email, setEmail] = useState(''); const [busy, setBusy] = useState(false);
  const loy = useQuery({ queryKey: ['loyalty'], queryFn: () => api<{ points: number }>('/me/loyalty'), enabled: !!user });
  useEffect(() => { if (user?.email) setEmail(user.email); }, [user]);
  useEffect(() => { setDiscount(0); setPromoOk(''); }, [subtotal]);
  const bonus = useBonus ? Math.min(loy.data?.points ?? 0, Math.floor((subtotal - discount) * 0.5)) : 0;
  const total = Math.max(0, subtotal - discount - bonus);

  const applyPromo = async () => {
    try { const r = await api<{ discount: number }>('/promocodes/validate', { method: 'POST', body: { code: promo, subtotal } }); setDiscount(r.discount); setPromoOk(`${t('Скидка')} ${money(r.discount)}`); }
    catch (e) { setDiscount(0); setPromoOk(''); toast(e instanceof Error ? e.message : t('Промокод не подошёл')); }
  };
  const pay = async () => {
    setBusy(true);
    try {
      const o = await api<{ payUrl: string }>('/orders', { method: 'POST', body: { showId, sessionId: sid, seatIds: [...selected], email: email || undefined, promo: promoOk ? promo : undefined, useBonus: bonus || undefined } });
      router.push(o.payUrl);
    } catch (e) { toast(e instanceof Error ? e.message : t('Не удалось создать заказ')); setBusy(false); }
  };

  if (show.error) return <div className="pt-8"><ErrorBox error={show.error} /></div>;
  const s = show.data;
  const mm = String(Math.floor(left / 60)).padStart(2, '0'), ss = String(left % 60).padStart(2, '0');

  return (
    <div className="pt-8">
      <nav className="text-sm text-slate-400"><Link href="/movies" className="hover:text-white">{t('Афиша')}</Link> / {s ? <Link href={`/movies/${s.slug}`} className="hover:text-white">{s.title}</Link> : '…'} / Выбор мест</nav>
      {!s ? <Skeleton className="mt-4 h-20 w-full" /> : (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="font-display text-3xl font-extrabold">{s.title}</h1>
          <Badge tone="accent">{s.format}</Badge><Badge>{s.ageRating}+</Badge>
          <span className="text-slate-300">{dateLong(s.startsAt)}, {timeOf(s.startsAt)} · {s.hall} · {langLabel(s.language, s.dubbed)}</span>
        </div>)}
      {s?.status === 'cancelled' && <p className="glass mt-4 border-rose-400/40 p-4 text-rose-200">{t('Этот сеанс отменён.')}</p>}

      {started && s?.status !== 'cancelled' && <p className="glass mt-4 border-amber-400/40 p-4 text-amber-200">{t('Сеанс уже начался или прошёл — выбрать места нельзя. Выберите другой сеанс.')}</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          {seatsQ.isLoading || !s ? <Skeleton className="h-96 w-full" /> : seatsQ.error ? <ErrorBox error={seatsQ.error} retry={() => seatsQ.refetch()} />
            : <SeatMap seats={seats} statuses={statuses} selected={selected} onToggle={toggle} onPreview={setPreview} prices={s.prices} />}
          {s && seats.length > 0 && (() => {
            const id = preview ?? lastPick;
            return <div className="mt-4"><SeatView hall={s.hall} seat={seats.find((x) => x.id === id) ?? null} seats={seats} statuses={statuses} selected={selected} poster={s.posterUrl} accent={s.accent} accent2={s.accent2} /></div>;
          })()}
          <p className="mt-2 text-xs text-slate-500">{online ? t('● Схема обновляется в реальном времени') : t('○ Нет соединения, статусы мест могут быть устаревшими')}</p>
        </div>

        <aside className="glass-strong h-fit space-y-4 p-4 lg:sticky lg:top-20" aria-label={t('Ваш заказ')}>
          <div className="flex items-center justify-between"><h2 className="font-display text-lg font-bold">{t('Ваш заказ')}</h2>
            {left > 0 && <span className={`rounded-lg px-2 py-1 text-sm font-mono ${left < 60 ? 'bg-rose-500/25 text-rose-200' : 'bg-white/10'}`} aria-live="off" title={t('Время, на которое места закреплены за вами')}>⏱ {mm}:{ss}</span>}</div>
          {chosen.length === 0 ? <p className="text-sm text-slate-400">{t('Выберите места на схеме. Они закрепляются за вами на 10 минут.')}</p> : (
            <ul className="space-y-1.5 text-sm">
              {chosen.map((c) => (
                <li key={c.id} className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                  <span>{t('Ряд {row}, место {n}', { row: c.row, n: c.number })} <span className="text-xs text-slate-400">{c.category === 'vip' ? 'VIP' : c.category === 'sofa' ? t('диван') : ''}</span></span>
                  <span className="flex items-center gap-2"><b>{money(s?.prices[c.category] ?? 0)}</b><button className="text-slate-400 hover:text-white" aria-label={`${t('Убрать место')} ${c.row}${c.number}`} onClick={() => toggle(c.id)}>✕</button></span>
                </li>))}
            </ul>)}
          {chosen.length > 0 && (
            <>
              {!user?.email && <div><label className="label" htmlFor="em">{t('Email для билетов')}</label><input id="em" type="email" className="input" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>}
              <div><label className="label" htmlFor="pr">{t('Промокод')}</label>
                <div className="flex gap-2"><input id="pr" className="input" placeholder="WELCOME10" value={promo} onChange={(e) => setPromo(e.target.value)} /><button className="btn-ghost" onClick={applyPromo} disabled={!promo}>{t('Ок')}</button></div>
                {promoOk && <p className="mt-1 text-xs text-emerald-300">{promoOk}</p>}</div>
              {user && (loy.data?.points ?? 0) > 0 && (
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={useBonus} onChange={(e) => setUseBonus(e.target.checked)} className="accent-[#7C5CFF]" />
                  {t('Списать бонусы (доступно {sum}, до 50% суммы)', { sum: money(loy.data!.points, 'б.') })}</label>)}
              <dl className="space-y-1 border-t border-white/10 pt-3 text-sm">
                <div className="flex justify-between text-slate-400"><dt>{t('Билеты ({n})', { n: chosen.length })}</dt><dd>{money(subtotal)}</dd></div>
                {discount > 0 && <div className="flex justify-between text-emerald-300"><dt>{t('Промокод')}</dt><dd>−{money(discount)}</dd></div>}
                {bonus > 0 && <div className="flex justify-between text-emerald-300"><dt>{t('Бонусы')}</dt><dd>−{money(bonus)}</dd></div>}
                <div className="flex justify-between pt-1 text-lg font-bold"><dt>{t('Итого')}</dt><dd>{money(total)}</dd></div>
              </dl>
              <button className="btn-primary w-full !py-3" onClick={pay} disabled={busy || (!user?.email && !/^\S+@\S+\.\S+$/.test(email))}>{busy ? t('Создаём заказ…') : t('Перейти к оплате · {sum}', { sum: money(total) })}</button>
            </>)}
        </aside>
      </div>
    </div>
  );
}
