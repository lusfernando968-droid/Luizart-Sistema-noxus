// Helpers puros da aba Marketing > YouTube (sem rede, testáveis).
// A Edge Function `youtube-insights` usa estes tipos/parsers; o front
// importa só os tipos via src/lib/youtube.ts. Nenhum segredo passa aqui:
// client_secret, chave de API e tokens vivem só no banco (service_role).

export type YoutubePeriod = "7d" | "30d" | "90d" | "12m" | "total";

export interface YoutubeStatus {
  /** Credenciais (ID/segredo/chave) já salvas no servidor. */
  configured: boolean;
  /** Canal autorizado via OAuth (refresh token guardado). */
  connected: boolean;
  channelId: string | null;
  channelTitle: string | null;
  channelHandle: string | null;
  connectedAt: string | null;
  /** URL de autorização do Google (só quando configurado e não conectado). */
  authUrl: string | null;
  notice: string | null;
}

export interface YoutubeChannel {
  channelId: string;
  title: string;
  handle: string | null;
  thumbnailUrl: string | null;
  subscribers: number | null;
  totalViews: number | null;
  videoCount: number | null;
  uploadsPlaylistId: string | null;
  /** Data de criação do canal (snippet.publishedAt), YYYY-MM-DD. */
  publishedAt: string | null;
}

export interface YoutubeVideo {
  videoId: string;
  title: string;
  publishedAt: string | null;
  thumbnailUrl: string | null;
  url: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  /** Duração em segundos (contentDetails.duration). */
  durationSeconds: number | null;
  /** Analytics do período selecionado (null se fora do top da API). */
  periodViews: number | null;
  periodMinutesWatched: number | null;
  periodSubscribersGained: number | null;
}

export interface YoutubeDayPoint {
  date: string; // YYYY-MM-DD (ou YYYY-MM no agrupamento mensal)
  views: number;
  minutesWatched: number;
  likes: number;
  comments: number;
  shares: number;
  subscribersGained: number;
  subscribersLost: number;
  subscribersNet: number;
  /** Saldo acumulado de inscritos dentro do período. */
  subscribersCumulative: number;
}

export interface YoutubeTotals {
  views: number;
  minutesWatched: number;
  likes: number;
  comments: number;
  shares: number;
  subscribersGained: number;
  subscribersLost: number;
  subscribersNet: number;
}

export interface YoutubeTrend {
  key: string;
  label: string;
  current: number;
  previous: number;
  /** Variação % vs período anterior de mesma duração (null sem base). */
  changePct: number | null;
}

export interface YoutubeBreakdownRow {
  key: string;
  label: string;
  views: number;
  minutesWatched: number;
}

export interface YoutubeDemographyRow {
  ageGroup: string;
  gender: string;
  viewerPercentage: number;
}

export interface YoutubeSnapshot {
  date: string;
  subscribers: number | null;
  totalViews: number | null;
  videoCount: number | null;
}

export interface YoutubeDashboard {
  connected: true;
  channel: YoutubeChannel;
  period: YoutubePeriod;
  periodDays: number;
  /** Início da janela consultada (no Total: criação do canal). */
  since: string;
  /** Série do período (diária; mensal quando 12m). */
  series: YoutubeDayPoint[];
  totals: YoutubeTotals;
  previousTotals: YoutubeTotals | null;
  trends: YoutubeTrend[];
  /** Impressões/CTR de miniatura do período (null se a API não entregar). */
  impressions: { impressions: number; ctrPct: number | null } | null;
  trafficSources: YoutubeBreakdownRow[];
  countries: YoutubeBreakdownRow[];
  demography: YoutubeDemographyRow[];
  snapshots: YoutubeSnapshot[];
  videos: YoutubeVideo[];
  notice: string | null;
  fetchedAt: string;
}

export const YOUTUBE_REDIRECT_URI =
  "https://luizart-sistema-noxus.vercel.app/marketing/youtube";

export const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
].join(" ");

export const PERIOD_DAYS: Record<Exclude<YoutubePeriod, "total">, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "12m": 365,
};

export function youtubePeriodOf(value: unknown): YoutubePeriod {
  return value === "7d" || value === "90d" || value === "12m" || value === "total"
    ? value
    : "30d";
}

/** URL de consentimento do Google (offline + consent p/ vir refresh token). */
export function buildAuthUrl(clientId: string, state: string): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", YOUTUBE_REDIRECT_URI);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", YOUTUBE_SCOPES);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", state);
  return url.toString();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Estatísticas do YouTube vêm como string numérica. */
export function parseCount(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function thumbnailOf(snippet: Record<string, unknown> | null): string | null {
  const thumbs = asRecord(snippet?.thumbnails);
  for (const size of ["medium", "default", "high"]) {
    const thumb = asRecord(thumbs?.[size]);
    const url = asString(thumb?.url);
    if (url) return url;
  }
  return null;
}

/** channels.list?mine=true -> canal (ou null se a conta não tem canal). */
export function parseChannel(raw: unknown): YoutubeChannel | null {
  const items = asRecord(raw)?.items;
  if (!Array.isArray(items) || items.length === 0) return null;
  const item = asRecord(items[0]);
  const channelId = asString(item?.id);
  if (!channelId) return null;
  const snippet = asRecord(item?.snippet);
  const statistics = asRecord(item?.statistics);
  const contentDetails = asRecord(item?.contentDetails);
  const related = asRecord(contentDetails?.relatedPlaylists);
  return {
    channelId,
    title: asString(snippet?.title) ?? "Canal do YouTube",
    handle: asString(snippet?.customUrl),
    thumbnailUrl: thumbnailOf(snippet),
    subscribers:
      statistics?.hiddenSubscriberCount === true
        ? null
        : parseCount(statistics?.subscriberCount),
    totalViews: parseCount(statistics?.viewCount),
    videoCount: parseCount(statistics?.videoCount),
    uploadsPlaylistId: asString(related?.uploads),
    publishedAt: asString(snippet?.publishedAt)?.slice(0, 10) ?? null,
  };
}

/** playlistItems da playlist de uploads -> IDs na ordem (recentes primeiro). */
export function parseUploadVideoIds(raw: unknown): string[] {
  const items = asRecord(raw)?.items;
  if (!Array.isArray(items)) return [];
  const ids: string[] = [];
  for (const entry of items) {
    const details = asRecord(asRecord(entry)?.contentDetails);
    const videoId = asString(details?.videoId);
    if (videoId && !ids.includes(videoId)) ids.push(videoId);
  }
  return ids;
}

export function parseNextPageToken(raw: unknown): string | null {
  return asString(asRecord(raw)?.nextPageToken);
}

/** Duração ISO 8601 do YouTube (PT1H2M3S) -> segundos. */
export function parseDurationSeconds(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = value.match(/^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return null;
  const [, d, h, m, s] = match;
  return (
    Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(m ?? 0) * 60 + Number(s ?? 0)
  );
}

/** videos.list -> vídeos na ordem dos IDs pedidos. */
export function parseVideos(raw: unknown, orderedIds: string[]): YoutubeVideo[] {
  const items = asRecord(raw)?.items;
  if (!Array.isArray(items)) return [];
  const byId = new Map<string, YoutubeVideo>();
  for (const entry of items) {
    const item = asRecord(entry);
    const videoId = asString(item?.id);
    if (!videoId) continue;
    const snippet = asRecord(item?.snippet);
    const statistics = asRecord(item?.statistics);
    const contentDetails = asRecord(item?.contentDetails);
    byId.set(videoId, {
      videoId,
      title: asString(snippet?.title) ?? "Vídeo sem título",
      publishedAt: asString(snippet?.publishedAt),
      thumbnailUrl: thumbnailOf(snippet),
      url: `https://www.youtube.com/watch?v=${videoId}`,
      views: parseCount(statistics?.viewCount),
      likes: parseCount(statistics?.likeCount),
      comments: parseCount(statistics?.commentCount),
      durationSeconds: parseDurationSeconds(contentDetails?.duration),
      periodViews: null,
      periodMinutesWatched: null,
      periodSubscribersGained: null,
    });
  }
  return orderedIds
    .map((id) => byId.get(id))
    .filter((video): video is YoutubeVideo => video !== undefined);
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const date = new Date(`${dateKey}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return date.toISOString().slice(0, 10);
}

export function saoPauloDateKey(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * YouTube Analytics (dimensions=day, metrics=views,estimatedMinutesWatched,
 * likes,comments,shares,subscribersGained,subscribersLost) -> série diária
 * completa do período, dias sem dado preenchidos com zero (a API omite dias
 * zerados) e saldo acumulado. O Analytics tem atraso de ~2 dias.
 */
export const ANALYTICS_DAY_METRICS =
  "views,estimatedMinutesWatched,likes,comments,shares,subscribersGained,subscribersLost";

export function parseAnalyticsSeries(
  raw: unknown,
  endDateKey: string,
  days: number
): YoutubeDayPoint[] {
  const byDate = new Map<string, Omit<YoutubeDayPoint, "date" | "subscribersNet" | "subscribersCumulative">>();
  const rows = asRecord(raw)?.rows;
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (!Array.isArray(row) || typeof row[0] !== "string") continue;
      byDate.set(row[0], {
        views: parseCount(row[1]) ?? 0,
        minutesWatched: parseCount(row[2]) ?? 0,
        likes: parseCount(row[3]) ?? 0,
        comments: parseCount(row[4]) ?? 0,
        shares: parseCount(row[5]) ?? 0,
        subscribersGained: parseCount(row[6]) ?? 0,
        subscribersLost: parseCount(row[7]) ?? 0,
      });
    }
  }
  const series: YoutubeDayPoint[] = [];
  let cumulative = 0;
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = shiftDateKey(endDateKey, -offset);
    const point = byDate.get(date) ?? {
      views: 0, minutesWatched: 0, likes: 0, comments: 0, shares: 0,
      subscribersGained: 0, subscribersLost: 0,
    };
    const net = point.subscribersGained - point.subscribersLost;
    cumulative += net;
    series.push({ date, ...point, subscribersNet: net, subscribersCumulative: cumulative });
  }
  return series;
}

/**
 * Linhas do Analytics como série esparsa (só dias com dado), para o
 * período Total: preencher dia a dia desde a criação do canal geraria
 * milhares de pontos zerados. Saldo acumulado segue a ordem das linhas.
 */
export function parseAnalyticsRows(raw: unknown): YoutubeDayPoint[] {
  const rows = asRecord(raw)?.rows;
  if (!Array.isArray(rows)) return [];
  const points: YoutubeDayPoint[] = [];
  let cumulative = 0;
  const sorted = rows
    .filter((row): row is unknown[] => Array.isArray(row) && typeof row[0] === "string")
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  for (const row of sorted) {
    const gained = parseCount(row[6]) ?? 0;
    const lost = parseCount(row[7]) ?? 0;
    cumulative += gained - lost;
    points.push({
      date: row[0] as string,
      views: parseCount(row[1]) ?? 0,
      minutesWatched: parseCount(row[2]) ?? 0,
      likes: parseCount(row[3]) ?? 0,
      comments: parseCount(row[4]) ?? 0,
      shares: parseCount(row[5]) ?? 0,
      subscribersGained: gained,
      subscribersLost: lost,
      subscribersNet: gained - lost,
      subscribersCumulative: cumulative,
    });
  }
  return points;
}

/** Agrupa a série diária em meses (YYYY-MM) para o período de 12 meses. */
export function aggregateMonthly(series: YoutubeDayPoint[]): YoutubeDayPoint[] {
  const byMonth = new Map<string, YoutubeDayPoint>();
  for (const point of series) {
    const month = point.date.slice(0, 7);
    const acc = byMonth.get(month) ?? {
      date: month, views: 0, minutesWatched: 0, likes: 0, comments: 0, shares: 0,
      subscribersGained: 0, subscribersLost: 0, subscribersNet: 0, subscribersCumulative: 0,
    };
    acc.views += point.views;
    acc.minutesWatched += point.minutesWatched;
    acc.likes += point.likes;
    acc.comments += point.comments;
    acc.shares += point.shares;
    acc.subscribersGained += point.subscribersGained;
    acc.subscribersLost += point.subscribersLost;
    acc.subscribersNet += point.subscribersNet;
    acc.subscribersCumulative = point.subscribersCumulative;
    byMonth.set(month, acc);
  }
  return [...byMonth.values()];
}

export function seriesTotals(series: YoutubeDayPoint[]): YoutubeTotals {
  return series.reduce(
    (acc, point) => ({
      views: acc.views + point.views,
      minutesWatched: acc.minutesWatched + point.minutesWatched,
      likes: acc.likes + point.likes,
      comments: acc.comments + point.comments,
      shares: acc.shares + point.shares,
      subscribersGained: acc.subscribersGained + point.subscribersGained,
      subscribersLost: acc.subscribersLost + point.subscribersLost,
      subscribersNet: acc.subscribersNet + point.subscribersNet,
    }),
    {
      views: 0, minutesWatched: 0, likes: 0, comments: 0, shares: 0,
      subscribersGained: 0, subscribersLost: 0, subscribersNet: 0,
    }
  );
}

export function trendPct(current: number, previous: number | null | undefined): number | null {
  if (previous === null || previous === undefined || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function buildYoutubeTrends(
  totals: YoutubeTotals,
  previous: YoutubeTotals | null
): YoutubeTrend[] {
  const defs: { key: keyof YoutubeTotals; label: string }[] = [
    { key: "views", label: "Views" },
    { key: "minutesWatched", label: "Tempo assistido (min)" },
    { key: "subscribersNet", label: "Saldo de inscritos" },
    { key: "likes", label: "Likes" },
    { key: "comments", label: "Comentários" },
    { key: "shares", label: "Compartilhamentos" },
  ];
  return defs.map(({ key, label }) => ({
    key,
    label,
    current: totals[key],
    previous: previous?.[key] ?? 0,
    changePct: trendPct(totals[key], previous?.[key]),
  }));
}

const TRAFFIC_SOURCE_LABELS: Record<string, string> = {
  YT_SEARCH: "Busca do YouTube",
  RELATED_VIDEO: "Vídeos sugeridos",
  EXT_URL: "Externo (links fora do YouTube)",
  YT_CHANNEL: "Página do canal",
  YT_OTHER_PAGE: "Outras páginas do YouTube",
  SUBSCRIBER: "Feed de inscrições",
  NO_LINK_OTHER: "Direto / desconhecido",
  NO_LINK_EMBEDDED: "Incorporado (embed)",
  PLAYLIST: "Playlists",
  END_SCREEN: "Telas finais",
  NOTIFICATION: "Notificações",
  YT_SHORTS: "Shorts",
  SEARCH: "Busca",
  ADVERTISING: "Anúncios",
  PROMOTED: "Promovido",
  HASHTAGS: "Hashtags",
  SOUND_PAGE: "Página de som",
  LIVE_REDIRECT: "Redirecionamento de live",
};

/**
 * Breakdown do Analytics (dimensions=X, metrics=views,estimatedMinutesWatched)
 * -> linhas ordenadas por views. `labels` traduz as chaves conhecidas.
 */
export function parseBreakdown(
  raw: unknown,
  labels: Record<string, string> = {}
): YoutubeBreakdownRow[] {
  const rows = asRecord(raw)?.rows;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row): row is unknown[] => Array.isArray(row) && typeof row[0] === "string")
    .map((row) => ({
      key: row[0] as string,
      label: labels[row[0] as string] ?? (row[0] as string),
      views: parseCount(row[1]) ?? 0,
      minutesWatched: parseCount(row[2]) ?? 0,
    }))
    .sort((a, b) => b.views - a.views);
}

export function parseTrafficSources(raw: unknown): YoutubeBreakdownRow[] {
  return parseBreakdown(raw, TRAFFIC_SOURCE_LABELS);
}

const COUNTRY_LABELS: Record<string, string> = {
  BR: "Brasil", US: "Estados Unidos", PT: "Portugal", AR: "Argentina",
  MX: "México", ES: "Espanha", AO: "Angola", MZ: "Moçambique",
  PY: "Paraguai", UY: "Uruguai", CL: "Chile", CO: "Colômbia",
  DE: "Alemanha", FR: "França", IT: "Itália", GB: "Reino Unido",
  JP: "Japão", CA: "Canadá", AU: "Austrália",
};

export function parseCountries(raw: unknown): YoutubeBreakdownRow[] {
  return parseBreakdown(raw, COUNTRY_LABELS);
}

/** Demografia (dimensions=ageGroup,gender, metrics=viewerPercentage). */
export function parseDemography(raw: unknown): YoutubeDemographyRow[] {
  const rows = asRecord(raw)?.rows;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter(
      (row): row is unknown[] =>
        Array.isArray(row) && typeof row[0] === "string" && typeof row[1] === "string"
    )
    .map((row) => ({
      ageGroup: (row[0] as string).replace("age", "").replace("_", "–"),
      gender: row[1] === "female" ? "Feminino" : row[1] === "male" ? "Masculino" : "Outro",
      viewerPercentage: parseCount(row[2]) ?? 0,
    }))
    .sort((a, b) => b.viewerPercentage - a.viewerPercentage);
}

/**
 * Analytics por vídeo (dimensions=video,
 * metrics=views,estimatedMinutesWatched,subscribersGained) -> mapa por ID.
 */
export function parseVideoAnalytics(
  raw: unknown
): Map<string, { views: number; minutesWatched: number; subscribersGained: number }> {
  const map = new Map<string, { views: number; minutesWatched: number; subscribersGained: number }>();
  const rows = asRecord(raw)?.rows;
  if (!Array.isArray(rows)) return map;
  for (const row of rows) {
    if (!Array.isArray(row) || typeof row[0] !== "string") continue;
    map.set(row[0], {
      views: parseCount(row[1]) ?? 0,
      minutesWatched: parseCount(row[2]) ?? 0,
      subscribersGained: parseCount(row[3]) ?? 0,
    });
  }
  return map;
}

/**
 * Impressões de miniatura (metrics=impressions,impressionClickThroughRate,
 * sem dimensão ou dimensions=day) -> total + CTR médio ponderado simples.
 * Nem todo canal/período tem esse dado na API; null quando não vem.
 */
export function parseImpressions(
  raw: unknown
): { impressions: number; ctrPct: number | null } | null {
  const rows = asRecord(raw)?.rows;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  let impressions = 0;
  let weightedCtr = 0;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    // Com dimensions=day: [dia, impressões, ctr]; sem dimensão: [impressões, ctr].
    const offset = typeof row[0] === "string" ? 1 : 0;
    const imp = parseCount(row[offset]) ?? 0;
    const ctr = parseCount(row[offset + 1]);
    impressions += imp;
    if (ctr !== null) weightedCtr += imp * ctr;
  }
  if (impressions === 0) return null;
  return {
    impressions,
    ctrPct: weightedCtr > 0 ? weightedCtr / impressions : null,
  };
}

/**
 * Mensagem de erro do Google em uma linha, sem credenciais.
 * Cobre os dois formatos: Data/Analytics API ({ error: { status, message } })
 * e endpoint OAuth de token ({ error: "invalid_client", error_description }).
 * Sem o segundo, uma recusa de credencial virava só "HTTP 401".
 */
export function googleErrorSummary(raw: unknown, httpStatus: number): string {
  const root = asRecord(raw);
  const oauthError = asString(root?.error);
  if (oauthError) {
    const description = asString(root?.error_description);
    const parts = [oauthError, description].filter(Boolean);
    return `${parts.join(" · ")} (HTTP ${httpStatus})`.slice(0, 300);
  }
  const error = asRecord(root?.error);
  const message = asString(error?.message);
  const status = asString(error?.status);
  const parts = [status, message].filter(Boolean);
  return parts.length > 0
    ? parts.join(" · ").slice(0, 200)
    : `HTTP ${httpStatus}`;
}

/** Remove espaços/quebras que a cópia manual costuma arrastar junto. */
export function normalizeCredential(value: string): string {
  return value.replace(/\s+/g, "");
}

/**
 * Valida o formato dos três valores colados do Google Cloud antes de
 * salvar. Pega a colagem trocada mais comum (ID do cliente colado no
 * campo do segredo, que o Google recusa com invalid_client/401) com
 * uma mensagem que diz exatamente o que refazer. Null = formato ok.
 */
export function validateCredentialShapes(
  clientId: string,
  clientSecret: string,
  apiKey: string
): string | null {
  if (!clientId.endsWith(".apps.googleusercontent.com")) {
    return "Esse ID do cliente não parece do Google (termina com .apps.googleusercontent.com). Confira se copiou o campo certo.";
  }
  if (clientSecret === clientId) {
    return "O segredo colado é igual ao ID do cliente — a cópia não atualizou. Volte ao Google Cloud, copie a chave secreta do cliente (começa com GOCSPX-) e cole de novo neste campo.";
  }
  if (!clientSecret.startsWith("GOCSPX-")) {
    return "Esse segredo não parece a chave secreta do cliente (começa com GOCSPX-). No Google Cloud, abra o diálogo \"Cliente OAuth criado\" ou gere uma nova em Add secret e copie de lá.";
  }
  if (!apiKey.startsWith("AIza")) {
    return "Essa chave de API não parece do Google (começa com AIza). Confira se copiou a chave restrita ao YouTube em APIs e serviços → Credenciais.";
  }
  return null;
}
