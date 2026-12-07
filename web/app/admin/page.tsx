'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { Skeleton } from '@/components/ui';
import { Dashboard } from '@/components/admin/Dashboard';
import { Schedule } from '@/components/admin/Schedule';
import { Movies } from '@/components/admin/Movies';
import { Halls } from '@/components/admin/Halls';
import { Pricing, Promos, Users } from '@/components/admin/Misc';

const TABS = [['dash', 'Аналитика'], ['schedule', 'Расписание'], ['movies', 'Фильмы'], ['halls', 'Залы'], ['pricing', 'Цены'], ['promos', 'Промокоды'], ['users', 'Пользователи']] as const;

export default function Admin() {
  const { user, ready } = useAuth(); const router = useRouter(); const [tab, setTab] = useState<(typeof TABS)[number][0]>('dash');
  useEffect(() => { if (ready && user?.role !== 'admin') router.replace('/login'); }, [ready, user, router]);
  if (!user || user.role !== 'admin') return <Skeleton className="mt-10 h-96 w-full" />;
  return (
    <div className="pt-8">
      <h1 className="font-display text-3xl font-extrabold">Панель управления</h1>
      <div className="mt-5 flex gap-1.5 overflow-x-auto pb-1" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`chip shrink-0 ${tab === k ? 'chip-on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>
      <div className="mt-5">{{ dash: <Dashboard />, schedule: <Schedule />, movies: <Movies />, halls: <Halls />, pricing: <Pricing />, promos: <Promos />, users: <Users /> }[tab]}</div>
    </div>
  );
}
