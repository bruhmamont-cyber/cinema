'use client';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Badge } from './ui';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';

export type Ticket = { id: string; price: number; status: 'valid' | 'used' | 'refunded'; shortCode: string; row: string; number: number; category: string };

/** QR меняется каждые 30 с: скриншот быстро устаревает, на входе проверяется подпись и окно времени */
export function TicketCard({ t: tk, orderToken, title, when }: { t: Ticket; orderToken?: string; title: string; when: string }) {
  const t = useT();
  const qr = useQuery({
    queryKey: ['qr', tk.id], enabled: tk.status === 'valid', refetchInterval: 20_000, staleTime: 0,
    queryFn: () => api<{ token: string; url: string }>(`/tickets/${tk.id}/qr`, { query: { t: orderToken } }),
  });
  return (
    <article className="glass-strong grid gap-4 p-4 sm:grid-cols-[1fr_auto]" aria-label={`${t('Билет')}: ${t('Ряд {row}, место {n}', { row: tk.row, n: tk.number })}`}>
      <div>
        <div className="flex flex-wrap items-center gap-2"><h3 className="font-display text-lg font-bold">{title}</h3>
          {tk.status === 'used' && <Badge tone="warn">{t('Использован')}</Badge>}{tk.status === 'refunded' && <Badge tone="warn">{t('Возвращён')}</Badge>}</div>
        <p className="mt-1 text-sm text-slate-400">{when}</p>
        <p className="mt-3 text-2xl font-extrabold">{t('Ряд {row}, место {n}', { row: tk.row, n: tk.number })}</p>
        <p className="text-sm text-slate-400">{tk.category === 'vip' ? 'VIP' : tk.category === 'sofa' ? t('Диван для двоих') : t('Стандарт')} · {money(tk.price)}</p>
        <p className="mt-3 font-mono text-sm tracking-widest text-slate-300" aria-label={t('Номер билета')}>{tk.shortCode}</p>
      </div>
      <div className="mx-auto grid h-44 w-44 place-items-center rounded-xl bg-white p-2">
        {tk.status !== 'valid' ? <span className="text-center text-xs font-semibold text-slate-600">{t('QR недоступен')}</span>
          : qr.data ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={qr.data.url} alt={t('QR-код билета')} className="h-full w-full" />
          : <div className="skeleton h-full w-full !bg-slate-200" />}
      </div>
    </article>
  );
}
