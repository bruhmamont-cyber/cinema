'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/lib/i18n';
import type { Seat, StatusMap } from './SeatMap';
import type { Hall3D } from '@/lib/hall3d';
import { styleOf } from '@/lib/hallStyle';

/** «Вид из зала»: настоящая 3D-сцена (three.js), камера стоит в глазах зрителя выбранного места. Тяните — можно осмотреться. */
const SW = 0.6, ROW_P = 1.15;

export function SeatView({ seat, seats, statuses, selected, poster, hall: hallName, accent = '#7C5CFF', accent2 = '#22D3EE' }: {
  hall?: string; seat: Seat | null; seats: Seat[]; statuses: StatusMap; selected: Set<number>; poster?: string | null; accent?: string; accent2?: string;
}) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const hall = useRef<Hall3D | null>(null);
  const st = useMemo(() => styleOf(hallName), [hallName]);
  const [failed, setFailed] = useState(false);
  const seatRef = useRef<number | null>(null); seatRef.current = seat?.id ?? null;
  const taken = useMemo(() => new Set(seats.filter((s) => statuses[s.id] === 'sold' || statuses[s.id] === 'held' || selected.has(s.id)).map((s) => s.id)), [seats, statuses, selected]);
  const takenRef = useRef(taken); takenRef.current = taken;

  useEffect(() => {
    if (!host.current || !seats.length) return;
    let dead = false; let inst: Hall3D | null = null;
    import('@/lib/hall3d').then(({ createHall3D }) => {
      if (dead || !host.current) return;
      try {
        inst = createHall3D(host.current, { style: st, seats: seats.map((s) => ({ id: s.id, row: s.row, number: s.number, x: s.x, y: s.y, category: s.category })), poster, accent, accent2, taken: takenRef.current });
        hall.current = inst; if (seatRef.current != null) inst.setSeat(seatRef.current);
      } catch { setFailed(true); }
    }).catch(() => setFailed(true));
    return () => { dead = true; inst?.dispose(); hall.current = null; };
  }, [seats, poster, accent, accent2, st]);
  useEffect(() => { hall.current?.setTaken(taken); }, [taken]);
  useEffect(() => { if (seat) hall.current?.setSeat(seat.id); }, [seat]);

  const m = useMemo(() => {
    if (!seat || !seats.length) return null;
    const xs = seats.map((s) => s.x), minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...seats.map((s) => s.y));
    const sc = ((minX + maxX) / 2) * SW, scrW = Math.max(6, (maxX - minX + 2) * SW * st.scrFactor);
    const D = st.first + (seat.y - minY) * ROW_P, ex = seat.x * SW;
    const angle = (2 * Math.atan(scrW / 2 / D) * 180) / Math.PI, side = (Math.atan((ex - sc) / D) * 180) / Math.PI;
    const verdict: [string, string] = angle > 62 ? ['Слишком близко', 'text-rose-300'] : angle > 46 ? ['Близко, эффект погружения', 'text-amber-300'] : angle >= 28 ? ['Оптимальный обзор', 'text-emerald-300'] : ['Далековато', 'text-amber-300'];
    const sideTxt = Math.abs(side) < 8 ? 'по центру' : Math.abs(side) < 20 ? (side < 0 ? 'чуть левее центра' : 'чуть правее центра') : side < 0 ? 'сильно слева' : 'сильно справа';
    return { D, angle, verdict, sideTxt };
  }, [seat, seats, st]);

  return (
    <section className="glass overflow-hidden" aria-label={t('Вид из зала')}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
        <h2 className="font-display text-lg font-bold">{t('Вид из зала')}</h2>
        {seat && <span className="rounded-lg bg-white/10 px-2.5 py-1 text-sm font-semibold">{t('Ряд {row}, место {n}', { row: seat.row, n: seat.number })}</span>}
      </div>
      <div data-keep className="relative mt-3 aspect-video w-full bg-black">
        <div ref={host} className="absolute inset-0" role="img" aria-label={seat ? `${t('Вид на экран с места')} ${seat.row}${seat.number}` : t('Вид из зала')} />
        {(!seat || failed) && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-slate-300">
            {failed ? t('3D-вид не поддерживается этим браузером') : t('Наведите на место или выберите его — покажем, как будет выглядеть экран из этой точки.')}
          </div>)}
        {seat && !failed && <p className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-slate-300/70 [text-shadow:0_1px_3px_#000]">{t('Тяните — можно осмотреться · двойной клик — сбросить')}</p>}
      </div>
      {m && (
        <>
          <dl className="grid grid-cols-3 gap-px bg-white/10 text-center text-xs">
            <div className="bg-[#0d1020] px-2 py-2.5"><dt className="text-slate-400">{t('До экрана')}</dt><dd className="mt-0.5 text-sm font-bold">{m.D.toFixed(1)} {t('м')}</dd></div>
            <div className="bg-[#0d1020] px-2 py-2.5"><dt className="text-slate-400">{t('Угол экрана')}</dt><dd className="mt-0.5 text-sm font-bold">{Math.round(m.angle)}°</dd></div>
            <div className="bg-[#0d1020] px-2 py-2.5"><dt className="text-slate-400">{t('Положение')}</dt><dd className="mt-0.5 text-sm font-bold">{t(m.sideTxt)}</dd></div>
          </dl>
          <p className="px-4 py-3 text-sm"><b className={m.verdict[1]}>{t(m.verdict[0])}</b> <span className="text-slate-400">· {t('Иллюстрация приблизительная: масштаб и размеры зала условные.')}</span></p>
        </>)}
    </section>
  );
}
