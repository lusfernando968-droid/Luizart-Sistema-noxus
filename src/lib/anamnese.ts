const BASE = (import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
const URL_FN = `${BASE}/functions/v1/anamnese`;

export type AnamnesisKind = "full" | "intermediate" | "quick";
export interface AnamnesisStatus {
  client_id: string; filled: boolean; required_kind: AnamnesisKind; reason: string; due: boolean;
  last_submission_at: string | null; last_kind: string | null; last_full_at: string | null;
  next_intermediate_at: string | null; full_expires_at: string | null; versions: number;
}

function teamHeaders(): Record<string, string> {
  try {
    const user = JSON.parse(localStorage.getItem("noxus_user") || "null");
    if (user?.id && user?.accessCode) return {
      "x-noxus-user-id": String(user.id),
      "x-noxus-access-code": String(user.accessCode),
    };
  } catch { /* sessao invalida */ }
  return {};
}

export function isAssistantUser(): boolean {
  try {
    const user = JSON.parse(localStorage.getItem("noxus_user") || "null");
    return user?.role === "ASSISTANT" || String(user?.name || "").includes("Gabriel");
  } catch { return false; }
}

async function call<T>(payload: Record<string, unknown>, team = false): Promise<T> {
  const res = await fetch(URL_FN, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ANON}`,
      apikey: ANON,
      ...(team ? teamHeaders() : {}),
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(data?.error || "Nao consegui falar com o servidor da anamnese.");
  return data as T;
}

export const anamnesisContext = (token: string) => call<any>({ action: "context", token });
export const submitAnamnesis = (token: string, payload: Record<string, unknown>, extra: Record<string, unknown>) =>
  call<any>({ action: "submit", token, payload, ...extra });
export const createAnamnesisLink = (input: {
  client_id?: string; journey_id?: string; appointment_id?: string;
  project_label?: string; project_location?: string; expires_days?: number;
}) => call<{ path: string; expires_at: string; status: AnamnesisStatus | null }>({ action: "create_link", ...input }, true);
export const anamnesisProfile = (client_id: string, journey_id?: string) =>
  call<any>({ action: "profile", client_id, journey_id }, true);
export const anamnesisStatuses = (client_ids: string[]) =>
  call<{ statuses: AnamnesisStatus[]; total_filled: number }>({ action: "status_list", client_ids }, true);
export const anamnesisDocument = (submission_id: string) =>
  call<{ url: string }>({ action: "document", submission_id }, true);

export async function sendAnamnesisWhatsApp(input: {
  clientId: string; clientName: string; phone?: string; journeyId?: string;
  projectLabel?: string; projectLocation?: string;
}) {
  const created = await createAnamnesisLink({
    client_id: input.clientId, journey_id: input.journeyId,
    project_label: input.projectLabel, project_location: input.projectLocation,
  });
  const link = `${window.location.origin}${created.path}`;
  const kindLabel = created.status?.required_kind === "quick" ? "confirmacao rapida da sessao"
    : created.status?.required_kind === "intermediate" ? "atualizacao da ficha de anamnese"
    : "ficha de anamnese e termo";
  const message = `Ola ${input.clientName.split(/\s+/)[0]}! Antes da sessao, preencha sua ${kindLabel} neste link unico (expira em 7 dias):\n\n${link}\n\nEle pede nome completo, WhatsApp, Instagram, saude/alergias e assinatura. Qualquer duvida me chama aqui.`;
  const digits = String(input.phone || "").replace(/\D/g, "");
  const phone = digits.startsWith("55") ? digits : `55${digits}`;
  const url = digits.length >= 10
    ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
  window.open(url, "_blank", "noopener,noreferrer");
  return { link, status: created.status };
}

export const kindLabel = (kind?: string | null) =>
  kind === "quick" ? "Confirmacao rapida" : kind === "intermediate" ? "Atualizacao intermediaria" : "Ficha completa";
