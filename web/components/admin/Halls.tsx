'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Skeleton, useToast } from '../ui';

type Hall = { id: number; name: string; format: string; seats: number };
type S = { row: string; number: number; category: 'standard' | 'vip' | 'sofa'; x: number; y: number };
const CELL = 30;
const COL = { standard: '#34D399', vip: '#F5C542', sofa: '#F472B6' } as const;
const letter = (i: number) => String.fromCharCode(65 + i);

/** Редактор схемы: клик по месту меняет категорию выбранным инструментом, «Генератор» создаёт сетку ряды × места */
export function Halls() {
  const halls = useQuery({ queryKey: ['a-halls'], queryFn: () => api<Hall[]>('/admin/halls') }); const qc = useQueryClient(); const toast = useToast();
  const [hid, setHid] = useState<number | null>(null);
  useEffect(() => { if (hid == null && halls.data?.length) setHid(halls.data[0].id); }, [halls.data, hid]);
  const [seats, setSeats] = useState<S[]>([]); const [tool, setTool] = useState<'standard' | 'vip' | 'sofa' | 'erase'>('vip');
  const [rows, setRows] = useState(8); const [cols, setCols] = useState(12);
  const [nh, setNh] = useState({ name: '', format: '2D' });
  const layout = useQuery({ queryKey: ['a-layout', hid], enabled: hid != null, queryFn: () => api<S[]>(`/admin/halls/${hid}/layout`) });
  useEffect(() => { if (layout.data) setSeats(layout.data.map(({ row, number, category, x, y }) => ({ row, number, category, x, y }))); }, [layout.data]);
  const create = useMutation({ mutationFn: () => api<Hall>('/admin/halls', { method: 'POST', body: nh }), onSuccess: (h) => { toast('Зал создан — задайте схему и сохраните', 'ok'); setNh({ name: '', format: '2D' }); void qc.invalidateQueries({ queryKey: ['a-halls'] }); setHid(h.id); setSeats([]); }, onError: (e: Error) => toast(e.message) });
  const save = useMutation({ mutationFn: () => api(`/admin/halls/${hid}/layout`, { method: 'PUT', body: { seats } }), onSuccess: () => { toast('Схема сохранена', 'ok'); void qc.invalidateQueries({ queryKey: ['a-halls'] }); }, onError: (e: Error) => toast(e.message) });

  const generate = () => setSeats(Array.from({ length: rows }).flatMap((_, r) => Array.from({ length: cols }, (_, c) => ({ row: letter(r), number: c + 1, category: 'standard' as const, x: c + 1, y: r + 1 }))));
  const click = (s: S) => setSeats((all) => tool === 'erase' ? all.filter((x) => x !== s) : all.map((x) => (x === s ? { ...x, category: tool } : x)));
  const maxX = Math.max(1, ...seats.map((s) => s.x)), maxY = Math.max(1, ...seats.map((s) => s.y));

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
      <aside className="space-y-4">
        <div className="glass p-3"><h3 className="mb-2 text-sm font-semibold">Залы</h3>
          {halls.isLoading ? <Skeleton className="h-20 w-full" /> : <ul className="space-y-1">{halls.data?.map((h) => <li key={h.id}><button onClick={() => setHid(h.id)} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${hid === h.id ? 'bg-accent/30' : 'hover:bg-white/10'}`}>{h.name} <span className="text-xs text-slate-400">· {h.format} · {h.seats}</span></button></li>)}</ul>}</div>
        <form className="glass space-y-2 p-3" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}><h3 className="text-sm font-semibold">Новый зал</h3>
          <input className="input" required placeholder="Название" aria-label="Название зала" value={nh.name} onChange={(e) => setNh({ ...nh, name: e.target.value })} />
          <select className="input" aria-label="Формат" value={nh.format} onChange={(e) => setNh({ ...nh, format: e.target.value })}>{['2D', '3D', 'IMAX', 'VIP'].map((f) => <option key={f}>{f}</option>)}</select>
          <button className="btn-ghost w-full">Создать</button></form>
      </aside>
      <section className="glass p-4">
        {hid == null ? <p className="text-slate-400">Выберите зал слева.</p> : (<>
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <div role="group" aria-label="Инструмент" className="flex gap-1.5">{(['standard', 'vip', 'sofa', 'erase'] as const).map((t) => <button key={t} onClick={() => setTool(t)} aria-pressed={tool === t} className={`chip ${tool === t ? 'chip-on' : ''}`}>{{ standard: 'Стандарт', vip: 'VIP', sofa: 'Диван', erase: 'Убрать место' }[t]}</button>)}</div>
            <div className="ml-auto flex items-end gap-2"><div><label className="label" htmlFor="gr">Рядов</label><input id="gr" type="number" min={1} max={26} className="input !w-20" value={rows} onChange={(e) => setRows(+e.target.value)} /></div>
              <div><label className="label" htmlFor="gc">Мест</label><input id="gc" type="number" min={1} max={30} className="input !w-20" value={cols} onChange={(e) => setCols(+e.target.value)} /></div>
              <button className="btn-ghost" onClick={() => confirm('Заменить текущую схему сеткой?') && generate()}>Генератор</button></div>
          </div>
          <div className="overflow-auto rounded-xl bg-black/20 p-3">
            <svg viewBox={`0 0 ${(maxX + 1) * CELL + 20} ${(maxY + 1) * CELL + 40}`} style={{ minWidth: 360, width: '100%' }} role="group" aria-label="Редактор схемы зала">
              <path d={`M 20 22 Q ${((maxX + 1) * CELL + 20) / 2} 0 ${(maxX + 1) * CELL} 22`} stroke="#22D3EE" strokeWidth="3" fill="none" />
              {seats.map((s) => <rect key={`${s.row}${s.number}`} x={s.x * CELL - (s.category === 'sofa' ? 22 : 11)} y={s.y * CELL + 20 - 10} width={s.category === 'sofa' ? 44 : 22} height={20} rx={6} fill={COL[s.category]} fillOpacity={0.85} onClick={() => click(s)} style={{ cursor: 'pointer' }}><title>{`Ряд ${s.row}, место ${s.number}`}</title></rect>)}
            </svg>
          </div>
          <div className="mt-3 flex items-center justify-between"><p className="text-xs text-slate-400">Мест: {seats.length}. Схему можно менять, пока в зале нет проданных билетов.</p><button className="btn-primary" disabled={!seats.length || save.isPending} onClick={() => save.mutate()}>Сохранить схему</button></div>
        </>)}
      </section>
    </div>
  );
}
