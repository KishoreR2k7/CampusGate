import fs from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { env } from '../config/env.js';
import {
  buildArgsForSchema,
  extractMcpPayload,
  loadToolsCatalog,
  normalizeBuildCart,
  normalizeGetCoupons,
  normalizeGetMenu,
  normalizeSearchRestaurants,
  normalizeTrackOrder,
  resolveMocksDir,
  resolveToolForCapability,
} from './adapters.js';
import { DbOAuthProvider, refreshMcpTokensIfNeeded } from './oauth.js';
import { assertToolSafeToInvoke, McpSafetyError } from './safety.js';

export class McpNotConfiguredError extends Error {
  constructor(message = 'Live MCP not configured') {
    super(message);
    this.name = 'McpNotConfiguredError';
    this.statusCode = 503;
    this.code = 'MCP_NOT_CONFIGURED';
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomMockDelayMs() {
  return 150 + Math.floor(Math.random() * 251); // 150-400 ms
}

async function readMockJson(filename) {
  const dir = resolveMocksDir();
  const fullPath = path.join(dir, filename);
  const raw = await fs.readFile(fullPath, 'utf-8');
  return JSON.parse(raw);
}

function logMcpCall(mode, tool, startedAt, ok) {
  const ms = Date.now() - startedAt;
  console.log(`[mcp:${mode}] tool=${tool} ms=${ms} ok=${ok}`);
}

function createTimedFetch(timeoutMs) {
  return async (url, init = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`MCP HTTP timeout after ${timeoutMs}ms`)), timeoutMs);
    const parentSignal = init.signal;
    const onParentAbort = () => controller.abort(parentSignal.reason);
    if (parentSignal) {
      if (parentSignal.aborted) {
        clearTimeout(timer);
        controller.abort(parentSignal.reason);
      } else {
        parentSignal.addEventListener('abort', onParentAbort, { once: true });
      }
    }
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      parentSignal?.removeEventListener?.('abort', onParentAbort);
    }
  };
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error(`${label} timed out after ${ms}ms`);
        err.code = 'MCP_TIMEOUT';
        reject(err);
      }, ms);
    }),
  ]);
}

export class MockMcp {
  async searchRestaurants({ lat, lng, query = '', vegOnly = false } = {}) {
    const start = Date.now();
    try {
      await sleep(randomMockDelayMs());
      const data = await readMockJson('restaurants.json');
      const q = String(query || '').trim().toLowerCase();

      let list = data.restaurants || [];
      if (vegOnly) {
        list = list.filter((r) => Boolean(r.veg_only));
      }
      if (q) {
        list = list.filter((r) => `${r.name} ${r.cuisine}`.toLowerCase().includes(q));
      }

      logMcpCall('mock', 'searchRestaurants', start, true);
      return {
        source: 'mock',
        demoData: true,
        center: { lat, lng },
        restaurants: list,
      };
    } catch (err) {
      logMcpCall('mock', 'searchRestaurants', start, false);
      throw err;
    }
  }

  async getMenu(restaurantIdOrOpts) {
    const start = Date.now();
    try {
      await sleep(randomMockDelayMs());
      const restaurantId =
        typeof restaurantIdOrOpts === 'object' && restaurantIdOrOpts !== null
          ? restaurantIdOrOpts.id ?? restaurantIdOrOpts.restaurantId ?? restaurantIdOrOpts.mcpRestaurantId
          : restaurantIdOrOpts;
      const mcpId =
        typeof restaurantIdOrOpts === 'object' && restaurantIdOrOpts !== null
          ? restaurantIdOrOpts.mcpRestaurantId
          : null;

      let fileId = String(restaurantId);
      const dir = resolveMocksDir();
      if (!existsSync(path.join(dir, `menu_${fileId}.json`))) {
        const restData = await readMockJson('restaurants.json');
        const found = (restData.restaurants || []).find(
          (r) =>
            String(r.id) === fileId ||
            r.mcp_restaurant_id === fileId ||
            (mcpId && r.mcp_restaurant_id === mcpId)
        );
        if (found) fileId = String(found.id);
      }

      const data = await readMockJson(`menu_${fileId}.json`);
      logMcpCall('mock', 'getMenu', start, true);
      return {
        source: 'mock',
        demoData: true,
        restaurant: data.restaurant,
        items: data.items || [],
      };
    } catch (err) {
      logMcpCall('mock', 'getMenu', start, false);
      throw err;
    }
  }

  async buildCart(items = []) {
    const start = Date.now();
    try {
      await sleep(randomMockDelayMs());
      const template = await readMockJson('cart.json');
      const total = items.reduce(
        (sum, it) => sum + Number(it.price || 0) * Number(it.qty || 1),
        0
      );
      logMcpCall('mock', 'buildCart', start, true);
      return {
        ...template,
        source: 'mock',
        demoData: true,
        simulated: true,
        items,
        subtotal: Math.round(total * 100) / 100,
      };
    } catch (err) {
      logMcpCall('mock', 'buildCart', start, false);
      throw err;
    }
  }

  async getCoupons(cart = {}) {
    const start = Date.now();
    try {
      await sleep(randomMockDelayMs());
      const data = await readMockJson('coupons.json');
      const subtotal = Number(cart?.subtotal || 0);
      const eligible = (data.coupons || []).filter(
        (c) => subtotal === 0 || subtotal >= Number(c.minOrderValue || 0)
      );
      logMcpCall('mock', 'getCoupons', start, true);
      return {
        source: 'mock',
        demoData: true,
        coupons: eligible,
      };
    } catch (err) {
      logMcpCall('mock', 'getCoupons', start, false);
      throw err;
    }
  }

  async trackOrder(id) {
    const start = Date.now();
    try {
      await sleep(randomMockDelayMs());
      logMcpCall('mock', 'trackOrder', start, true);
      return {
        source: 'mock',
        demoData: true,
        orderId: id,
        riderStatus: 'AT_GATE_POST',
        etaMinutes: 0,
      };
    } catch (err) {
      logMcpCall('mock', 'trackOrder', start, false);
      throw err;
    }
  }
}

export class LiveMcp {
  constructor({
    serverUrl = env.swiggyMcpUrl,
    timeoutMs = 8000,
    maxRetries = 1,
    clientFactory = null,
    providerFactory = null,
    tokenRefresher = refreshMcpTokensIfNeeded,
    toolsCatalogLoader = loadToolsCatalog,
  } = {}) {
    this.serverUrl = serverUrl;
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.clientFactory = clientFactory;
    this.providerFactory = providerFactory;
    this.tokenRefresher = tokenRefresher;
    this.toolsCatalogLoader = toolsCatalogLoader;
  }

  async _createSession(forceRefresh = false) {
    const tokenState = await this.tokenRefresher({
      serverUrl: this.serverUrl,
      forceRefresh,
    });
    if (!tokenState?.connected || !tokenState?.tokens?.access_token) {
      throw new McpNotConfiguredError(
        'Swiggy MCP OAuth token not connected. Authorize via GET /api/mcp/connect'
      );
    }

    const provider = this.providerFactory
      ? this.providerFactory()
      : new DbOAuthProvider({ serverUrl: this.serverUrl });

    if (this.clientFactory) {
      return await this.clientFactory({ provider, tokens: tokenState.tokens, serverUrl: this.serverUrl });
    }

    const client = new Client(
      { name: 'swiggy-campus-gate', version: '1.0.0' },
      { capabilities: {} }
    );
    const transport = new StreamableHTTPClientTransport(new URL(this.serverUrl), {
      authProvider: provider,
      fetch: createTimedFetch(this.timeoutMs),
    });

    await withTimeout(client.connect(transport), this.timeoutMs, 'LiveMCP connect');
    return {
      client,
      async close() {
        await transport.close();
      },
    };
  }

  async _invokeCapability(capability, params) {
    const start = Date.now();
    let lastErr = null;
    const totalAttempts = 1 + Math.max(0, Number(this.maxRetries ?? 1));

    for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
      let session = null;
      try {
        const forceRefresh = attempt > 1 && lastErr instanceof UnauthorizedError;
        session = await withTimeout(
          this._createSession(forceRefresh),
          this.timeoutMs,
          `LiveMCP session (${capability})`
        );

        let catalog = await this.toolsCatalogLoader();
        if ((!catalog?.tools || catalog.tools.length === 0) && typeof session.client.listTools === 'function') {
          const listed = await withTimeout(
            session.client.listTools(),
            this.timeoutMs,
            'LiveMCP tools/list'
          );
          catalog = { tools: listed?.tools || [], methodMap: {} };
        }

        const matchedTool = resolveToolForCapability(capability, catalog);
        if (!matchedTool) {
          throw new McpNotConfiguredError(
            `No verified MCP tool mapped for capability "${capability}". Run npm run mcp:tools first.`
          );
        }

        // Strict safety guard before any live MCP invocation
        assertToolSafeToInvoke(matchedTool.name);

        const args = buildArgsForSchema(capability, matchedTool, params);
        const toolResult = await withTimeout(
          session.client.callTool({ name: matchedTool.name, arguments: args }),
          this.timeoutMs,
          `LiveMCP ${matchedTool.name}`
        );

        const payload = extractMcpPayload(toolResult);
        logMcpCall('live', `${capability}:${matchedTool.name}`, start, true);
        return payload;
      } catch (err) {
        if (err instanceof McpSafetyError) {
          logMcpCall('live', capability, start, false);
          throw err;
        }
        lastErr = err;
        if (attempt < totalAttempts) {
          console.warn(
            `[mcp:live] ${capability} attempt ${attempt}/${totalAttempts} failed (${err.message}); retrying once...`
          );
        }
      } finally {
        try {
          await session?.close?.();
        } catch {
          // ignore transport cleanup errors
        }
      }
    }

    logMcpCall('live', capability, start, false);
    throw lastErr || new McpNotConfiguredError(`Live MCP ${capability} failed`);
  }

  async searchRestaurants({ lat, lng, query = '', vegOnly = false } = {}) {
    const raw = await this._invokeCapability('searchRestaurants', { lat, lng, query, vegOnly });
    return normalizeSearchRestaurants(raw, {
      lat,
      lng,
      query,
      vegOnly,
      meta: { source: 'live', demoData: false },
    });
  }

  async getMenu(restaurantIdOrOpts) {
    const params =
      typeof restaurantIdOrOpts === 'object' && restaurantIdOrOpts !== null
        ? {
            restaurantId: restaurantIdOrOpts.id ?? restaurantIdOrOpts.restaurantId,
            mcpRestaurantId: restaurantIdOrOpts.mcpRestaurantId ?? restaurantIdOrOpts.mcp_restaurant_id,
          }
        : { restaurantId: restaurantIdOrOpts };

    const raw = await this._invokeCapability('getMenu', params);
    return normalizeGetMenu(raw, {
      restaurantId: params.restaurantId,
      meta: { source: 'live', demoData: false },
    });
  }

  async buildCart(items = []) {
    const raw = await this._invokeCapability('buildCart', { items });
    return normalizeBuildCart(raw, {
      items,
      meta: { source: 'live', demoData: false },
    });
  }

  async getCoupons(cart = {}) {
    const raw = await this._invokeCapability('getCoupons', { cart });
    return normalizeGetCoupons(raw, {
      cart,
      meta: { source: 'live', demoData: false },
    });
  }

  async trackOrder(orderId) {
    const raw = await this._invokeCapability('trackOrder', { orderId });
    return normalizeTrackOrder(raw, {
      orderId,
      meta: { source: 'live', demoData: false },
    });
  }
}

export class ResilientMcp {
  constructor(live, mock) {
    this.live = live;
    this.mock = mock;
  }

  async _withFallback(method, ...args) {
    try {
      return await this.live[method](...args);
    } catch (err) {
      if (err instanceof McpSafetyError) {
        throw err;
      }
      console.warn(
        `[mcp:resilience] Live MCP ${method} failed (${err.message}); falling back to MockMcp.`
      );
      const fallback = await this.mock[method](...args);
      return {
        ...fallback,
        source: 'mock_fallback',
        demoData: true,
        fallbackReason: err.message,
      };
    }
  }

  searchRestaurants(args) {
    return this._withFallback('searchRestaurants', args);
  }

  getMenu(args) {
    return this._withFallback('getMenu', args);
  }

  buildCart(args) {
    return this._withFallback('buildCart', args);
  }

  getCoupons(args) {
    return this._withFallback('getCoupons', args);
  }

  trackOrder(args) {
    return this._withFallback('trackOrder', args);
  }
}

const mockMcp = new MockMcp();
const liveMcp = new LiveMcp();
const resilientLiveMcp = new ResilientMcp(liveMcp, mockMcp);

export function getMcp({ strictLive = false } = {}) {
  const useMock = (process.env.MOCK_MCP ?? 'true').toLowerCase() === 'true';
  if (strictLive) return liveMcp;
  return useMock ? mockMcp : resilientLiveMcp;
}
