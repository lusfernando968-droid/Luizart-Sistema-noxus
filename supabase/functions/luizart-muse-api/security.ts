export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bytesA = new TextEncoder().encode(a);
  const bytesB = new TextEncoder().encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;

  for (let i = 0; i < maxLen; i++) {
    const byteA = i < bytesA.length ? bytesA[i] : 0;
    const byteB = i < bytesB.length ? bytesB[i] : 0;
    diff |= byteA ^ byteB;
  }

  return diff === 0;
}

export function generateMuseApiToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const base64Url = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  return `nlz_live_${base64Url}`;
}

export function getTokenPrefix(token: string): string {
  if (!token) return "";
  return `${token.slice(0, 15)}…`;
}

/**
 * Extracts API key strictly from HTTP headers (`Authorization: Bearer <token>` or `x-api-key`).
 * Never accepts tokens via URL query parameters to avoid proxy/browser history leaks.
 */
export function extractApiTokenFromHeaders(headers: Headers): string | null {
  const authHeader = headers.get("authorization");
  if (authHeader) {
    const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader.trim());
    if (match && match[1].length >= 16) {
      return match[1];
    }
  }

  const apiKeyHeader = headers.get("x-api-key");
  if (apiKeyHeader) {
    const trimmed = apiKeyHeader.trim();
    if (trimmed.length >= 16 && !/\s/.test(trimmed)) {
      return trimmed;
    }
  }

  return null;
}

export async function hashIpAddress(headers: Headers): Promise<string> {
  const forwarded = headers.get("x-forwarded-for");
  const rawIp =
    (forwarded ? forwarded.split(",")[0].trim() : null) ||
    headers.get("cf-connecting-ip")?.trim() ||
    headers.get("x-real-ip")?.trim() ||
    "unknown";

  const fullHash = await sha256Hex(`luizart-ip:${rawIp}`);
  return fullHash.slice(0, 16);
}

export function buildResponseHeaders(extraHeaders: Record<string, string> = {}): Record<string, string> {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-api-key, content-type, mcp-session-id, mcp-protocol-version",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    ...extraHeaders,
  };
}
