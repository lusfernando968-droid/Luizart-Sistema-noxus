// Edge Function: dashboard do YouTube do Noxus Luizart (Marketing > YouTube).
//
// Credenciais do projeto Google Cloud "Noxus Luizart" (ID do cliente,
// segredo do cliente, chave de API) e tokens OAuth do canal @Luizzzart
// ficam somente no banco (luizart.youtube_connection, RLS sem acesso
// público). O front-end nunca recebe segredo nem token: cola os três
// valores uma vez, autoriza o canal no Google e depois só lê métricas.
//
// Ações (POST JSON { action }):
//   status           -> configurado?, conectado?, canal, authUrl
//   save_credentials -> { client_id, client_secret, api_key } salva no
//                       servidor e devolve a URL de autorização
//   exchange_code    -> { code, state } troca o code do callback OAuth
//                       por tokens e salva o refresh token
//   dashboard        -> { period: "7d"|"30d"|"90d"|"12m" } canal, vídeos
//                       (até 100) c/ analytics, série + tendência vs período
//                       anterior, impressões/CTR, tráfego, geografia,
//                       demografia e snapshots diários próprios
//   disconnect       -> apaga tokens e canal (mantém as credenciais do
//                       projeto para reautorizar sem colar de novo)
//
// Autenticação: mesmo padrão da instagram-insights — headers
// x-noxus-user-id + x-noxus-access-code conferidos em luizart.team via
// service_role. Assistente (role ASSISTANT) não acessa o YouTube.
//
// Deploy (manual, aprovado pelo Luiz):
//   1. Rodar database/youtube_dashboard_schema.sql no SQL Editor.
//   2. supabase functions deploy youtube-insights
//      (verify_jwt padrão do gateway continua valendo.)

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  aggregateMonthly,
  ANALYTICS_DAY_METRICS,
  buildAuthUrl,
  buildYoutubeTrends,
  googleErrorSummary,
  normalizeCredential,
  validateCredentialShapes,
  parseAnalyticsRows,
  parseAnalyticsSeries,
  parseChannel,
  parseCountries,
  parseDemography,
  parseImpressions,
  parseNextPageToken,
  parseTrafficSources,
  parseUploadVideoIds,
  parseVideoAnalytics,
  parseVideos,
  PERIOD_DAYS,
  saoPauloDateKey,
  seriesTotals,
  shiftDateKey,
  youtubePeriodOf,
  YOUTUBE_REDIRECT_URI,
  type YoutubeDashboard,
  type YoutubeSnapshot,
  type YoutubeStatus,
  type YoutubeVideo,
} from "./youtube.ts";

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const DATA_API = "https://www.googleapis.com/youtube/v3";
const ANALYTICS_API = "https://youtubeanalytics.googleapis.com/v2";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

interface ConnectionRow {
  id: string;
  client_id: string | null;
  client_secret: string | null;
  api_key: string | null;
  refresh_token: string | null;
  access_token: string | null;
  access_token_expires_at: string | null;
  oauth_state: string | null;
  channel_id: string | null;
  channel_title: string | null;
  channel_handle: string | null;
  connected_at: string | null;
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

// Cliente mínimo tipado o bastante para esta função (padrão da instagram-insights).
interface QueryChain {
  select(columns: string): QueryChain;
  eq(column: string, value: unknown): QueryChain;
  limit(count: number): QueryChain;
  insert(rows: Record<string, unknown>[]): QueryChain;
  update(fields: Record<string, unknown>): QueryChain;
  upsert(rows: Record<string, unknown>[], options?: Record<string, unknown>): QueryChain;
  order(column: string, options?: Record<string, unknown>): QueryChain;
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
      response: json({ error: "O dashboard do YouTube é só para o proprietário." }, 403),
    };
  }
  return { ok: true };
}

const CONNECTION_COLUMNS =
  "id, client_id, client_secret, api_key, refresh_token, access_token, access_token_expires_at, oauth_state, channel_id, channel_title, channel_handle, connected_at, updated_at";

async function getConnection(db: DbClient): Promise<ConnectionRow | null> {
  const { data, error } = await db
    .from("youtube_connection")
    .select(CONNECTION_COLUMNS)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Falha ao ler a conexão do YouTube: ${error.message}`);
  return (data as ConnectionRow | null) ?? null;
}

async function saveConnection(
  db: DbClient,
  existing: ConnectionRow | null,
  fields: Record<string, unknown>
): Promise<void> {
  const payload = { ...fields, updated_at: new Date().toISOString() };
  const { error } = existing
    ? await db.from("youtube_connection").update(payload).eq("id", existing.id)
    : await db.from("youtube_connection").insert([payload]);
  if (error) throw new Error(error.message);
}

function isConfigured(connection: ConnectionRow | null): boolean {
  return Boolean(
    connection?.client_id && connection?.client_secret && connection?.api_key
  );
}

/** Status público (sem segredos). Gera/guarda um state novo p/ o OAuth. */
async function statusOf(
  db: DbClient,
  connection: ConnectionRow | null,
  notice: string | null = null
): Promise<YoutubeStatus> {
  const configured = isConfigured(connection);
  const connected = Boolean(connection?.refresh_token);
  let authUrl: string | null = null;
  if (configured && !connected && connection?.client_id) {
    const state = crypto.randomUUID();
    await saveConnection(db, connection, { oauth_state: state });
    authUrl = buildAuthUrl(connection.client_id, state);
  }
  // Credencial salva com formato errado (ex.: ID colado no campo do
  // segredo) só falharia na troca do código; avisa já na tela.
  const shapeNotice =
    configured && !connected && connection
      ? validateCredentialShapes(
          connection.client_id ?? "",
          connection.client_secret ?? "",
          connection.api_key ?? ""
        )
      : null;
  return {
    configured,
    connected,
    channelId: connection?.channel_id ?? null,
    channelTitle: connection?.channel_title ?? null,
    channelHandle: connection?.channel_handle ?? null,
    connectedAt: connection?.connected_at ?? null,
    authUrl,
    notice: notice ?? shapeNotice,
  };
}

async function googleGet(
  url: string,
  accessToken: string
): Promise<unknown> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(googleErrorSummary(body, res.status));
  return body;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
}

async function postToken(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(googleErrorSummary(body, res.status));
  return (body ?? {}) as TokenResponse;
}

/** Access token válido: usa o guardado ou renova com o refresh token. */
async function freshAccessToken(
  db: DbClient,
  connection: ConnectionRow
): Promise<string> {
  const expiresAt = connection.access_token_expires_at
    ? new Date(connection.access_token_expires_at).getTime()
    : 0;
  if (connection.access_token && expiresAt > Date.now() + 60_000) {
    return connection.access_token;
  }
  if (!connection.refresh_token || !connection.client_id || !connection.client_secret) {
    throw new Error("Canal não autorizado. Clique em Autorizar canal.");
  }
  const tokens = await postToken({
    client_id: connection.client_id,
    client_secret: connection.client_secret,
    refresh_token: connection.refresh_token,
    grant_type: "refresh_token",
  });
  if (!tokens.access_token) {
    throw new Error("O Google não devolveu um token de acesso ao renovar.");
  }
  await saveConnection(db, connection, {
    access_token: tokens.access_token,
    access_token_expires_at: new Date(
      Date.now() + (tokens.expires_in ?? 3600) * 1000
    ).toISOString(),
    ...(tokens.refresh_token ? { refresh_token: tokens.refresh_token } : {}),
  });
  return tokens.access_token;
}

function analyticsUrl(params: Record<string, string>): string {
  const query = new URLSearchParams({ ids: "channel==MINE", ...params });
  return `${ANALYTICS_API}/reports?${query.toString()}`;
}

/** Snapshot diário próprio (inscritos/views absolutos), padrão Instagram. */
async function recordAndLoadSnapshots(
  db: DbClient,
  channel: YoutubeDashboard["channel"],
  todayKey: string,
  notices: string[]
): Promise<YoutubeSnapshot[]> {
  try {
    const { error: upsertError } = await db.from("youtube_snapshots").upsert(
      [
        {
          snapshot_date: todayKey,
          subscribers: channel.subscribers,
          total_views: channel.totalViews,
          video_count: channel.videoCount,
        },
      ],
      { onConflict: "snapshot_date" }
    );
    if (upsertError) throw new Error(upsertError.message);
    const { data, error } = await db
      .from("youtube_snapshots")
      .select("snapshot_date, subscribers, total_views, video_count")
      .order("snapshot_date", { ascending: true })
      .limit(400);
    if (error) throw new Error(error.message);
    return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      date: String(row.snapshot_date).slice(0, 10),
      subscribers: typeof row.subscribers === "number" ? row.subscribers : null,
      totalViews: typeof row.total_views === "number" ? row.total_views : null,
      videoCount: typeof row.video_count === "number" ? row.video_count : null,
    }));
  } catch (err) {
    notices.push(
      `Histórico próprio (snapshots) indisponível: ${err instanceof Error ? err.message : "erro desconhecido"}`
    );
    return [];
  }
}

async function buildDashboard(
  db: DbClient,
  connection: ConnectionRow,
  periodValue: unknown,
  now: Date
): Promise<YoutubeDashboard> {
  const period = youtubePeriodOf(periodValue);
  const isTotal = period === "total";
  const notices: string[] = [];
  const accessToken = await freshAccessToken(db, connection);

  const channelRaw = await googleGet(
    `${DATA_API}/channels?part=snippet,statistics,contentDetails&mine=true`,
    accessToken
  );
  const channel = parseChannel(channelRaw);
  if (!channel) {
    throw new Error(
      "A conta autorizada não tem canal do YouTube. Autorize com a conta do canal @Luizzzart."
    );
  }
  if (
    connection.channel_id !== channel.channelId ||
    connection.channel_title !== channel.title
  ) {
    await saveConnection(db, connection, {
      channel_id: channel.channelId,
      channel_title: channel.title,
      channel_handle: channel.handle,
    });
  }

  const endDate = saoPauloDateKey(now);
  // Total: desde a criação do canal (máximo que o Analytics entrega).
  const startDate = isTotal
    ? (channel.publishedAt ?? "2005-02-14")
    : shiftDateKey(endDate, -(PERIOD_DAYS[period] - 1));
  const days =
    Math.floor((Date.parse(endDate) - Date.parse(startDate)) / 86400000) + 1;
  const previousEnd = shiftDateKey(startDate, -1);
  const previousStart = shiftDateKey(previousEnd, -(days - 1));

  // Vídeos (até 100 uploads mais recentes) + analytics por vídeo no período.
  let videos: YoutubeVideo[] = [];
  if (channel.uploadsPlaylistId) {
    try {
      const ids: string[] = [];
      let pageToken: string | null = null;
      for (let page = 0; page < 2 && ids.length < 100; page++) {
        const playlistRaw = await googleGet(
          `${DATA_API}/playlistItems?part=contentDetails&maxResults=50&playlistId=${encodeURIComponent(channel.uploadsPlaylistId)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
          accessToken
        );
        for (const id of parseUploadVideoIds(playlistRaw)) {
          if (!ids.includes(id)) ids.push(id);
        }
        pageToken = parseNextPageToken(playlistRaw);
        if (!pageToken) break;
      }
      for (let i = 0; i < ids.length; i += 50) {
        const batch = ids.slice(i, i + 50);
        const videosRaw = await googleGet(
          `${DATA_API}/videos?part=snippet,statistics,contentDetails&id=${batch.join(",")}`,
          accessToken
        );
        videos.push(...parseVideos(videosRaw, batch));
      }
    } catch (err) {
      notices.push(
        `Vídeos indisponíveis: ${err instanceof Error ? err.message : "erro desconhecido"}`
      );
    }
  }
  if (videos.length > 0) {
    try {
      const raw = await googleGet(
        analyticsUrl({
          startDate,
          endDate,
          dimensions: "video",
          metrics: "views,estimatedMinutesWatched,subscribersGained",
          sort: "-views",
          maxResults: "100",
        }),
        accessToken
      );
      const byVideo = parseVideoAnalytics(raw);
      videos = videos.map((video) => {
        const stats = byVideo.get(video.videoId);
        return stats
          ? {
              ...video,
              periodViews: stats.views,
              periodMinutesWatched: stats.minutesWatched,
              periodSubscribersGained: stats.subscribersGained,
            }
          : video;
      });
    } catch (err) {
      notices.push(
        `Analytics por vídeo indisponível: ${err instanceof Error ? err.message : "erro desconhecido"}`
      );
    }
  }

  // Série diária do período + período anterior (tendência), numa chamada só
  // cobrindo os dois intervalos; atraso típico de ~2 dias nos últimos dias.
  let series = isTotal ? [] : parseAnalyticsSeries(null, endDate, days);
  let previousTotals: YoutubeDashboard["previousTotals"] = null;
  try {
    const raw = await googleGet(
      analyticsUrl({
        // Total não tem período anterior comparável: consulta só a janela.
        startDate: isTotal ? startDate : previousStart,
        endDate,
        dimensions: "day",
        metrics: ANALYTICS_DAY_METRICS,
        sort: "day",
      }),
      accessToken
    );
    if (isTotal) {
      series = parseAnalyticsRows(raw);
    } else {
      series = parseAnalyticsSeries(raw, endDate, days);
      previousTotals = seriesTotals(parseAnalyticsSeries(raw, previousEnd, days));
    }
  } catch (err) {
    notices.push(
      `Gráficos do YouTube Analytics indisponíveis: ${err instanceof Error ? err.message : "erro desconhecido"}`
    );
  }
  const totals = seriesTotals(series);

  // Impressões/CTR de miniatura: métricas separadas, nem sempre entregues.
  let impressions: YoutubeDashboard["impressions"] = null;
  try {
    const raw = await googleGet(
      analyticsUrl({
        startDate,
        endDate,
        dimensions: "day",
        metrics: "impressions,impressionClickThroughRate",
        sort: "day",
      }),
      accessToken
    );
    impressions = parseImpressions(raw);
    if (!impressions) {
      notices.push("Impressões/CTR de miniatura: a API não entregou esse dado no período.");
    }
  } catch (err) {
    notices.push(
      `Impressões/CTR de miniatura indisponíveis na API: ${err instanceof Error ? err.message : "erro desconhecido"}`
    );
  }

  // Fontes de tráfego, geografia e demografia do período.
  let trafficSources: YoutubeDashboard["trafficSources"] = [];
  let countries: YoutubeDashboard["countries"] = [];
  let demography: YoutubeDashboard["demography"] = [];
  const breakdowns: [string, Record<string, string>, (raw: unknown) => void][] = [
    [
      "Fontes de tráfego",
      {
        startDate, endDate, dimensions: "insightTrafficSourceType",
        metrics: "views,estimatedMinutesWatched", sort: "-views", maxResults: "15",
      },
      (raw) => { trafficSources = parseTrafficSources(raw); },
    ],
    [
      "Geografia",
      {
        startDate, endDate, dimensions: "country",
        metrics: "views,estimatedMinutesWatched", sort: "-views", maxResults: "10",
      },
      (raw) => { countries = parseCountries(raw); },
    ],
    [
      "Demografia",
      {
        startDate, endDate, dimensions: "ageGroup,gender",
        metrics: "viewerPercentage", sort: "-viewerPercentage",
      },
      (raw) => { demography = parseDemography(raw); },
    ],
  ];
  for (const [label, params, apply] of breakdowns) {
    try {
      apply(await googleGet(analyticsUrl(params), accessToken));
    } catch (err) {
      notices.push(
        `${label} indisponível na API: ${err instanceof Error ? err.message : "erro desconhecido"}`
      );
    }
  }

  const snapshots = await recordAndLoadSnapshots(db, channel, endDate, notices);

  return {
    connected: true,
    channel,
    period,
    periodDays: days,
    since: startDate,
    series: period === "12m" || isTotal ? aggregateMonthly(series) : series,
    totals,
    previousTotals,
    trends: buildYoutubeTrends(totals, previousTotals),
    impressions,
    trafficSources,
    countries,
    demography,
    snapshots,
    videos,
    notice: notices.length ? notices.join(" ") : null,
    fetchedAt: now.toISOString(),
  };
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
      return json(await statusOf(db, await getConnection(db)));
    }

    if (action === "save_credentials") {
      const clientId = normalizeCredential(
        typeof body.client_id === "string" ? body.client_id : ""
      );
      const clientSecret = normalizeCredential(
        typeof body.client_secret === "string" ? body.client_secret : ""
      );
      const apiKey = normalizeCredential(
        typeof body.api_key === "string" ? body.api_key : ""
      );
      if (!clientId || !clientSecret || !apiKey) {
        return json(
          {
            error:
              "Preencha os três valores do Google Cloud: ID do cliente, segredo do cliente e chave de API.",
          },
          400
        );
      }
      const shapeError = validateCredentialShapes(clientId, clientSecret, apiKey);
      if (shapeError) return json({ error: shapeError }, 400);
      // Testa a chave de API (não bloqueia salvar: o dashboard usa OAuth;
      // a chave inválida vira aviso visível na tela).
      let notice: string | null = null;
      try {
        const res = await fetch(
          `${DATA_API}/channels?part=id&forHandle=%40Luizzzart&key=${encodeURIComponent(apiKey)}`
        );
        if (!res.ok) {
          const raw: unknown = await res.json().catch(() => null);
          notice = `Credenciais salvas, mas a chave de API não passou no teste: ${googleErrorSummary(raw, res.status)}. Confira a restrição da chave (YouTube Data API v3 + YouTube Analytics API).`;
        }
      } catch {
        notice =
          "Credenciais salvas, mas não consegui testar a chave de API agora.";
      }
      const existing = await getConnection(db);
      // Credenciais novas invalidam tokens antigos (outro cliente OAuth).
      const sameClient = existing?.client_id === clientId;
      await saveConnection(db, existing, {
        client_id: clientId,
        client_secret: clientSecret,
        api_key: apiKey,
        ...(sameClient
          ? {}
          : {
              refresh_token: null,
              access_token: null,
              access_token_expires_at: null,
              channel_id: null,
              channel_title: null,
              channel_handle: null,
              connected_at: null,
            }),
      });
      return json(await statusOf(db, await getConnection(db), notice));
    }

    if (action === "exchange_code") {
      const code = typeof body.code === "string" ? body.code.trim() : "";
      const state = typeof body.state === "string" ? body.state.trim() : "";
      const connection = await getConnection(db);
      if (!connection || !isConfigured(connection)) {
        return json(
          { error: "Salve primeiro as credenciais do Google Cloud nesta tela." },
          400
        );
      }
      if (!code) return json({ error: "Código de autorização ausente." }, 400);
      if (!connection.oauth_state || state !== connection.oauth_state) {
        return json(
          {
            error:
              "Autorização expirada ou inválida. Clique em Autorizar canal de novo.",
          },
          400
        );
      }
      let tokens: TokenResponse;
      try {
        tokens = await postToken({
          client_id: connection.client_id as string,
          client_secret: connection.client_secret as string,
          code,
          grant_type: "authorization_code",
          redirect_uri: YOUTUBE_REDIRECT_URI,
        });
      } catch (err) {
        const detail = err instanceof Error ? err.message : "erro desconhecido";
        const hint = detail.includes("invalid_client")
          ? " Isso quer dizer que o ID ou o segredo salvos não conferem: clique em Trocar credenciais e cole de novo, o segredo começando com GOCSPX- (se o diálogo já fechou, gere um novo em Add secret no Google Cloud)."
          : "";
        return json(
          { error: `O Google recusou a troca do código: ${detail}.${hint}` },
          400
        );
      }
      if (!tokens.access_token) {
        return json({ error: "O Google não devolveu token de acesso." }, 502);
      }
      if (!tokens.refresh_token && !connection.refresh_token) {
        return json(
          {
            error:
              "O Google não devolveu o token de renovação. Clique em Autorizar canal de novo e aceite todas as permissões.",
          },
          502
        );
      }
      await saveConnection(db, connection, {
        refresh_token: tokens.refresh_token ?? connection.refresh_token,
        access_token: tokens.access_token,
        access_token_expires_at: new Date(
          now.getTime() + (tokens.expires_in ?? 3600) * 1000
        ).toISOString(),
        oauth_state: null,
        connected_at: connection.connected_at ?? now.toISOString(),
      });
      // Descobre o canal já na conexão para a tela mostrar quem conectou.
      try {
        const channelRaw = await googleGet(
          `${DATA_API}/channels?part=snippet,statistics,contentDetails&mine=true`,
          tokens.access_token
        );
        const channel = parseChannel(channelRaw);
        if (channel) {
          const fresh = await getConnection(db);
          await saveConnection(db, fresh, {
            channel_id: channel.channelId,
            channel_title: channel.title,
            channel_handle: channel.handle,
          });
        }
      } catch {
        // dashboard mostra o erro real depois; conexão já está salva
      }
      return json(await statusOf(db, await getConnection(db)));
    }

    if (action === "dashboard") {
      const connection = await getConnection(db);
      if (!connection?.refresh_token) {
        return json(await statusOf(db, connection));
      }
      try {
        return json(await buildDashboard(db, connection, body.period, now));
      } catch (err) {
        const message = err instanceof Error ? err.message : "Erro desconhecido";
        return json(
          {
            error:
              "Não consegui buscar os dados no YouTube agora. Se a autorização foi revogada, desconecte e autorize o canal de novo.",
            detail: message,
          },
          502
        );
      }
    }

    if (action === "disconnect") {
      const existing = await getConnection(db);
      if (existing) {
        await saveConnection(db, existing, {
          refresh_token: null,
          access_token: null,
          access_token_expires_at: null,
          oauth_state: null,
          channel_id: null,
          channel_title: null,
          channel_handle: null,
          connected_at: null,
        });
        const after = await getConnection(db);
        if (after?.refresh_token) {
          throw new Error("A desconexão não foi gravada. Tente de novo.");
        }
        return json(await statusOf(db, after));
      }
      return json(await statusOf(db, null));
    }

    return json({ error: "Ação desconhecida." }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro desconhecido";
    return json({ error: "Erro interno no dashboard do YouTube.", detail: message }, 500);
  }
});
