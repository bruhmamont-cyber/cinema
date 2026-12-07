'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useT } from '@/lib/i18n';

const HALLS = [
  { n: 'IMAX', d: 'Экран во всю стену и лазерный проектор, объёмный звук.' },
  { n: '3D', d: 'Стереоскопические очки выдаются на входе.' },
  { n: 'VIP', d: 'Кресла-реклайнеры с подставкой и столиком, обслуживание в зале.' },
  { n: '2D', d: 'Классический зал с диванами для двоих в последних рядах.' },
];
const HOURS: [string, string][] = [['Пн–Чт', '09:00–01:00'], ['Пт–Сб', '09:00–03:00'], ['Вс', '09:00–02:00']];
const FAQ: [string, string][] = [
  ['Как купить билет?', 'Выберите фильм и сеанс, отметьте места на схеме зала, оплатите заказ. Билет с QR-кодом придёт на почту и сохранится в личном кабинете.'],
  ['Сколько держится бронь мест?', 'Выбранные места закрепляются за вами на 10 минут. Если не успели оплатить, места снова станут свободными.'],
  ['Можно ли вернуть билет?', 'Да, не позднее чем за 2 часа до начала сеанса. Деньги вернутся тем же способом, места освободятся сразу.'],
  ['Как пройти в зал?', 'Покажите QR-код контролёру. Вход открывается за 60 минут до начала. Код обновляется каждые 30 секунд, поэтому скриншот не подойдёт.'],
  ['Как работают бонусы?', 'С каждой покупки возвращается кешбэк от 3% до 10% в зависимости от суммы покупок. 1 бонус равен 1 ₸, им можно оплатить до 50% заказа.'],
  ['Забыл пароль, что делать?', 'На странице входа нажмите «Забыли пароль?», введите email и перейдите по ссылке из письма. Ссылка действует 30 минут.'],
  ['Есть ли сеансы на казахском языке?', 'Язык и дубляж указаны у каждого сеанса, фильтр по языку есть в афише. Интерфейс сайта можно переключить на казахский в шапке.'],
];

export default function AboutPage() {
  const t = useT();
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="pt-8">
      <h1 className="font-display text-3xl font-extrabold sm:text-4xl">{t('О кинотеатре')}</h1>
      <p className="mt-3 max-w-2xl text-slate-300">{t('КиноЗал — современный кинотеатр в центре Алматы. Четыре зала, лазерная проекция, объёмный звук и онлайн-покупка билетов с выбором лучших мест.')}</p>

      <section className="mt-10" aria-labelledby="halls">
        <h2 id="halls" className="font-display text-2xl font-extrabold">{t('Залы')}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {HALLS.map((h) => <div key={h.n} className="glass p-5"><div className="font-display text-xl font-extrabold text-neon">{h.n}</div><p className="mt-2 text-sm text-slate-300">{t(h.d)}</p></div>)}
        </div>
      </section>

      <section className="mt-12 grid gap-6 lg:grid-cols-2" aria-labelledby="contacts">
        <div className="glass p-6">
          <h2 id="contacts" className="font-display text-2xl font-extrabold">{t('Контакты')}</h2>
          <dl className="mt-4 space-y-3 text-sm">
            <div><dt className="text-slate-500">{t('Адрес')}</dt><dd>{t('г. Алматы, пр. Абая, 1')}</dd></div>
            <div><dt className="text-slate-500">{t('Телефон')}</dt><dd><a className="text-neon hover:underline" href="tel:+77000000000">+7 (700) 000-00-00</a></dd></div>
            <div><dt className="text-slate-500">Email</dt><dd><a className="text-neon hover:underline" href="mailto:info@kinozal.example">info@kinozal.example</a></dd></div>
            <div><dt className="text-slate-500">{t('Часы работы')}</dt>
              <dd><ul className="mt-1 space-y-1">{HOURS.map(([d, h]) => <li key={d} className="flex justify-between gap-6 sm:max-w-xs"><span>{t(d)}</span><span className="text-slate-300">{h}</span></li>)}</ul></dd></div>
          </dl>
          <a className="mt-4 inline-block text-sm text-neon hover:underline" href="https://www.openstreetmap.org/?mlat=43.2425&mlon=76.9455#map=16/43.2425/76.9455" target="_blank" rel="noopener noreferrer">{t('Открыть на карте')} ↗</a>
          <p className="mt-2 text-xs text-slate-500">{t('Адрес и контакты демонстрационные.')}</p>
        </div>
        <div className="glass overflow-hidden p-0">
          <iframe title={t('Карта')} className="h-80 w-full lg:h-full lg:min-h-[320px]" loading="lazy" referrerPolicy="no-referrer"
            src="https://www.openstreetmap.org/export/embed.html?bbox=76.93%2C43.23%2C76.97%2C43.26&layer=mapnik&marker=43.2425%2C76.9455" />
        </div>
      </section>

      <section className="mt-12" aria-labelledby="faq">
        <h2 id="faq" className="font-display text-2xl font-extrabold">{t('Частые вопросы')}</h2>
        <div className="mt-4 space-y-2 md:max-w-3xl">
          {FAQ.map(([q, a], i) => (
            <div key={q} className="glass">
              <button type="button" aria-expanded={open === i} aria-controls={`faq-${i}`} onClick={() => setOpen(open === i ? null : i)}
                className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-semibold">
                <span>{t(q)}</span><span aria-hidden className="text-xl text-slate-400">{open === i ? '−' : '+'}</span>
              </button>
              {open === i && <p id={`faq-${i}`} className="px-5 pb-4 text-sm text-slate-300">{t(a)}</p>}
            </div>))}
        </div>
      </section>

      <div className="mt-12 text-center"><Link href="/movies" className="btn-primary !px-8 !py-3">{t('Выбрать фильм')}</Link></div>
    </div>
  );
}
