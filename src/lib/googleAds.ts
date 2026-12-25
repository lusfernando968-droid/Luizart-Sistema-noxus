// Cliente da aba Marketing > Google Ads.
// Chama a Edge Function `google-ads`, que guarda tokens só no
// servidor e reaproveita o cliente OAuth do projeto (aba YouTube).
// Aqui só vão o ID da conta (e token legado opcional) ao salvar.

import type {
  GoogleAdsChildren,
  GoogleAdsDashboard,
  GoogleAdsPeriod,
  GoogleAdsStatus,
} from "../../supabase/functions/google-ads/googleAds.ts";

export type {
  GoogleAdsChildren,
  GoogleAdsDashboard,
  GoogleAdsDayPoint,
  GoogleAdsEntity,
  GoogleAdsMetrics,
  GoogleAdsPeriod,
  GoogleAdsStatus,
} from "../../supabase/functions/google-ads/googleAds.ts";

const SUPABASE_BASE_URL = (import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
const FUNCTION_URL = `${SUPABASE_BASE_URL}/functions/v1/google-ads`;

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

async function callGoogleAdsFunction<T>(
  payload: Record<string, unknown>
): Promise<T> {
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
      "Não consegui falar com o servidor do Google Ads. A função já foi publicada no Supabase?";
    throw new Error(data?.detail ? `${base} ${data.detail}` : base);
  }
  return data as T;
}

export function fetchGoogleAdsStatus(): Promise<GoogleAdsStatus> {
  return callGoogleAdsFunction<GoogleAdsStatus>({ action: "status" });
}

export function saveGoogleAdsSettings(settings: {
  customerId: string;
  loginCustomerId: string;
  developerToken: string;
}): Promise<GoogleAdsStatus> {
  return callGoogleAdsFunction<GoogleAdsStatus>({
    action: "save_settings",
    customer_id: settings.customerId,
    login_customer_id: settings.loginCustomerId,
    developer_token: settings.developerToken,
  });
}

export function exchangeGoogleAdsCode(
  code: string,
  state: string
): Promise<GoogleAdsStatus> {
  return callGoogleAdsFunction<GoogleAdsStatus>({
    action: "exchange_code",
    code,
    state,
  });
}

export function disconnectGoogleAds(): Promise<GoogleAdsStatus> {
  return callGoogleAdsFunction<GoogleAdsStatus>({ action: "disconnect" });
}

/** Dashboard quando conectado; status quando ainda falta autorizar. */
export function fetchGoogleAdsDashboard(
  period: GoogleAdsPeriod
): Promise<GoogleAdsDashboard | GoogleAdsStatus> {
  return callGoogleAdsFunction<GoogleAdsDashboard | GoogleAdsStatus>({
    action: "dashboard",
    period,
  });
}

export function fetchGoogleAdsChildren(
  kind: "adGroups" | "ads",
  parentId: string,
  period: GoogleAdsPeriod
): Promise<GoogleAdsChildren> {
  return callGoogleAdsFunction<GoogleAdsChildren>({
    action: "children",
    kind,
    parent_id: parentId,
    period,
  });
}

export function isGoogleAdsDashboard(
  data: GoogleAdsDashboard | GoogleAdsStatus
): data is GoogleAdsDashboard {
  return "account" in data;
}
