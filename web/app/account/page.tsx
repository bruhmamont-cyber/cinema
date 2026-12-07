'use client';
import { useT } from '@/lib/i18n';
import { MatchHint, PasswordInput, PasswordStrength } from '@/components/PasswordInput';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime, money } from '@/lib/format';
import { Badge, ErrorBox, Skeleton, useToast } from '@/components/ui';
import { TicketCard, type Ticket } from '@/components/TicketCard';

type OrderV = { id: string; status: string; total: number; show: { title: string; startsAt: string; hall: string; format: string }; tickets: Ticket[] };
type Loy = { tiers: { name: string; from: number; cashback: number }[]; points: number; spent: number; tier: { name: string; cashback: number; next: { name: string; remaining: number } | null }; history: { delta: number; reason: string; createdAt: string }[] };

export default function Account() {
  const t = useT();
  const { user, ready, setSession } = useAuth(); const router = useRouter(); const toast = useToast(); const qc = useQueryClient();
  useEffect(() => { if (ready && !user) router.replace('/login'); }, [ready, user, router]);
  const orders = useQuery({ queryKey: ['my-orders'], queryFn: () => api<OrderV[]>('/me/orders'), enabled: !!user });
  const loy = useQuery({ queryKey: ['loyalty'], queryFn: () => api<Loy>('/me/loyalty'), enabled: !!user });
  const [name, setName] = useState(''); useEffect(() => setName(user?.name ?? ''), [user]);
  const save = useMutation({ mutationFn: () => api<typeof user>('/me', { method: 'PATCH', body: { name } }), onSuccess: (u) => { toast(t('Сохранено'), 'ok'); if (u) setSession(localStorage.getItem('cinema.token') ?? '', u); } });
  const refund = useMutation({
    mutationFn: (id: string) => api(`/orders/${id}/refund`, { method: 'POST' }),
    onSuccess: () => { toast(t('Возврат оформлен'), 'ok'); void qc.invalidateQueries({ queryKey: ['my-orders'] }); void qc.invalidateQueries({ queryKey: ['loyalty'] }); },
    onError: (e: Error) => toast(e.message),
  });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(iv); }, []);
  if (!user) return <Skeleton className="mt-10 h-64 w-full" />;
  const upcoming = (orders.data ?? []).filter((o) => o.status === 'paid' && new Date(o.show.startsAt).getTime() > Date.now() - 4 * 3600e3);
  const past = (orders.data ?? []).filter((o) => !upcoming.includes(o));
  // напоминание: ближайший оплаченный сеанс в пределах 2 часов (или уже идёт)
  const next = upcoming.map((o) => ({ o, diff: new Date(o.show.startsAt).getTime() - now })).filter((x) => x.diff <= 2 * 3600e3).sort((a, b) => a.diff - b.diff)[0];
  const left = (ms: number) => { const m = Math.max(1, Math.round(ms / 60000)); return m >= 60 ? t('{h} ч {m} мин', { h: Math.floor(m / 60), m: m % 60 }) : t('{m} мин', { m }); };
  return (
    <div className="pt-8">
      <h1 className="font-display text-3xl font-extrabold">{t('Личный кабинет')}</h1>
      <div className="mt-5 grid gap-4 md:grid-cols-[1fr_1fr]">
        <section className="glass p-5"><h2 className="font-semibold">{t('Профиль')}</h2><p className="text-sm text-slate-400">{user.email ?? user.phone}</p>
          <div className="mt-3 flex gap-2"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('Ваше имя')} aria-label={t('Имя')} /><button className="btn-ghost" onClick={() => save.mutate()}>{t('Сохранить')}</button></div></section>
        <section className="glass p-5 md:row-span-2" aria-label={t('Программа лояльности')}>
          {loy.isLoading ? <Skeleton className="h-24 w-full" /> : loy.data && (<>
            <div className="flex items-center justify-between"><h2 className="font-semibold">{t('Статус')}: {loy.data.tier.name}</h2><Badge tone="accent">{t('кешбэк')} {loy.data.tier.cashback}%</Badge></div>
            <p className="mt-2 text-3xl font-extrabold">{money(loy.data.points, t('бонусов'))}</p>
            <p className="text-xs text-slate-400">{t('1 бонус = 1 ₸, можно оплатить до 50% заказа.')} {t('Потрачено всего')}: {money(loy.data.spent)}{loy.data.tier.next && ` · ${t('до статуса')} «${loy.data.tier.next.name}» ${money(loy.data.tier.next.remaining)}`}</p>
            <TierLadder tiers={loy.data.tiers} spent={loy.data.spent} />
            {loy.data.history.length > 0 && <ul className="mt-3 max-h-40 space-y-1 overflow-auto border-t border-white/10 pt-3 text-xs text-slate-400">{loy.data.history.map((h, i) => <li key={i} className="flex justify-between"><span>{h.reason}</span><b className={h.delta > 0 ? 'text-emerald-300' : 'text-rose-300'}>{h.delta > 0 ? '+' : ''}{h.delta}</b></li>)}</ul>}
          </>)}
        </section>
        <PasswordCard />
      </div>
      {next && (
        <div role="status" className="glass-strong mt-6 flex flex-wrap items-center justify-between gap-3 border-neon/40 p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-neon">{next.diff > 0 ? t('Скоро сеанс') : t('Сеанс уже идёт')}</p>
            <p className="mt-1 font-semibold">{next.o.show.title} · {next.o.show.hall}</p>
            <p className="text-sm text-slate-300">{next.diff > 0 ? `${t('Начало через')} ${left(next.diff)}` : t('Если ещё не вошли, поторопитесь: покажите QR-код контролёру.')}{next.diff > 0 && next.diff <= 60 * 60e3 ? ` · ${t('вход уже открыт')}` : ''}</p>
          </div>
          <Link className="btn-primary" href={`/orders/${next.o.id}`}>{t('Открыть билет')}</Link>
        </div>)}
      <h2 className="mt-10 font-display text-2xl font-extrabold">{t('Активные билеты')}</h2>
      {orders.isLoading ? <Skeleton className="mt-4 h-40 w-full" /> : orders.error ? <ErrorBox error={orders.error} /> : upcoming.length === 0 ? <p className="glass mt-4 p-6 text-slate-400">{t('Активных билетов нет.')}{' '}<Link href="/movies" className="text-neon underline">{t('Выбрать фильм')}</Link></p> : (
        <div className="mt-4 space-y-6">{upcoming.map((o) => (
          <div key={o.id} className="space-y-3">
            {o.tickets.map((t) => <TicketCard key={t.id} t={t} title={o.show.title} when={`${dateTime(o.show.startsAt)} · ${o.show.hall}${o.show.hall.includes(o.show.format) ? '' : ' · ' + o.show.format}`} />)}
            <div className="flex gap-2"><Link className="btn-ghost" href={`/orders/${o.id}`}>{t('Открыть заказ и PDF')}</Link><button className="btn-ghost" onClick={() => confirm('Вернуть все билеты заказа?') && refund.mutate(o.id)}>{t('Вернуть')}</button></div>
          </div>))}</div>)}
      {past.length > 0 && (<><h2 className="mt-10 font-display text-xl font-bold">{t('История покупок')}</h2>
        <ul className="mt-3 divide-y divide-white/10 glass">{past.map((o) => (
          <li key={o.id} className="flex items-center justify-between p-4 text-sm"><span><b>{o.show.title}</b> <span className="text-slate-400">· {dateTime(o.show.startsAt)}</span></span>
            <span className="flex items-center gap-3"><Badge tone={o.status === 'refunded' ? 'warn' : 'default'}>{o.status === 'refunded' ? t('возврат') : t('просмотрен')}</Badge>{money(o.total)}</span></li>))}</ul></>)}
    </div>
  );
}

function PasswordCard() {
  const t = useT();
  const toast = useToast();
  const { user, setSession } = useAuth();
  const has = user?.hasPassword !== false; // у входивших по SMS/Telegram пароля может ещё не быть
  const [cur, setCur] = useState(''); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [busy, setBusy] = useState(false);
  const can = pw.length >= 8 && pw === pw2 && (!has || cur.length > 0);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!can) return; setBusy(true);
    try {
      const r = await api<{ token: string; user: NonNullable<typeof user> }>('/me/password', { method: 'POST', body: { current: has ? cur : undefined, password: pw } });
      setSession(r.token, r.user); // новый токен: эта вкладка остаётся в аккаунте, остальные устройства выйдут
      toast(t('Пароль изменён. На других устройствах потребуется войти заново.'), 'ok'); setCur(''); setPw(''); setPw2('');
    } catch (err) { toast(err instanceof Error ? err.message : t('Ошибка')); }
    finally { setBusy(false); }
  };
  return (
    <section className="glass p-5" aria-label={t('Смена пароля')}>
      <h2 className="font-semibold">{has ? t('Смена пароля') : t('Задать пароль')}</h2>
      {!has && <p className="text-xs text-slate-400">{t('Вы входили по SMS или Telegram, пароля пока нет. Задайте его, чтобы входить по email.')}</p>}
      <form className="mt-3 space-y-3" onSubmit={submit}>
        {has && <div><label className="label" htmlFor="cp">{t('Текущий пароль')}</label><PasswordInput id="cp" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" required />
          <Link href="/forgot" className="mt-1 inline-block text-xs text-neon hover:underline">{t('Забыли пароль?')}</Link></div>}
        <div><label className="label" htmlFor="nw">{t('Новый пароль (от 8 символов)')}</label><PasswordInput id="nw" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /><PasswordStrength value={pw} /></div>
        <div><label className="label" htmlFor="nw2">{t('Повторите пароль')}</label><PasswordInput id="nw2" required minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /><MatchHint a={pw} b={pw2} /></div>
        <button className="btn-primary" disabled={busy || !can}>{busy ? t('Сохраняем…') : t('Сохранить пароль')}</button>
      </form>
    </section>
  );
}

function TierLadder({ tiers, spent }: { tiers: Loy['tiers']; spent: number }) {
  const t = useT();
  if (!tiers?.length) return null;
  const idx = tiers.reduce((a, x, i) => (spent >= x.from ? i : a), 0);
  const cur = tiers[idx]; const nxt = tiers[idx + 1];
  const pct = nxt ? Math.min(100, Math.round(((spent - cur.from) / (nxt.from - cur.from)) * 100)) : 100;
  return (
    <div className="mt-4">
      <div className="h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t('Прогресс до следующего статуса')}>
        <div className="h-full rounded-full bg-gradient-to-r from-neon to-fuchsia-500 transition-all" style={{ width: `${pct}%` }} />
      </div>
      <ol className="mt-3 space-y-1.5 text-sm">
        {tiers.map((x, i) => (
          <li key={x.name} className={`flex items-center justify-between rounded-lg px-3 py-1.5 ${i === idx ? 'bg-neon/15 text-white ring-1 ring-neon/40' : i < idx ? 'text-slate-300' : 'text-slate-500'}`}>
            <span>{i < idx ? '✓ ' : i === idx ? '● ' : '○ '}{x.name}</span>
            <span className="text-xs">{x.from ? `${t('от')} ${x.from.toLocaleString('ru-RU')} ₸` : t('старт')} · {x.cashback}%</span>
          </li>))}
      </ol>
    </div>);
}
