'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { Skeleton, useToast } from '../ui';

const DAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

export function Pricing() {
  const q = useQuery({ queryKey: ['a-pricing'], queryFn: () => api<{ base: Record<string, number>; rules: any[] }>('/admin/pricing') }); const qc = useQueryClient(); const toast = useToast();
  const [r, setR] = useState({ name: '', weekdays: [] as number[], time_from: '', time_to: '', hall_format: '', multiplier: 1.2 });
  const inv = () => qc.invalidateQueries({ queryKey: ['a-pricing'] });
  const add = useMutation({ mutationFn: () => api('/admin/pricing', { method: 'POST', body: { name: r.name, weekdays: r.weekdays.length ? r.weekdays : null, time_from: r.time_from || null, time_to: r.time_to || null, hall_format: r.hall_format || null, multiplier: r.multiplier } }), onSuccess: () => { toast('Правило добавлено', 'ok'); void inv(); }, onError: (e: Error) => toast(e.message) });
  const del = useMutation({ mutationFn: (id: number) => api(`/admin/pricing/${id}`, { method: 'DELETE' }), onSuccess: () => void inv() });
  const reprice = useMutation({ mutationFn: () => api<{ updated: number }>('/admin/shows/reprice', { method: 'POST' }), onSuccess: (x) => toast(`Цены пересчитаны у ${x.updated} сеансов (без проданных билетов)`, 'ok') });
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="glass p-5"><h3 className="font-semibold">Динамическое ценообразование</h3>
        <p className="mt-1 text-sm text-slate-400">Базовые цены: стандарт {money(q.data!.base.standard)}, VIP {money(q.data!.base.vip)}, диван {money(q.data!.base.sofa)}. Подходящие правила перемножаются; округление до 50 ₸.</p>
        <ul className="mt-4 space-y-2 text-sm">{q.data!.rules.map((x) => (
          <li key={x.id} className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2"><span>{x.name} <span className="text-xs text-slate-400">×{x.multiplier}</span></span><button className="text-slate-400 hover:text-rose-300" aria-label={`Удалить правило ${x.name}`} onClick={() => del.mutate(x.id)}>✕</button></li>))}</ul>
        <button className="btn-primary mt-4" onClick={() => confirm('Пересчитать цены всех будущих сеансов без проданных билетов?') && reprice.mutate()}>Применить правила к расписанию</button></section>
      <form className="glass space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}><h3 className="font-semibold">Новое правило</h3>
        <input className="input" required placeholder="Например: Вечер воскресенья +10%" aria-label="Название правила" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} />
        <div><span className="label">Дни недели (пусто = любой)</span><div className="flex flex-wrap gap-1.5">{DAYS.map((d, i) => <button type="button" key={d} aria-pressed={r.weekdays.includes(i)} className={`chip ${r.weekdays.includes(i) ? 'chip-on' : ''}`} onClick={() => setR({ ...r, weekdays: r.weekdays.includes(i) ? r.weekdays.filter((x) => x !== i) : [...r.weekdays, i] })}>{d}</button>)}</div></div>
        <div className="grid grid-cols-3 gap-3"><div><label className="label" htmlFor="tf">С</label><input id="tf" type="time" className="input" value={r.time_from} onChange={(e) => setR({ ...r, time_from: e.target.value })} /></div>
          <div><label className="label" htmlFor="tt">До</label><input id="tt" type="time" className="input" value={r.time_to} onChange={(e) => setR({ ...r, time_to: e.target.value })} /></div>
          <div><label className="label" htmlFor="hf">Формат</label><select id="hf" className="input" value={r.hall_format} onChange={(e) => setR({ ...r, hall_format: e.target.value })}><option value="">Любой</option>{['2D', '3D', 'IMAX', 'VIP'].map((f) => <option key={f}>{f}</option>)}</select></div></div>
        <div><label className="label" htmlFor="mu">Множитель цены</label><input id="mu" type="number" step={0.05} min={0.1} max={5} className="input" value={r.multiplier} onChange={(e) => setR({ ...r, multiplier: +e.target.value })} /></div>
        <button className="btn-primary">Добавить</button></form>
    </div>
  );
}

export function Promos() {
  const q = useQuery({ queryKey: ['a-promos'], queryFn: () => api<any[]>('/admin/promocodes') }); const qc = useQueryClient(); const toast = useToast();
  const [p, setP] = useState({ code: '', type: 'percent', value: 10, usage_limit: '' });
  const inv = () => qc.invalidateQueries({ queryKey: ['a-promos'] });
  const add = useMutation({ mutationFn: () => api('/admin/promocodes', { method: 'POST', body: { code: p.code, type: p.type, value: p.value, usage_limit: p.usage_limit ? +p.usage_limit : null } }), onSuccess: () => { toast('Промокод создан', 'ok'); setP({ ...p, code: '' }); void inv(); }, onError: (e: Error) => toast(e.message) });
  const tog = useMutation({ mutationFn: (x: any) => api(`/admin/promocodes/${x.id}`, { method: 'PATCH', body: { is_active: !x.is_active } }), onSuccess: () => void inv() });
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <div className="glass overflow-x-auto">{q.isLoading ? <Skeleton className="h-40" /> : <table className="w-full text-left text-sm"><thead className="text-xs uppercase text-slate-400"><tr><th className="p-3">Код</th><th>Скидка</th><th>Использован</th><th>Статус</th></tr></thead>
        <tbody>{q.data?.map((x) => <tr key={x.id} className="border-t border-white/5"><td className="p-3 font-mono">{x.code}</td><td>{x.type === 'percent' ? `${x.value}%` : money(x.value)}</td><td>{x.used_count}{x.usage_limit ? ` / ${x.usage_limit}` : ''}</td><td><button className={`chip ${x.is_active ? 'chip-on' : ''}`} onClick={() => tog.mutate(x)}>{x.is_active ? 'активен' : 'выключен'}</button></td></tr>)}</tbody></table>}</div>
      <form className="glass space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}><h3 className="font-semibold">Новый промокод</h3>
        <input className="input font-mono uppercase" required minLength={3} placeholder="SUMMER20" aria-label="Код" value={p.code} onChange={(e) => setP({ ...p, code: e.target.value })} />
        <div className="grid grid-cols-2 gap-3"><select className="input" aria-label="Тип" value={p.type} onChange={(e) => setP({ ...p, type: e.target.value })}><option value="percent">Процент</option><option value="fixed">Сумма, ₸</option></select>
          <input className="input" type="number" min={1} aria-label="Размер скидки" value={p.value} onChange={(e) => setP({ ...p, value: +e.target.value })} /></div>
        <input className="input" type="number" min={1} placeholder="Лимит использований (необязательно)" aria-label="Лимит" value={p.usage_limit} onChange={(e) => setP({ ...p, usage_limit: e.target.value })} />
        <button className="btn-primary w-full">Создать</button></form>
    </div>
  );
}

export function Users() {
  const q = useQuery({ queryKey: ['a-users'], queryFn: () => api<any[]>('/admin/users') }); const outbox = useQuery({ queryKey: ['a-outbox'], queryFn: () => api<any[]>('/admin/outbox') });
  const qc = useQueryClient(); const toast = useToast();
  const role = useMutation({ mutationFn: (v: { id: string; role: string }) => api(`/admin/users/${v.id}/role`, { method: 'PATCH', body: { role: v.role } }), onSuccess: () => { toast('Роль изменена', 'ok'); void qc.invalidateQueries({ queryKey: ['a-users'] }); }, onError: (e: Error) => toast(e.message) });
  return (
    <div className="space-y-5">
      <div className="glass overflow-x-auto">{q.isLoading ? <Skeleton className="h-40" /> : <table className="w-full text-left text-sm"><thead className="text-xs uppercase text-slate-400"><tr><th className="p-3">Пользователь</th><th>Бонусы</th><th>Роль</th></tr></thead>
        <tbody>{q.data?.map((u) => <tr key={u.id} className="border-t border-white/5"><td className="p-3">{u.email ?? u.phone} <span className="text-slate-400">{u.name}</span></td><td>{u.loyaltyPoints}</td>
          <td><select className="input !w-auto !py-1" aria-label={`Роль ${u.email}`} value={u.role} onChange={(e) => role.mutate({ id: u.id, role: e.target.value })}><option value="user">зритель</option><option value="controller">контролёр</option><option value="admin">админ</option></select></td></tr>)}</tbody></table>}</div>
      <section className="glass p-5"><h3 className="font-semibold">Отправленные письма</h3><p className="text-xs text-slate-400">Без SMTP_URL письма с билетами только записываются сюда (режим разработки).</p>
        <ul className="mt-3 space-y-1 text-sm">{outbox.data?.map((m) => <li key={m.id} className="flex justify-between gap-4"><span className="truncate">{m.to} — {m.subject}</span><span className="shrink-0 text-xs text-slate-500">{m.kind} · {dateTime(m.createdAt)}</span></li>)}{!outbox.data?.length && <li className="text-slate-500">Писем пока нет</li>}</ul></section>
    </div>
  );
}
