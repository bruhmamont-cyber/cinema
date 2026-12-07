'use client';
import { useT } from '@/lib/i18n';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Suspense, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { ErrorBox, Skeleton, useToast } from '@/components/ui';

type Order = { id: string; status: string; total: number; subtotal: number; discount: number; bonusUsed: number; expiresAt: string; show: { title: string; startsAt: string; hall: string; format: string }; seats?: { row: string; number: number }[] };

function Pay() {
  const t = useT();
  const { id } = useParams<{ id: string }>(); const tk = useSearchParams().get('t') ?? '';
  const router = useRouter(); const toast = useToast();
  const q = useQuery({ queryKey: ['order', id, tk], queryFn: () => api<Order>(`/orders/${id}`, { query: { t: tk } }) });
  const [busy, setBusy] = useState(false); const [left, setLeft] = useState(0);
  const o = q.data;
  useEffect(() => { if (o?.status === 'paid') router.replace(`/orders/${id}?t=${tk}`); }, [o?.status, id, tk, router]);
  useEffect(() => {
    if (!o) return; const tick = () => setLeft(Math.max(0, Math.round((new Date(o.expiresAt).getTime() - Date.now()) / 1000)));
    tick(); const i = setInterval(tick, 1000); return () => clearInterval(i);
  }, [o]);

  const submit = async (result: 'success' | 'fail') => {
    setBusy(true);
    try {
      const r = await api<{ result: string }>(`/payments/mock/${id}`, { method: 'POST', query: { t: tk }, body: { result } });
      if (result === 'success' && (r.result === 'paid' || r.result === 'already')) router.replace(`/orders/${id}?t=${tk}`);
      else if (result === 'success') { toast(t('Оплата прошла, но места уже недоступны. Деньги будут возвращены.')); setBusy(false); }
      else { toast(t('Оплата отклонена. Места освобождены.')); router.replace('/movies'); }
    } catch (e) { toast(e instanceof Error ? e.message : t('Ошибка оплаты')); setBusy(false); }
  };

  if (q.isLoading) return <Skeleton className="mx-auto mt-10 h-96 max-w-xl" />;
  if (q.error || !o) return <div className="pt-10"><ErrorBox error={q.error} /></div>;
  const expired = o.status !== 'pending' || left === 0;
  return (
    <div className="mx-auto max-w-xl pt-10">
      <h1 className="font-display text-2xl font-extrabold">{t('Оплата заказа')}</h1>
      <div className="glass mt-4 p-4 text-sm">
        <p className="font-semibold">{o.show.title} · {o.show.format}</p>
        <p className="text-slate-400">{dateTime(o.show.startsAt)} · {o.show.hall}</p>
        <p className="mt-1 text-slate-300">{o.seats?.map((s) => `${s.row}${s.number}`).join(', ')}</p>
        <p className="mt-3 text-xl font-bold">{money(o.total)}</p>
      </div>
      <div className="glass-strong mt-4 space-y-3 p-4">
        <p className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">{t('Тестовая платёжная форма: эквайринг ещё не подключён, реальные деньги не списываются. После подключения Kaspi/CloudPayments/Stripe эта страница заменяется платёжной страницей провайдера.')}</p>
        <div><label className="label" htmlFor="cn">{t('Номер карты')}</label><input id="cn" className="input font-mono" defaultValue="4242 4242 4242 4242" inputMode="numeric" /></div>
        <div className="grid grid-cols-2 gap-3"><div><label className="label" htmlFor="ex">{t('Срок')}</label><input id="ex" className="input font-mono" defaultValue="12/30" /></div><div><label className="label" htmlFor="cv">CVC</label><input id="cv" className="input font-mono" defaultValue="123" /></div></div>
        {expired ? <p className="text-rose-300">{t('Время оплаты истекло.')}<a className="underline" href="/movies">{t('Выберите места заново')}</a></p> : (
          <>
            <p className="text-center text-xs text-slate-400">{t('Места закреплены ещё на')} {String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}</p>
            <button className="btn-primary w-full !py-3" disabled={busy} onClick={() => submit('success')}>{busy ? t('Обработка…') : `${t('Оплатить')} ${money(o.total)}`}</button>
            <button className="btn-ghost w-full" disabled={busy} onClick={() => submit('fail')}>{t('Имитировать отказ банка')}</button>
          </>)}
      </div>
    </div>
  );
}
export default function PayPage() { return <Suspense><Pay /></Suspense>; }
