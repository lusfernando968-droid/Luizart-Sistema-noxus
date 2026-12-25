// Cliente da Visão geral do Marketing.
// Chama a Edge Function `marketing-overview` (base própria do Noxus +
// projeção de carreira). As plataformas vêm das funções de cada aba
// (instagram.ts, youtube.ts, googleAds.ts), chamadas em paralelo
// pela página.

import type {
  MarketingOverview,
  OverviewPeriod,
} from "../../supabase/functions/marketing-overview/overview.ts";

export type {
  BaseOverview,
  CareerProjection,
  MarketingOverview,
  OverviewPeriod,
  PeriodRange,
  StatusCount,
} from "../../supabase/functions/marketing-overview/overview.ts";

const SUPABASE_BASE_URL = (import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
const FUNCTION_URL = `${SUPABASE_BASE_URL}/functions/v1/marketing-overview`;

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

export async function fetchMarketingOverview(
  period: OverviewPeriod
): Promise<MarketingOverview> {
  const res = await fetch(FUNCTION_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      apikey: SUPABASE_ANON_KEY,
      ...noxusAuthHeaders(),
    },
    body: JSON.stringify({ period }),
  });
  const data = (await res.json().catch(() => null)) as
    | (MarketingOverview & { error?: string })
    | null;
  if (!res.ok) {
    throw new Error(
      data?.error ||
        "Não consegui falar com o servidor da Visão geral. A função já foi publicada no Supabase?"
    );
  }
  return data as MarketingOverview;
}
