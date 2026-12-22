/**
 * Normalizes comma-separated CLIENT_ORIGIN values (stripping trailing slashes
 * and supporting wildcard subdomains like https://*.vercel.app).
 */
export function parseAllowedOrigins(clientOriginRaw) {
  return String(clientOriginRaw || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function isOriginAllowed(origin, allowedOrigins, forwardedHostHeader = '') {
  if (!origin) return true;
  const normalizedOrigin = String(origin).trim().replace(/\/+$/, '');

  for (const pattern of allowedOrigins) {
    if (pattern === '*') return true;
    if (pattern === normalizedOrigin) return true;
    if (pattern.includes('*')) {
      const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      if (new RegExp(`^${escaped}$`, 'i').test(normalizedOrigin)) {
        return true;
      }
    }
  }

  try {
    const originHost = new URL(normalizedOrigin).host;
    const forwardedHost = String(forwardedHostHeader || '')
      .split(',')[0]
      .trim();
    if (forwardedHost && originHost === forwardedHost) {
      return true;
    }
  } catch {
    // invalid Origin URL falls through to reject
  }

  return false;
}
