import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMigrationClient } from './pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_MIGRATIONS_DIR = path.join(__dirname, 'migrations');
const MIGRATION_LOCK_KEY = 8421001;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function connectWithRetry({ maxAttempts = 15, retryDelayMs = 2000 } = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const client = await createMigrationClient();
      await client.rawQuery('SELECT 1');
      return client;
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        console.warn(
          `[migrate] Waiting for PostgreSQL (${attempt}/${maxAttempts}): ${err.code || err.message}`
        );
        await sleep(retryDelayMs);
      }
    }
  }
  throw lastErr;
}

async function acquireAdvisoryLock(client, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await client.rawQuery(`SELECT pg_try_advisory_lock(${MIGRATION_LOCK_KEY}) AS acquired`);
    if (res.rows[0]?.acquired === true) {
      return true;
    }
    await sleep(500);
  }
  return false;
}

export async function runMigrations({ migrationsDir = DEFAULT_MIGRATIONS_DIR } = {}) {
  const client = await connectWithRetry();
  let lockAcquired = false;

  try {
    lockAcquired = await acquireAdvisoryLock(client, 30_000);
    if (!lockAcquired) {
      throw new Error('Timed out acquiring PostgreSQL migration advisory lock');
    }

    await client.rawQuery(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        version VARCHAR(120) PRIMARY KEY,
        checksum CHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;
    `);

    const [appliedRows] = await client.query(
      'SELECT version, checksum FROM public.schema_migrations ORDER BY version ASC'
    );
    const appliedMap = new Map(appliedRows.map((r) => [r.version, r.checksum]));

    const files = (await fs.readdir(migrationsDir))
      .filter((f) => f.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b));

    const appliedNow = [];
    for (const file of files) {
      const fullPath = path.join(migrationsDir, file);
      const sql = await fs.readFile(fullPath, 'utf-8');
      const checksum = crypto.createHash('sha256').update(sql, 'utf8').digest('hex');

      if (appliedMap.has(file)) {
        const existingChecksum = appliedMap.get(file);
        if (existingChecksum !== checksum) {
          console.warn(
            `[migrate] Checksum note for already-applied migration ${file}; skipping re-execution`
          );
        }
        continue;
      }

      console.log(`[migrate] Applying ${file} ...`);
      await client.rawQuery('BEGIN');
      try {
        await client.rawQuery(sql);
        await client.query(
          'INSERT INTO public.schema_migrations (version, checksum) VALUES (?, ?)',
          [file, checksum]
        );
        await client.rawQuery('COMMIT');
      } catch (err) {
        await client.rawQuery('ROLLBACK').catch(() => {});
        throw err;
      }
      appliedNow.push(file);
      console.log(`[migrate] Applied ${file}`);
    }

    if (appliedNow.length === 0) {
      console.log('[migrate] Schema up to date.');
    }

    return { applied: appliedNow, totalMigrations: files.length };
  } finally {
    if (lockAcquired) {
      try {
        await client.rawQuery(`SELECT pg_advisory_unlock(${MIGRATION_LOCK_KEY})`);
      } catch {
        // ignore unlock failure during shutdown
      }
    }
    await client.end().catch(() => {});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runMigrations()
    .then((res) => {
      console.log('[migrate] Complete:', JSON.stringify(res));
      process.exit(0);
    })
    .catch((err) => {
      console.error('[migrate] Failed:', err);
      process.exit(1);
    });
}
