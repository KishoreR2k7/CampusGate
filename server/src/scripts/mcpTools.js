import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  discoverOAuthServerInfo,
  UnauthorizedError,
} from '@modelcontextprotocol/sdk/client/auth.js';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { DbOAuthProvider, refreshMcpTokensIfNeeded } from '../mcp/oauth.js';
import { filterSafeTools } from '../mcp/safety.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveMocksDir() {
  const candidates = [
    path.resolve(process.cwd(), 'mocks', 'mcp'),
    path.resolve(process.cwd(), '..', 'mocks', 'mcp'),
    path.resolve(__dirname, '../../../mocks/mcp'),
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  return candidates[2];
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    }),
  ]);
}

async function main() {
  const mocksDir = resolveMocksDir();
  const toolsOutPath = path.join(mocksDir, 'tools.json');
  console.log(`[mcp:tools] Connecting to ${env.swiggyMcpUrl} ...`);

  let provider = null;
  let dbReachable = true;

  try {
    await refreshMcpTokensIfNeeded();
    provider = new DbOAuthProvider();
    await provider.tokens();
  } catch (err) {
    dbReachable = false;
    console.warn(`[mcp:tools] DB/token store unavailable (${err.code || err.message}).`);
  }

  let transport = null;
  let client = null;

  try {
    client = new Client(
      { name: 'swiggy-campus-gate', version: '1.0.0' },
      { capabilities: {} }
    );

    const transportOpts = provider && dbReachable ? { authProvider: provider } : {};
    transport = new StreamableHTTPClientTransport(new URL(env.swiggyMcpUrl), transportOpts);

    await withTimeout(client.connect(transport), 8000, 'MCP connect');
    const result = await withTimeout(client.listTools(), 8000, 'MCP tools/list');
    const rawTools = Array.isArray(result?.tools) ? result.tools : [];
    const safeTools = filterSafeTools(rawTools);

    const catalog = rawTools.map((t) => ({
      name: t.name,
      description: t.description || '',
      inputSchema: t.inputSchema || {},
      blockedForOrderSafety: !safeTools.some((s) => s.name === t.name),
    }));

    await fs.mkdir(mocksDir, { recursive: true });
    await fs.writeFile(
      toolsOutPath,
      JSON.stringify(
        {
          serverUrl: env.swiggyMcpUrl,
          fetchedAt: new Date().toISOString(),
          toolCount: catalog.length,
          tools: catalog,
        },
        null,
        2
      ),
      'utf-8'
    );

    console.log(`[mcp:tools] Discovered ${catalog.length} tools. Saved -> ${toolsOutPath}`);
    for (const tool of catalog) {
      const tag = tool.blockedForOrderSafety ? ' [BLOCKED_BY_SAFETY]' : '';
      console.log(`- ${tool.name}${tag}`);
      if (tool.description) console.log(`  ${tool.description}`);
      console.log(`  schema: ${JSON.stringify(tool.inputSchema)}`);
    }
  } catch (err) {
    const isAuthErr =
      err instanceof UnauthorizedError ||
      /401|unauthori|authentication required|invalid_token/i.test(String(err?.message || ''));

    if (isAuthErr) {
      console.warn('[mcp:tools] Swiggy MCP requires OAuth 2.1 + PKCE authorization.');
      try {
        const info = await withTimeout(
          discoverOAuthServerInfo(env.swiggyMcpUrl),
          8000,
          'OAuth discovery'
        );
        console.log('[mcp:tools] Verified OAuth endpoints:', JSON.stringify({
          authorizationServerUrl: info.authorizationServerUrl,
          authorizationEndpoint: info.authorizationServerMetadata?.authorization_endpoint,
          tokenEndpoint: info.authorizationServerMetadata?.token_endpoint,
          scopesSupported: info.authorizationServerMetadata?.scopes_supported,
        }, null, 2));
      } catch (discErr) {
        console.warn(`[mcp:tools] OAuth discovery skipped: ${discErr.message}`);
      }
      console.log(
        '[mcp:tools] Next step: sign in as super_admin or ops and visit GET /api/mcp/connect ' +
          '(callback: ' +
          env.swiggyMcpCallbackUrl +
          '), then re-run `npm run mcp:tools`.'
      );
      process.exitCode = 1;
      return;
    }

    console.error('[mcp:tools] Failed to fetch tools/list:', err.message);
    process.exitCode = 1;
  } finally {
    try {
      await transport?.close?.();
    } catch {
      // ignore close errors
    }
    try {
      await pool.end();
    } catch {
      // ignore pool close errors
    }
  }
}

main();
