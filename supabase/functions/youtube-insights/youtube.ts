// Helpers puros da aba Marketing > YouTube (sem rede, testáveis).
// A Edge Function `youtube-insights` usa estes tipos/parsers; o front
// importa só os tipos via src/lib/youtube.ts. Nenhum segredo passa aqui:
// client_secret, chave de API e tokens vivem só no banco (service_role).

export type YoutubePeriod = "7d" | "30d" | "90d";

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
}

export interface YoutubeDayPoint {
  date: string; // YYYY-MM-DD
  views: number;
  subscribersGained: number;
  subscribersLost: number;
  subscribersNet: number;
  /** Saldo acumulado de inscritos dentro do período. */
  subscribersCumulative: number;
}

export interface YoutubeDashboard {
  connected: true;
  channel: YoutubeChannel;
  period: YoutubePeriod;
  periodDays: number;
  series: YoutubeDayPoint[];
  totals: {
    views: number;
    subscribersGained: number;
    subscribersLost: number;
    subscribersNet: number;
  };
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

export const PERIOD_DAYS: Record<YoutubePeriod, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

export function youtubePeriodOf(value: unknown): YoutubePeriod {
  return value === "7d" || value === "90d" ? value : "30d";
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
    byId.set(videoId, {
      videoId,
      title: asString(snippet?.title) ?? "Vídeo sem título",
      publishedAt: asString(snippet?.publishedAt),
      thumbnailUrl: thumbnailOf(snippet),
      url: `https://www.youtube.com/watch?v=${videoId}`,
      views: parseCount(statistics?.viewCount),
      likes: parseCount(statistics?.likeCount),
      comments: parseCount(statistics?.commentCount),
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
 * YouTube Analytics (dimensions=day, metrics=views,subscribersGained,
 * subscribersLost) -> série diária completa do período, dias sem dado
 * preenchidos com zero (a API omite dias zerados) e saldo acumulado.
 * O Analytics tem atraso de ~2 dias: os últimos dias podem vir zerados.
 */
export function parseAnalyticsSeries(
  raw: unknown,
  endDateKey: string,
  days: number
): YoutubeDayPoint[] {
  const byDate = new Map<string, { views: number; gained: number; lost: number }>();
  const rows = asRecord(raw)?.rows;
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (!Array.isArray(row) || typeof row[0] !== "string") continue;
      byDate.set(row[0], {
        views: parseCount(row[1]) ?? 0,
        gained: parseCount(row[2]) ?? 0,
        lost: parseCount(row[3]) ?? 0,
      });
    }
  }
  const series: YoutubeDayPoint[] = [];
  let cumulative = 0;
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = shiftDateKey(endDateKey, -offset);
    const point = byDate.get(date) ?? { views: 0, gained: 0, lost: 0 };
    const net = point.gained - point.lost;
    cumulative += net;
    series.push({
      date,
      views: point.views,
      subscribersGained: point.gained,
      subscribersLost: point.lost,
      subscribersNet: net,
      subscribersCumulative: cumulative,
    });
  }
  return series;
}

export function seriesTotals(series: YoutubeDayPoint[]): YoutubeDashboard["totals"] {
  return series.reduce(
    (acc, point) => ({
      views: acc.views + point.views,
      subscribersGained: acc.subscribersGained + point.subscribersGained,
      subscribersLost: acc.subscribersLost + point.subscribersLost,
      subscribersNet: acc.subscribersNet + point.subscribersNet,
    }),
    { views: 0, subscribersGained: 0, subscribersLost: 0, subscribersNet: 0 }
  );
}

/** Mensagem de erro da API do Google em uma linha, sem credenciais. */
export function googleErrorSummary(raw: unknown, httpStatus: number): string {
  const error = asRecord(asRecord(raw)?.error);
  const message = asString(error?.message);
  const status = asString(error?.status);
  const parts = [status, message].filter(Boolean);
  return parts.length > 0
    ? parts.join(" · ").slice(0, 200)
    : `HTTP ${httpStatus}`;
}
