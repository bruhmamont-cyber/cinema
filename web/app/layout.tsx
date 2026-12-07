import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Providers } from '@/components/Providers';
import { Footer, Header } from '@/components/Header';

export const metadata: Metadata = { title: { default: 'КиноЗал — афиша и билеты онлайн', template: '%s · КиноЗал' }, description: 'Афиша, расписание сеансов и покупка билетов с выбором мест в зале.' };
export const viewport: Viewport = { themeColor: '#0E1116' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('cinema.theme');if(t==='light')document.documentElement.dataset.theme='light'}catch(e){}" }} /></head>
      <body>
        <Providers>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2">К содержимому</a>
          <Header />
          <main id="main" className="mx-auto max-w-7xl px-4">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
