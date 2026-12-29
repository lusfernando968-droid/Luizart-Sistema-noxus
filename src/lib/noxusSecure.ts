const BASE = (import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
async function call<T>(payload: Record<string, unknown>, team = false): Promise<T> {
  let headers: Record<string, string> = {};
  if (team) {
    try {
      const user = JSON.parse(localStorage.getItem("noxus_user") || "null");
      if (user?.id && user?.accessCode) headers = {
        "x-noxus-user-id": String(user.id), "x-noxus-access-code": String(user.accessCode),
      };
    } catch { /* sessao invalida */ }
  }
  const res = await fetch(`${BASE}/functions/v1/noxus-secure`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${ANON}`, apikey: ANON, ...headers },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(data?.error || "Erro no servidor seguro do Noxus.");
  return data as T;
}
export const secureLogin = (access_code: string) => call<{ user: any }>({ action: "login", access_code });
export const secureTeamList = () => call<{ team: any[] }>({ action: "team_list" }, true);
export const secureTeamCreate = (member: Record<string, unknown>) => call<{ member: any }>({ action: "team_create", ...member }, true);
export const secureTeamUpdate = (id: string, isActive: boolean) => call<{ member: any }>({ action: "team_update", id, isActive }, true);
export const secureTeamDelete = (id: string) => call<{ ok: true }>({ action: "team_delete", id }, true);
export const secureMuseRotateKey = () =>
  call<{ token: string; key: any }>({ action: "muse_rotate_key" }, true);
export const secureAvatarUpload = (client_id: string, ext: string, base64: string) =>
  call<{ avatar_url: string }>({ action: "avatar_upload", client_id, ext, base64 }, true);
