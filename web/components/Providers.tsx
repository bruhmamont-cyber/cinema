'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { useLang } from '@/lib/i18n';
import { ToastProvider } from './ui';
import { NetworkBanner } from './NetworkBanner';

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 20_000, retry: 1, refetchOnWindowFocus: false } } }));
  const init = useAuth((s) => s.init);
  const initLang = useLang((s) => s.init);
  useEffect(() => { initLang(); void init(); }, [init, initLang]);
  return <QueryClientProvider client={qc}><ToastProvider><NetworkBanner />{children}</ToastProvider></QueryClientProvider>;
}
