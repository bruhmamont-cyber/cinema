'use client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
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

type UserRow = { id: string; email: string | null; phone: string | null; name: string; role: string; loyaltyPoints: number; createdAt: string; orders: number; spent: number };
type UsersPage = { items: UserRow[]; total: number; page: number; pages: number };
const SORTS: [string, string][] = [['createdAt', 'Дата регистрации'], ['name', 'Имя'], ['email', 'Email / телефон'], ['loyaltyPoints', 'Бонусы'], ['orders', 'Заказы'], ['spent', 'Потрачено']];
const ROLE_LABEL: Record<string, string> = { user: 'зритель', controller: 'контролёр', admin: 'админ' };

export function Users() {
  const [text, setText] = useState(''); const [search, setSearch] = useState('');
  const [role, setRoleF] = useState(''); const [sort, setSort] = useState('createdAt'); const [dir, setDir] = useState<'asc' | 'desc'>('desc'); const [page, setPage] = useState(1);
  useEffect(() => { const h = setTimeout(() => { setSearch(text.trim()); setPage(1); }, 300); return () => clearTimeout(h); }, [text]);
  const q = useQuery({
    queryKey: ['a-users', search, role, sort, dir, page], placeholderData: keepPreviousData,
    queryFn: () => api<UsersPage>(`/admin/users?${new URLSearchParams({ q: search, role, sort, dir, page: String(page), limit: '15' })}`),
  });
  const outbox = useQuery({ queryKey: ['a-outbox'], queryFn: () => api<any[]>('/admin/outbox') });
  const qc = useQueryClient(); const toast = useToast();
  const role_ = useMutation({ mutationFn: (v: { id: string; role: string }) => api(`/admin/users/${v.id}/role`, { method: 'PATCH', body: { role: v.role } }), onSuccess: () => { toast('Роль изменена', 'ok'); void qc.invalidateQueries({ queryKey: ['a-users'] }); }, onError: (e: Error) => toast(e.message) });
  const head = (key: string, label: string, cls = '') => (
    <th className={`p-3 ${cls}`} aria-sort={sort === key ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={`inline-flex items-center gap-1 uppercase hover:text-white ${sort === key ? 'text-white' : ''}`} onClick={() => { if (sort === key) setDir(dir === 'asc' ? 'desc' : 'asc'); else { setSort(key); setDir(key === 'name' || key === 'email' ? 'asc' : 'desc'); } setPage(1); }}>
        {label}<span aria-hidden className="text-[10px]">{sort === key ? (dir === 'asc' ? '▲' : '▼') : '↕'}</span>
      </button>
    </th>);
  const d = q.data;
  return (
    <div className="space-y-5">
      <div className="glass p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[14rem] flex-1">
            <input className="input !pr-9" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Поиск: email, телефон или имя" aria-label="Поиск пользователей" />
            {text && <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 text-slate-400 hover:text-white" aria-label="Очистить поиск" onClick={() => setText('')}>✕</button>}
          </div>
          <div className="flex gap-1.5" role="group" aria-label="Фильтр по роли">
            {[['', 'Все'], ['user', 'Зрители'], ['controller', 'Контролёры'], ['admin', 'Админы']].map(([v, l]) => (
              <button key={v} type="button" aria-pressed={role === v} onClick={() => { setRoleF(v); setPage(1); }} className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition ${role === v ? 'bg-neon/20 text-white ring-neon/60' : 'text-slate-300 ring-white/15 hover:bg-white/10'}`}>{l}</button>))}
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-400 md:hidden">Сортировка
            <select className="input !w-auto !py-1" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <button type="button" className="rounded bg-white/10 px-2 py-1" aria-label="Направление сортировки" onClick={() => setDir(dir === 'asc' ? 'desc' : 'asc')}>{dir === 'asc' ? '▲' : '▼'}</button>
          </label>
        </div>
        <p className="mt-2 text-xs text-slate-400" aria-live="polite">{d ? (d.total ? `Найдено: ${d.total}` : 'Никого не найдено') : 'Загрузка…'}{search && ` по запросу «${search}»`}</p>
      </div>
      <div className={`glass overflow-x-auto transition-opacity ${q.isFetching && !q.isLoading ? 'opacity-70' : ''}`}>{q.isLoading ? <Skeleton className="h-40" /> : !d?.items.length ? <p className="p-8 text-center text-sm text-slate-400">Никого не найдено. Попробуйте изменить запрос или фильтр.</p> : <table className="w-full text-left text-sm"><thead className="text-xs text-slate-400"><tr>{head('email', 'Пользователь')}{head('createdAt', 'Регистрация')}{head('orders', 'Заказы')}{head('spent', 'Потрачено')}{head('loyaltyPoints', 'Бонусы')}<th className="p-3 uppercase">Роль</th></tr></thead>
        <tbody>{d.items.map((u) => <tr key={u.id} className="border-t border-white/5 hover:bg-white/[0.03]"><td className="p-3"><div className="font-medium">{u.email ?? u.phone}</div><div className="text-xs text-slate-400">{u.name || '—'}</div></td><td className="whitespace-nowrap text-slate-300">{dateTime(u.createdAt)}</td><td>{u.orders}</td><td className="whitespace-nowrap">{u.spent ? money(u.spent) : '—'}</td><td>{u.loyaltyPoints}</td>
          <td className="pr-3"><select className="input !w-auto !py-1" aria-label={`Роль ${u.email ?? u.phone}`} value={u.role} onChange={(e) => role_.mutate({ id: u.id, role: e.target.value })}>{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td></tr>)}</tbody></table>}
        {d && d.pages > 1 && <div className="flex items-center justify-between gap-3 border-t border-white/10 p-3 text-sm">
          <button type="button" className="btn-ghost !py-1.5" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Назад</button>
          <span className="text-slate-400">Страница {d.page} из {d.pages}</span>
          <button type="button" className="btn-ghost !py-1.5" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>Вперёд →</button></div>}
      </div>
      <section className="glass p-5"><h3 className="font-semibold">Отправленные письма</h3><p className="text-xs text-slate-400">Без SMTP_URL письма с билетами только записываются сюда (режим разработки).</p>
        <ul className="mt-3 space-y-1 text-sm">{outbox.data?.map((m) => <li key={m.id} className="flex justify-between gap-4"><span className="truncate">{m.to} — {m.subject}</span><span className="shrink-0 text-xs text-slate-500">{m.kind} · {dateTime(m.createdAt)}</span></li>)}{!outbox.data?.length && <li className="text-slate-500">Писем пока нет</li>}</ul></section>
    </div>
  );
}
