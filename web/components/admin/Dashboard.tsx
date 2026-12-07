'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { ErrorBox, Skeleton } from '../ui';

type A = { summary: { revenue: number; orders: number; tickets: number }; byDay: { day: string; revenue: number; orders: number }[]; topMovies: { id: number; title: string; tickets: number; revenue: number }[]; occupancy: { hall: string; shows: number; occupancy: number }[]; byHour: { hour: number; tickets: number }[] };

const tz = 'Asia/Almaty';
const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d); // YYYY-MM-DD
const dayLabel = (k: string) => new Date(`${k}T12:00:00+05:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: tz }).replace('.', '');
const short = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}М` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}к` : String(n));

function Bars({ data, label, fmt = (n: number) => String(n), values = true }: { data: { k: string; l: string; v: number }[]; label: string; fmt?: (n: number) => string; values?: boolean }) {
  const max = Math.max(1, ...data.map((d) => d.v)); const H = 170, TOP = 18, bw = Math.max(18, Math.min(64, 760 / Math.max(1, data.length)));
  const W = bw * data.length; const every = Math.ceil(data.length / 14); const showVal = values && data.length <= 16;
  return (
    <svg viewBox={`0 0 ${W} ${H + TOP + 22}`} role="img" aria-label={label} className="w-full" style={{ maxHeight: 280 }}>
      <line x1={0} x2={W} y1={TOP + H} y2={TOP + H} stroke="rgba(255,255,255,.12)" />
      {data.map((d, i) => { const h = (d.v / max) * H; return (
        <g key={d.k}>
          <rect x={i * bw + bw * 0.18} y={TOP + H - Math.max(h, d.v ? 2 : 0)} width={bw * 0.64} height={Math.max(h, d.v ? 2 : 0)} rx={4} fill="#7C5CFF" fillOpacity={d.v ? 0.9 : 0.15}><title>{`${d.l}: ${fmt(d.v)}`}</title></rect>
          {showVal && d.v > 0 && <text x={i * bw + bw / 2} y={TOP + H - h - 5} textAnchor="middle" fontSize="10" fill="#CBD5E1">{short(d.v)}</text>}
          {i % every === 0 && <text x={i * bw + bw / 2} y={TOP + H + 15} textAnchor="middle" fontSize="10" fill="#94A3B8">{d.l}</text>}
        </g>); })}
    </svg>
  );
}

export function Dashboard() {
  const [days, setDays] = useState(30);
  const q = useQuery({ queryKey: ['admin', 'analytics', days], queryFn: () => api<A>('/admin/analytics', { query: { days } }) });
  if (q.isLoading) return <Skeleton className="h-96 w-full" />;
  if (q.error || !q.data) return <ErrorBox error={q.error} />;
  const a = q.data;
  // полный ряд дней за период: дни без продаж показываем нулями, иначе график вводит в заблуждение
  const rev = new Map(a.byDay.map((d) => [d.day.slice(0, 10), d.revenue]));
  const dayData = Array.from({ length: days }, (_, i) => { const k = dayKey(new Date(Date.now() - (days - 1 - i) * 86400000)); return { k, l: dayLabel(k), v: rev.get(k) ?? 0 }; });
  const hrs = new Map(a.byHour.map((h) => [h.hour, h.tickets]));
  const hourData = Array.from({ length: 15 }, (_, i) => i + 9).map((h) => ({ k: String(h), l: `${String(h).padStart(2, '0')}:00`, v: hrs.get(h) ?? 0 }));
  const avg = a.summary.orders ? Math.round(a.summary.revenue / a.summary.orders) : 0;
  return (
    <div className="space-y-5">
      <div className="flex gap-2" role="group" aria-label="Период">{[7, 30, 90].map((d) => <button key={d} className={`chip ${days === d ? 'chip-on' : ''}`} onClick={() => setDays(d)}>{d} дней</button>)}</div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[['Выручка', money(a.summary.revenue)], ['Заказов', a.summary.orders], ['Билетов', a.summary.tickets], ['Средний чек', money(avg)]].map(([l, v]) => (
          <div key={l as string} className="glass p-5"><p className="label">{l}</p><p className="text-3xl font-extrabold">{v}</p></div>))}
      </div>
      <section className="glass p-5"><h3 className="mb-2 font-semibold">Выручка по дням</h3><Bars data={dayData} label="Выручка по дням" fmt={money} />{!a.byDay.length && <p className="mt-2 text-sm text-slate-400">За период нет оплаченных заказов.</p>}</section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="glass p-5"><h3 className="mb-3 font-semibold">Топ фильмов</h3>
          <ol className="space-y-2 text-sm">{a.topMovies.map((m, i) => <li key={m.id} className="flex justify-between"><span>{i + 1}. {m.title}</span><span className="text-slate-400">{m.tickets} бил. · {money(m.revenue)}</span></li>)}{!a.topMovies.length && <li className="text-slate-400">Нет данных</li>}</ol></section>
        <section className="glass p-5"><h3 className="mb-3 font-semibold">Заполняемость залов (прошедшие сеансы)</h3>
          <ul className="space-y-3 text-sm">{a.occupancy.map((h) => <li key={h.hall}><div className="flex justify-between"><span>{h.hall}</span><span className="text-slate-400">{h.occupancy}% · {h.shows} сеансов</span></div>
            <div className="mt-1 h-2 rounded bg-white/10"><div className="h-2 rounded bg-neon" style={{ width: `${Math.min(100, h.occupancy)}%` }} /></div></li>)}</ul></section>
      </div>
      <section className="glass p-5"><h3 className="mb-2 font-semibold">Билеты по времени начала сеанса</h3><Bars data={hourData} label="Билеты по часам" />{!a.byHour.length && <p className="mt-2 text-sm text-slate-400">Нет данных.</p>}</section>
    </div>
  );
}
