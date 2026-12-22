import pg from 'pg';
import { env } from '../config/env.js';

// Parse BIGINT/INT8 counts & IDs as JS numbers and keep DATE as plain YYYY-MM-DD strings.
pg.types.setTypeParser(20, (val) => (val === null ? null : Number(val)));
pg.types.setTypeParser(1700, (val) => (val === null ? null : Number.parseFloat(val)));
pg.types.setTypeParser(1082, (val) => val);

function shouldUseSsl() {
  const mode = (env.db.sslMode || 'auto').toLowerCase();
  if (mode === 'true' || mode === '1' || mode === 'require') return true;
  if (mode === 'false' || mode === '0' || mode === 'disable') return false;

  const conn = env.db.connectionString || '';
  if (conn) {
    if (/localhost|127\.0\.0\.1|@postgres:|@db:/i.test(conn) && !/sslmode=require/i.test(conn)) {
      return false;
    }
    return /supabase\.|render\.com|neon\.tech|sslmode=require/i.test(conn) || env.isProd;
  }

  const host = (env.db.host || '').toLowerCase();
  const localHosts = new Set(['localhost', '127.0.0.1', '::1', 'postgres', 'mysql', 'db', '']);
  if (localHosts.has(host)) return false;
  return true;
}

/**
 * Builds PostgreSQL connection options from DATABASE_URL (Supabase / Render) or discrete host fields.
 */
export function buildPgConnectionConfig(overrides = {}) {
  const ssl = shouldUseSsl()
    ? { rejectUnauthorized: env.db.sslRejectUnauthorized }
    : false;

  if (env.db.connectionString) {
    return {
      connectionString: env.db.connectionString,
      ssl,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
      ...overrides,
    };
  }

  const base = {
    database: env.db.database,
    user: env.db.user,
    password: env.db.password,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    ssl,
    ...overrides,
  };

  if (env.db.socketPath) {
    base.host = env.db.socketPath;
  } else {
    base.host = env.db.host;
    base.port = env.db.port;
  }

  return base;
}

/**
 * Translates mysql2-style `?` placeholders (and `IN (?)` array expansion) into `$1..$n`.
 * Ignores `?` inside string literals, double-quoted identifiers, and SQL comments.
 */
function preparePgQuery(sql, params = []) {
  const inputParams = Array.isArray(params) ? params : [];
  const flatParams = [];
  let out = '';
  let paramIdx = 0;
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;
  let firstKeyword = '';
  let hasTopLevelSemicolonAfterToken = false;
  let sawTokenAfterSemi = false;
  let topLevelText = '';

  const n = sql.length;
  while (i < n) {
    const ch = sql[i];
    const next = i + 1 < n ? sql[i + 1] : '';

    if (inLineComment) {
      out += ch;
      if (ch === '\n') inLineComment = false;
      i += 1;
      continue;
    }
    if (inBlockComment) {
      out += ch;
      if (ch === '*' && next === '/') {
        out += '/';
        inBlockComment = false;
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }
    if (inSingle) {
      out += ch;
      if (ch === "'" && next === "'") {
        out += "'";
        i += 2;
        continue;
      }
      if (ch === '\\' && next) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }
    if (inDouble) {
      out += ch;
      if (ch === '"' && next === '"') {
        out += '"';
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      out += '--';
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      out += '/*';
      i += 2;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      out += ch;
      if (hasTopLevelSemicolonAfterToken) sawTokenAfterSemi = true;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      if (hasTopLevelSemicolonAfterToken) sawTokenAfterSemi = true;
      i += 1;
      continue;
    }

    if (ch === ';') {
      if (firstKeyword) hasTopLevelSemicolonAfterToken = true;
      out += ch;
      i += 1;
      continue;
    }

    if (!/\s/.test(ch)) {
      if (hasTopLevelSemicolonAfterToken) sawTokenAfterSemi = true;
    }

    if (!firstKeyword && /[A-Za-z]/.test(ch)) {
      let wordEnd = i;
      while (wordEnd < n && /[A-Za-z_]/.test(sql[wordEnd])) wordEnd += 1;
      firstKeyword = sql.slice(i, wordEnd).toUpperCase();
    }

    if (ch === '?') {
      const value = inputParams[paramIdx];
      paramIdx += 1;

      const preceding = out.slice(-24);
      const isInClause = /\bIN\s*\(\s*$/i.test(preceding);

      if (isInClause && Array.isArray(value)) {
        if (value.length === 0) {
          out += 'NULL';
        } else {
          const placeholders = value.map((item) => {
            flatParams.push(item);
            return `$${flatParams.length}`;
          });
          out += placeholders.join(', ');
        }
      } else {
        flatParams.push(value);
        out += `$${flatParams.length}`;
      }
      i += 1;
      continue;
    }

    out += ch;
    topLevelText += ch;
    i += 1;
  }

  let finalSql = out;
  const isSingleInsert =
    firstKeyword === 'INSERT' &&
    !sawTokenAfterSemi &&
    !/\bRETURNING\b/i.test(topLevelText);

  if (isSingleInsert) {
    finalSql = finalSql.replace(/;\s*$/, '') + ' RETURNING *';
  }

  return { text: finalSql, values: flatParams, isSingleInsert };
}

function attachResultMeta(res, isInsert) {
  const rows = Array.isArray(res.rows) ? res.rows : [];
  if (isInsert && rows.length > 0 && rows[0].id !== undefined && rows[0].id !== null) {
    rows.insertId = Number(rows[0].id);
  } else {
    rows.insertId = 0;
  }
  rows.affectedRows = res.rowCount ?? rows.length ?? 0;
  rows.changedRows = rows.affectedRows;
  return [rows, res];
}

async function runQuery(target, sql, params) {
  const { text, values, isSingleInsert } = preparePgQuery(sql, params);
  const res = await target.query(text, values);
  return attachResultMeta(res, isSingleInsert);
}

const pgPool = new pg.Pool(buildPgConnectionConfig());
pgPool.on('error', (err) => {
  console.error('[pgPool] Unexpected idle client error:', err.message);
});

export const pool = {
  async query(sql, params) {
    return runQuery(pgPool, sql, params);
  },
  async rawQuery(sql) {
    return pgPool.query(sql);
  },
  async getConnection() {
    const client = await pgPool.connect();
    let released = false;
    return {
      async beginTransaction() {
        await client.query('BEGIN');
      },
      async commit() {
        await client.query('COMMIT');
      },
      async rollback() {
        await client.query('ROLLBACK');
      },
      async query(sql, params) {
        return runQuery(client, sql, params);
      },
      async rawQuery(sql) {
        return client.query(sql);
      },
      release() {
        if (!released) {
          released = true;
          client.release();
        }
      },
    };
  },
  async end() {
    await pgPool.end();
  },
};

export async function createMigrationClient() {
  const client = new pg.Client(buildPgConnectionConfig({ max: undefined }));
  await client.connect();
  return {
    async query(sql, params) {
      if (params === undefined) {
        const res = await client.query(sql);
        return attachResultMeta(res, false);
      }
      return runQuery(client, sql, params);
    },
    async rawQuery(sql) {
      return client.query(sql);
    },
    async end() {
      await client.end();
    },
  };
}

export async function checkDbHealth() {
  try {
    await pgPool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
