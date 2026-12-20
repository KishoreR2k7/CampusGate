import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMigrationConnection } from './pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_MIGRATIONS_DIR = path.join(__dirname, 'migrations');
const MIGRATION_LOCK_NAME = 'campusgate_schema_migrations';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function connectWithRetry({ maxAttempts = 15, retryDelayMs = 2000 } = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const conn = await createMigrationConnection();
      await conn.query('SELECT 1');
      return conn;
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        console.warn(
          `[migrate] Waiting for MySQL (${attempt}/${maxAttempts}): ${err.code || err.message}`
        );
        await sleep(retryDelayMs);
      }
    }
  }
  throw lastErr;
}

export async function runMigrations({ migrationsDir = DEFAULT_MIGRATIONS_DIR } = {}) {
  const conn = await connectWithRetry();
  let lockAcquired = false;

  try {
    const [lockRows] = await conn.query('SELECT GET_LOCK(?, 30) AS acquired', [MIGRATION_LOCK_NAME]);
    if (Number(lockRows[0]?.acquired) !== 1) {
      throw new Error('Timed out acquiring MySQL migration advisory lock');
    }
    lockAcquired = true;

    await conn.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(120) PRIMARY KEY,
        checksum CHAR(64) NOT NULL,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const [appliedRows] = await conn.query(
      'SELECT version, checksum FROM schema_migrations ORDER BY version ASC'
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
      await conn.query(sql);
      await conn.query('INSERT INTO schema_migrations (version, checksum) VALUES (?, ?)', [
        file,
        checksum,
      ]);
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
        await conn.query('SELECT RELEASE_LOCK(?)', [MIGRATION_LOCK_NAME]);
      } catch {
        // ignore unlock failure during shutdown
      }
    }
    await conn.end().catch(() => {});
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
