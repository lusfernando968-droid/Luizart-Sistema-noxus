// Cliente do dashboard do Instagram.
// Chama a Edge Function `instagram-insights`, que guarda o token do
// Instagram só no servidor. Aqui o token colado pelo Luiz é enviado uma
// única vez na conexão e nunca é salvo no navegador.

import type {
  AdsAnalytics,
  AdsOverview,
  AdsPeriod,
  InstagramDashboard,
  InstagramStatus,
} from "../../supabase/functions/instagram-insights/instagram.ts";

export type {
  AdsAccount,
  AdsAd,
  AdsAdSet,
  AdsAnalytics,
  AdsCampaign,
  AdsEntity,
  AdsOverview,
  AdsPeriod,
  AdsSeriesPoint,
  AdsTotals,
  BreakdownRow,
  InstagramDailyPoint,
  InstagramDashboard,
  InstagramGrowth,
  InstagramHistoryPoint,
  InstagramMonthlyPoint,
  InstagramTrend,
  InstagramMetrics,
  InstagramProfile,
  InstagramStatus,
  InstagramTopMedia,
} from "../../supabase/functions/instagram-insights/instagram.ts";

const SUPABASE_BASE_URL = (import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
const FUNCTION_URL = `${SUPABASE_BASE_URL}/functions/v1/instagram-insights`;

function noxusAuthHeaders(): Record<string, string> {
  try {
    const userStr = localStorage.getItem("noxus_user");
    const user = userStr ? JSON.parse(userStr) : null;
    if (user?.id && user?.accessCode) {
      return {
        "x-noxus-user-id": String(user.id),
        "x-noxus-access-code": String(user.accessCode),
      };
    }
  } catch {
    // sessão inválida: a função responde 401 com mensagem clara
  }
  return {};
}

async function callInstagramFunction<T>(payload: Record<string, unknown>): Promise<T> {
  const res = await fetch(FUNCTION_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      apikey: SUPABASE_ANON_KEY,
      ...noxusAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => null)) as
    | (T & { error?: string; detail?: string })
    | null;
  if (!res.ok) {
    const base =
      data?.error ||
      "Não consegui falar com o servidor do Instagram. A função já foi publicada no Supabase?";
    throw new Error(data?.detail ? `${base} Diagnóstico: ${data.detail}` : base);
  }
  return data as T;
}

export function fetchInstagramStatus(): Promise<InstagramStatus> {
  return callInstagramFunction<InstagramStatus>({ action: "status" });
}

export function connectInstagram(accessToken: string): Promise<InstagramStatus> {
  return callInstagramFunction<InstagramStatus>({
    action: "connect",
    access_token: accessToken,
  });
}

export function disconnectInstagram(): Promise<InstagramStatus> {
  return callInstagramFunction<InstagramStatus>({ action: "disconnect" });
}

export async function fetchInstagramDashboard(
  forceRefresh = false
): Promise<InstagramDashboard | { connected: false }> {
  return callInstagramFunction<InstagramDashboard | { connected: false }>({
    action: "insights",
    force_refresh: forceRefresh,
  });
}

export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined) return "Indisponível";
  return value.toLocaleString("pt-BR");
}

export function formatDateBR(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("pt-BR");
}

export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

export function fetchAdsOverview(
  accountId?: string | null,
  period: AdsPeriod = "30d"
): Promise<AdsOverview> {
  return callInstagramFunction<AdsOverview>({
    action: "ads",
    account_id: accountId ?? undefined,
    period,
  });
}

export function fetchAdsAnalytics(
  accountId?: string | null,
  period: AdsPeriod = "12m"
): Promise<AdsAnalytics> {
  return callInstagramFunction<AdsAnalytics>({
    action: "ads_analytics",
    account_id: accountId ?? undefined,
    period,
  });
}

export function formatMoney(
  value: number | null | undefined,
  currency = "BRL"
): string {
  if (value === null || value === undefined) return "Indisponível";
  return value.toLocaleString("pt-BR", { style: "currency", currency });
}
