// Helpers puros da aba Marketing > Google Ads (sem rede, testáveis).
// A Edge Function `google-ads` usa estes tipos/parsers; o front importa
// só os tipos via src/lib/googleAds.ts. Nenhum segredo passa aqui:
// developer token (legado/opcional) e tokens OAuth vivem só no banco
// (service_role).
//
// Google Ads API v26 (REST + GAQL via googleAds:searchStream).
// Desde 09/09/2026 o developer token foi aposentado pelo Google: o
// acesso é por projeto do Google Cloud (ativar a API = nível Test;
// Explorer libera contas de produção). O campo continua aceito como
// legado opcional e só é enviado se preenchido.

export type GoogleAdsPeriod = "7d" | "30d" | "90d" | "12m" | "total";

export interface GoogleAdsStatus {
  /** Cliente OAuth do projeto já existe (reaproveita o do YouTube). */
  hasOauthClient: boolean;
  /** Customer ID salvo (conta pronta para autorizar). */
  configured: boolean;
  /** Conta autorizada via OAuth (refresh token guardado). */
  connected: boolean;
  customerId: string | null;
  loginCustomerId: string | null;
  hasDeveloperToken: boolean;
  accountName: string | null;
  currency: string | null;
  connectedAt: string | null;
  /** URL de autorização do Google (configurado e não conectado). */
  authUrl: string | null;
  notice: string | null;
}

export interface GoogleAdsMetrics {
  impressions: number;
  clicks: number;
  /** Gasto na moeda da conta (cost_micros / 1e6). */
  cost: number;
  conversions: number;
  ctr: number | null; // fração 0..1
  averageCpc: number | null; // moeda da conta
}

export interface GoogleAdsEntity extends GoogleAdsMetrics {
  id: string;
  name: string;
  status: string | null;
  /** Tipo de canal (campanha) ou tipo do anúncio. */
  detail: string | null;
}

export interface GoogleAdsDayPoint extends GoogleAdsMetrics {
  date: string; // YYYY-MM-DD
}

export interface GoogleAdsDashboard {
  connected: true;
  account: {
    customerId: string;
    name: string | null;
    currency: string | null;
    timeZone: string | null;
  };
  period: GoogleAdsPeriod;
  periodDays: number;
  /** Início da janela consultada (no Total: o mais antigo da API). */
  since: string;
  totals: GoogleAdsMetrics;
  /** Totais do período anterior de mesmo tamanho (tendência). */
  previousTotals: GoogleAdsMetrics;
  campaigns: GoogleAdsEntity[];
  series: GoogleAdsDayPoint[];
  notice: string | null;
  fetchedAt: string;
}

export interface GoogleAdsChildren {
  /** Grupos de anúncios da campanha ou anúncios do grupo. */
  items: GoogleAdsEntity[];
  notice: string | null;
}

export const GOOGLE_ADS_REDIRECT_URI =
  "https://luizart-sistema-noxus.vercel.app/marketing/google-ads";

export const GOOGLE_ADS_SCOPE = "https://www.googleapis.com/auth/adwords";

export const GOOGLE_ADS_API_VERSION = "v26";

export const PERIOD_DAYS: Record<Exclude<GoogleAdsPeriod, "total">, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "12m": 365,
};

export function googleAdsPeriodOf(value: unknown): GoogleAdsPeriod {
  return value === "7d" || value === "90d" || value === "12m" || value === "total"
    ? value
    : "30d";
}

/** Total: desde antes de qualquer conta (Google Ads existe desde 2000). */
export const GOOGLE_ADS_TOTAL_SINCE = "2000-01-01";

/** URL de consentimento do Google (offline + consent p/ vir refresh token). */
export function buildGoogleAdsAuthUrl(clientId: string, state: string): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", GOOGLE_ADS_REDIRECT_URI);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_ADS_SCOPE);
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

export function parseNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Customer ID: aceita "123-456-7890" e devolve só dígitos (10). */
export function normalizeCustomerId(value: string): string {
  return value.replace(/\D/g, "");
}

export function validateCustomerId(
  value: string,
  label = "ID da conta"
): string | null {
  if (!/^\d{10}$/.test(value)) {
    return `Esse ${label} não parece do Google Ads (são 10 números, tipo 123-456-7890, no topo da conta). Confira e cole de novo.`;
  }
  return null;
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

/** Janela [start, end] inclusiva terminando hoje (SP) + janela anterior. */
export function periodWindows(
  period: GoogleAdsPeriod,
  now: Date
): { start: string; end: string; prevStart: string; prevEnd: string } {
  const end = saoPauloDateKey(now);
  if (period === "total") {
    // Sem período anterior comparável: janela anterior vazia.
    return {
      start: GOOGLE_ADS_TOTAL_SINCE,
      end,
      prevStart: shiftDateKey(GOOGLE_ADS_TOTAL_SINCE, -1),
      prevEnd: shiftDateKey(GOOGLE_ADS_TOTAL_SINCE, -1),
    };
  }
  const days = PERIOD_DAYS[period];
  const start = shiftDateKey(end, -(days - 1));
  const prevEnd = shiftDateKey(start, -1);
  const prevStart = shiftDateKey(prevEnd, -(days - 1));
  return { start, end, prevStart, prevEnd };
}

const METRIC_FIELDS =
  "metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.ctr, metrics.average_cpc";

export function accountQuery(): string {
  return "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone FROM customer";
}

export function campaignsQuery(start: string, end: string): string {
  return (
    `SELECT campaign.id, campaign.name, campaign.status, ` +
    `campaign.advertising_channel_type, ${METRIC_FIELDS} FROM campaign ` +
    `WHERE segments.date BETWEEN '${start}' AND '${end}' ` +
    `AND campaign.status != 'REMOVED' ORDER BY metrics.cost_micros DESC`
  );
}

export function adGroupsQuery(
  campaignId: string,
  start: string,
  end: string
): string {
  return (
    `SELECT ad_group.id, ad_group.name, ad_group.status, ad_group.type, ` +
    `${METRIC_FIELDS} FROM ad_group ` +
    `WHERE campaign.id = ${campaignId} ` +
    `AND segments.date BETWEEN '${start}' AND '${end}' ` +
    `AND ad_group.status != 'REMOVED' ORDER BY metrics.cost_micros DESC`
  );
}

export function adsQuery(adGroupId: string, start: string, end: string): string {
  return (
    `SELECT ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.status, ` +
    `ad_group_ad.ad.type, ${METRIC_FIELDS} FROM ad_group_ad ` +
    `WHERE ad_group.id = ${adGroupId} ` +
    `AND segments.date BETWEEN '${start}' AND '${end}' ` +
    `AND ad_group_ad.status != 'REMOVED' ORDER BY metrics.cost_micros DESC`
  );
}

export function dailySeriesQuery(start: string, end: string): string {
  return (
    `SELECT segments.date, ${METRIC_FIELDS} FROM campaign ` +
    `WHERE segments.date BETWEEN '${start}' AND '${end}' ` +
    `AND campaign.status != 'REMOVED' ORDER BY segments.date`
  );
}

/** searchStream devolve array de lotes { results: [...] }. Achata. */
export function flattenSearchStream(raw: unknown): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  const batches = Array.isArray(raw) ? raw : [raw];
  for (const batch of batches) {
    const results = asRecord(batch)?.results;
    if (!Array.isArray(results)) continue;
    for (const row of results) {
      const record = asRecord(row);
      if (record) rows.push(record);
    }
  }
  return rows;
}

export function metricsOf(row: Record<string, unknown>): GoogleAdsMetrics {
  const metrics = asRecord(row.metrics) ?? {};
  const costMicros = parseNumber(metrics.costMicros) ?? 0;
  const averageCpcMicros = parseNumber(metrics.averageCpc);
  return {
    impressions: parseNumber(metrics.impressions) ?? 0,
    clicks: parseNumber(metrics.clicks) ?? 0,
    cost: costMicros / 1_000_000,
    conversions: parseNumber(metrics.conversions) ?? 0,
    ctr: parseNumber(metrics.ctr),
    averageCpc:
      averageCpcMicros === null ? null : averageCpcMicros / 1_000_000,
  };
}

export function sumMetrics(list: GoogleAdsMetrics[]): GoogleAdsMetrics {
  const totals = list.reduce(
    (acc, item) => ({
      impressions: acc.impressions + item.impressions,
      clicks: acc.clicks + item.clicks,
      cost: acc.cost + item.cost,
      conversions: acc.conversions + item.conversions,
    }),
    { impressions: 0, clicks: 0, cost: 0, conversions: 0 }
  );
  return {
    ...totals,
    ctr: totals.impressions > 0 ? totals.clicks / totals.impressions : null,
    averageCpc: totals.clicks > 0 ? totals.cost / totals.clicks : null,
  };
}

type EntityKind = "campaign" | "adGroup" | "ad";

export function parseEntities(
  raw: unknown,
  kind: EntityKind
): GoogleAdsEntity[] {
  const entities: GoogleAdsEntity[] = [];
  for (const row of flattenSearchStream(raw)) {
    let id: string | null = null;
    let name: string | null = null;
    let status: string | null = null;
    let detail: string | null = null;
    if (kind === "campaign") {
      const campaign = asRecord(row.campaign);
      id = asString(campaign?.id) ?? parseNumber(campaign?.id)?.toString() ?? null;
      name = asString(campaign?.name);
      status = asString(campaign?.status);
      detail = asString(campaign?.advertisingChannelType);
    } else if (kind === "adGroup") {
      const adGroup = asRecord(row.adGroup);
      id = asString(adGroup?.id) ?? parseNumber(adGroup?.id)?.toString() ?? null;
      name = asString(adGroup?.name);
      status = asString(adGroup?.status);
      detail = asString(adGroup?.type);
    } else {
      const adGroupAd = asRecord(row.adGroupAd);
      const ad = asRecord(adGroupAd?.ad);
      id = asString(ad?.id) ?? parseNumber(ad?.id)?.toString() ?? null;
      name = asString(ad?.name);
      status = asString(adGroupAd?.status);
      detail = asString(ad?.type);
    }
    if (!id) continue;
    entities.push({
      id,
      name: name ?? (kind === "ad" ? `Anúncio ${id}` : "Sem nome"),
      status,
      detail,
      ...metricsOf(row),
    });
  }
  return entities;
}

export function parseAccount(raw: unknown): GoogleAdsDashboard["account"] | null {
  const rows = flattenSearchStream(raw);
  const customer = asRecord(rows[0]?.customer);
  if (!customer) return null;
  const id =
    asString(customer.id) ?? parseNumber(customer.id)?.toString() ?? null;
  if (!id) return null;
  return {
    customerId: id,
    name: asString(customer.descriptiveName),
    currency: asString(customer.currencyCode),
    timeZone: asString(customer.timeZone),
  };
}

/** Série diária completa: soma campanhas por dia, preenche zeros. */
export function parseDailySeries(
  raw: unknown,
  start: string,
  end: string
): GoogleAdsDayPoint[] {
  const byDate = new Map<string, GoogleAdsMetrics[]>();
  for (const row of flattenSearchStream(raw)) {
    const date = asString(asRecord(row.segments)?.date);
    if (!date) continue;
    const list = byDate.get(date) ?? [];
    list.push(metricsOf(row));
    byDate.set(date, list);
  }
  const series: GoogleAdsDayPoint[] = [];
  for (let date = start; date <= end; date = shiftDateKey(date, 1)) {
    series.push({ date, ...sumMetrics(byDate.get(date) ?? []) });
  }
  return series;
}

/**
 * Erro do Google Ads em uma linha, sem credenciais. Formato:
 * { error: { code, message, status, details: [{ errors: [{ message,
 * errorCode: { ... } }] }] } } — a mensagem interna é a útil
 * (ex.: nível de acesso, conta sem permissão).
 */
export function googleAdsErrorSummary(raw: unknown, httpStatus: number): string {
  const root = asRecord(raw);
  const oauthError = asString(root?.error);
  if (oauthError) {
    const description = asString(root?.error_description);
    return [oauthError, description].filter(Boolean).join(" · ").slice(0, 300) +
      ` (HTTP ${httpStatus})`;
  }
  const error = asRecord(root?.error);
  const details = error?.details;
  if (Array.isArray(details)) {
    for (const detail of details) {
      const errors = asRecord(detail)?.errors;
      if (!Array.isArray(errors)) continue;
      for (const entry of errors) {
        const message = asString(asRecord(entry)?.message);
        if (message) return `${message} (HTTP ${httpStatus})`.slice(0, 300);
      }
    }
  }
  const message = asString(error?.message);
  const status = asString(error?.status);
  const parts = [status, message].filter(Boolean);
  return parts.length > 0
    ? `${parts.join(" · ")} (HTTP ${httpStatus})`.slice(0, 300)
    : `HTTP ${httpStatus}`;
}

/** Dica prática a partir do erro real (acesso do projeto / conta). */
export function googleAdsErrorHint(summary: string): string | null {
  const text = summary.toLowerCase();
  if (
    text.includes("developer token") ||
    text.includes("access level") ||
    text.includes("test account") ||
    text.includes("not approved") ||
    text.includes("permission_denied") ||
    text.includes("permission denied")
  ) {
    return "Isso costuma ser o nível de acesso do projeto no Google Cloud: ative a Google Ads API no projeto Noxus Luizart e solicite o nível Explorer (contas de produção) na página da API no Console. Também confira se a conta autorizada tem acesso a essa conta de anúncios.";
  }
  if (text.includes("invalid_client") || text.includes("redirect_uri")) {
    return "Confira no Google Cloud se o cliente OAuth tem o URI de redirecionamento https://luizart-sistema-noxus.vercel.app/marketing/google-ads cadastrado.";
  }
  if (text.includes("customer") && text.includes("not found")) {
    return "Confira o ID da conta (10 números) e, se ela fica dentro de uma conta administradora (MCC), preencha também o ID da administradora.";
  }
  return null;
}

/** Série mensal (Total): soma por mês, sem preencher décadas de dias. */
export function parseMonthlySeries(raw: unknown): GoogleAdsDayPoint[] {
  const byMonth = new Map<string, GoogleAdsMetrics[]>();
  for (const row of flattenSearchStream(raw)) {
    const date = asString(asRecord(row.segments)?.date);
    if (!date) continue;
    const month = date.slice(0, 7);
    const list = byMonth.get(month) ?? [];
    list.push(metricsOf(row));
    byMonth.set(month, list);
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, list]) => ({ date: `${month}-01`, ...sumMetrics(list) }));
}
