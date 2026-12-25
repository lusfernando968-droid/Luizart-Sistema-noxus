// Edge Function: dashboard do Instagram do Noxus Luizart.
//
// Busca os dados DIRETO na Instagram API com login unificado
// (graph.facebook.com) usando o token de usuário do sistema (SUAT, sem
// expiração) do app "Noxus Luizart", guardado somente no banco
// (luizart.instagram_connection, RLS sem acesso público).
// O front-end nunca recebe o token. Insights exigem
// instagram_manage_insights (fora da configuração atual): sem ela as
// métricas voltam null e a tela mostra "Indisponível".
//
// Ações (POST JSON { action }):
//   status     -> conectado?, username, validade do token
//   connect    -> { access_token } valida o SUAT, descobre a conta IG
//                 profissional ligada (/me/accounts, /me/businesses) e
//                 salva (só servidor)
//   insights   -> perfil + métricas 30d + demografia + top mídias +
//                 histórico de snapshots; { force_refresh: true } ignora
//                 o cache do dia.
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
  buildTrends,
  followerGrowthPct,
  mergeDailySeries,
  monthLabel,
  adsTrendPct,
  EMPTY_ADS_TOTALS,
  fillMonthlySeries,
  parseAdAccounts,
  parseAdsEntity,
  parseAdsInsights,
  parseAdsInsightsById,
  parseAdsSeries,
  sortAdAccounts,
  parseFollowsAndUnfollows,
  parseTimeSeriesInsights,
  reconstructFollowers,
  shiftDateKey,
  isPlausibleInstagramToken,
  labelViewsByFormat,
  parseBreakdown,
  mergeDiscoveredIgAccounts,
  parseDebugTokenIgIds,
  parseMediaItem,
  parseDiscoveredIgAccounts,
  parseProfile,
  parseSystemUserId,
  performDisconnect,
  parseSystemUserIgAccounts,
  parseTotalValueInsights,
  periodRange,
  saoPauloDateKey,
  sortTopMedia,
  type AdsAccount,
  type AdsAd,
  type AdsAdSet,
  type AdsAnalytics,
  type AdsCampaign,
  type AdsOverview,
  type AdsPeriod,
  type AdsSeriesPoint,
  type AdsTotals,
  type InstagramDailyPoint,
  type InstagramDashboard,
  type InstagramGrowth,
  type InstagramMetrics,
  type InstagramMonthlyPoint,
  type InstagramHistoryPoint,
  type InstagramProfile,
  type InstagramStatus,
  type InstagramTopMedia,
} from "./instagram.ts";

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const GRAPH_BASE = "https://graph.facebook.com/v21.0";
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

interface DiscoveryResult {
  profile: InstagramProfile | null;
  /** Resumo por caminho tentado, sem token, para diagnóstico na tela. */
  diagnostics: string[];
}

/** Erro da Graph API em uma linha curta e sem credenciais. */
function graphErrorSummary(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  const code = message.match(/"code":\s*(\d+)/)?.[1];
  const subcode = message.match(/"error_subcode":\s*(\d+)/)?.[1];
  const detail = message.match(/"message":\s*"([^"]{0,120})"/)?.[1];
  const parts = [
    code ? `código ${code}` : null,
    subcode ? `subcódigo ${subcode}` : null,
    detail,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : message.slice(0, 160);
}

/**
 * Descobre a conta IG profissional ligada ao SUAT tentando todos os
 * caminhos reais de um token de login unificado:
 *  1. Edges do usuário do sistema (o que um SUAT com instagram_basic
 *     consegue ler): /{su-id}/assigned_instagram_accounts,
 *     /me/assigned_instagram_accounts, /me/instagram_accounts,
 *     /{su-id}/instagram_accounts. O su-id vem de /me.
 *  2. /debug_token — granular_scopes instagram_* com target_ids.
 *     (Na prática exige app token ou dono/dev do app: erro #100.)
 *  3. /me/accounts — páginas com instagram_business_account.
 *  4. /me/businesses + edges owned/client por portfólio.
 *     (Exige business_management: erro Missing Permission.)
 * Cada candidato é validado em /{ig-id}; prefere @luizzz.art.
 * Erros de cada caminho entram no diagnóstico (nunca o token).
 */
async function discoverIgAccount(token: string): Promise<DiscoveryResult> {
  const diagnostics: string[] = [];
  // /me valida o token e dá o ID do usuário do sistema.
  const meRaw = await graphGet("/me", token, { fields: "id,name" });
  const systemUserId = parseSystemUserId(meRaw);
  diagnostics.push(
    systemUserId
      ? `usuário do sistema (/me): id ${systemUserId}`
      : "usuário do sistema (/me): sem id na resposta"
  );

  const candidateGroups: ReturnType<typeof parseDiscoveredIgAccounts>[] = [];

  const igFields =
    "id,username,name,profile_picture_url,followers_count,media_count";
  const systemUserEdges = [
    ...(systemUserId ? [`/${systemUserId}/assigned_instagram_accounts`] : []),
    "/me/assigned_instagram_accounts",
    "/me/instagram_accounts",
    ...(systemUserId ? [`/${systemUserId}/instagram_accounts`] : []),
  ];
  for (const edge of systemUserEdges) {
    try {
      const raw = await graphGet(edge, token, { fields: igFields, limit: "50" });
      const found = parseSystemUserIgAccounts(raw);
      diagnostics.push(`${edge}: ${found.length} conta(s) IG`);
      candidateGroups.push(found);
    } catch (err) {
      diagnostics.push(`${edge}: erro (${graphErrorSummary(err)})`);
    }
  }

  try {
    const debugRaw = await graphGet("/debug_token", token, {
      input_token: token,
    });
    const ids = parseDebugTokenIgIds(debugRaw);
    diagnostics.push(`debug_token: ${ids.length} conta(s) IG nos escopos`);
    candidateGroups.push(
      ids.map((igUserId) => ({ igUserId, username: null, pageId: null, pageName: null }))
    );
  } catch (err) {
    diagnostics.push(`debug_token: erro (${graphErrorSummary(err)})`);
  }

  let accountsRaw: unknown = null;
  try {
    accountsRaw = await graphGet("/me/accounts", token, {
      fields: "id,name,instagram_business_account{id,username}",
      limit: "50",
    });
  } catch (err) {
    diagnostics.push(`páginas (/me/accounts): erro (${graphErrorSummary(err)})`);
  }

  let businessesRaw: unknown = null;
  try {
    businessesRaw = await graphGet("/me/businesses", token, {
      fields:
        "id,name,owned_instagram_accounts{id,username},client_instagram_accounts{id,username}",
      limit: "50",
    });
  } catch (err) {
    diagnostics.push(`portfólios (/me/businesses): erro (${graphErrorSummary(err)})`);
  }

  const fromPagesAndBusinesses = parseDiscoveredIgAccounts(accountsRaw, businessesRaw);
  if (accountsRaw !== null || businessesRaw !== null) {
    diagnostics.push(
      `páginas/portfólios: ${fromPagesAndBusinesses.length} conta(s) IG`
    );
  }
  candidateGroups.push(fromPagesAndBusinesses);

  // Portfólios listados sem as contas expandidas: tenta as edges direto.
  const businesses =
    businessesRaw && typeof businessesRaw === "object"
      ? ((businessesRaw as { data?: unknown }).data as
          | { id?: unknown; name?: unknown }[]
          | undefined)
      : undefined;
  if (Array.isArray(businesses) && fromPagesAndBusinesses.length === 0) {
    for (const biz of businesses.slice(0, 5)) {
      const bizId = typeof biz?.id === "string" ? biz.id : null;
      if (!bizId) continue;
      for (const edge of ["owned_instagram_accounts", "client_instagram_accounts"]) {
        try {
          const raw = await graphGet(`/${bizId}/${edge}`, token, {
            fields: "id,username",
            limit: "50",
          });
          const found = parseDiscoveredIgAccounts(null, {
            data: [{ id: bizId, name: biz.name, [edge]: raw }],
          });
          diagnostics.push(`${edge}: ${found.length} conta(s) IG`);
          candidateGroups.push(found);
        } catch (err) {
          diagnostics.push(`${edge}: erro (${graphErrorSummary(err)})`);
        }
      }
    }
  }

  const candidates = mergeDiscoveredIgAccounts(candidateGroups);
  // Valida cada candidato buscando o perfil; prefere @luizzz.art.
  const ordered = [...candidates].sort((a, b) =>
    a.username?.toLowerCase() === "luizzz.art"
      ? -1
      : b.username?.toLowerCase() === "luizzz.art"
        ? 1
        : 0
  );
  let fallback: InstagramProfile | null = null;
  for (const candidate of ordered) {
    try {
      const profile = await fetchProfile(token, candidate.igUserId);
      if (profile.username.toLowerCase() === "luizzz.art") {
        return { profile, diagnostics };
      }
      fallback ??= profile;
    } catch (err) {
      diagnostics.push(
        `perfil ${candidate.igUserId}: erro (${graphErrorSummary(err)})`
      );
    }
  }
  return { profile: fallback, diagnostics };
}

async function fetchProfile(token: string, igId: string): Promise<InstagramProfile> {
  const raw = await graphGet(`/${igId}`, token, {
    fields:
      "id,username,name,profile_picture_url,followers_count,follows_count,media_count",
  });
  const profile = parseProfile(raw);
  if (!profile) throw new Error("A API do Instagram não retornou o perfil da conta.");
  return profile;
}

async function fetchTopMedia(
  token: string,
  igId: string,
  unavailable: string[]
): Promise<InstagramTopMedia[]> {
  let mediaRaw: unknown;
  try {
    mediaRaw = await graphGet(`/${igId}/media`, token, {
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
    .order("snapshot_date", { ascending: false })
    .limit(400);
  if (error || !Array.isArray(data)) return [];
  return [...data].reverse().map((row) => {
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

const DAILY_SERIES_DAYS = 90;
const MONTHLY_CHUNKS = 12; // 12 blocos de 30d ≈ 12 meses

async function inBatches<T>(
  items: T[],
  size: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(fn));
  }
}

/**
 * Crescimento: série diária (90d), mensal (12 blocos de 30d) e tendência
 * 30d vs 30d anteriores. Limites da API testados em 2026-12-24:
 * janela máx. 30d/chamada, histórico até 2 anos; reach tem time_series,
 * views/interações diárias só via total_value por dia (backfill nos
 * snapshots, só busca o que falta + últimos 2 dias), follower_count
 * (delta) só últimos 30 dias.
 */
async function fetchGrowth(
  db: DbClient,
  token: string,
  igId: string,
  profile: InstagramProfile,
  metrics: InstagramMetrics,
  now: Date
): Promise<InstagramGrowth> {
  const today = saoPauloDateKey(now);
  const notes: string[] = [];

  // Snapshots existentes (backfill anterior + seguidores absolutos).
  const { data: snapData } = await db
    .from("instagram_snapshots")
    .select(
      "snapshot_date, followers_count, views, total_interactions, reach, follower_delta"
    )
    .order("snapshot_date", { ascending: false })
    .limit(400);
  const snapshotPoints: Partial<InstagramDailyPoint>[] = (
    Array.isArray(snapData) ? snapData : []
  ).map((row) => {
    const r = row as Record<string, unknown>;
    const num = (v: unknown) => (typeof v === "number" ? v : null);
    return {
      date: String(r.snapshot_date),
      followers: num(r.followers_count),
      followerDelta: num(r.follower_delta),
      views: num(r.views),
      reach: num(r.reach),
      interactions: num(r.total_interactions),
    };
  });
  const knownViews = new Map(
    snapshotPoints
      .filter((p) => p.views !== null && p.date)
      .map((p) => [p.date as string, p])
  );

  // Alcance diário: time_series em blocos de 30d.
  const reachPoints: Partial<InstagramDailyPoint>[] = [];
  for (let chunk = 0; chunk < DAILY_SERIES_DAYS / 30; chunk++) {
    const until = shiftDateKey(today, -chunk * 30);
    const since = shiftDateKey(until, -30);
    try {
      const raw = await graphGet(`/${igId}/insights`, token, {
        metric: "reach",
        period: "day",
        metric_type: "time_series",
        since,
        until,
      });
      for (const point of parseTimeSeriesInsights(raw).reach ?? []) {
        reachPoints.push({ date: point.date, reach: point.value });
      }
    } catch {
      notes.push("alcance diário indisponível em parte do período");
      break;
    }
  }

  // Delta de seguidores: só últimos 30 dias (limite da API).
  const deltaPoints: Partial<InstagramDailyPoint>[] = [];
  try {
    const raw = await graphGet(`/${igId}/insights`, token, {
      metric: "follower_count",
      period: "day",
      since: shiftDateKey(today, -30),
      until: today,
    });
    for (const point of parseTimeSeriesInsights(raw).follower_count ?? []) {
      deltaPoints.push({ date: point.date, followerDelta: point.value });
    }
  } catch {
    notes.push("delta diário de seguidores indisponível");
  }

  // Views/interações por dia: total_value de 1 dia, só o que falta no
  // backfill (e os últimos 2 dias, que ainda assentam).
  const dailyDates = Array.from({ length: DAILY_SERIES_DAYS }, (_, i) =>
    shiftDateKey(today, -(DAILY_SERIES_DAYS - 1 - i))
  );
  const toFetch = dailyDates.filter(
    (date) => !knownViews.has(date) || date >= shiftDateKey(today, -2)
  );
  const fetchedDaily: Partial<InstagramDailyPoint>[] = [];
  await inBatches(toFetch, 12, async (date) => {
    try {
      const raw = await graphGet(`/${igId}/insights`, token, {
        metric: "views,total_interactions",
        period: "day",
        metric_type: "total_value",
        since: date,
        until: shiftDateKey(date, 1),
      });
      const totals = parseTotalValueInsights(raw);
      fetchedDaily.push({
        date,
        views: totals.views ?? null,
        interactions: totals.total_interactions ?? null,
      });
    } catch {
      // dia sem dado: fica null, sem inventar zero
    }
  });

  const daily = reconstructFollowers(
    mergeDailySeries([
      snapshotPoints.filter(
        (p) => p.date && p.date >= dailyDates[0] && p.date <= today
      ),
      reachPoints,
      deltaPoints,
      fetchedDaily,
      [{ date: today, followers: profile.followersCount }],
    ]),
    profile.followersCount
  );

  // Backfill dos snapshots (não toca no dia de hoje: o snapshot do
  // dashboard guarda o JSON completo e é gravado depois).
  try {
    const rows = daily
      .filter((p) => p.date < today)
      .map((p) => ({
        snapshot_date: p.date,
        username: profile.username,
        followers_count: p.followers,
        views: p.views,
        total_interactions: p.interactions,
        reach: p.reach,
        follower_delta: p.followerDelta,
        metrics: {},
        updated_at: now.toISOString(),
      }));
    for (let i = 0; i < rows.length; i += 50) {
      await db
        .from("instagram_snapshots")
        .upsert(rows.slice(i, i + 50), { onConflict: "snapshot_date" });
    }
  } catch {
    notes.push("backfill do histórico falhou (gráfico segue da API)");
  }

  // Mensal: 12 blocos de 30d + tendência (bloco anterior ao atual).
  const monthly: InstagramMonthlyPoint[] = [];
  let previousTotals: Record<string, number | null> = {};
  let previousNet: number | null = null;
  const chunkIndexes = Array.from({ length: MONTHLY_CHUNKS }, (_, i) => i);
  const chunkResults = new Map<number, InstagramMonthlyPoint>();
  await inBatches(chunkIndexes, 6, async (chunk) => {
    const until = shiftDateKey(today, -chunk * 30 + 1);
    const since = shiftDateKey(until, -30);
    let totals: Record<string, number | null> = {};
    let net: number | null = null;
    try {
      const raw = await graphGet(`/${igId}/insights`, token, {
        metric: "views,reach,total_interactions",
        period: "day",
        metric_type: "total_value",
        since,
        until,
      });
      totals = parseTotalValueInsights(raw);
    } catch {
      // bloco sem dado fica null
    }
    try {
      const raw = await graphGet(`/${igId}/insights`, token, {
        metric: "follows_and_unfollows",
        period: "day",
        metric_type: "total_value",
        breakdown: "follow_type",
        since,
        until,
      });
      net = parseFollowsAndUnfollows(raw).netFollowers;
    } catch {
      // saldo indisponível neste bloco
    }
    if (chunk === 1) {
      previousTotals = totals;
      previousNet = net;
    }
    chunkResults.set(chunk, {
      label: monthLabel(shiftDateKey(until, -1)),
      since,
      until: shiftDateKey(until, -1),
      views: totals.views ?? null,
      reach: totals.reach ?? null,
      interactions: totals.total_interactions ?? null,
      netFollowers: net,
    });
  });
  for (let chunk = MONTHLY_CHUNKS - 1; chunk >= 0; chunk--) {
    const point = chunkResults.get(chunk);
    if (point) monthly.push(point);
  }

  const followerNet30d = metrics.netFollowers;
  return {
    daily,
    monthly,
    trends: buildTrends(metrics, previousTotals, previousNet),
    followerNet30d,
    followerGrowthPctMonth: followerGrowthPct(
      profile.followersCount,
      followerNet30d
    ),
    dailyFrom: daily[0]?.date ?? null,
    dailyTo: daily[daily.length - 1]?.date ?? null,
    note:
      "Histórico diário de 90 dias da API (janela máx. 30d por chamada); " +
      "seguidores reconstruídos do delta diário (só 30d na API) + snapshots do Noxus; " +
      "mensal em blocos de 30 dias." +
      (notes.length ? ` Avisos: ${[...new Set(notes)].join("; ")}.` : ""),
  };
}

/**
 * Meta Ads: lê TODAS as contas que o token enxerga (seletor na tela;
 * padrão = conta com gasto, ex. a antiga antes da nova zerada).
 * Sem conta no token, connected:false com o motivo — nunca dado inventado.
 * Erro real da Meta vai em `notice`, visível na tela.
 */

const ADS_PERIOD_DAYS: Record<AdsPeriod, number> = {
  "30d": 30,
  "90d": 90,
  "12m": 365,
  all: 0,
};

function adsPeriodOf(value: unknown): AdsPeriod {
  return value === "90d" || value === "12m" || value === "all"
    ? value
    : "30d";
}

/** Parâmetros de período da Graph API para insights de Ads. */
function adsPeriodParams(
  period: AdsPeriod,
  now: Date
): Record<string, string> {
  if (period === "30d") return { date_preset: "last_30d" };
  if (period === "90d") return { date_preset: "last_90d" };
  if (period === "all") return { date_preset: "maximum" };
  const until = saoPauloDateKey(now);
  const since = shiftDateKey(until, -364);
  return { time_range: JSON.stringify({ since, until }) };
}

/** Período anterior de mesma duração (null em "all": sem comparação). */
function adsPreviousPeriodParams(
  period: AdsPeriod,
  now: Date
): Record<string, string> | null {
  if (period === "all") return null;
  const days = ADS_PERIOD_DAYS[period];
  const until = shiftDateKey(saoPauloDateKey(now), -days);
  const since = shiftDateKey(until, -(days - 1));
  return { time_range: JSON.stringify({ since, until }) };
}

interface AdsAccountsResult {
  accounts: AdsAccount[];
  account: AdsAccount | null;
  reason: string | null;
  notice: string | null;
}

async function resolveAdsAccount(
  token: string,
  requestedAccountId: unknown
): Promise<AdsAccountsResult> {
  let accounts: AdsAccount[];
  try {
    const raw = await graphGet("/me/adaccounts", token, {
      fields: "id,account_id,name,account_status,currency,amount_spent",
      limit: "50",
    });
    accounts = sortAdAccounts(parseAdAccounts(raw));
  } catch (err) {
    return {
      accounts: [],
      account: null,
      notice: null,
      reason:
        "O token atual não enxerga nenhuma conta de anúncios (" +
        graphErrorSummary(err) +
        "). Atribua a conta de anúncios ao usuário do sistema Noxus Luizart " +
        "no portfólio empresarial e gere um token novo selecionando também " +
        "a conta de anúncios, depois reconecte na aba Instagram.",
    };
  }
  if (accounts.length === 0) {
    return {
      accounts: [],
      account: null,
      notice: null,
      reason:
        "Nenhuma conta de anúncios ligada a este token. Atribua a conta de " +
        "anúncios ao usuário do sistema Noxus Luizart e gere um token novo " +
        "selecionando a conta de anúncios.",
    };
  }
  const requested =
    typeof requestedAccountId === "string" ? requestedAccountId : null;
  const chosen = requested
    ? accounts.find((a) => a.id === requested)
    : undefined;
  return {
    accounts,
    account: chosen ?? accounts[0],
    reason: null,
    notice:
      requested && !chosen
        ? "A conta pedida não está neste token; mostrando a conta padrão. " +
          "Gere um token novo marcando todas as contas para vê-las aqui."
        : null,
  };
}

function adsList(raw: unknown): Record<string, unknown>[] {
  const list =
    raw && typeof raw === "object" && Array.isArray((raw as { data?: unknown }).data)
      ? ((raw as { data: unknown[] }).data)
      : [];
  return list.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object" && !Array.isArray(item)
  );
}

const ADS_METRIC_FIELDS = "spend,impressions,reach,clicks,ctr,cpc";

async function fetchAdsOverview(
  token: string,
  requestedAccountId: unknown,
  period: AdsPeriod,
  now: Date
): Promise<AdsOverview> {
  const base: AdsOverview = {
    connected: false,
    reason: null,
    notice: null,
    accounts: [],
    account: null,
    period,
    periodDays: ADS_PERIOD_DAYS[period],
    totals: { ...EMPTY_ADS_TOTALS },
    campaigns: [],
  };
  const resolved = await resolveAdsAccount(token, requestedAccountId);
  if (!resolved.account) {
    return { ...base, accounts: resolved.accounts, reason: resolved.reason };
  }
  const account = resolved.account;
  const notices: string[] = resolved.notice ? [resolved.notice] : [];
  const periodParams = adsPeriodParams(period, now);

  let totals = base.totals;
  try {
    const raw = await graphGet(`/${account.id}/insights`, token, {
      fields: ADS_METRIC_FIELDS,
      ...periodParams,
    });
    totals = parseAdsInsights(raw);
  } catch (err) {
    notices.push("Insights indisponíveis: " + graphErrorSummary(err));
  }

  // Drill-down como no Gerenciador: campanhas -> conjuntos -> anúncios.
  // Métricas por nível numa chamada cada (level=campaign|adset|ad).
  const campaigns: AdsCampaign[] = [];
  try {
    const [campaignsRaw, adsetsRaw, adsRaw, campaignInsights, adsetInsights, adInsights] =
      await Promise.all([
        graphGet(`/${account.id}/campaigns`, token, {
          fields:
            "id,name,status,effective_status,objective,daily_budget,lifetime_budget,start_time,stop_time,created_time",
          limit: "200",
        }),
        graphGet(`/${account.id}/adsets`, token, {
          fields:
            "id,name,status,effective_status,campaign_id,optimization_goal,daily_budget,lifetime_budget,start_time,end_time,created_time",
          limit: "500",
        }),
        graphGet(`/${account.id}/ads`, token, {
          fields:
            "id,name,status,effective_status,campaign_id,adset_id,created_time",
          limit: "500",
        }),
        graphGet(`/${account.id}/insights`, token, {
          level: "campaign",
          fields: `campaign_id,${ADS_METRIC_FIELDS}`,
          limit: "500",
          ...periodParams,
        }).catch(() => null),
        graphGet(`/${account.id}/insights`, token, {
          level: "adset",
          fields: `adset_id,${ADS_METRIC_FIELDS}`,
          limit: "500",
          ...periodParams,
        }).catch(() => null),
        graphGet(`/${account.id}/insights`, token, {
          level: "ad",
          fields: `ad_id,${ADS_METRIC_FIELDS}`,
          limit: "500",
          ...periodParams,
        }).catch(() => null),
      ]);
    const campaignMetrics = parseAdsInsightsById(campaignInsights, "campaign_id");
    const adsetMetrics = parseAdsInsightsById(adsetInsights, "adset_id");
    const adMetrics = parseAdsInsightsById(adInsights, "ad_id");

    const adsByAdset = new Map<string, AdsAd[]>();
    for (const entry of adsList(adsRaw)) {
      const ad = parseAdsEntity(entry, adMetrics.get(String(entry.id)));
      if (!ad) continue;
      const adsetId = typeof entry.adset_id === "string" ? entry.adset_id : "";
      const list = adsByAdset.get(adsetId) ?? [];
      list.push(ad);
      adsByAdset.set(adsetId, list);
    }
    const adsetsByCampaign = new Map<string, AdsAdSet[]>();
    for (const entry of adsList(adsetsRaw)) {
      const entity = parseAdsEntity(entry, adsetMetrics.get(String(entry.id)));
      if (!entity) continue;
      const adset: AdsAdSet = {
        ...entity,
        ads: (adsByAdset.get(entity.id) ?? []).sort(
          (a, b) => (b.spend ?? 0) - (a.spend ?? 0)
        ),
      };
      const campaignId =
        typeof entry.campaign_id === "string" ? entry.campaign_id : "";
      const list = adsetsByCampaign.get(campaignId) ?? [];
      list.push(adset);
      adsetsByCampaign.set(campaignId, list);
    }
    for (const entry of adsList(campaignsRaw)) {
      const entity = parseAdsEntity(
        entry,
        campaignMetrics.get(String(entry.id))
      );
      if (!entity) continue;
      campaigns.push({
        ...entity,
        adsets: (adsetsByCampaign.get(entity.id) ?? []).sort(
          (a, b) => (b.spend ?? 0) - (a.spend ?? 0)
        ),
      });
    }
    campaigns.sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0));
  } catch (err) {
    notices.push("Campanhas indisponíveis: " + graphErrorSummary(err));
  }

  return {
    ...base,
    connected: true,
    accounts: resolved.accounts,
    account,
    totals,
    campaigns,
    notice: notices.length ? notices.join(" ") : null,
  };
}

/** Subaba Analíticos: série longa (time_increment) + tendência. */
async function fetchAdsAnalytics(
  token: string,
  requestedAccountId: unknown,
  period: AdsPeriod,
  now: Date
): Promise<AdsAnalytics> {
  const granularity: AdsAnalytics["granularity"] =
    period === "30d" ? "day" : period === "90d" ? "week" : "month";
  const base: AdsAnalytics = {
    connected: false,
    reason: null,
    notice: null,
    accounts: [],
    account: null,
    period,
    granularity,
    series: [],
    totals: { ...EMPTY_ADS_TOTALS },
    previousTotals: null,
    trendPct: { spend: null, impressions: null, reach: null, clicks: null },
  };
  const resolved = await resolveAdsAccount(token, requestedAccountId);
  if (!resolved.account) {
    return { ...base, accounts: resolved.accounts, reason: resolved.reason };
  }
  const account = resolved.account;
  const notices: string[] = resolved.notice ? [resolved.notice] : [];
  const periodParams = adsPeriodParams(period, now);
  const previousParams = adsPreviousPeriodParams(period, now);
  const timeIncrement =
    granularity === "day" ? "1" : granularity === "week" ? "7" : "monthly";

  let series: AdsSeriesPoint[] = [];
  let totals = base.totals;
  let previousTotals: AdsTotals | null = null;
  try {
    const raw = await graphGet(`/${account.id}/insights`, token, {
      fields: ADS_METRIC_FIELDS,
      time_increment: timeIncrement,
      limit: "1000",
      ...periodParams,
    });
    series = parseAdsSeries(raw, granularity);
    if (granularity === "month") series = fillMonthlySeries(series);
  } catch (err) {
    notices.push("Série histórica indisponível: " + graphErrorSummary(err));
  }
  try {
    const raw = await graphGet(`/${account.id}/insights`, token, {
      fields: ADS_METRIC_FIELDS,
      ...periodParams,
    });
    totals = parseAdsInsights(raw);
  } catch (err) {
    notices.push("Totais indisponíveis: " + graphErrorSummary(err));
  }
  if (previousParams) {
    try {
      const raw = await graphGet(`/${account.id}/insights`, token, {
        fields: ADS_METRIC_FIELDS,
        ...previousParams,
      });
      previousTotals = parseAdsInsights(raw);
    } catch (err) {
      notices.push(
        "Período anterior indisponível: " + graphErrorSummary(err)
      );
    }
  }

  return {
    ...base,
    connected: true,
    accounts: resolved.accounts,
    account,
    series,
    totals,
    previousTotals,
    trendPct: {
      spend: adsTrendPct(totals.spend, previousTotals?.spend),
      impressions: adsTrendPct(totals.impressions, previousTotals?.impressions),
      reach: adsTrendPct(totals.reach, previousTotals?.reach),
      clicks: adsTrendPct(totals.clicks, previousTotals?.clicks),
    },
    notice: notices.length ? notices.join(" ") : null,
  };
}

async function buildDashboard(
  db: DbClient,
  connection: ConnectionRow,
  now: Date
): Promise<InstagramDashboard> {
  const conn = connection;
  const token = conn.access_token;
  const igId = conn.ig_user_id;
  const { since, until } = periodRange(now, PERIOD_DAYS);
  const unavailable: string[] = [];

  const profile = await fetchProfile(token, igId);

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

  const topMedia = await fetchTopMedia(token, igId, unavailable);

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
    tokenRefreshed: false,
    fromCache: false,
  };

  try {
    dashboard.growth = await fetchGrowth(db, token, igId, profile, metrics, now);
  } catch {
    unavailable.push("growth");
    dashboard.unavailable = [...new Set(unavailable)];
  }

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
  if (!cached || cached.connected !== true || !cached.growth) return null;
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
        const discovery = await discoverIgAccount(token);
        if (!discovery.profile) {
          return json(
            {
              error:
                "O token é válido, mas nenhuma conta profissional do Instagram está ligada a ele. Confira se a @luizzz.art foi selecionada ao gerar o token no app Noxus Luizart.",
              detail: discovery.diagnostics.join(" | "),
            },
            400
          );
        }
        profile = discovery.profile;
      } catch {
        return json(
          {
            error:
              "Não consegui validar esse token na Meta. Gere o token na linha da @luizzz.art, no passo Gerar tokens de acesso do app Noxus Luizart, e cole de novo.",
          },
          400
        );
      }
      // SUAT não expira e não renova: token_expires_at fica null.
      const existing = await getConnection(db);
      const fields = {
        ig_user_id: profile.igUserId,
        username: profile.username,
        access_token: token,
        token_expires_at: null,
        token_refreshed_at: null,
        updated_at: now.toISOString(),
      };
      const { error } = existing
        ? await db.from("instagram_connection").update(fields).eq("id", existing.id)
        : await db.from("instagram_connection").insert([fields]);
      if (error) throw new Error(error.message);
      return json({
        connected: true,
        username: profile.username,
        tokenExpiresAt: null,
        connectedAt: existing?.connected_at ?? now.toISOString(),
      } satisfies InstagramStatus);
    }

    if (action === "disconnect") {
      const existing = await getConnection(db);
      // performDisconnect checa o erro de cada delete e relê a conexão:
      // se algo falhar, lança e a tela mostra o erro (nada de fingir
      // sucesso com a conexão ainda no banco).
      await performDisconnect(db, existing, () => getConnection(db));
      return json(statusOf(null));
    }

    if (action === "ads" || action === "ads_analytics") {
      const connection = await getConnection(db);
      const period = adsPeriodOf(body.period);
      if (!connection) {
        const reason =
          "Conecte primeiro o Instagram na aba Instagram: o Ads usa o mesmo token do app Noxus Luizart.";
        if (action === "ads_analytics") {
          return json({
            connected: false,
            reason,
            notice: null,
            accounts: [],
            account: null,
            period,
            granularity: period === "30d" ? "day" : period === "90d" ? "week" : "month",
            series: [],
            totals: { ...EMPTY_ADS_TOTALS },
            previousTotals: null,
            trendPct: { spend: null, impressions: null, reach: null, clicks: null },
          } satisfies AdsAnalytics);
        }
        return json({
          connected: false,
          reason,
          notice: null,
          accounts: [],
          account: null,
          period,
          periodDays: ADS_PERIOD_DAYS[period],
          totals: { ...EMPTY_ADS_TOTALS },
          campaigns: [],
        } satisfies AdsOverview);
      }
      if (action === "ads_analytics") {
        return json(
          await fetchAdsAnalytics(
            connection.access_token,
            body.account_id,
            period,
            now
          )
        );
      }
      return json(
        await fetchAdsOverview(
          connection.access_token,
          body.account_id,
          period,
          now
        )
      );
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
              "Não consegui buscar os dados no Instagram agora. Se o token foi revogado, gere um novo no app Noxus Luizart e conecte de novo.",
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
