'use client';
import { useT } from '@/lib/i18n';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Suspense } from 'react';
import { api, downloadFile } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { ErrorBox, Skeleton, useToast } from '@/components/ui';
import { TicketCard, type Ticket } from '@/components/TicketCard';

type Order = { id: string; status: string; email: string; total: number; show: { title: string; startsAt: string; hall: string; format: string }; tickets: Ticket[] };

function OrderView() {
  const t = useT();
  const { id } = useParams<{ id: string }>(); const tk = useSearchParams().get('t') ?? undefined;
  const toast = useToast(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['order-view', id, tk], staleTime: 0, queryFn: () => api<Order>(`/orders/${id}`, { query: { t: tk } }) });
  const refund = useMutation({
    mutationFn: () => api<{ refunded: number }>(`/orders/${id}/refund`, { method: 'POST', query: { t: tk } }),
    onSuccess: (r) => { toast(`${t('Возврат оформлен')}: ${money(r.refunded)}`, 'ok'); void qc.invalidateQueries({ queryKey: ['order-view', id, tk] }); },
    onError: (e: Error) => toast(e.message),
  });
  const pdf = useMutation({
    mutationFn: () => downloadFile(`/orders/${id}/pdf`, `tickets-${String(id).slice(0, 8)}.pdf`, { t: tk }),
    onSuccess: () => toast(t('PDF сохранён'), 'ok'),
    onError: (e: Error) => toast(e.message),
  });
  if (q.isLoading) return <Skeleton className="mx-auto mt-10 h-64 max-w-3xl" />;
  if (q.error || !q.data) return <div className="pt-10"><ErrorBox error={q.error} /></div>;
  const o = q.data; const paid = o.status === 'paid';
  return (
    <div className="mx-auto max-w-3xl pt-10">
      {paid && <div className="glass mb-6 border-emerald-400/30 p-5"><h1 className="font-display text-2xl font-extrabold">{t('Оплата прошла — билеты готовы 🎉')}</h1>
        <p className="mt-1 text-sm text-slate-300">{t('Копия отправлена на')} {o.email}. {t('Покажите QR-код на входе: он обновляется каждые 30 секунд.')}</p></div>}
      {o.status === 'refunded' && <h1 className="mb-6 font-display text-2xl font-extrabold">{t('Заказ возвращён')}</h1>}
      {o.status === 'pending' && <h1 className="mb-6 font-display text-2xl font-extrabold">{t('Заказ ожидает оплаты ·')}<Link className="text-neon underline" href={`/pay/${o.id}?t=${tk}`}>{t('перейти к оплате')}</Link></h1>}
      <div className="space-y-4">{o.tickets.map((tick) => <TicketCard key={tick.id} t={tick} orderToken={tk} title={o.show.title} when={`${dateTime(o.show.startsAt)} · ${o.show.hall}${o.show.hall.includes(o.show.format) ? '' : ' · ' + o.show.format}`} />)}</div>
      {(paid || o.status === 'refunded') && (
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" className="btn-primary" disabled={pdf.isPending} onClick={() => pdf.mutate()}>{pdf.isPending ? t('Готовим PDF…') : t('Скачать PDF')}</button>
          {paid && <button className="btn-ghost" disabled={refund.isPending} onClick={() => confirm('Вернуть все билеты этого заказа?') && refund.mutate()}>{t('Вернуть билеты')}</button>}
          <Link className="btn-ghost" href="/movies">{t('В афишу')}</Link>
        </div>)}
      <p className="mt-4 text-xs text-slate-500">{t('Apple Wallet и Google Wallet требуют сертификатов издателя и подключаются отдельно — см. README.')}</p>
      {!tk && <p className="mt-2 text-xs text-slate-500">{t('Ссылка на этот заказ есть в письме. Не передавайте её другим людям.')}</p>}
    </div>
  );
}
export default function OrderPage() { return <Suspense><OrderView /></Suspense>; }
