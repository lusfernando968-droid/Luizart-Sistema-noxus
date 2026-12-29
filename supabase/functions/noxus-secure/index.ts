// Login/equipe/avatar via servidor: luizart.team e storage.avatars nao ficam
// legiveis/editaveis pela anon key. Equipe: somente proprietario.
import { createClient } from "npm:@supabase/supabase-js@2";
declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void };
const headers = {
  "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-noxus-user-id, x-noxus-access-code",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers });
const text = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
const isUuid = (v: unknown) => /^[0-9a-f-]{36}$/i.test(String(v ?? ""));
function eq(a: string, b: string) { let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json({ error: "Metodo nao permitido." }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(url, key, { db: { schema: "luizart" }, auth: { persistSession: false } });
  const storage = createClient(url, key, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));
  const action = text(body.action, 40);
  const auth = async () => {
    const id = req.headers.get("x-noxus-user-id")?.trim();
    const code = req.headers.get("x-noxus-access-code")?.trim();
    if (!id || !code) return null;
    const { data } = await db.from("team").select("id,name,role,isActive,accessCode").eq("id", id).maybeSingle();
    if (!data || data.isActive !== true || !eq(String(data.accessCode || "").toUpperCase(), code.toUpperCase())) return null;
    return { ...data, isAssistant: data.role === "ASSISTANT" || String(data.name || "").includes("Gabriel") };
  };
  try {
    if (action === "login") {
      const code = text(body.access_code, 80).toUpperCase();
      if (!code) return json({ error: "Codigo necessario." }, 422);
      const { data } = await db.from("team").select("id,name,email,whatsapp,role,isActive,accessCode,createdAt")
        .eq("accessCode", code).eq("isActive", true).maybeSingle();
      if (!data) return json({ error: "Codigo invalido ou acesso desativado." }, 401);
      return json({ ok: true, user: data });
    }
    const team = await auth();
    if (!team) return json({ error: "Sessao nao autorizada." }, 401);
    if (action === "avatar_upload") {
      if (!isUuid(body.client_id)) return json({ error: "Cliente invalido." }, 422);
      const ext = body.ext === "jpg" ? "jpg" : "webp";
      const contentType = ext === "jpg" ? "image/jpeg" : "image/webp";
      const base64 = text(body.base64, 900000);
      if (!base64) return json({ error: "Imagem vazia." }, 422);
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      if (bytes.length > 524288) return json({ error: "Imagem maior que 512 KB." }, 422);
      const path = `clientes/${body.client_id}.${ext}`;
      const { error: upErr } = await storage.storage.from("avatars").upload(path, bytes, { contentType, upsert: true, cacheControl: "3600" });
      if (upErr) throw new Error(upErr.message);
      const { data: signed, error: signErr } = await storage.storage.from("avatars").createSignedUrl(path, 60 * 60 * 24 * 365 * 10);
      if (signErr || !signed?.signedUrl) throw new Error(signErr?.message || "Signed URL vazia");
      const { error: updateErr } = await db.from("clientes").update({ avatar_url: signed.signedUrl }).eq("id", body.client_id);
      if (updateErr) throw new Error(updateErr.message);
      return json({ ok: true, avatar_url: signed.signedUrl });
    }
    if (team.isAssistant) return json({ error: "Equipe restrita ao proprietario." }, 403);
    if (action === "muse_rotate_key") {
      // Rotacao autenticada pela sessao do proprietario, sem depender do
      // token Muse antigo (que pode estar perdido/revogado -> 401).
      const { data: prev } = await db.from("luizart_muse_api_keys")
        .select("name,scopes,rate_limit_per_min").order("created_at", { ascending: false }).limit(1).maybeSingle();
      const bytes = new Uint8Array(32); crypto.getRandomValues(bytes);
      const token = "nlz_live_" + btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      const key_hash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
      const key_prefix = token.slice(0, 15) + "…";
      const { data: inserted, error: insErr } = await db.from("luizart_muse_api_keys").insert({
        name: prev?.name || "Muse IA", key_prefix, key_hash,
        scopes: prev?.scopes?.length ? prev.scopes : ["read:reports"],
        is_active: true, rate_limit_per_min: prev?.rate_limit_per_min || 60,
      }).select("id,name,key_prefix,scopes,created_at").single();
      if (insErr || !inserted) throw new Error(insErr?.message || "Falha ao gerar chave.");
      await db.from("luizart_muse_api_keys")
        .update({ is_active: false, revoked_at: new Date().toISOString() })
        .eq("is_active", true).neq("id", inserted.id);
      await db.from("luizart_muse_audit_logs").insert({
        key_id: inserted.id, key_prefix, transport: "admin",
        action: "POST /rotate-key:owner-session", status_code: 200,
        ip_hash: "", user_agent: (req.headers.get("user-agent") || "").slice(0, 160), duration_ms: 0,
      });
      return json({ ok: true, token, key: inserted });
    }
    if (action === "team_list") {
      const { data, error } = await db.from("team").select("id,name,email,whatsapp,role,isActive,accessCode,createdAt").order("createdAt", { ascending: false });
      if (error) throw new Error(error.message);
      return json({ ok: true, team: data || [] });
    }
    if (action === "team_create") {
      const row = { name: text(body.name, 160), accessCode: text(body.accessCode, 80).toUpperCase(),
        whatsapp: text(body.whatsapp, 40), role: text(body.role, 40) || "TATUADOR", isActive: true };
      if (!row.name || !row.accessCode) return json({ error: "Nome e codigo obrigatorios." }, 422);
      const { data, error } = await db.from("team").insert([row]).select("id,name,email,whatsapp,role,isActive,accessCode,createdAt").single();
      if (error) throw new Error(error.message);
      return json({ ok: true, member: data });
    }
    if (action === "team_update") {
      if (!isUuid(body.id)) return json({ error: "Membro invalido." }, 422);
      const { data, error } = await db.from("team").update({ isActive: body.isActive === true }).eq("id", body.id)
        .select("id,name,email,whatsapp,role,isActive,accessCode,createdAt").single();
      if (error) throw new Error(error.message);
      return json({ ok: true, member: data });
    }
    if (action === "team_delete") {
      if (!isUuid(body.id)) return json({ error: "Membro invalido." }, 422);
      if (body.id === team.id) return json({ error: "Voce nao pode remover seu proprio acesso." }, 422);
      const { error } = await db.from("team").delete().eq("id", body.id);
      if (error) throw new Error(error.message);
      return json({ ok: true });
    }
    return json({ error: "Acao desconhecida." }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : "Erro interno." }, 500);
  }
});
