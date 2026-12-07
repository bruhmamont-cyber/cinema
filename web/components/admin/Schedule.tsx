'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { money, nextDays, timeOf } from '@/lib/format';
import { Modal, Skeleton, useToast } from '../ui';

type Show = { id: number; movieId: number; hallId: number; startsAt: string; endsAt: string; language: string; dubbed: boolean; format: string; status: string; title: string; hall: string; sold: number; prices: Record<string, number> };
type Hall = { id: number; name: string; format: string; seats: number };
type Movie = { id: number; title: string; duration_min: number; is_active: boolean };

const START = 9, END = 25; // шкала 09:00–01:00
const PX = 90; // пикселей на час
const toIso = (day: string, minutes: number) => new Date(`${day}T00:00:00+05:00`).getTime() + minutes * 60000;

/** Календарь «залы × время»: сеанс переносится перетаскиванием (в другой зал или на другое время), шаг 5 минут */
export function Schedule() {
  const days = nextDays(14); const [day, setDay] = useState(days[0].key);
  const toast = useToast(); const qc = useQueryClient();
  const from = new Date(`${day}T00:00:00+05:00`).toISOString(), to = new Date(`${day}T00:00:00+05:00`).getTime() + 26 * 3600e3;
  const halls = useQuery({ queryKey: ['a-halls'], queryFn: () => api<Hall[]>('/admin/halls') });
  const movies = useQuery({ queryKey: ['a-movies'], queryFn: () => api<Movie[]>('/admin/movies') });
  const shows = useQuery({ queryKey: ['a-shows', day], queryFn: () => api<Show[]>('/admin/shows', { query: { from, to: new Date(to).toISOString() } }) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['a-shows'] });
  const move = useMutation({
    mutationFn: (v: { id: number; hallId: number; startsAt: string }) => api(`/admin/shows/${v.id}`, { method: 'PATCH', body: { hallId: v.hallId, startsAt: v.startsAt } }),
    onSuccess: () => { toast('Сеанс перенесён, цены пересчитаны по правилам', 'ok'); void refresh(); }, onError: (e: Error) => toast(e.message),
  });
  const drag = useRef<number | null>(null);
  const [edit, setEdit] = useState<Show | null>(null); const [add, setAdd] = useState(false);

  const drop = (e: React.DragEvent, hallId: number) => {
    e.preventDefault(); const id = drag.current; drag.current = null; if (!id) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const minutes = Math.round((((e.clientX - rect.left + (e.currentTarget as HTMLElement).scrollLeft) / PX) * 60 + START * 60) / 5) * 5;
    move.mutate({ id, hallId, startsAt: new Date(toIso(day, minutes)).toISOString() });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="День">{days.map((d) => <button key={d.key} className={`chip shrink-0 ${day === d.key ? 'chip-on' : ''}`} onClick={() => setDay(d.key)}>{d.label} {d.sub}</button>)}</div>
        <button className="btn-primary ml-auto" onClick={() => setAdd(true)}>+ Добавить сеанс</button>
      </div>
      <p className="text-xs text-slate-400">Перетащите сеанс в другой зал или на другое время. Сеансы с проданными билетами переносить нельзя. Время — Алматы (UTC+5), между сеансами автоматически закладывается 20 минут на уборку.</p>
      {shows.data && !shows.data.some((x) => x.status === 'scheduled') && <p className="rounded-xl border border-dashed border-white/15 p-4 text-center text-sm text-slate-400" role="status">На этот день сеансов нет. Выберите другой день или нажмите «Добавить сеанс».</p>}
      {halls.isLoading || shows.isLoading ? <Skeleton className="h-72 w-full" /> : (
        <div className="glass overflow-x-auto">
          <div style={{ width: (END - START) * PX + 140 }}>
            <div className="flex border-b border-white/10 text-xs text-slate-400" style={{ paddingLeft: 140 }}>{Array.from({ length: END - START }, (_, i) => <div key={i} style={{ width: PX }} className="border-l border-white/5 px-1 py-2">{String((START + i) % 24).padStart(2, '0')}:00</div>)}</div>
            {halls.data?.map((h) => (
              <div key={h.id} className="flex border-b border-white/5">
                <div className="w-[140px] shrink-0 p-3 text-sm"><b>{h.name}</b><div className="text-xs text-slate-500">{h.seats} мест</div></div>
                <div className="relative h-20 flex-1 overflow-hidden" style={{ width: (END - START) * PX }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, h.id)}>
                  {Array.from({ length: END - START }, (_, i) => <div key={i} className="absolute top-0 h-full border-l border-white/5" style={{ left: i * PX }} />)}
                  {shows.data?.filter((s) => s.hallId === h.id && s.status === 'scheduled').map((s) => {
                    const st = (new Date(s.startsAt).getTime() - toIso(day, 0)) / 60000, en = (new Date(s.endsAt).getTime() - toIso(day, 0)) / 60000;
                    if (en < START * 60 || st > END * 60) return null;
                    return (
                      <button key={s.id} draggable={s.sold === 0} onDragStart={() => { drag.current = s.id; }} onClick={() => setEdit(s)}
                        className={`absolute top-2 h-16 overflow-hidden rounded-lg border px-2 text-left text-xs transition hover:brightness-125 ${s.sold ? 'border-amber-400/50 bg-amber-400/15' : 'cursor-grab border-accent/60 bg-accent/25'}`}
                        style={{ left: Math.max(0, ((st - START * 60) / 60) * PX), width: Math.max(40, ((en - Math.max(st, START * 60)) / 60) * PX - 2) }} title={`${s.title} · продано ${s.sold}`}>
                        <b className="block truncate">{s.title}</b><span className="text-slate-300">{timeOf(s.startsAt)} · {s.sold} бил.</span>
                      </button>);
                  })}
                </div>
              </div>))}
          </div>
        </div>)}
      {edit && <EditShow show={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); void refresh(); }} />}
      <AddShow open={add} onClose={() => setAdd(false)} movies={movies.data ?? []} halls={halls.data ?? []} day={day} onDone={() => { setAdd(false); void refresh(); }} />
    </div>
  );
}

function AddShow({ open, onClose, movies, halls, day, onDone }: { open: boolean; onClose: () => void; movies: Movie[]; halls: Hall[]; day: string; onDone: () => void }) {
  const toast = useToast();
  const [movieId, setMovieId] = useState(''); const [hallId, setHallId] = useState(''); const [time, setTime] = useState('12:00'); const [lang, setLang] = useState('ru'); const [dubbed, setDubbed] = useState(false);
  const add = useMutation({
    mutationFn: () => api('/admin/shows', { method: 'POST', body: { movieId: +movieId, hallId: +hallId, startsAt: new Date(`${day}T${time}:00+05:00`).toISOString(), language: lang, dubbed } }),
    onSuccess: () => { toast('Сеанс добавлен', 'ok'); onDone(); }, onError: (e: Error) => toast(e.message),
  });
  return (
    <Modal open={open} onClose={onClose} title="Новый сеанс">
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <div><label className="label" htmlFor="am">Фильм</label><select id="am" required className="input" value={movieId} onChange={(e) => setMovieId(e.target.value)}><option value="">—</option>{movies.filter((m) => m.is_active).map((m) => <option key={m.id} value={m.id}>{m.title} ({m.duration_min} мин)</option>)}</select></div>
        <div><label className="label" htmlFor="ah">Зал</label><select id="ah" required className="input" value={hallId} onChange={(e) => setHallId(e.target.value)}><option value="">—</option>{halls.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div>
        <div className="grid grid-cols-3 gap-3"><div><label className="label" htmlFor="at">Начало ({day})</label><input id="at" type="time" step={300} required className="input" value={time} onChange={(e) => setTime(e.target.value)} /></div>
          <div><label className="label" htmlFor="al">Язык</label><select id="al" className="input" value={lang} onChange={(e) => setLang(e.target.value)}><option value="ru">Русский</option><option value="kk">Қазақша</option><option value="en">English</option></select></div>
          <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" checked={dubbed} onChange={(e) => setDubbed(e.target.checked)} />Дубляж</label></div>
        <p className="text-xs text-slate-400">Цены рассчитаются автоматически по правилам ценообразования.</p>
        <button className="btn-primary" disabled={add.isPending}>Создать</button>
      </form>
    </Modal>
  );
}

function EditShow({ show, onClose, onDone }: { show: Show; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const [p, setP] = useState({ standard: show.prices?.standard ?? 0, vip: show.prices?.vip ?? 0, sofa: show.prices?.sofa ?? 0 });
  const save = useMutation({ mutationFn: () => api(`/admin/shows/${show.id}/prices`, { method: 'PUT', body: p }), onSuccess: () => { toast('Цены сохранены', 'ok'); onDone(); }, onError: (e: Error) => toast(e.message) });
  const cancel = useMutation({ mutationFn: () => api(`/admin/shows/${show.id}`, { method: 'DELETE' }), onSuccess: () => { toast('Сеанс отменён', 'ok'); onDone(); }, onError: (e: Error) => toast(e.message) });
  return (
    <Modal open onClose={onClose} title={`${show.title} · ${timeOf(show.startsAt)}`}>
      <p className="text-sm text-slate-400">{show.hall} · {show.format} · продано билетов: {show.sold}</p>
      <div className="mt-4 grid grid-cols-3 gap-3">{(['standard', 'vip', 'sofa'] as const).map((c) => (
        <div key={c}><label className="label" htmlFor={`p-${c}`}>{c === 'standard' ? 'Стандарт' : c === 'vip' ? 'VIP' : 'Диван'}</label>
          <input id={`p-${c}`} type="number" min={0} step={50} className="input" value={p[c]} onChange={(e) => setP({ ...p, [c]: +e.target.value })} /></div>))}</div>
      <p className="mt-1 text-xs text-slate-500">Сейчас: {money(show.prices?.standard ?? 0)} / {money(show.prices?.vip ?? 0)} / {money(show.prices?.sofa ?? 0)}</p>
      <div className="mt-5 flex gap-3"><button className="btn-primary" onClick={() => save.mutate()}>Сохранить цены</button>
        <button className="btn-danger ml-auto" onClick={() => confirm('Отменить сеанс?') && cancel.mutate()}>Отменить сеанс</button></div>
    </Modal>
  );
}
