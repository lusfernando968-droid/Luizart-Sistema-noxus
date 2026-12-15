// Lógica pura do dashboard do Instagram (sem Deno, sem rede, sem banco).
// Usada pela Edge Function `instagram-insights`, pelo front-end (tipos) e
// pelos testes em src/test/instagram.test.ts — mesmo padrão de privacy.ts /
// security.ts da função luizart-muse-api.
//
// Fonte de dados: Instagram API with Instagram Login (graph.instagram.com),
// permissões instagram_business_basic + instagram_business_manage_insights.
// Métricas antigas (impressions, plays, profile_views) foram aposentadas
// pela Meta: quando a API não devolve um dado, ele fica `null` aqui e a tela
// mostra "Indisponível" — nunca zero inventado.

export interface InstagramProfile {
  igUserId: string;
  username: string;
  name: string | null;
  accountType: string | null;
  profilePictureUrl: string | null;
  followersCount: number | null;
  followsCount: number | null;
  mediaCount: number | null;
}

export interface InstagramMetrics {
  views: number | null;
  reach: number | null;
  totalInteractions: number | null;
  accountsEngaged: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  replies: number | null;
  profileLinksTaps: number | null;
  follows: number | null;
  unfollows: number | null;
  netFollowers: number | null;
}

export interface BreakdownRow {
  label: string;
  value: number;
}

export interface InstagramTopMedia {
  id: string;
  permalink: string | null;
  caption: string | null;
  mediaType: string | null;
  productType: string | null;
  timestamp: string | null;
  thumbnailUrl: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
}

export interface InstagramHistoryPoint {
  date: string; // YYYY-MM-DD
  followers: number | null;
  views: number | null;
  interactions: number | null;
}

export interface InstagramDashboard {
  connected: true;
  username: string;
  profile: InstagramProfile;
  period: { since: string; until: string; days: number };
  metrics: InstagramMetrics;
  viewsByFormat: BreakdownRow[];
  demographics: {
    city: BreakdownRow[];
    age: BreakdownRow[];
    gender: BreakdownRow[];
  };
  topMedia: InstagramTopMedia[];
  history: InstagramHistoryPoint[];
  unavailable: string[];
  fetchedAt: string;
  tokenExpiresAt: string | null;
  tokenRefreshed: boolean;
  fromCache: boolean;
}

export interface InstagramStatus {
  connected: boolean;
  username: string | null;
  tokenExpiresAt: string | null;
  connectedAt: string | null;
}

export const EMPTY_METRICS: InstagramMetrics = {
  views: null,
  reach: null,
  totalInteractions: null,
  accountsEngaged: null,
  likes: null,
  comments: null,
  shares: null,
  saves: null,
  replies: null,
  profileLinksTaps: null,
  follows: null,
  unfollows: null,
  netFollowers: null,
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Perfil retornado por GET graph.instagram.com/me. */
export function parseProfile(raw: unknown): InstagramProfile | null {
  const data = asRecord(raw);
  if (!data) return null;
  const igUserId = asString(data.user_id) ?? asString(data.id);
  const username = asString(data.username);
  if (!igUserId || !username) return null;
  return {
    igUserId,
    username,
    name: asString(data.name),
    accountType: asString(data.account_type),
    profilePictureUrl: asString(data.profile_picture_url),
    followersCount: asNumber(data.followers_count),
    followsCount: asNumber(data.follows_count),
    mediaCount: asNumber(data.media_count),
  };
}

/**
 * Insights da conta com metric_type=total_value:
 * { data: [{ name, total_value: { value, breakdowns?: [...] } }] }
 * Retorna mapa nome -> valor total (null quando a métrica não veio).
 */
export function parseTotalValueInsights(raw: unknown): Record<string, number | null> {
  const result: Record<string, number | null> = {};
  const data = asRecord(raw)?.data;
  if (!Array.isArray(data)) return result;
  for (const item of data) {
    const row = asRecord(item);
    const name = row ? asString(row.name) : null;
    if (!row || !name) continue;
    const totalValue = asRecord(row.total_value);
    result[name] = totalValue ? asNumber(totalValue.value) : null;
  }
  return result;
}

/**
 * Breakdown de uma métrica total_value (ex.: views por media_product_type,
 * follower_demographics por city/age/gender):
 * total_value.breakdowns[].results[] = { dimension_values: [label], value }
 */
export function parseBreakdown(raw: unknown, metricName: string): BreakdownRow[] {
  const data = asRecord(raw)?.data;
  if (!Array.isArray(data)) return [];
  const rows: BreakdownRow[] = [];
  for (const item of data) {
    const row = asRecord(item);
    if (!row || asString(row.name) !== metricName) continue;
    const breakdowns = asRecord(row.total_value)?.breakdowns;
    if (!Array.isArray(breakdowns)) continue;
    for (const breakdown of breakdowns) {
      const results = asRecord(breakdown)?.results;
      if (!Array.isArray(results)) continue;
      for (const entry of results) {
        const result = asRecord(entry);
        if (!result) continue;
        const dimensions = result.dimension_values;
        const label =
          Array.isArray(dimensions) && dimensions.length > 0
            ? String(dimensions[0])
            : null;
        const value = asNumber(result.value);
        if (label && value !== null) rows.push({ label, value });
      }
    }
  }
  return rows.sort((a, b) => b.value - a.value);
}

/** follows_and_unfollows vem com breakdown follow_type: FOLLOWER / NON_FOLLOWER. */
export function parseFollowsAndUnfollows(raw: unknown): {
  follows: number | null;
  unfollows: number | null;
  netFollowers: number | null;
} {
  const rows = parseBreakdown(raw, "follows_and_unfollows");
  if (rows.length === 0) {
    return { follows: null, unfollows: null, netFollowers: null };
  }
  let follows: number | null = null;
  let unfollows: number | null = null;
  for (const row of rows) {
    const label = row.label.toUpperCase();
    if (label === "FOLLOWER" || label === "FOLLOW") follows = row.value;
    if (label === "NON_FOLLOWER" || label === "UNFOLLOW") unfollows = row.value;
  }
  const netFollowers =
    follows !== null && unfollows !== null ? follows - unfollows : null;
  return { follows, unfollows, netFollowers };
}

/** Monta as métricas do dashboard a partir das respostas cruas da API. */
export function buildMetrics(
  totals: Record<string, number | null>,
  followsRaw: unknown
): { metrics: InstagramMetrics; unavailable: string[] } {
  const { follows, unfollows, netFollowers } = parseFollowsAndUnfollows(followsRaw);
  const metrics: InstagramMetrics = {
    ...EMPTY_METRICS,
    views: totals.views ?? null,
    reach: totals.reach ?? null,
    totalInteractions: totals.total_interactions ?? null,
    accountsEngaged: totals.accounts_engaged ?? null,
    likes: totals.likes ?? null,
    comments: totals.comments ?? null,
    shares: totals.shares ?? null,
    saves: totals.saves ?? null,
    replies: totals.replies ?? null,
    profileLinksTaps: totals.profile_links_taps ?? null,
    follows,
    unfollows,
    netFollowers,
  };
  const unavailable = (Object.keys(metrics) as (keyof InstagramMetrics)[]).filter(
    (key) => metrics[key] === null
  );
  return { metrics, unavailable };
}

const FORMAT_LABELS: Record<string, string> = {
  FEED: "Posts",
  REELS: "Reels",
  STORY: "Stories",
  AD: "Anúncios",
  CAROUSEL_CONTAINER: "Carrosséis",
};

export function labelViewsByFormat(rows: BreakdownRow[]): BreakdownRow[] {
  return rows.map((row) => ({
    label: FORMAT_LABELS[row.label.toUpperCase()] ?? row.label,
    value: row.value,
  }));
}

/** Item de GET /me/media (+ insights opcionais já mesclados). */
export function parseMediaItem(
  raw: unknown,
  insightsTotals: Record<string, number | null> = {}
): InstagramTopMedia | null {
  const data = asRecord(raw);
  const id = data ? asString(data.id) : null;
  if (!data || !id) return null;
  const caption = asString(data.caption);
  return {
    id,
    permalink: asString(data.permalink),
    caption: caption ? caption.slice(0, 180) : null,
    mediaType: asString(data.media_type),
    productType: asString(data.media_product_type),
    timestamp: asString(data.timestamp),
    thumbnailUrl: asString(data.thumbnail_url) ?? asString(data.media_url),
    views: insightsTotals.views ?? null,
    likes: insightsTotals.likes ?? asNumber(data.like_count),
    comments: insightsTotals.comments ?? asNumber(data.comments_count),
    shares: insightsTotals.shares ?? null,
    saves: insightsTotals.saved ?? insightsTotals.saves ?? null,
  };
}

export function sortTopMedia(items: InstagramTopMedia[]): InstagramTopMedia[] {
  return [...items].sort((a, b) => {
    const viewsDiff = (b.views ?? -1) - (a.views ?? -1);
    if (viewsDiff !== 0) return viewsDiff;
    return (b.likes ?? -1) - (a.likes ?? -1);
  });
}

// ---------------------------------------------------------------------------
// Token long-lived (60 dias)
// ---------------------------------------------------------------------------

export const TOKEN_LIFETIME_DAYS = 60;
export const TOKEN_REFRESH_WINDOW_DAYS = 10;
export const TOKEN_STALE_REFRESH_DAYS = 7;

export function estimateTokenExpiry(from: Date): Date {
  return new Date(from.getTime() + TOKEN_LIFETIME_DAYS * 24 * 60 * 60 * 1000);
}

export function tokenDaysLeft(expiresAt: string | null, now: Date): number | null {
  if (!expiresAt) return null;
  const expiry = new Date(expiresAt).getTime();
  if (!Number.isFinite(expiry)) return null;
  return Math.floor((expiry - now.getTime()) / (24 * 60 * 60 * 1000));
}

/**
 * Renovar quando: falta pouco para vencer (<= 10 dias) OU o token está há
 * mais de 7 dias sem renovação. A segunda regra protege contra token colado
 * já "velho" (a validade estimada na conexão pode estar otimista): como o
 * dashboard é aberto com frequência, o token vai sendo estendido e nunca
 * chega perto de vencer. Refresh exige token com +24h e ainda válido.
 */
export function shouldRefreshToken(
  expiresAt: string | null,
  lastRefreshedAt: string | null,
  now: Date
): boolean {
  const daysLeft = tokenDaysLeft(expiresAt, now);
  if (daysLeft !== null && daysLeft <= TOKEN_REFRESH_WINDOW_DAYS) return true;
  if (!lastRefreshedAt) return true;
  const last = new Date(lastRefreshedAt).getTime();
  if (!Number.isFinite(last)) return true;
  const ageDays = (now.getTime() - last) / (24 * 60 * 60 * 1000);
  return ageDays >= TOKEN_STALE_REFRESH_DAYS;
}

/** Resposta de GET /refresh_access_token: { access_token, expires_in }. */
export function parseRefreshResponse(
  raw: unknown,
  now: Date
): { accessToken: string; expiresAt: string } | null {
  const data = asRecord(raw);
  const accessToken = data ? asString(data.access_token) : null;
  if (!data || !accessToken) return null;
  const expiresIn = asNumber(data.expires_in);
  const expiresAt =
    expiresIn && expiresIn > 0
      ? new Date(now.getTime() + expiresIn * 1000)
      : estimateTokenExpiry(now);
  return { accessToken, expiresAt: expiresAt.toISOString() };
}

/** Validação mínima do token colado (nunca logar nem devolver o valor). */
export function isPlausibleInstagramToken(token: unknown): token is string {
  return (
    typeof token === "string" &&
    token.trim().length >= 40 &&
    !/\s/.test(token.trim())
  );
}

/** Data de hoje em America/Sao_Paulo como YYYY-MM-DD (chave do snapshot). */
export function saoPauloDateKey(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return parts; // en-CA já formata como YYYY-MM-DD
}

export function periodRange(now: Date, days: number): { since: string; until: string } {
  const until = saoPauloDateKey(now);
  const sinceDate = new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
  return { since: saoPauloDateKey(sinceDate), until };
}
