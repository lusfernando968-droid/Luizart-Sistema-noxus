import { createClient } from "npm:@supabase/supabase-js@2";
import { handleMcpJsonRpc } from "./mcp.ts";
import {
  buildClientsSummary,
  buildCoursesAndMentorshipSummary,
  buildDailyBriefing,
  buildFinancialSummary,
  buildInventoryAlerts,
  buildScheduleOverview,
  buildStrategySummary,
  fetchStudioDataset,
  type SupabaseLikeClient,
} from "./reports.ts";
import {
  buildResponseHeaders,
  constantTimeEqual,
  extractApiTokenFromHeaders,
  generateMuseApiToken,
  getTokenPrefix,
  hashIpAddress,
  sha256Hex,
} from "./security.ts";

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  key_hash: string;
  scopes: string[];
  is_active: boolean;
  rate_limit_per_min: number;
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
}

function getSubPath(url: URL): string {
  const fnMarker = "/luizart-muse-api";
  const idx = url.pathname.indexOf(fnMarker);
  const raw = idx >= 0 ? url.pathname.slice(idx + fnMarker.length) : url.pathname;
  const normalized = raw.replace(/\/+$/, "");
  return normalized || "/";
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  const payload = body === null ? null : JSON.stringify(body);
  return new Response(payload, {
    status,
    headers: buildResponseHeaders(extraHeaders),
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  const startedAt = Date.now();

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: buildResponseHeaders() });
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return jsonResponse(
      { error: "Method not allowed. Esta API é estritamente somente leitura." },
      405
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Server configuration missing" }, 500);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    db: { schema: "luizart" },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const url = new URL(req.url);
  const subPath = getSubPath(url);
  const ipHash = await hashIpAddress(req.headers);
  const userAgent = (req.headers.get("user-agent") || "").slice(0, 160);

  const writeAudit = async (params: {
    keyId?: string | null;
    keyPrefix?: string;
    transport: "mcp" | "rest" | "admin" | "unknown";
    action: string;
    statusCode: number;
  }) => {
    try {
      await supabaseAdmin.from("luizart_muse_audit_logs").insert({
        key_id: params.keyId ?? null,
        key_prefix: params.keyPrefix ?? "",
        transport: params.transport,
        action: params.action.slice(0, 120),
        status_code: params.statusCode,
        ip_hash: ipHash,
        user_agent: userAgent,
        duration_ms: Math.max(0, Date.now() - startedAt),
      });
    } catch {
      // Audit logging must not crash valid responses
    }
  };

  // Reject tokens leaked in query parameters
  if (
    url.searchParams.has("token") ||
    url.searchParams.has("api_key") ||
    url.searchParams.has("key")
  ) {
    await writeAudit({
      transport: "unknown",
      action: "rejected_query_token",
      statusCode: 400,
    });
    return jsonResponse(
      {
        error:
          "Por segurança, nunca envie o token na URL. Use o cabeçalho Authorization: Bearer <token> ou x-api-key.",
      },
      400
    );
  }

  // Brute-force guard on repeated 401 attempts from same IP hash
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { count: recentFailures } = await supabaseAdmin
    .from("luizart_muse_audit_logs")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .eq("status_code", 401)
    .gte("created_at", fiveMinAgo);

  if ((recentFailures || 0) >= 20) {
    return jsonResponse(
      { error: "Muitas tentativas inválidas. Aguarde alguns minutos." },
      429,
      { "Retry-After": "300" }
    );
  }

  const rawToken = extractApiTokenFromHeaders(req.headers);
  if (!rawToken) {
    await writeAudit({
      transport: subPath === "/mcp" ? "mcp" : "rest",
      action: `missing_token:${req.method} ${subPath}`,
      statusCode: 401,
    });
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const tokenHash = await sha256Hex(rawToken);
  const { data: keyData, error: keyError } = await supabaseAdmin
    .from("luizart_muse_api_keys")
    .select(
      "id, name, key_prefix, key_hash, scopes, is_active, rate_limit_per_min, last_used_at, expires_at, created_at"
    )
    .eq("key_hash", tokenHash)
    .maybeSingle();

  const keyRow = keyData as ApiKeyRow | null;
  const isExpired =
    Boolean(keyRow?.expires_at) && new Date(keyRow!.expires_at!).getTime() <= Date.now();

  if (
    keyError ||
    !keyRow ||
    !constantTimeEqual(keyRow.key_hash, tokenHash) ||
    !keyRow.is_active ||
    isExpired
  ) {
    await writeAudit({
      keyId: keyRow?.id ?? null,
      keyPrefix: getTokenPrefix(rawToken),
      transport: subPath === "/mcp" ? "mcp" : "rest",
      action: `invalid_token:${req.method} ${subPath}`,
      statusCode: 401,
    });
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  // Sliding-window rate limit per API key (last 60s)
  const oneMinuteAgo = new Date(Date.now() - 60 * 1000).toISOString();
  const { count: keyRequestsLastMin } = await supabaseAdmin
    .from("luizart_muse_audit_logs")
    .select("id", { count: "exact", head: true })
    .eq("key_id", keyRow.id)
    .gte("created_at", oneMinuteAgo);

  if ((keyRequestsLastMin || 0) >= keyRow.rate_limit_per_min) {
    await writeAudit({
      keyId: keyRow.id,
      keyPrefix: keyRow.key_prefix,
      transport: subPath === "/mcp" ? "mcp" : "rest",
      action: `rate_limited:${req.method} ${subPath}`,
      statusCode: 429,
    });
    return jsonResponse(
      { error: "Rate limit exceeded. Tente novamente em 1 minuto." },
      429,
      { "Retry-After": "60" }
    );
  }

  // Update last_used_at asynchronously (non-blocking best-effort)
  await supabaseAdmin
    .from("luizart_muse_api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", keyRow.id);

  // Admin management: Status & Audit log (no plaintext secrets ever returned)
  if (req.method === "GET" && subPath === "/status") {
    const { data: logs } = await supabaseAdmin
      .from("luizart_muse_audit_logs")
      .select("id, key_prefix, transport, action, status_code, duration_ms, created_at")
      .order("created_at", { ascending: false })
      .limit(20);

    await writeAudit({
      keyId: keyRow.id,
      keyPrefix: keyRow.key_prefix,
      transport: "admin",
      action: "GET /status",
      statusCode: 200,
    });

    return jsonResponse({
      ok: true,
      key: {
        id: keyRow.id,
        name: keyRow.name,
        key_prefix: keyRow.key_prefix,
        scopes: keyRow.scopes,
        rate_limit_per_min: keyRow.rate_limit_per_min,
        last_used_at: keyRow.last_used_at,
        created_at: keyRow.created_at,
      },
      recent_audit_logs: logs || [],
    });
  }

  // Admin management: Rotate active key (requires valid current key)
  if (req.method === "POST" && subPath === "/rotate-key") {
    const newToken = generateMuseApiToken();
    const newHash = await sha256Hex(newToken);
    const newPrefix = getTokenPrefix(newToken);

    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from("luizart_muse_api_keys")
      .insert({
        name: keyRow.name,
        key_prefix: newPrefix,
        key_hash: newHash,
        scopes: keyRow.scopes,
        is_active: true,
        rate_limit_per_min: keyRow.rate_limit_per_min,
      })
      .select("id, name, key_prefix, created_at")
      .single();

    if (insertErr || !inserted) {
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "admin",
        action: "POST /rotate-key:failed",
        statusCode: 500,
      });
      return jsonResponse({ error: "Não foi possível gerar nova chave." }, 500);
    }

    await supabaseAdmin
      .from("luizart_muse_api_keys")
      .update({ is_active: false, revoked_at: new Date().toISOString() })
      .eq("id", keyRow.id);

    await writeAudit({
      keyId: inserted.id,
      keyPrefix: newPrefix,
      transport: "admin",
      action: `POST /rotate-key:from:${keyRow.key_prefix}`,
      statusCode: 200,
    });

    return jsonResponse({
      ok: true,
      message: "Nova chave gerada e chave anterior revogada com sucesso.",
      token: newToken,
      key: inserted,
    });
  }

  const loadDataset = () => fetchStudioDataset(supabaseAdmin as unknown as SupabaseLikeClient);

  // MCP Streamable HTTP endpoint (POST /mcp or POST / with JSON-RPC payload)
  if (req.method === "POST" && (subPath === "/mcp" || subPath === "/")) {
    let parsedBody: unknown;
    try {
      parsedBody = await req.json();
    } catch {
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "mcp",
        action: "mcp:parse_error",
        statusCode: 400,
      });
      return jsonResponse(
        { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
        400
      );
    }

    try {
      const mcpResult = await handleMcpJsonRpc(parsedBody, loadDataset);
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "mcp",
        action: mcpResult.action,
        statusCode: mcpResult.status,
      });
      const extra: Record<string, string> = mcpResult.sessionId
        ? { "Mcp-Session-Id": mcpResult.sessionId }
        : {};
      return jsonResponse(mcpResult.body, mcpResult.status, extra);
    } catch (err) {
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "mcp",
        action: "mcp:internal_error",
        statusCode: 500,
      });
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32603,
            message: err instanceof Error ? err.message : "Internal MCP error",
          },
        },
        500
      );
    }
  }

  // REST read-only report endpoints
  if (req.method === "GET") {
    try {
      const dateParam = url.searchParams.get("date") || undefined;
      const daysParam = url.searchParams.get("days")
        ? Number(url.searchParams.get("days"))
        : undefined;
      const monthParam = url.searchParams.get("month") || undefined;
      const yearParam = url.searchParams.get("year")
        ? Number(url.searchParams.get("year"))
        : undefined;

      const dataset = await loadDataset();
      let payload: unknown;
      let action = `GET ${subPath}`;

      switch (subPath) {
        case "/":
        case "/briefing":
          payload = buildDailyBriefing(dataset, { date: dateParam });
          action = "GET /briefing";
          break;
        case "/agenda":
          payload = buildScheduleOverview(dataset, { date: dateParam, days: daysParam });
          break;
        case "/financial":
          payload = buildFinancialSummary(dataset, {
            month: monthParam,
            year: yearParam,
            date: dateParam,
          });
          break;
        case "/clients":
          payload = buildClientsSummary(dataset, { date: dateParam });
          break;
        case "/inventory":
          payload = buildInventoryAlerts(dataset, { date: dateParam });
          break;
        case "/courses":
        case "/mentorship":
          payload = buildCoursesAndMentorshipSummary(dataset, { date: dateParam });
          break;
        case "/strategy":
          payload = buildStrategySummary(dataset, { date: dateParam });
          break;
        default:
          await writeAudit({
            keyId: keyRow.id,
            keyPrefix: keyRow.key_prefix,
            transport: "rest",
            action: `not_found:${subPath}`,
            statusCode: 404,
          });
          return jsonResponse({ error: "Endpoint não encontrado" }, 404);
      }

      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "rest",
        action,
        statusCode: 200,
      });

      return jsonResponse(payload, 200);
    } catch (err) {
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "rest",
        action: `error:${subPath}`,
        statusCode: 500,
      });
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Erro interno ao gerar relatório" },
        500
      );
    }
  }

  return jsonResponse({ error: "Not found" }, 404);
});
