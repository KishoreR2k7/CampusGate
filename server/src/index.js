import http from 'node:http';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { pool } from './db/pool.js';
import { runMigrations } from './db/migrate.js';
import { seed } from './scripts/seed.js';
import { initSocket } from './realtime/socket.js';
import { startScheduler } from './jobs/scheduler.js';

async function bootstrap() {
  await runMigrations();

  if (env.seedOnEmpty) {
    const [rows] = await pool.query('SELECT COUNT(*) AS cnt FROM campuses');
    if (Number(rows[0]?.cnt || 0) === 0) {
      console.log('[bootstrap] Empty database detected and SEED_ON_EMPTY=true — seeding demo dataset...');
      await seed({ closePool: false });
    }
  }

  const app = createApp();
  const httpServer = http.createServer(app);
  initSocket(httpServer);
  startScheduler();

  httpServer.listen(env.port, '0.0.0.0', () => {
    console.log(
      `[server] Campus Gate API + Socket.IO listening on port ${env.port} (DEMO_MODE=${env.demoMode})`
    );
  });
}

bootstrap().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
