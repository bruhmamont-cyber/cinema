import { createServer } from 'node:http';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { spawnSync } from 'node:child_process';
import { config } from './config';
import { SEED_VERSION } from './seedVersion';
import { ensureDoomsdayScreening, syncRussianTitles } from './doomsday';
import { migrate, pool } from './db';
import { redis } from './redis';
import { errorHandler } from './http';
import { initRealtime } from './realtime';
import { rehydrateSold } from './holds';
import { expirePending } from './orders';
import { catalog } from './routes/catalog';
import { booking } from './routes/booking';
import { auth } from './routes/auth';
import { admin, scanner } from './routes/admin';

/**
 * Для хостингов без доступа к консоли (бесплатный Render): при AUTO_SEED=1 заполняет пустую базу демо-данными,
 * а если актуальных сеансов не осталось (демо устарело) — пересоздаёт демо-данные с новыми датами.
 */
async function autoSeed() {
  if (!config.autoSeed) return;
  const r = await pool.query(`SELECT (SELECT count(*) FROM movies)::int AS movies,
      (SELECT count(*) FROM shows WHERE starts_at > now() AND status = 'scheduled')::int AS upcoming,
      (SELECT value FROM settings WHERE key = 'demo_seed_version') AS version`);
  const { movies, upcoming, version } = r.rows[0];
  if (movies > 0 && upcoming > 0 && version === SEED_VERSION) return;
  console.log(!movies ? 'База пуста — загружаю демо-данные…' : upcoming === 0 ? 'Актуальных сеансов нет — обновляю демо-данные…' : 'Вышла новая версия демо-данных — обновляю…');
  const out = spawnSync('npx', ['tsx', 'src/seed.ts', ...(movies ? ['--reset'] : [])], { stdio: 'inherit', env: { ...process.env, SEED_FORCE: '1' } });
  if (out.status !== 0) console.error('Не удалось загрузить демо-данные, код', out.status);
}

export async function start(port = config.port) {
  await migrate();
  await autoSeed();
  await syncRussianTitles();
  await syncRussianTitles();
  await ensureDoomsdayScreening();
  const restored = await rehydrateSold();

  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: config.webOrigins, credentials: true }));
  app.use(express.json({ limit: '200kb', verify: (req: any, _res, buf) => { req.rawBody = buf; } }));

  app.get('/api/health', async (_req, res) => {
    const [db, rd] = await Promise.allSettled([pool.query('SELECT 1'), redis.ping()]);
    const ok = db.status === 'fulfilled' && rd.status === 'fulfilled';
    res.status(ok ? 200 : 503).json({ ok, db: db.status, redis: rd.status });
  });
  app.use('/api', catalog, booking, auth, admin, scanner);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Не найдено' }));
  app.use(errorHandler);

  const server = createServer(app);
  initRealtime(server);
  const timer = setInterval(() => expirePending().catch((e) => console.error('expire', e)), 15_000);
  timer.unref();
  await new Promise<void>((r) => server.listen(port, r));
  console.log(`API: http://localhost:${port} (восстановлено проданных мест: ${restored})`);
  return { server, stop: async () => { clearInterval(timer); server.close(); } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  start().catch((e) => { console.error(e); process.exit(1); });
}
