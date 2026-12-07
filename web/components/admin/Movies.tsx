'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Modal, Skeleton, useToast } from '../ui';

type M = Record<string, any>;
const EMPTY: M = { slug: '', title: '', synopsis: '', duration_min: 100, age_rating: 12, genres: [], director: '', cast_list: [], year: 2026, rating_kp: null, rating_imdb: null, poster_url: '', backdrop_url: '', trailer_url: '', trailer_url_4k: '', accent: '#7C5CFF', accent2: '#22D3EE', is_premiere: false, is_active: true };
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '-').replace(/^-|-$/g, '');
const TR: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ы: 'y', э: 'e', ю: 'yu', я: 'ya', ь: '', ъ: '' };
const makeSlug = (t: string) => slugify(t).split('').map((c) => TR[c] ?? c).join('').replace(/-+/g, '-');

export function Movies() {
  const q = useQuery({ queryKey: ['a-movies'], queryFn: () => api<M[]>('/admin/movies') }); const qc = useQueryClient(); const toast = useToast();
  const [edit, setEdit] = useState<M | null>(null);
  const save = useMutation({
    mutationFn: (m: M) => {
      const body: M = { ...m, genres: typeof m.genres === 'string' ? m.genres.split(',').map((x: string) => x.trim()).filter(Boolean) : m.genres, cast_list: typeof m.cast_list === 'string' ? m.cast_list.split(',').map((x: string) => x.trim()).filter(Boolean) : m.cast_list };
      for (const k of ['poster_url', 'backdrop_url', 'trailer_url', 'trailer_url_4k', 'original_title']) if (!body[k]) body[k] = null;
      for (const k of ['rating_kp', 'rating_imdb', 'year']) body[k] = body[k] === '' || body[k] == null ? null : Number(body[k]);
      for (const k of ['duration_min', 'age_rating']) body[k] = Number(body[k]); // поля number-инпутов приходят строками
      delete body.id;
      return m.id ? api(`/admin/movies/${m.id}`, { method: 'PUT', body }) : api('/admin/movies', { method: 'POST', body });
    },
    onSuccess: () => { toast('Сохранено', 'ok'); setEdit(null); void qc.invalidateQueries({ queryKey: ['a-movies'] }); }, onError: (e: Error) => toast(e.message),
  });
  const set = (k: string, v: unknown) => setEdit((m) => ({ ...m!, [k]: v }));
  const F = ({ k, label, type = 'text', span = 1 }: { k: string; label: string; type?: string; span?: number }) => (
    <div className={span === 2 ? 'sm:col-span-2' : ''}><label className="label" htmlFor={`f-${k}`}>{label}</label>
      <input id={`f-${k}`} type={type} className="input" value={Array.isArray(edit![k]) ? edit![k].join(', ') : edit![k] ?? ''} onChange={(e) => set(k, type === 'number' ? e.target.value : e.target.value)} /></div>
  );
  return (
    <div>
      <div className="mb-4 flex justify-between"><p className="text-sm text-slate-400">Трейлер: ссылка на YouTube (watch?v=…, youtu.be/…) или на видеофайл mp4/webm, HLS (.m3u8). Постер без ссылки рисуется автоматически.</p><button className="btn-primary" onClick={() => setEdit({ ...EMPTY })}>+ Фильм</button></div>
      {q.isLoading ? <Skeleton className="h-64 w-full" /> : (
        <div className="glass overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-slate-400"><tr><th className="p-3">Название</th><th>Мин</th><th>Возраст</th><th>Жанры</th><th>Статус</th><th /></tr></thead>
          <tbody>{q.data?.map((m) => <tr key={m.id} className="border-t border-white/5"><td className="p-3 font-medium">{m.title}{m.is_premiere && ' ⭐'}</td><td>{m.duration_min}</td><td>{m.age_rating}+</td><td className="text-slate-400">{m.genres.join(', ')}</td><td>{m.is_active ? 'в прокате' : 'скрыт'}</td>
            <td className="pr-3 text-right"><button className="btn-ghost !py-1" onClick={() => setEdit({ ...m })}>Изменить</button></td></tr>)}</tbody></table></div>)}
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? 'Редактировать фильм' : 'Новый фильм'} wide>
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(edit); }}>
            <div><label className="label" htmlFor="f-title">Название</label><input id="f-title" required className="input" value={edit.title} onChange={(e) => { set('title', e.target.value); if (!edit.id) set('slug', makeSlug(e.target.value)); }} /></div>
            <F k="slug" label="Адрес (латиницей)" />
            <div className="sm:col-span-2"><label className="label" htmlFor="f-syn">Описание</label><textarea id="f-syn" className="input min-h-20" value={edit.synopsis} onChange={(e) => set('synopsis', e.target.value)} /></div>
            <F k="duration_min" label="Длительность, мин" type="number" /><F k="age_rating" label="Возраст" type="number" />
            <F k="genres" label="Жанры (через запятую)" /><F k="director" label="Режиссёр" /><F k="cast_list" label="В ролях (через запятую)" span={2} />
            <F k="year" label="Год" type="number" /><F k="rating_kp" label="Рейтинг Кинопоиск" type="number" /><F k="rating_imdb" label="Рейтинг IMDb" type="number" />
            <F k="poster_url" label="Постер (URL)" /><F k="backdrop_url" label="Фон (URL)" />
            <F k="trailer_url" label="Трейлер (YouTube, mp4 или m3u8)" span={2} /><F k="trailer_url_4k" label="Трейлер 4K (mp4 / m3u8)" span={2} />
            <div><label className="label" htmlFor="c1">Цвет 1</label><input id="c1" type="color" className="h-10 w-full rounded-lg bg-transparent" value={edit.accent} onChange={(e) => set('accent', e.target.value)} /></div>
            <div><label className="label" htmlFor="c2">Цвет 2</label><input id="c2" type="color" className="h-10 w-full rounded-lg bg-transparent" value={edit.accent2} onChange={(e) => set('accent2', e.target.value)} /></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.is_premiere} onChange={(e) => set('is_premiere', e.target.checked)} />Премьера (в слайдере)</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.is_active} onChange={(e) => set('is_active', e.target.checked)} />В прокате</label>
            <button className="btn-primary sm:col-span-2" disabled={save.isPending}>Сохранить</button>
          </form>
        </Modal>)}
    </div>
  );
}
