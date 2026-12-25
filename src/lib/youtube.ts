// Cliente da aba Marketing > YouTube.
// Chama a Edge Function `youtube-insights`, que guarda credenciais e
// tokens só no servidor. Aqui os três valores colados pelo Luiz são
// enviados uma única vez ao salvar e nunca ficam no navegador.

import type {
  YoutubeDashboard,
  YoutubePeriod,
  YoutubeStatus,
} from "../../supabase/functions/youtube-insights/youtube.ts";

export type {
  YoutubeBreakdownRow,
  YoutubeChannel,
  YoutubeDashboard,
  YoutubeDayPoint,
  YoutubeDemographyRow,
  YoutubePeriod,
  YoutubeSnapshot,
  YoutubeStatus,
  YoutubeTotals,
  YoutubeTrend,
  YoutubeVideo,
} from "../../supabase/functions/youtube-insights/youtube.ts";

const SUPABASE_BASE_URL = (import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
const FUNCTION_URL = `${SUPABASE_BASE_URL}/functions/v1/youtube-insights`;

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

async function callYoutubeFunction<T>(payload: Record<string, unknown>): Promise<T> {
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
      "Não consegui falar com o servidor do YouTube. A função já foi publicada no Supabase?";
    throw new Error(data?.detail ? `${base} Diagnóstico: ${data.detail}` : base);
  }
  return data as T;
}

export function fetchYoutubeStatus(): Promise<YoutubeStatus> {
  return callYoutubeFunction<YoutubeStatus>({ action: "status" });
}

export function saveYoutubeCredentials(credentials: {
  clientId: string;
  clientSecret: string;
  apiKey: string;
}): Promise<YoutubeStatus> {
  return callYoutubeFunction<YoutubeStatus>({
    action: "save_credentials",
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret,
    api_key: credentials.apiKey,
  });
}

export function exchangeYoutubeCode(
  code: string,
  state: string
): Promise<YoutubeStatus> {
  return callYoutubeFunction<YoutubeStatus>({
    action: "exchange_code",
    code,
    state,
  });
}

export function disconnectYoutube(): Promise<YoutubeStatus> {
  return callYoutubeFunction<YoutubeStatus>({ action: "disconnect" });
}

/** Dashboard quando conectado; status quando ainda falta autorizar. */
export function fetchYoutubeDashboard(
  period: YoutubePeriod
): Promise<YoutubeDashboard | YoutubeStatus> {
  return callYoutubeFunction<YoutubeDashboard | YoutubeStatus>({
    action: "dashboard",
    period,
  });
}

export function isYoutubeDashboard(
  data: YoutubeDashboard | YoutubeStatus
): data is YoutubeDashboard {
  return "channel" in data;
}
