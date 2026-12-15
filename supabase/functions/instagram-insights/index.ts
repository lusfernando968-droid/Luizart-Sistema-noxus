// Edge Function: dashboard do Instagram do Noxus Luizart.
//
// Busca os dados DIRETO na Instagram API with Instagram Login
// (graph.instagram.com) com o token long-lived da @luizzz.art, guardado
// somente no banco (luizart.instagram_connection, RLS sem acesso público).
// O front-end nunca recebe o token.
//
// Ações (POST JSON { action }):
//   status     -> conectado?, username, validade do token
//   connect    -> { access_token } valida em /me e salva (só servidor)
//   insights   -> perfil + métricas 30d + demografia + top mídias +
//                 histórico de snapshots; { force_refresh: true } ignora
//                 o cache do dia. Renova o token quando necessário.
//   disconnect -> apaga a conexão e os snapshots
//
// Autenticação: o login atual do Noxus é por código de acesso da equipe
// (luizart.team), não Supabase Auth. O front-end manda os headers
// x-noxus-user-id + x-noxus-access-code e aqui conferimos no banco via
// service_role. Assistente (role ASSISTANT) não acessa o Instagram.
// Quando o Noxus migrar para Supabase Auth, trocar esta validação por JWT.
//
// Deploy (manual, aprovado pelo Luiz):
//   1. Rodar database/instagram_dashboard_schema.sql no SQL Editor.
//   2. supabase functions deploy instagram-insights
//      (o front-end chama com a anon key no Authorization, então o
//       verify_jwt padrão do gateway continua valendo.)

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  buildMetrics,
  estimateTokenExpiry,
  isPlausibleInstagramToken,
  labelViewsByFormat,
  parseBreakdown,
  parseMediaItem,
  parseProfile,
  parseRefreshResponse,
  parseTotalValueInsights,
  periodRange,
  saoPauloDateKey,
  shouldRefreshToken,
  sortTopMedia,
  type InstagramDashboard,
  type InstagramHistoryPoint,
  type InstagramProfile,
  type InstagramStatus,
  type InstagramTopMedia,
} from "./instagram.ts";

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const GRAPH_BASE = "https://graph.instagram.com";
const PERIOD_DAYS = 30;

interface ConnectionRow {
  id: string;
  ig_user_id: string;
  username: string;
  access_token: string;
  token_expires_at: string | null;
  token_refreshed_at: string | null;
  connected_at: string;
  updated_at: string;
}

function responseHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "authorization, apikey, content-type, x-noxus-user-id, x-noxus-access-code",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders() });
}

function constantTimeEqual(a: string, b: string): boolean {
  const bytesA = new TextEncoder().encode(a);
  const bytesB = new TextEncoder().encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (i < bytesA.length ? bytesA[i] : 0) ^ (i < bytesB.length ? bytesB[i] : 0);
  }
  return diff === 0;
}

// Cliente mínimo tipado o bastante para esta função (padrão da luizart-muse-api).
interface QueryChain {
  select(columns: string): QueryChain;
  eq(column: string, value: unknown): QueryChain;
  order(column: string, options?: { ascending?: boolean }): QueryChain;
  limit(count: number): QueryChain;
  insert(rows: Record<string, unknown>[]): QueryChain;
  update(fields: Record<string, unknown>): QueryChain;
  upsert(
    rows: Record<string, unknown>[],
    options?: { onConflict?: string }
  ): QueryChain;
  delete(): QueryChain;
  maybeSingle(): Promise<{ data: unknown; error: { message: string } | null }>;
  then<TResult = { data: unknown[] | null; error: { message: string } | null }>(
    onfulfilled?: (
      value: { data: unknown[] | null; error: { message: string } | null }
    ) => TResult | PromiseLike<TResult>
  ): Promise<TResult>;
}

interface DbClient {
  from(table: string): QueryChain;
}

async function requireNoxusUser(
  db: DbClient,
  req: Request
): Promise<{ ok: true } | { ok: false; response: Response }> {
  const userId = req.headers.get("x-noxus-user-id")?.trim();
  const accessCode = req.headers.get("x-noxus-access-code")?.trim();
  if (!userId || !accessCode) {
    return {
      ok: false,
      response: json({ error: "Sessão do Noxus não informada. Entre de novo no sistema." }, 401),
    };
  }
  const { data, error } = await db
    .from("team")
    .select("id, name, role, isActive, accessCode")
    .eq("id", userId)
    .maybeSingle();
  const member = data as {
    id: string;
    name: string | null;
    role: string | null;
    isActive: boolean | null;
    accessCode: string | null;
  } | null;
  if (
    error ||
    !member ||
    member.isActive !== true ||
    !member.accessCode ||
    !constantTimeEqual(member.accessCode.toUpperCase(), accessCode.toUpperCase())
  ) {
    return {
      ok: false,
      response: json({ error: "Acesso não autorizado. Entre de novo no sistema." }, 401),
    };
  }
  if (member.role === "ASSISTANT" || member.name?.includes("Gabriel")) {
    return {
      ok: false,
      response: json({ error: "O dashboard do Instagram é só para o proprietário." }, 403),
    };
  }
  return { ok: true };
}

async function getConnection(db: DbClient): Promise<ConnectionRow | null> {
  const { data, error } = await db
    .from("instagram_connection")
    .select(
      "id, ig_user_id, username, access_token, token_expires_at, token_refreshed_at, connected_at, updated_at"
    )
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Falha ao ler a conexão do Instagram: ${error.message}`);
  return (data as ConnectionRow | null) ?? null;
}

function statusOf(connection: ConnectionRow | null): InstagramStatus {
  return {
    connected: connection !== null,
    username: connection?.username ?? null,
    tokenExpiresAt: connection?.token_expires_at ?? null,
    connectedAt: connection?.connected_at ?? null,
  };
}

async function graphGet(
  path: string,
  token: string,
  params: Record<string, string> = {}
): Promise<unknown> {
  const url = new URL(`${GRAPH_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set("access_token", token);
  const res = await fetch(url.toString(), { method: "GET" });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      body && typeof body === "object" && "error" in body
        ? JSON.stringify((body as { error: unknown }).error)
        : `HTTP ${res.status}`;
    throw new Error(`Instagram API ${path}: ${message}`);
  }
  return body;
}

/** Tenta renovar o token; devolve a conexão atualizada ou a original. */
async function maybeRefreshToken(
  db: DbClient,
  connection: ConnectionRow,
  now: Date
): Promise<{ connection: ConnectionRow; refreshed: boolean }> {
  if (
    !shouldRefreshToken(connection.token_expires_at, connection.token_refreshed_at, now)
  ) {
    return { connection, refreshed: false };
  }
  try {
    const raw = await graphGet("/refresh_access_token", connection.access_token, {
      grant_type: "ig_refresh_token",
    });
    const parsed = parseRefreshResponse(raw, now);
    if (!parsed) return { connection, refreshed: false };
    const fields = {
      access_token: parsed.accessToken,
      token_expires_at: parsed.expiresAt,
      token_refreshed_at: now.toISOString(),
      updated_at: now.toISOString(),
    };
    const { error } = await db
      .from("instagram_connection")
      .update(fields)
      .eq("id", connection.id);
    if (error) return { connection, refreshed: false };
    return { connection: { ...connection, ...fields }, refreshed: true };
  } catch {
    // Token com menos de 24h não renova ainda; segue com o atual.
    return { connection, refreshed: false };
  }
}

async function fetchProfile(token: string): Promise<InstagramProfile> {
  const raw = await graphGet("/me", token, {
    fields:
      "user_id,username,name,account_type,profile_picture_url,followers_count,follows_count,media_count",
  });
  const profile = parseProfile(raw);
  if (!profile) throw new Error("A API do Instagram não retornou o perfil da conta.");
  return profile;
}

async function fetchTopMedia(
  token: string,
  unavailable: string[]
): Promise<InstagramTopMedia[]> {
  let mediaRaw: unknown;
  try {
    mediaRaw = await graphGet("/me/media", token, {
      fields:
        "id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count",
      limit: "12",
    });
  } catch {
    unavailable.push("topMedia");
    return [];
  }
  const list =
    mediaRaw && typeof mediaRaw === "object" && Array.isArray((mediaRaw as { data?: unknown }).data)
      ? ((mediaRaw as { data: unknown[] }).data)
      : [];
  const items: InstagramTopMedia[] = [];
  for (const entry of list.slice(0, 8)) {
    const base = parseMediaItem(entry);
    if (!base) continue;
    let totals: Record<string, number | null> = {};
    try {
      const insightsRaw = await graphGet(`/${base.id}/insights`, token, {
        metric: "views,reach,likes,comments,shares,saved,total_interactions",
      });
      totals = parseTotalValueInsights(insightsRaw);
    } catch {
      // Nem todo formato aceita todas as métricas; usa curtidas/comentários.
    }
    const item = parseMediaItem(entry, totals);
    if (item) items.push(item);
  }
  return sortTopMedia(items).slice(0, 6);
}

async function loadHistory(db: DbClient): Promise<InstagramHistoryPoint[]> {
  const { data, error } = await db
    .from("instagram_snapshots")
    .select("snapshot_date, followers_count, views, total_interactions")
    .order("snapshot_date", { ascending: true })
    .limit(60);
  if (error || !Array.isArray(data)) return [];
  return data.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      date: String(r.snapshot_date),
      followers: typeof r.followers_count === "number" ? r.followers_count : null,
      views: typeof r.views === "number" ? r.views : null,
      interactions:
        typeof r.total_interactions === "number" ? r.total_interactions : null,
    };
  });
}

async function buildDashboard(
  db: DbClient,
  connection: ConnectionRow,
  now: Date
): Promise<InstagramDashboard> {
  const { connection: conn, refreshed } = await maybeRefreshToken(db, connection, now);
  const token = conn.access_token;
  const igId = conn.ig_user_id;
  const { since, until } = periodRange(now, PERIOD_DAYS);
  const unavailable: string[] = [];

  const profile = await fetchProfile(token);

  // Métricas principais do período (total_value). Se um grupo falhar,
  // os outros continuam e o card mostra "Indisponível".
  let totals: Record<string, number | null> = {};
  try {
    const raw = await graphGet(`/${igId}/insights`, token, {
      metric:
        "views,reach,total_interactions,accounts_engaged,likes,comments,shares,saves,replies,profile_links_taps",
      period: "day",
      metric_type: "total_value",
      since,
      until,
    });
    totals = parseTotalValueInsights(raw);
  } catch {
    unavailable.push("metrics");
  }

  let followsRaw: unknown = null;
  try {
    followsRaw = await graphGet(`/${igId}/insights`, token, {
      metric: "follows_and_unfollows",
      period: "day",
      metric_type: "total_value",
      breakdown: "follow_type",
      since,
      until,
    });
  } catch {
    unavailable.push("followsAndUnfollows");
  }

  const { metrics, unavailable: missingMetrics } = buildMetrics(totals, followsRaw);
  unavailable.push(...missingMetrics);

  let viewsByFormat: InstagramDashboard["viewsByFormat"] = [];
  try {
    const raw = await graphGet(`/${igId}/insights`, token, {
      metric: "views",
      period: "day",
      metric_type: "total_value",
      breakdown: "media_product_type",
      since,
      until,
    });
    viewsByFormat = labelViewsByFormat(parseBreakdown(raw, "views"));
  } catch {
    unavailable.push("viewsByFormat");
  }

  const demographics: InstagramDashboard["demographics"] = {
    city: [],
    age: [],
    gender: [],
  };
  for (const breakdown of ["city", "age", "gender"] as const) {
    try {
      const raw = await graphGet(`/${igId}/insights`, token, {
        metric: "follower_demographics",
        period: "lifetime",
        metric_type: "total_value",
        breakdown,
      });
      demographics[breakdown] = parseBreakdown(raw, "follower_demographics").slice(0, 8);
    } catch {
      unavailable.push(`demographics.${breakdown}`);
    }
  }

  const topMedia = await fetchTopMedia(token, unavailable);

  const dashboard: InstagramDashboard = {
    connected: true,
    username: profile.username,
    profile,
    period: { since, until, days: PERIOD_DAYS },
    metrics,
    viewsByFormat,
    demographics,
    topMedia,
    history: [],
    unavailable: [...new Set(unavailable)],
    fetchedAt: now.toISOString(),
    tokenExpiresAt: conn.token_expires_at,
    tokenRefreshed: refreshed,
    fromCache: false,
  };

  // Snapshot do dia (cache + histórico). Falha aqui não quebra a tela.
  try {
    await db.from("instagram_snapshots").upsert(
      [
        {
          snapshot_date: saoPauloDateKey(now),
          username: profile.username,
          followers_count: profile.followersCount,
          views: metrics.views,
          total_interactions: metrics.totalInteractions,
          metrics: { ...dashboard, history: [] },
          updated_at: now.toISOString(),
        },
      ],
      { onConflict: "snapshot_date" }
    );
  } catch {
    // segue sem cache
  }

  dashboard.history = await loadHistory(db);
  return dashboard;
}

async function cachedDashboard(
  db: DbClient,
  now: Date
): Promise<InstagramDashboard | null> {
  const { data, error } = await db
    .from("instagram_snapshots")
    .select("snapshot_date, metrics")
    .eq("snapshot_date", saoPauloDateKey(now))
    .maybeSingle();
  if (error || !data) return null;
  const row = data as { metrics?: unknown };
  const cached = row.metrics as InstagramDashboard | undefined;
  if (!cached || cached.connected !== true) return null;
  return { ...cached, history: await loadHistory(db), fromCache: true };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { headers: responseHeaders() });
  if (req.method !== "POST") return json({ error: "Método não suportado." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: "Função sem configuração do Supabase." }, 500);
  }
  const db = createClient(supabaseUrl, serviceRoleKey, {
    db: { schema: "luizart" },
    auth: { persistSession: false },
  }) as unknown as DbClient;

  const auth = await requireNoxusUser(db, req);
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Corpo da requisição inválido." }, 400);
  }
  const action = typeof body.action === "string" ? body.action : "";
  const now = new Date();

  try {
    if (action === "status") {
      return json(statusOf(await getConnection(db)));
    }

    if (action === "connect") {
      const token =
        typeof body.access_token === "string" ? body.access_token.trim() : "";
      if (!isPlausibleInstagramToken(token)) {
        return json(
          { error: "Token inválido. Cole o token completo gerado no painel da Meta." },
          400
        );
      }
      let profile: InstagramProfile;
      try {
        profile = await fetchProfile(token);
      } catch {
        return json(
          {
            error:
              "Não consegui validar esse token no Instagram. Confira se ele foi gerado para a @luizzz.art com as permissões de perfil e insights.",
          },
          400
        );
      }
      // Tenta renovar já na conexão para saber a validade real; se o token
      // tiver menos de 24h a Meta recusa e usamos a estimativa de 60 dias.
      let accessToken = token;
      let expiresAt = estimateTokenExpiry(now).toISOString();
      let refreshedAt: string | null = null;
      try {
        const raw = await graphGet("/refresh_access_token", token, {
          grant_type: "ig_refresh_token",
        });
        const parsed = parseRefreshResponse(raw, now);
        if (parsed) {
          accessToken = parsed.accessToken;
          expiresAt = parsed.expiresAt;
          refreshedAt = now.toISOString();
        }
      } catch {
        // mantém estimativa
      }
      const existing = await getConnection(db);
      const fields = {
        ig_user_id: profile.igUserId,
        username: profile.username,
        access_token: accessToken,
        token_expires_at: expiresAt,
        token_refreshed_at: refreshedAt,
        updated_at: now.toISOString(),
      };
      const { error } = existing
        ? await db.from("instagram_connection").update(fields).eq("id", existing.id)
        : await db.from("instagram_connection").insert([fields]);
      if (error) throw new Error(error.message);
      return json({
        connected: true,
        username: profile.username,
        tokenExpiresAt: expiresAt,
        connectedAt: existing?.connected_at ?? now.toISOString(),
      } satisfies InstagramStatus);
    }

    if (action === "disconnect") {
      const existing = await getConnection(db);
      if (existing) {
        await db.from("instagram_connection").delete().eq("id", existing.id);
        await db.from("instagram_snapshots").delete().eq("username", existing.username);
      }
      return json(statusOf(null));
    }

    if (action === "insights") {
      const connection = await getConnection(db);
      if (!connection) return json({ connected: false });
      if (body.force_refresh !== true) {
        const cached = await cachedDashboard(db, now);
        if (cached) return json(cached);
      }
      try {
        return json(await buildDashboard(db, connection, now));
      } catch (err) {
        // Token vencido/revogado ou API fora: devolve o último snapshot
        // se existir, senão erro claro para reconectar.
        const cached = await cachedDashboard(db, now);
        if (cached) return json(cached);
        const message = err instanceof Error ? err.message : "Erro desconhecido";
        return json(
          {
            error:
              "Não consegui buscar os dados no Instagram agora. Se o token venceu, gere um novo no painel da Meta e conecte de novo.",
            detail: message,
          },
          502
        );
      }
    }

    return json({ error: "Ação desconhecida." }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro desconhecido";
    return json({ error: "Erro interno no dashboard do Instagram.", detail: message }, 500);
  }
});
