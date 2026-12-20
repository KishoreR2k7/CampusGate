/**
 * Hard safety barrier preventing Campus Gate from ever calling any MCP tool
 * that places, confirms, submits, or pays for a real Swiggy order.
 */

export const BLOCKED_ORDER_TOOL_PATTERN =
  /(?:place|checkout|confirm|submit|create_order|pay|payment|charge|purchase|complete_order|upi|cod|wallet|card)/i;

export const ALLOWED_READ_PREP_CAPABILITIES = new Set([
  'searchRestaurants',
  'getMenu',
  'buildCart',
  'getCoupons',
  'trackOrder',
]);

export class McpSafetyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'McpSafetyError';
    this.statusCode = 403;
    this.code = 'MCP_TOOL_BLOCKED';
  }
}

export function assertToolSafeToInvoke(toolName, explicitAllowlist = null) {
  const name = String(toolName || '').trim();
  if (!name) {
    throw new McpSafetyError('MCP tool name cannot be empty');
  }

  if (BLOCKED_ORDER_TOOL_PATTERN.test(name)) {
    throw new McpSafetyError(
      `Safety block: MCP tool "${name}" is forbidden (order placement / payment tools are never allowed)`
    );
  }

  if (explicitAllowlist && explicitAllowlist.size > 0 && !explicitAllowlist.has(name)) {
    throw new McpSafetyError(
      `Safety allowlist: MCP tool "${name}" is not in the permitted read/cart-prep tool allowlist`
    );
  }

  return true;
}

export function filterSafeTools(tools = []) {
  return (tools || []).filter((t) => !BLOCKED_ORDER_TOOL_PATTERN.test(String(t?.name || '')));
}
