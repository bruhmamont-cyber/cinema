'use client';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { API_URL } from './api';
import type { StatusMap } from '@/components/SeatMap';

type Ev = { seatIds: number[]; mine?: boolean };
type Snap = { held: { seatId: number; mine: boolean }[]; sold: number[] };

/** Статусы мест в реальном времени. Снимок приходит при каждом (пере)подключении, поэтому пропущенные события не страшны. */
export function useSeatStatuses(showId: number, sid: string, initial: StatusMap | undefined) {
  const [statuses, setStatuses] = useState<StatusMap>({});
  const [online, setOnline] = useState(false);

  useEffect(() => { if (initial) setStatuses(initial); }, [initial]);

  useEffect(() => {
    if (!sid) return;
    const socket = io(API_URL, { transports: ['websocket', 'polling'], reconnectionDelayMax: 5000 });
    const patch = (ids: number[], next: StatusMap[number] | null) => setStatuses((p) => {
      const c = { ...p }; for (const id of ids) { if (next) c[id] = next; else delete c[id]; } return c;
    });
    socket.on('connect', () => { setOnline(true); socket.emit('show:join', { showId, sessionId: sid }); });
    socket.on('disconnect', () => setOnline(false));
    socket.on('seats:snapshot', (s: Snap) => {
      const n: StatusMap = {};
      for (const id of s.sold) n[id] = 'sold';
      for (const h of s.held) n[h.seatId] = h.mine ? 'mine' : 'held';
      setStatuses(n);
    });
    socket.on('seat:held', (e: Ev) => patch(e.seatIds, e.mine ? 'mine' : 'held'));
    socket.on('seat:released', (e: Ev) => patch(e.seatIds, null));
    socket.on('seat:sold', (e: Ev) => patch(e.seatIds, 'sold'));
    return () => { socket.emit('show:leave', { showId }); socket.disconnect(); };
  }, [showId, sid]);

  return { statuses, online };
}
