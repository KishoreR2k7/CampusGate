import dotenv from 'dotenv';

dotenv.config();

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  db: {
    connectionString: process.env.DATABASE_URL || '',
    host: process.env.DB_HOST || process.env.PGHOST || 'postgres',
    port: Number(process.env.DB_PORT || process.env.PGPORT || 5432),
    socketPath: process.env.DB_SOCKET_PATH || process.env.INSTANCE_UNIX_SOCKET || '',
    database: process.env.POSTGRES_DB || process.env.PGDATABASE || process.env.MYSQL_DATABASE || 'campusgate',
    user: process.env.POSTGRES_USER || process.env.PGUSER || process.env.MYSQL_USER || 'campusgate',
    password: process.env.POSTGRES_PASSWORD || process.env.PGPASSWORD || process.env.MYSQL_PASSWORD || 'campusgate_pass',
    sslMode: (process.env.DB_SSL ?? 'auto').toLowerCase(),
    sslRejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true',
  },
  seedOnEmpty: (process.env.SEED_ON_EMPTY ?? 'false').toLowerCase() === 'true',
  cookieSecure: process.env.COOKIE_SECURE || 'auto',
  cookieSameSite: process.env.COOKIE_SAME_SITE || 'auto',
  jwtSecret: process.env.JWT_SECRET || 'campusgate-dev-jwt-secret',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET || `${process.env.JWT_SECRET || 'campusgate-dev-jwt-secret'}:refresh`,
  mockMcp: (process.env.MOCK_MCP ?? 'true').toLowerCase() === 'true',
  swiggyMcpUrl: process.env.SWIGGY_MCP_URL || 'https://mcp.swiggy.com/food',
  swiggyMcpCallbackUrl:
    process.env.SWIGGY_MCP_CALLBACK_URL || 'http://localhost:4000/api/mcp/callback',
  mcpTokenKey:
    process.env.MCP_TOKEN_KEY || 'campusgate-dev-mcp-token-aes256-key-32bytes',
  llmProvider: process.env.LLM_PROVIDER || 'none',
  llmApiKey: process.env.LLM_API_KEY || '',
  demoMode: (process.env.DEMO_MODE ?? 'true').toLowerCase() === 'true',
};
