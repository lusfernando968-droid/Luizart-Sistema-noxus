// Lógica pura do dashboard do Instagram (sem Deno, sem rede, sem banco).
// Usada pela Edge Function `instagram-insights`, pelo front-end (tipos) e
// pelos testes em src/test/instagram.test.ts — mesmo padrão de privacy.ts /
// security.ts da função luizart-muse-api.
//
// Fonte de dados: Instagram API com login unificado (Facebook Login for
// Business, graph.facebook.com), token de usuário do sistema (SUAT, sem
// expiração) do app "Noxus Luizart". Permissões da configuração:
// instagram_basic, instagram_manage_messages, instagram_manage_comments,
// instagram_content_publish (+ ads). Insights de conta/mídia exigem
// instagram_manage_insights, que NÃO está na configuração atual: sem ela
// as métricas ficam null ("Indisponível") e perfil/mídia funcionam.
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
  growth?: InstagramGrowth;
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

/** Perfil retornado por GET graph.facebook.com/{ig-user-id}. */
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
// Token de usuário do sistema (SUAT): sem expiração, sem refresh.
// token_expires_at fica null no banco; se a Meta revogar, reconectar.
// ---------------------------------------------------------------------------

export interface DiscoveredIgAccount {
  igUserId: string;
  username: string | null;
  pageId: string | null;
  pageName: string | null;
}

/**
 * Contas IG profissionais ligadas ao SUAT, a partir de GET /me/accounts
 * (páginas com instagram_business_account) e/ou GET /me/businesses
 * (owned/client_instagram_accounts). Deduplica por igUserId.
 */
export function parseDiscoveredIgAccounts(
  accountsRaw: unknown,
  businessesRaw: unknown
): DiscoveredIgAccount[] {
  const found = new Map<string, DiscoveredIgAccount>();
  const add = (ig: unknown, pageId: string | null, pageName: string | null) => {
    const rec = asRecord(ig);
    const igUserId = rec ? asString(rec.id) : null;
    if (!rec || !igUserId || found.has(igUserId)) return;
    found.set(igUserId, {
      igUserId,
      username: asString(rec.username),
      pageId,
      pageName,
    });
  };
  const pages = asRecord(accountsRaw)?.data;
  if (Array.isArray(pages)) {
    for (const page of pages) {
      const rec = asRecord(page);
      if (!rec) continue;
      add(rec.instagram_business_account, asString(rec.id), asString(rec.name));
    }
  }
  const businesses = asRecord(businessesRaw)?.data;
  if (Array.isArray(businesses)) {
    for (const biz of businesses) {
      const rec = asRecord(biz);
      if (!rec) continue;
      for (const key of ["owned_instagram_accounts", "client_instagram_accounts"]) {
        const list = asRecord(rec[key])?.data;
        if (Array.isArray(list)) {
          for (const ig of list) add(ig, null, asString(rec.name));
        }
      }
    }
  }
  return [...found.values()];
}

/**
 * IDs de contas IG a partir de GET /debug_token: as permissões
 * granulares do login unificado (instagram_basic e afins) trazem
 * target_ids com os IDs das contas do Instagram selecionadas ao gerar
 * o SUAT. É o caminho que funciona sem pages_show_list nem
 * business_management (fora da configuração do app).
 */
export function parseDebugTokenIgIds(raw: unknown): string[] {
  const data = asRecord(asRecord(raw)?.data);
  const granular = data?.granular_scopes;
  if (!Array.isArray(granular)) return [];
  const ids = new Set<string>();
  for (const entry of granular) {
    const rec = asRecord(entry);
    const scope = rec ? asString(rec.scope) : null;
    if (!rec || !scope || !scope.startsWith("instagram_")) continue;
    const targets = rec.target_ids;
    if (!Array.isArray(targets)) continue;
    for (const target of targets) {
      const id =
        typeof target === "string"
          ? target
          : typeof target === "number"
            ? String(target)
            : null;
      if (id) ids.add(id);
    }
  }
  return [...ids];
}

/** ID do usuário do sistema a partir de GET /me?fields=id,name. */
export function parseSystemUserId(raw: unknown): string | null {
  const data = asRecord(raw);
  if (!data) return null;
  return asString(data.id) ?? (typeof data.id === "number" ? String(data.id) : null);
}

/**
 * Contas IG das edges do usuário do sistema:
 * GET /{su-id}/assigned_instagram_accounts, /me/assigned_instagram_accounts,
 * /me/instagram_accounts, /{su-id}/instagram_accounts.
 * São os caminhos que um SUAT com instagram_basic consegue ler —
 * /debug_token exige app token (ou dono/dev do app) e /me/businesses
 * exige business_management, fora da configuração do login unificado.
 * Resposta: { data: [{ id, username, name, ... }] }.
 */
export function parseSystemUserIgAccounts(raw: unknown): DiscoveredIgAccount[] {
  const list = asRecord(raw)?.data;
  if (!Array.isArray(list)) return [];
  const found = new Map<string, DiscoveredIgAccount>();
  for (const item of list) {
    const rec = asRecord(item);
    if (!rec) continue;
    const igUserId =
      asString(rec.id) ?? (typeof rec.id === "number" ? String(rec.id) : null);
    if (!igUserId || found.has(igUserId)) continue;
    found.set(igUserId, {
      igUserId,
      username: asString(rec.username),
      pageId: null,
      pageName: null,
    });
  }
  return [...found.values()];
}

/** Junta descobertas de vários caminhos, deduplicando por igUserId. */
export function mergeDiscoveredIgAccounts(
  groups: DiscoveredIgAccount[][]
): DiscoveredIgAccount[] {
  const found = new Map<string, DiscoveredIgAccount>();
  for (const group of groups) {
    for (const account of group) {
      const existing = found.get(account.igUserId);
      if (!existing) {
        found.set(account.igUserId, account);
      } else if (!existing.username && account.username) {
        found.set(account.igUserId, { ...existing, username: account.username });
      }
    }
  }
  return [...found.values()];
}

/** Prefere a conta do estúdio quando o token enxerga mais de uma. */
export function pickIgAccount(
  accounts: DiscoveredIgAccount[],
  preferredUsername = "luizzz.art"
): DiscoveredIgAccount | null {
  if (accounts.length === 0) return null;
  return (
    accounts.find(
      (a) => a.username?.toLowerCase() === preferredUsername.toLowerCase()
    ) ?? accounts[0]
  );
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

/** Cliente mínimo para a desconexão (mesmo formato do supabase-js). */
export interface DisconnectDb {
  from(table: string): {
    delete(): {
      eq(
        column: string,
        value: unknown
      ): PromiseLike<{ error: { message: string } | null }>;
    };
  };
}

/**
 * Desconecta de verdade: apaga conexão + snapshots CHECANDO o erro de
 * cada delete (antes o erro era ignorado e a tela fingia sucesso) e
 * relê a conexão para confirmar que sumiu. Qualquer falha lança erro
 * claro para a tela mostrar — nunca retorna "desconectado" sem apagar.
 */
export async function performDisconnect(
  db: DisconnectDb,
  existing: { id: string; username: string } | null,
  readConnection: () => Promise<unknown | null>
): Promise<void> {
  if (!existing) return;
  const conn = await db
    .from("instagram_connection")
    .delete()
    .eq("id", existing.id);
  if (conn.error) {
    throw new Error(
      `Não consegui apagar a conexão do Instagram: ${conn.error.message}`
    );
  }
  const snaps = await db
    .from("instagram_snapshots")
    .delete()
    .eq("username", existing.username);
  if (snaps.error) {
    throw new Error(
      `Conexão apagada, mas falhou apagar o histórico: ${snaps.error.message}`
    );
  }
  const remaining = await readConnection();
  if (remaining) {
    throw new Error(
      "A conexão do Instagram continua no banco depois do delete. Tente de novo."
    );
  }
}

// ---------------------------------------------------------------------------
// Crescimento / tendência.
// Limites reais da API (testados em 2026-12-24 na conta conectada):
// - Janela máxima de 30 dias por chamada (since/until); histórico de
//   métricas disponível por até 2 anos, em blocos de 30 dias.
// - reach aceita metric_type=time_series (série diária) em blocos de 30d.
// - views e total_interactions NÃO aceitam time_series: série diária só
//   com uma chamada total_value por dia (backfill guardado nos snapshots).
// - follower_count (delta diário de seguidores) só últimos 30 dias,
//   excluindo o dia atual. Seguidores absolutos antigos não existem na
//   API: reconstruímos 30d a partir do total atual menos os deltas, e
//   daí pra frente valem os snapshots diários do Noxus.
// ---------------------------------------------------------------------------

export interface InstagramDailyPoint {
  date: string; // YYYY-MM-DD
  followers: number | null;
  followerDelta: number | null;
  views: number | null;
  reach: number | null;
  interactions: number | null;
}

export interface InstagramMonthlyPoint {
  label: string; // ex.: "dez/25"
  since: string;
  until: string;
  views: number | null;
  reach: number | null;
  interactions: number | null;
  netFollowers: number | null;
}

export interface InstagramTrend {
  key: "views" | "reach" | "interactions" | "followers";
  label: string;
  current: number | null;
  previous: number | null;
  /** Variação % vs período anterior equivalente; null sem base. */
  changePct: number | null;
}

export interface InstagramGrowth {
  daily: InstagramDailyPoint[];
  monthly: InstagramMonthlyPoint[];
  trends: InstagramTrend[];
  /** Saldo de seguidores 30d e taxa %/mês sobre a base inicial. */
  followerNet30d: number | null;
  followerGrowthPctMonth: number | null;
  dailyFrom: string | null;
  dailyTo: string | null;
  note: string;
}

/** Série diária time_series: data[].values[] = { value, end_time }. */
export function parseTimeSeriesInsights(
  raw: unknown
): Record<string, { date: string; value: number }[]> {
  const result: Record<string, { date: string; value: number }[]> = {};
  const data = asRecord(raw)?.data;
  if (!Array.isArray(data)) return result;
  for (const item of data) {
    const row = asRecord(item);
    const name = row ? asString(row.name) : null;
    if (!row || !name || !Array.isArray(row.values)) continue;
    const points: { date: string; value: number }[] = [];
    for (const entry of row.values) {
      const point = asRecord(entry);
      const value = point ? asNumber(point.value) : null;
      const endTime = point ? asString(point.end_time) : null;
      if (value === null || !endTime) continue;
      // end_time é o fim do dia medido (08:00Z do dia seguinte no fuso
      // da conta): a data do ponto é o dia anterior ao end_time.
      const end = new Date(endTime);
      if (Number.isNaN(end.getTime())) continue;
      const date = new Date(end.getTime() - 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      points.push({ date, value });
    }
    result[name] = points.sort((a, b) => a.date.localeCompare(b.date));
  }
  return result;
}

export function emptyDailyPoint(date: string): InstagramDailyPoint {
  return {
    date,
    followers: null,
    followerDelta: null,
    views: null,
    reach: null,
    interactions: null,
  };
}

/** Mescla séries parciais (reach, views/dia, delta) numa linha por dia. */
export function mergeDailySeries(
  partials: Partial<InstagramDailyPoint>[][]
): InstagramDailyPoint[] {
  const byDate = new Map<string, InstagramDailyPoint>();
  for (const group of partials) {
    for (const partial of group) {
      if (!partial.date) continue;
      const point = byDate.get(partial.date) ?? emptyDailyPoint(partial.date);
      for (const key of [
        "followers",
        "followerDelta",
        "views",
        "reach",
        "interactions",
      ] as const) {
        if (partial[key] !== null && partial[key] !== undefined) {
          point[key] = partial[key] as number;
        }
      }
      byDate.set(partial.date, point);
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Reconstrói seguidores absolutos andando para trás a partir do total
 * atual: followers[d] = total - soma dos deltas depois de d.
 * Só preenche onde há delta conhecido; não inventa fora da janela.
 */
export function reconstructFollowers(
  points: InstagramDailyPoint[],
  currentFollowers: number | null
): InstagramDailyPoint[] {
  if (currentFollowers === null) return points;
  const result = points.map((p) => ({ ...p }));
  let running = currentFollowers;
  for (let i = result.length - 1; i >= 0; i--) {
    const point = result[i];
    if (point.followers === null && point.followerDelta !== null) {
      point.followers = running;
    }
    if (point.followerDelta !== null) {
      running -= point.followerDelta;
    } else if (point.followers !== null) {
      running = point.followers;
    }
  }
  return result;
}

/** Variação percentual; null quando não há base válida (nunca inventa). */
export function percentChange(
  current: number | null,
  previous: number | null
): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function buildTrends(
  current: InstagramMetrics,
  previous: Record<string, number | null>,
  previousNetFollowers: number | null
): InstagramTrend[] {
  return [
    {
      key: "views",
      label: "Views",
      current: current.views,
      previous: previous.views ?? null,
      changePct: percentChange(current.views, previous.views ?? null),
    },
    {
      key: "reach",
      label: "Alcance",
      current: current.reach,
      previous: previous.reach ?? null,
      changePct: percentChange(current.reach, previous.reach ?? null),
    },
    {
      key: "interactions",
      label: "Interações",
      current: current.totalInteractions,
      previous: previous.total_interactions ?? null,
      changePct: percentChange(
        current.totalInteractions,
        previous.total_interactions ?? null
      ),
    },
    {
      key: "followers",
      label: "Saldo de seguidores",
      current: current.netFollowers,
      previous: previousNetFollowers,
      changePct: percentChange(current.netFollowers, previousNetFollowers),
    },
  ];
}

/** Taxa de crescimento de seguidores %/mês: saldo 30d sobre a base inicial. */
export function followerGrowthPct(
  currentFollowers: number | null,
  net30d: number | null
): number | null {
  if (currentFollowers === null || net30d === null) return null;
  const base = currentFollowers - net30d;
  if (base <= 0) return null;
  return (net30d / base) * 100;
}

const MONTH_LABELS = [
  "jan", "fev", "mar", "abr", "mai", "jun",
  "jul", "ago", "set", "out", "nov", "dez",
];

export function monthLabel(dateKey: string): string {
  const [year, month] = dateKey.split("-").map(Number);
  if (!year || !month) return dateKey;
  return `${MONTH_LABELS[month - 1]}/${String(year).slice(2)}`;
}

/** Desloca uma data YYYY-MM-DD por N dias (UTC, sem fuso). */
export function shiftDateKey(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Meta Ads (aba Ads do setor Marketing).
// A conta "conta 01" foi atribuída ao usuário do sistema e o token novo
// (2026-12-25) enxerga /me/adaccounts normalmente. Conta sem campanha
// responde insights data:[] — isso é zero real, não erro: a tela mostra
// conta conectada + zeros. Erro de verdade vai em `notice`.
// ---------------------------------------------------------------------------

export type AdsPeriod = "30d" | "90d" | "12m" | "all";

export interface AdsAccount {
  id: string;
  name: string | null;
  accountStatus: number | null;
  currency: string | null;
  amountSpent: number | null;
}

export interface AdsTotals {
  spend: number | null;
  impressions: number | null;
  reach: number | null;
  clicks: number | null;
  ctr: number | null;
  cpc: number | null;
}

/** Campanha, conjunto ou anúncio (mesma forma, como no Gerenciador). */
export interface AdsEntity {
  id: string;
  name: string | null;
  status: string | null;
  objective: string | null;
  /** Orçamento diário/total em moeda da conta (API manda em centavos). */
  dailyBudget: number | null;
  lifetimeBudget: number | null;
  startTime: string | null;
  stopTime: string | null;
  createdTime: string | null;
  spend: number | null;
  impressions: number | null;
  reach: number | null;
  clicks: number | null;
  ctr: number | null;
  cpc: number | null;
}

export interface AdsAd extends AdsEntity {}

export interface AdsAdSet extends AdsEntity {
  ads: AdsAd[];
}

export interface AdsCampaign extends AdsEntity {
  adsets: AdsAdSet[];
}

export interface AdsOverview {
  connected: boolean;
  reason: string | null;
  /** Aviso quando conectado mas algo falhou (erro real da Meta). */
  notice?: string | null;
  /** Todas as contas que o token enxerga (seletor na tela). */
  accounts: AdsAccount[];
  account: AdsAccount | null;
  period: AdsPeriod;
  periodDays: number;
  totals: AdsTotals;
  campaigns: AdsCampaign[];
}

export interface AdsSeriesPoint {
  date: string;
  label: string;
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
}

export interface AdsAnalytics {
  connected: boolean;
  reason: string | null;
  notice?: string | null;
  accounts: AdsAccount[];
  account: AdsAccount | null;
  period: AdsPeriod;
  granularity: "day" | "week" | "month";
  series: AdsSeriesPoint[];
  totals: AdsTotals;
  /** Período anterior de mesma duração (null em "all"). */
  previousTotals: AdsTotals | null;
  trendPct: {
    spend: number | null;
    impressions: number | null;
    reach: number | null;
    clicks: number | null;
  };
}

export const EMPTY_ADS_TOTALS: AdsTotals = {
  spend: null,
  impressions: null,
  reach: null,
  clicks: null,
  ctr: null,
  cpc: null,
};

export const ZERO_ADS_TOTALS: AdsTotals = {
  spend: 0, impressions: 0, reach: 0, clicks: 0, ctr: 0, cpc: 0,
};

function asFloat(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Contas de anúncio de GET /me/adaccounts. */
export function parseAdAccounts(raw: unknown): AdsAccount[] {
  const list = asRecord(raw)?.data;
  if (!Array.isArray(list)) return [];
  const accounts: AdsAccount[] = [];
  for (const item of list) {
    const rec = asRecord(item);
    const id = rec ? asString(rec.id) : null;
    if (!rec || !id) continue;
    accounts.push({
      id,
      name: asString(rec.name),
      accountStatus: asNumber(rec.account_status),
      currency: asString(rec.currency),
      // amount_spent vem em centavos da moeda da conta.
      amountSpent:
        asFloat(rec.amount_spent) !== null
          ? (asFloat(rec.amount_spent) as number) / 100
          : null,
    });
  }
  return accounts;
}

/** Ordena contas: quem já gastou primeiro (conta antiga antes da nova). */
export function sortAdAccounts(accounts: AdsAccount[]): AdsAccount[] {
  return [...accounts].sort(
    (a, b) => (b.amountSpent ?? 0) - (a.amountSpent ?? 0)
  );
}

function totalsFromRow(row: Record<string, unknown>): AdsTotals {
  return {
    spend: asFloat(row.spend),
    impressions: asFloat(row.impressions),
    reach: asFloat(row.reach),
    clicks: asFloat(row.clicks),
    ctr: asFloat(row.ctr),
    cpc: asFloat(row.cpc),
  };
}

/** Insights de conta/campanha: data[0] com campos numéricos em string.
 * data:[] é resposta válida de conta sem veiculação = zeros reais.
 * Resposta malformada continua null (Indisponível). */
export function parseAdsInsights(raw: unknown): AdsTotals {
  const list = asRecord(raw)?.data;
  if (Array.isArray(list) && list.length === 0) return { ...ZERO_ADS_TOTALS };
  const row = Array.isArray(list) ? asRecord(list[0]) : null;
  if (!row) return { ...EMPTY_ADS_TOTALS };
  return totalsFromRow(row);
}

/** Insights por entidade (level=campaign|adset|ad): mapa id -> totais. */
export function parseAdsInsightsById(
  raw: unknown,
  idField: "campaign_id" | "adset_id" | "ad_id"
): Map<string, AdsTotals> {
  const map = new Map<string, AdsTotals>();
  const list = asRecord(raw)?.data;
  if (!Array.isArray(list)) return map;
  for (const item of list) {
    const rec = asRecord(item);
    const id = rec ? asString(rec[idField]) : null;
    if (!rec || !id) continue;
    map.set(id, totalsFromRow(rec));
  }
  return map;
}

function centsToMoney(value: unknown): number | null {
  const parsed = asFloat(value);
  return parsed === null ? null : parsed / 100;
}

/** Entidade de campaigns/adsets/ads (+ métricas mescladas). */
export function parseAdsEntity(
  raw: unknown,
  totals?: AdsTotals
): AdsEntity | null {
  const rec = asRecord(raw);
  const id = rec ? asString(rec.id) : null;
  if (!rec || !id) return null;
  const metrics = totals ?? EMPTY_ADS_TOTALS;
  return {
    id,
    name: asString(rec.name),
    status: asString(rec.effective_status) ?? asString(rec.status),
    objective: asString(rec.objective) ?? asString(rec.optimization_goal),
    dailyBudget: centsToMoney(rec.daily_budget),
    lifetimeBudget: centsToMoney(rec.lifetime_budget),
    startTime: asString(rec.start_time),
    stopTime: asString(rec.stop_time) ?? asString(rec.end_time),
    createdTime: asString(rec.created_time),
    spend: metrics.spend,
    impressions: metrics.impressions,
    reach: metrics.reach,
    clicks: metrics.clicks,
    ctr: metrics.ctr,
    cpc: metrics.cpc,
  };
}

/** Compat: campanha com insights crus mesclados. */
export function parseAdsCampaign(
  raw: unknown,
  insightsRaw?: unknown
): AdsCampaign | null {
  const entity = parseAdsEntity(
    raw,
    insightsRaw ? parseAdsInsights(insightsRaw) : undefined
  );
  return entity ? { ...entity, adsets: [] } : null;
}

/** Série temporal de insights com time_increment (date_start por linha). */
export function parseAdsSeries(
  raw: unknown,
  granularity: "day" | "week" | "month"
): AdsSeriesPoint[] {
  const list = asRecord(raw)?.data;
  if (!Array.isArray(list)) return [];
  const points: AdsSeriesPoint[] = [];
  for (const item of list) {
    const rec = asRecord(item);
    const date = rec ? asString(rec.date_start) : null;
    if (!rec || !date) continue;
    const totals = totalsFromRow(rec);
    points.push({
      date,
      label:
        granularity === "month"
          ? monthLabel(date)
          : `${date.slice(8, 10)}/${date.slice(5, 7)}`,
      spend: totals.spend ?? 0,
      impressions: totals.impressions ?? 0,
      reach: totals.reach ?? 0,
      clicks: totals.clicks ?? 0,
    });
  }
  return points.sort((a, b) => a.date.localeCompare(b.date));
}

/** Preenche meses sem veiculação com zero (gráfico contínuo). */
export function fillMonthlySeries(points: AdsSeriesPoint[]): AdsSeriesPoint[] {
  if (points.length < 2) return points;
  const byMonth = new Map(points.map((p) => [p.date.slice(0, 7), p]));
  const [startYear, startMonth] = points[0].date.split("-").map(Number);
  const [endYear, endMonth] = points[points.length - 1].date
    .split("-")
    .map(Number);
  const filled: AdsSeriesPoint[] = [];
  let year = startYear;
  let month = startMonth;
  while (year < endYear || (year === endYear && month <= endMonth)) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    filled.push(
      byMonth.get(key) ?? {
        date: `${key}-01`,
        label: monthLabel(`${key}-01`),
        spend: 0,
        impressions: 0,
        reach: 0,
        clicks: 0,
      }
    );
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return filled;
}

/** Variação % vs período anterior; null quando não dá pra comparar. */
export function adsTrendPct(
  current: number | null,
  previous: number | null | undefined
): number | null {
  if (current === null || previous === null || previous === undefined) {
    return null;
  }
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}
