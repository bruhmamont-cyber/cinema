'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { LangSwitch } from './LangSwitch';
import { ThemeSwitch } from './ThemeSwitch';

export function Header() {
  const { user, ready, logout } = useAuth(); const t = useT();
  const path = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [open]);

  const items: { href: string; label: string }[] = [{ href: '/', label: t('Главная') }, { href: '/movies', label: t('Афиша') }, { href: '/about', label: t('О кинотеатре') }];
  if (user) items.push({ href: '/account', label: t('Мои билеты') }, { href: '/favorites', label: t('Избранное') });
  if (user?.role === 'admin') items.push({ href: '/admin', label: t('Админка') });
  if (user?.role === 'controller' || user?.role === 'admin') items.push({ href: '/scanner', label: t('Сканер') });

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-graphite/80 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-3">
        <Link href="/" className="mr-3 flex items-center gap-2 font-display text-lg font-extrabold tracking-tight">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent shadow-glow" aria-hidden>▶</span>
          <span>Кино<span className="text-neon">Зал</span></span>
        </Link>

        {/* Десктоп */}
        <nav className="hidden items-center md:flex" aria-label={t('Основная навигация')}>
          {items.slice(1).map((i) => (
            <Link key={i.href} href={i.href} className={`rounded-lg px-3 py-2 text-sm transition hover:bg-white/10 ${path === i.href ? 'text-white' : 'text-slate-300'}`}>{i.label}</Link>
          ))}
        </nav>
        <div className="ml-auto hidden items-center gap-2 md:flex">
          <ThemeSwitch />
          <LangSwitch />
          {!ready ? <div className="skeleton h-9 w-20" /> : user ? (
            <>
              <Link href="/account" className="text-sm text-slate-300">{user.name || user.email || user.phone}</Link>
              <button className="btn-ghost !py-1.5" onClick={logout}>{t('Выйти')}</button>
            </>
          ) : <Link href="/login" className="btn-primary !py-1.5">{t('Войти')}</Link>}
        </div>

        {/* Мобильная кнопка-бургер */}
        <button
          type="button"
          className="ml-auto grid h-10 w-10 place-items-center rounded-xl border border-white/15 bg-white/5 md:hidden"
          aria-label={open ? t('Закрыть меню') : t('Открыть меню')}
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={() => setOpen((v) => !v)}
        >
          <span className="relative block h-4 w-5" aria-hidden>
            <span className={`absolute left-0 block h-0.5 w-5 rounded bg-white transition-all duration-200 ${open ? 'top-1.5 rotate-45' : 'top-0'}`} />
            <span className={`absolute left-0 top-1.5 block h-0.5 w-5 rounded bg-white transition-opacity duration-200 ${open ? 'opacity-0' : 'opacity-100'}`} />
            <span className={`absolute left-0 block h-0.5 w-5 rounded bg-white transition-all duration-200 ${open ? 'top-1.5 -rotate-45' : 'top-3'}`} />
          </span>
        </button>
      </div>

      {/* Мобильное меню */}
      {open && (
        <>
          <button type="button" aria-label={t('Закрыть меню')} className="fixed inset-x-0 bottom-0 top-[57px] z-30 bg-black/60 md:hidden" onClick={() => setOpen(false)} />
          <nav id="mobile-menu" aria-label={t('Мобильное меню')} className="absolute inset-x-0 top-full z-40 border-b border-white/10 bg-graphite/95 px-4 pb-5 pt-3 shadow-2xl backdrop-blur-xl md:hidden">
            <ul className="flex flex-col gap-1">
              {items.map((i) => (
                <li key={i.href}>
                  <Link href={i.href} className={`block rounded-xl px-4 py-3 text-base ${path === i.href ? 'bg-accent/25 text-white' : 'text-slate-200 hover:bg-white/10'}`}>{i.label}</Link>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3"><span className="text-xs text-slate-500">{t('Язык')}</span><span className="flex items-center gap-2"><ThemeSwitch /><LangSwitch /></span></div>
            <div className="mt-3 border-t border-white/10 pt-3">
              {!ready ? null : user ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate text-sm text-slate-400">{user.name || user.email || user.phone}</span>
                  <button className="btn-ghost" onClick={() => { setOpen(false); logout(); }}>{t('Выйти')}</button>
                </div>
              ) : <Link href="/login" className="btn-primary w-full">{t('Войти')}</Link>}
            </div>
          </nav>
        </>
      )}
    </header>
  );
}

export function Footer() {
  const t = useT();
  const year = new Date().getFullYear();
  const h = 'mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400';
  const a = 'text-slate-300 transition hover:text-white';
  return (
    <footer className="mt-20 border-t border-white/10 bg-black/20">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Link href="/" className="flex items-center gap-2 font-display text-lg font-extrabold tracking-tight">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent" aria-hidden>▶</span>
            <span>Кино<span className="text-neon">Зал</span></span>
          </Link>
          <p className="mt-3 max-w-xs text-sm text-slate-400">{t('Современный кинотеатр: IMAX, 3D, VIP-залы и диваны для двоих. Покупайте билеты онлайн и выбирайте лучшие места.')}</p>
        </div>

        <div>
          <h3 className={h}>{t('Навигация')}</h3>
          <ul className="space-y-2 text-sm">
            <li><Link href="/movies" className={a}>{t('Афиша')}</Link></li>
            <li><Link href="/about" className={a}>{t('О кинотеатре')}</Link></li>
            <li><Link href="/account" className={a}>{t('Мои билеты')}</Link></li>
            <li><Link href="/login" className={a}>{t('Вход и регистрация')}</Link></li>
          </ul>
        </div>

        <div>
          <h3 className={h}>{t('Информация')}</h3>
          <ul className="space-y-2 text-sm text-slate-300">
            <li>{t('Возврат билетов — не позднее чем за 2 часа до сеанса')}</li>
            <li>{t('Бонусная программа: кешбэк до 10%')}</li>
            <li>{t('Вход по QR-коду за 60 минут до начала')}</li>
          </ul>
        </div>

        <div>
          <h3 className={h}>{t('Контакты')}</h3>
          <ul className="space-y-2 text-sm text-slate-300">
            <li>{t('г. Алматы, пр. Абая, 1')}</li>
            <li><a href="tel:+77000000000" className={a}>+7 (700) 000-00-00</a></li>
            <li><a href="mailto:info@kinozal.example" className={a}>info@kinozal.example</a></li>
            <li>{t('Ежедневно, 09:00–02:00')}</li>
          </ul>
          <div className="mt-4 flex gap-2">
            {['Instagram', 'Telegram', 'YouTube'].map((n) => (
              <span key={n} title={n} className="grid h-9 min-w-9 place-items-center rounded-lg border border-white/10 bg-white/5 px-2 text-xs text-slate-300">{n.slice(0, 2)}</span>
            ))}
          </div>
        </div>
      </div>
      <div className="border-t border-white/10 py-5">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:flex-row">
          <p>{t('© {year} КиноЗал. Все права защищены.', { year })}</p>
          <p>{t('Учебный проект · данные о фильмах: Wikipedia, TMDB')}</p>
        </div>
      </div>
    </footer>
  );
}
