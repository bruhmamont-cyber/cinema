'use client';
import { memo, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';

export type SeatCategory = 'standard' | 'vip' | 'sofa';
export type SeatStatus = 'held' | 'sold' | 'mine';
export type Seat = { id: number; row: string; number: number; category: SeatCategory; x: number; y: number };
export type StatusMap = Record<number, SeatStatus>;

const CELL = 36, PAD = 40;
const COLORS = { free: '#34D399', held: '#FBBF24', sold: '#4B5563', mine: '#7C5CFF', selected: '#7C5CFF' } as const;
const CAT: Record<SeatCategory, string> = { standard: 'Стандарт', vip: 'VIP', sofa: 'Диван для двоих' };
const ST: Record<keyof typeof COLORS, string> = { free: 'свободно', held: 'забронировано', sold: 'занято', mine: 'ваш выбор', selected: 'ваш выбор' };

const SeatNode = memo(function SeatNode({ seat, state, price, cur, onPick, onPreview }: { seat: Seat; state: keyof typeof COLORS; price: number; cur: string; onPick: (id: number) => void; onPreview?: (id: number | null) => void }) {
  const t = useT();
  const clickable = state === 'free' || state === 'selected' || state === 'mine';
  const w = seat.category === 'sofa' ? CELL * 1.8 : CELL * 0.78, h = CELL * 0.72;
  const label = `${t('Ряд {row}, место {n}', { row: seat.row, n: seat.number })}, ${t(CAT[seat.category])}, ${money(price, cur)}, ${t(ST[state])}`;
  return (
    <motion.rect x={seat.x * CELL - w / 2} y={seat.y * CELL - h / 2} width={w} height={h} rx={seat.category === 'sofa' ? 10 : 7}
      fill={COLORS[state]} fillOpacity={state === 'sold' ? 0.45 : state === 'free' ? 0.85 : 1}
      stroke={seat.category === 'vip' ? '#F5C542' : 'rgba(255,255,255,0.25)'} strokeWidth={seat.category === 'vip' ? 2 : 1}
      role="button" tabIndex={clickable ? 0 : -1} aria-label={label} aria-pressed={state === 'selected' || state === 'mine'} aria-disabled={!clickable}
      style={{ cursor: clickable ? 'pointer' : 'not-allowed', transformBox: 'fill-box', transformOrigin: 'center', outline: 'none' }}
      whileHover={clickable ? { scale: 1.12 } : undefined} whileTap={clickable ? { scale: 0.92 } : undefined}
      onClick={() => clickable && onPick(seat.id)}
      onHoverStart={() => onPreview?.(seat.id)} onHoverEnd={() => onPreview?.(null)} onFocus={() => onPreview?.(seat.id)} onBlur={() => onPreview?.(null)}
      onKeyDown={(e) => { if (clickable && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onPick(seat.id); } }}>
      <title>{label}</title>
    </motion.rect>
  );
});

export function SeatMap({ seats, statuses, selected, onToggle, onPreview, prices, currency = '₸' }: {
  seats: Seat[]; statuses: StatusMap; selected: Set<number>; onToggle: (id: number) => void; onPreview?: (id: number | null) => void; prices: Record<string, number>; currency?: string;
}) {
  const t = useT();
  const [zoom, setZoom] = useState(1);
  const { width, height, rows } = useMemo(() => {
    const maxX = Math.max(...seats.map((s) => s.x), 1), maxY = Math.max(...seats.map((s) => s.y), 1);
    const m = new Map<string, { minX: number; y: number }>();
    for (const s of seats) { const r = m.get(s.row); if (!r || s.x < r.minX) m.set(s.row, { minX: s.x, y: s.y }); }
    return { width: (maxX + 1) * CELL + PAD * 2, height: (maxY + 1) * CELL + PAD * 2 + 60, rows: [...m].map(([row, v]) => ({ row, ...v })) };
  }, [seats]);

  const stateOf = (id: number): keyof typeof COLORS => selected.has(id) ? 'selected' : statuses[id] === 'mine' ? 'mine' : statuses[id] === 'sold' ? 'sold' : statuses[id] === 'held' ? 'held' : 'free';
  const cats = [...new Set(seats.map((s) => s.category))];

  return (
    <div className="glass p-4">
      <div className="mb-2 flex items-center justify-between">
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-300" aria-label={t('Легенда')}>
          {(['free', 'held', 'sold', 'selected'] as const).map((s) => (
            <li key={s} className="flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded" style={{ background: COLORS[s] }} aria-hidden />{ST[s]}</li>
          ))}
        </ul>
        <div className="flex gap-2">
          <button type="button" aria-label={t('Уменьшить')} className="btn-ghost !px-3 !py-1" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(1)))}>−</button>
          <button type="button" aria-label={t('Увеличить')} className="btn-ghost !px-3 !py-1" onClick={() => setZoom((z) => Math.min(2, +(z + 0.2).toFixed(1)))}>+</button>
        </div>
      </div>
      <div className="overflow-auto">
        <svg data-keep viewBox={`0 0 ${width} ${height}`} style={{ width: `${zoom * 100}%`, minWidth: 560, display: 'block', margin: '0 auto' }} role="group" aria-label={t('Схема зала')}>
          <path d={`M ${PAD} 34 Q ${width / 2} 6 ${width - PAD} 34`} fill="none" stroke="#22D3EE" strokeWidth={4} strokeLinecap="round" />
          <text x={width / 2} y={56} textAnchor="middle" fill="#94A3B8" fontSize={12}>{t('ЭКРАН')}</text>
          <g transform={`translate(${PAD - CELL / 2}, ${PAD + 40})`}>
            {rows.map((r) => <text key={r.row} x={r.minX * CELL - CELL * 1.15} y={r.y * CELL + 4} textAnchor="end" fill="#94A3B8" fontSize={11}>{r.row}</text>)}
            {seats.map((s) => <SeatNode key={s.id} seat={s} state={stateOf(s.id)} price={prices[s.category] ?? 0} cur={currency} onPick={onToggle} onPreview={onPreview} />)}
          </g>
        </svg>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-white/10 pt-3 text-xs text-slate-300">
        {cats.map((c) => <li key={c}>{CAT[c]}: <b className="text-white">{money(prices[c] ?? 0, currency)}</b></li>)}
      </ul>
    </div>
  );
}
