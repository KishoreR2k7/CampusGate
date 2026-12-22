import mysql from 'mysql2/promise';
import { env } from '../config/env.js';

export function buildMysqlConnectionConfig({ multipleStatements = false } = {}) {
  const base = {
    user: env.db.user,
    password: env.db.password,
    database: env.db.database,
    multipleStatements,
  };

  if (env.db.socketPath) {
    return {
      ...base,
      socketPath: env.db.socketPath,
    };
  }

  const cfg = {
    ...base,
    host: env.db.host,
    port: env.db.port,
  };
  if (env.db.sslEnabled) {
    cfg.ssl = { rejectUnauthorized: false };
  }
  return cfg;
}

export const pool = mysql.createPool({
  ...buildMysqlConnectionConfig(),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

export async function createMigrationConnection() {
  return mysql.createConnection(buildMysqlConnectionConfig({ multipleStatements: true }));
}

export async function checkDbHealth() {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch (err) {
    console.error('[db] Health check error:', err.code, err.message);
    return false;
  }
}
