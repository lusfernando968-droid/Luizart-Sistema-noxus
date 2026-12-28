// Edge Function: anamnese digital v2.
// Publico: context/submit somente com link unico (token hasheado, expira, uso unico).
// Equipe: create_link/status_list para proprietario e assistente (so status);
// profile/document somente proprietario (saude = dado sensivel).
import { createClient } from "npm:@supabase/supabase-js@2";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";
import {
  TERMS_TEXT, TERMS_VERSION, ageOn, canonicalJson, digits, formatPhone,
  instagramUrl, maskCpf, normalizeInstagram, normalizeName, normalizePhone,
  requiredKind, sha256Hex, validCpf, type AnamnesisKind,
} from "./logic.ts";

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void };

const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-noxus-user-id, x-noxus-access-code",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const text = (v: unknown, max = 2000) => String(v ?? "").trim().slice(0, max);
const bool = (v: unknown) => v === true;
const isUuid = (v: unknown) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v ?? ""));

function constantTimeEqual(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

async function requireTeam(db: any, req: Request) {
  const userId = req.headers.get("x-noxus-user-id")?.trim();
  const accessCode = req.headers.get("x-noxus-access-code")?.trim();
  if (!userId || !accessCode) return null;
  const { data } = await db.from("team").select("id,name,role,isActive,accessCode").eq("id", userId).maybeSingle();
  if (!data || data.isActive !== true || !data.accessCode ||
      !constantTimeEqual(String(data.accessCode).toUpperCase(), accessCode.toUpperCase())) return null;
  return { ...data, isAssistant: data.role === "ASSISTANT" || String(data.name || "").includes("Gabriel") };
}

async function submissionsFor(db: any, clientId: string) {
  const { data, error } = await db.from("anamnesis_submissions")
    .select("id,kind,version_number,created_at,journey_id,appointment_id,project_label,project_location,terms_version,content_hash,pdf_path")
    .eq("client_id", clientId).order("created_at", { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  return data || [];
}

async function statusFor(db: any, clientId: string, journeyId?: string | null, appointmentId?: string | null) {
  const subs = await submissionsFor(db, clientId);
  const req = requiredKind({ submissions: subs, journeyId, appointmentId });
  const last = subs[0] || null;
  const lastFull = subs.find((s: any) => s.kind === "full") || null;
  const lastRelevant = subs.find((s: any) => s.kind !== "quick") || null;
  const nextIntermediateAt = lastRelevant ? new Date(+new Date(lastRelevant.created_at) + 90 * 86400000).toISOString() : null;
  const fullExpiresAt = lastRelevant ? new Date(+new Date(lastRelevant.created_at) + 181 * 86400000).toISOString() : null;
  return {
    client_id: clientId,
    filled: Boolean(lastFull),
    required_kind: req.kind,
    reason: req.reason,
    due: req.due,
    last_submission_at: last?.created_at || null,
    last_kind: last?.kind || null,
    last_full_at: lastFull?.created_at || null,
    next_intermediate_at: nextIntermediateAt,
    full_expires_at: fullExpiresAt,
    versions: subs.length,
  };
}

async function getLink(db: any, token: string) {
  if (!token.startsWith("nx_") || token.length < 30) return null;
  const tokenHash = await sha256Hex(token);
  const { data } = await db.from("anamnesis_links").select("*").eq("token_hash", tokenHash).maybeSingle();
  return data || null;
}

function linkError(link: any): string | null {
  if (!link) return "Link invalido. Solicite um novo link ao estudio.";
  if (link.revoked_at) return "Este link foi cancelado. Solicite um novo link ao estudio.";
  if (link.used_at) return "Este link ja foi utilizado. Solicite um novo link se precisar atualizar a ficha.";
  if (+new Date(link.expires_at) < Date.now()) return "Este link expirou. Solicite um novo link ao estudio.";
  if (Number(link.attempts || 0) >= 30) return "Muitas tentativas neste link. Solicite um novo link ao estudio.";
  return null;
}

function validatePayload(kind: AnamnesisKind, p: any): string | null {
  const fullName = text(p.full_name, 160);
  if (fullName.split(/\s+/).length < 2) return "Informe seu nome completo.";
  if (![10, 11].includes(normalizePhone(p.whatsapp).length)) return "Informe um WhatsApp valido com DDD.";
  if (p.instagram && !/^[A-Za-z0-9_.]{1,30}$/.test(normalizeInstagram(p.instagram))) return "Confira o Instagram informado.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text(p.birth_date, 10))) return "Informe sua data de nascimento.";
  const age = ageOn(p.birth_date);
  if (age < 0 || age > 120) return "Confira sua data de nascimento.";
  if (!validCpf(p.cpf)) return "Confira o CPF informado.";
  if (normalizeName(p.signed_name) !== normalizeName(fullName)) return "O nome da assinatura precisa ser igual ao nome completo.";
  if (!String(p.signature_data_url || "").startsWith("data:image/png;base64,") || String(p.signature_data_url).length < 1000)
    return "Desenhe sua assinatura no quadro.";
  if (String(p.signature_data_url).length > 700000) return "Assinatura muito grande. Limpe e assine novamente.";
  if (!bool(p.accept_truth) || !bool(p.accept_risks) || !bool(p.accept_privacy))
    return "Marque os aceites obrigatorios separados para continuar.";
  if (typeof p.accept_image !== "boolean") return "Escolha se autoriza ou nao o uso de imagem.";
  if (age < 18 && (!text(p.guardian_name, 160) || !validCpf(p.guardian_cpf) || !bool(p.guardian_consent)))
    return "Menor de 18 anos: informe responsavel legal, CPF do responsavel e o consentimento dele.";
  if (kind !== "quick") {
    if (!text(p.emergency_name, 160) || ![10, 11].includes(normalizePhone(p.emergency_phone).length))
      return "Informe contato de emergencia com nome e WhatsApp/telefone.";
    if (typeof p.has_allergies !== "boolean" || (p.has_allergies && !text(p.allergies)))
      return "Informe se tem alergias e quais sao.";
    if (typeof p.uses_medication !== "boolean" || (p.uses_medication && !text(p.medications)))
      return "Informe se usa medicamentos e quais sao.";
    if (!Array.isArray(p.conditions) || typeof p.conditions_reviewed !== "boolean" || !p.conditions_reviewed)
      return "Revise a lista de condicoes de saude.";
  } else {
    const fields = ["changed_medication", "changed_illness", "changed_allergy", "pregnancy", "alcohol_24h", "skin_injury", "previous_reaction"];
    if (fields.some((f) => typeof p[f] !== "boolean")) return "Responda todas as perguntas de mudanca da sessao.";
    if ((p.changed_medication || p.changed_illness || p.changed_allergy || p.previous_reaction) && !text(p.changes_detail))
      return "Descreva o que mudou para o Luiz revisar antes da sessao.";
  }
  return null;
}

function sanitizePayload(kind: AnamnesisKind, p: any) {
  const allowed = [
    "full_name","whatsapp","instagram","birth_date","cpf","signed_name","discovery_source",
    "emergency_name","emergency_phone","conditions","conditions_reviewed","has_allergies","allergies",
    "uses_medication","medications","other_health","anesthetic_cream","recent_procedures",
    "changed_medication","changed_illness","changed_allergy","pregnancy","alcohol_24h","skin_injury",
    "previous_reaction","changes_detail","accept_truth","accept_risks","accept_privacy","accept_image",
    "guardian_name","guardian_cpf","guardian_consent","project_label","project_location",
  ];
  const out: Record<string, unknown> = { kind };
  for (const key of allowed) {
    if (p[key] === undefined) continue;
    out[key] = typeof p[key] === "string" ? text(p[key], key === "other_health" ? 3000 : 1000) : p[key];
  }
  out.whatsapp = formatPhone(p.whatsapp);
  out.instagram = normalizeInstagram(p.instagram) || null;
  out.cpf = digits(p.cpf);
  if (p.guardian_cpf) out.guardian_cpf = digits(p.guardian_cpf);
  return out;
}

async function makePdf(args: {
  submissionId: string; kind: string; version: number; payload: any; signedAt: string;
  timezone: string | null; ip: string | null; userAgent: string | null;
  termsHash: string; contentHash: string; signatureDataUrl: string; geo: unknown;
}) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595, 842]);
  let y = 790;
  const clean = (v: unknown) => String(v ?? "-").replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "?");
  const line = (label: string, value: unknown, isBold = false) => {
    const wrapped: string[] = [];
    const raw = `${label}: ${clean(value)}`;
    for (let i = 0; i < raw.length; i += 92) wrapped.push(raw.slice(i, i + 92));
    for (const w of wrapped) {
      if (y < 55) { page = pdf.addPage([595, 842]); y = 790; }
      page.drawText(w, { x: 45, y, size: isBold ? 13 : 10, font: isBold ? bold : font, color: rgb(0.08, 0.1, 0.16) });
      y -= isBold ? 20 : 15;
    }
  };
  line("ANAMNESE E TERMO - LUIZ ART TATTOO", "", true);
  line("Tipo/versao", `${args.kind} / v${args.version}`);
  line("Registro", args.submissionId);
  line("Assinado em", `${args.signedAt} (${args.timezone || "timezone nao informado"})`);
  line("Nome", args.payload.full_name);
  line("CPF", maskCpf(args.payload.cpf));
  line("Nascimento", args.payload.birth_date);
  line("WhatsApp", args.payload.whatsapp);
  line("Instagram", args.payload.instagram || "-");
  line("Projeto/local", `${args.payload.project_label || "-"} / ${args.payload.project_location || "-"}`);
  line("Emergencia", `${args.payload.emergency_name || "-"} ${args.payload.emergency_phone || ""}`);
  line("Condicoes", Array.isArray(args.payload.conditions) ? args.payload.conditions.join(", ") || "nenhuma marcada" : "-");
  line("Alergias", args.payload.has_allergies ? args.payload.allergies : "nao");
  line("Medicamentos", args.payload.uses_medication ? args.payload.medications : "nao");
  line("Outras informacoes de saude", args.payload.other_health || "-");
  line("Mudancas da sessao", args.payload.changes_detail || "-");
  line("Aceites", `verdade=${args.payload.accept_truth} riscos=${args.payload.accept_risks} LGPD=${args.payload.accept_privacy} imagem=${args.payload.accept_image}`);
  line("Termos", `${TERMS_VERSION} hash ${args.termsHash}`);
  line("Hash do conteudo", args.contentHash);
  line("IP/dispositivo", `${args.ip || "-"} / ${args.userAgent || "-"}`);
  line("Geolocalizacao aproximada consentida/disponivel", args.geo ? JSON.stringify(args.geo) : "nao informada");
  y -= 8;
  for (const paragraph of TERMS_TEXT.split("\n\n")) line("", paragraph);
  try {
    const base64 = args.signatureDataUrl.split(",")[1] || "";
    const png = await pdf.embedPng(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    if (y < 170) { page = pdf.addPage([595, 842]); y = 790; }
    y -= 105;
    page.drawImage(png, { x: 45, y, width: 260, height: 95 });
    y -= 18;
    line("Assinatura desenhada de", args.payload.signed_name);
  } catch { line("Assinatura", "imagem nao incorporada; hash preservado no registro"); }
  return await pdf.save();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json({ error: "Metodo nao permitido." }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(supabaseUrl, serviceKey, { db: { schema: "luizart" }, auth: { persistSession: false } });
  const storage = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));
  const action = text(body.action, 40);

  try {
    if (action === "create_link") {
      const team = await requireTeam(db, req);
      if (!team) return json({ error: "Sessao do Noxus nao autorizada." }, 401);
      const clientId = isUuid(body.client_id) ? body.client_id : null;
      const journeyId = isUuid(body.journey_id) ? body.journey_id : null;
      const appointmentId = isUuid(body.appointment_id) ? body.appointment_id : null;
      if (clientId) {
        const { data: client } = await db.from("clientes").select("id,name").eq("id", clientId).maybeSingle();
        if (!client) return json({ error: "Cliente nao encontrado." }, 404);
      }
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const token = "nx_" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
      const days = Math.min(30, Math.max(1, Number(body.expires_days || 7)));
      const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
      const { data, error } = await db.from("anamnesis_links").insert([{
        client_id: clientId, journey_id: journeyId, appointment_id: appointmentId,
        project_label: text(body.project_label, 240) || null,
        project_location: text(body.project_location, 160) || null,
        requested_kind: ["full","intermediate","quick"].includes(body.requested_kind) ? body.requested_kind : null,
        token_hash: await sha256Hex(token), expires_at: expiresAt, created_by: team.id,
      }]).select("id,expires_at").single();
      if (error) throw new Error(error.message);
      const status = clientId ? await statusFor(db, clientId, journeyId, appointmentId) : null;
      return json({ ok: true, token, path: `/anamnese/${token}`, expires_at: expiresAt, status });
    }

    if (action === "context") {
      const link = await getLink(db, text(body.token, 200));
      const err = linkError(link);
      if (err) return json({ error: err }, link ? 410 : 404);
      await db.from("anamnesis_links").update({ attempts: Number(link.attempts || 0) + 1 }).eq("id", link.id);
      let firstName: string | null = null;
      let status: any = { required_kind: link.requested_kind || "full", reason: "primeira ficha completa", due: true };
      if (link.client_id) {
        const { data: client } = await db.from("clientes").select("name").eq("id", link.client_id).maybeSingle();
        firstName = client?.name ? String(client.name).split(/\s+/)[0] : null;
        status = await statusFor(db, link.client_id, link.journey_id, link.appointment_id);
      }
      return json({
        ok: true, first_name: firstName, expires_at: link.expires_at,
        project_label: link.project_label, project_location: link.project_location,
        required_kind: link.requested_kind || status.required_kind, reason: status.reason,
        terms_version: TERMS_VERSION, terms_text: TERMS_TEXT,
      });
    }

    if (action === "submit") {
      const link = await getLink(db, text(body.token, 200));
      const err = linkError(link);
      if (err) return json({ error: err }, link ? 410 : 404);
      const payloadInput = body.payload || {};
      let clientId: string | null = link.client_id;
      let status: any = null;
      if (clientId) status = await statusFor(db, clientId, link.journey_id, link.appointment_id);
      const kind: AnamnesisKind = link.requested_kind || status?.required_kind || "full";
      const validation = validatePayload(kind, payloadInput);
      if (validation) {
        await db.from("anamnesis_links").update({ attempts: Number(link.attempts || 0) + 1 }).eq("id", link.id);
        return json({ error: validation }, 422);
      }
      const payload = sanitizePayload(kind, {
        ...payloadInput,
        project_label: text(payloadInput.project_label, 240) || link.project_label || null,
        project_location: text(payloadInput.project_location, 160) || link.project_location || null,
      });
      const phone = normalizePhone(payload.whatsapp);
      const handle = normalizeInstagram(payload.instagram);
      const { data: allClients, error: clientsError } = await db.from("clientes")
        .select("id,name,phone,instagram,birth_date,status,created_at").limit(2000);
      if (clientsError) throw new Error(clientsError.message);
      const byPhone = (allClients || []).filter((c: any) => normalizePhone(c.phone) === phone);
      const byInstagram = handle ? (allClients || []).filter((c: any) => normalizeInstagram(c.instagram) === handle) : [];
      if (clientId && byPhone.some((c: any) => c.id !== clientId)) {
        return json({ error: "Este WhatsApp ja pertence a outro cadastro. Fale com o estudio para nao duplicar seu perfil." }, 409);
      }
      if (!clientId) {
        const candidates = byPhone.length ? byPhone : byInstagram;
        if (candidates.length > 1) return json({ error: "Encontramos mais de um cadastro com esses dados. Fale com o estudio para unir sem duplicar." }, 409);
        clientId = candidates[0]?.id || null;
      }
      let createdClient = false;
      if (!clientId) {
        const { data: created, error } = await db.from("clientes").insert([{
          name: payload.full_name, phone: payload.whatsapp, instagram: instagramUrl(payload.instagram),
          birth_date: payload.birth_date, status: "Onboarding",
          notes: "Cadastro criado automaticamente pela ficha de anamnese digital.",
        }]).select("id").single();
        if (error) throw new Error(error.message);
        clientId = created.id; createdClient = true;
      } else {
        const { error } = await db.from("clientes").update({
          name: payload.full_name, phone: payload.whatsapp,
          instagram: instagramUrl(payload.instagram), birth_date: payload.birth_date,
        }).eq("id", clientId);
        if (error) throw new Error(error.message);
      }

      const previous = await submissionsFor(db, clientId!);
      const version = previous.length + 1;
      const signedAt = new Date().toISOString();
      const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") ||
        req.headers.get("x-forwarded-for")?.split(",")[0] || "").trim() || null;
      const userAgent = req.headers.get("user-agent")?.slice(0, 600) || null;
      const timezone = text(body.timezone, 80) || null;
      const geoInput = body.geo_approx && body.geo_consent === true ? body.geo_approx : null;
      const geo = geoInput && Number.isFinite(Number(geoInput.latitude)) && Number.isFinite(Number(geoInput.longitude))
        ? { latitude: Math.round(Number(geoInput.latitude) * 100) / 100,
            longitude: Math.round(Number(geoInput.longitude) * 100) / 100,
            accuracy_m: Number(geoInput.accuracy_m || 0) || null, source: "browser_consent_rounded" }
        : (req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country")
            ? { country: req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country"),
                region: req.headers.get("x-vercel-ip-country-region"), city: req.headers.get("x-vercel-ip-city"),
                source: "edge_headers_approx" }
            : null);
      const termsHash = await sha256Hex(`${TERMS_VERSION}\n${TERMS_TEXT}`);
      const contentHash = await sha256Hex(canonicalJson({
        payload, terms_version: TERMS_VERSION, terms_hash: termsHash, signed_at: signedAt,
        client_id: clientId, journey_id: link.journey_id, appointment_id: link.appointment_id,
      }));
      const { data: submission, error: subError } = await db.from("anamnesis_submissions").insert([{
        client_id: clientId, journey_id: link.journey_id, appointment_id: link.appointment_id, link_id: link.id,
        kind, version_number: version, project_label: payload.project_label, project_location: payload.project_location,
        payload, terms_version: TERMS_VERSION, terms_hash: termsHash, content_hash: contentHash,
        signed_name: payload.signed_name, cpf: payload.cpf, birth_date: payload.birth_date,
        signature_data_url: payloadInput.signature_data_url, ip_address: ip, user_agent: userAgent,
        timezone, language: text(body.language, 40) || null,
        device: body.device && typeof body.device === "object" ? body.device : null,
        geo_approx: geo, created_at: signedAt,
      }]).select("id,created_at").single();
      if (subError) throw new Error(subError.message);

      let pdfPath: string | null = null;
      try {
        const pdfBytes = await makePdf({
          submissionId: submission.id, kind, version, payload, signedAt, timezone, ip, userAgent,
          termsHash, contentHash, signatureDataUrl: payloadInput.signature_data_url, geo,
        });
        pdfPath = `${clientId}/${submission.id}.pdf`;
        const { error: uploadError } = await storage.storage.from("anamnesis-documents")
          .upload(pdfPath, pdfBytes, { contentType: "application/pdf", upsert: false });
        if (uploadError) throw new Error(uploadError.message);
        await db.rpc("set_anamnesis_pdf_path", { p_submission_id: submission.id, p_pdf_path: pdfPath });
      } catch (pdfError) {
        console.error("PDF anamnese nao gerado", pdfError);
        pdfPath = null;
      }

      const currentAnswers = { ...payload, signed_at: signedAt, terms_version: TERMS_VERSION, content_hash: contentHash };
      const patch: Record<string, unknown> = {
        client_id: clientId, discovery_source: payload.discovery_source || null, answers: currentAnswers,
        updated_at: signedAt, current_kind: kind, current_submission_id: submission.id,
      };
      if (kind === "full") patch.last_full_at = signedAt;
      if (kind === "intermediate") patch.last_intermediate_at = signedAt;
      if (kind === "quick") patch.last_quick_at = signedAt;
      const { error: currentError } = await db.from("anamnesis").upsert([patch], { onConflict: "client_id" });
      if (currentError) throw new Error(currentError.message);
      await db.from("anamnesis_links").update({ used_at: signedAt }).eq("id", link.id);
      return json({ ok: true, client_id: clientId, created_client: createdClient, kind, version,
        signed_at: signedAt, content_hash: contentHash, pdf_generated: Boolean(pdfPath) });
    }

    if (action === "status_list") {
      const team = await requireTeam(db, req);
      if (!team) return json({ error: "Sessao do Noxus nao autorizada." }, 401);
      const ids = Array.isArray(body.client_ids) ? body.client_ids.filter(isUuid).slice(0, 500) : [];
      const { data: subs, error } = await db.from("anamnesis_submissions")
        .select("client_id,kind,created_at,journey_id,appointment_id").in("client_id", ids)
        .order("created_at", { ascending: false }).limit(5000);
      if (error) throw new Error(error.message);
      const statuses = ids.map((id: string) => {
        const own = (subs || []).filter((s: any) => s.client_id === id);
        const reqKind = requiredKind({ submissions: own });
        const lastFull = own.find((s: any) => s.kind === "full");
        const lastRelevant = own.find((s: any) => s.kind !== "quick");
        return { client_id: id, filled: Boolean(lastFull), required_kind: reqKind.kind, reason: reqKind.reason,
          due: reqKind.due, last_submission_at: own[0]?.created_at || null, last_kind: own[0]?.kind || null,
          last_full_at: lastFull?.created_at || null,
          next_intermediate_at: lastRelevant ? new Date(+new Date(lastRelevant.created_at) + 90 * 86400000).toISOString() : null,
          full_expires_at: lastRelevant ? new Date(+new Date(lastRelevant.created_at) + 181 * 86400000).toISOString() : null,
          versions: own.length };
      });
      return json({ ok: true, statuses, total_filled: statuses.filter((s: any) => s.filled).length });
    }

    if (action === "profile") {
      const team = await requireTeam(db, req);
      if (!team) return json({ error: "Sessao do Noxus nao autorizada." }, 401);
      if (!isUuid(body.client_id)) return json({ error: "Cliente invalido." }, 422);
      const status = await statusFor(db, body.client_id, isUuid(body.journey_id) ? body.journey_id : null,
        isUuid(body.appointment_id) ? body.appointment_id : null);
      if (team.isAssistant) return json({ ok: true, restricted: true, status });
      const { data: current } = await db.from("anamnesis").select("*").eq("client_id", body.client_id).maybeSingle();
      const { data: versions, error } = await db.from("anamnesis_submissions")
        .select("id,kind,version_number,created_at,journey_id,appointment_id,project_label,project_location,terms_version,content_hash,pdf_path,ip_address,timezone")
        .eq("client_id", body.client_id).order("created_at", { ascending: false }).limit(100);
      if (error) throw new Error(error.message);
      return json({ ok: true, restricted: false, status, current: current || null, versions: versions || [] });
    }

    if (action === "document") {
      const team = await requireTeam(db, req);
      if (!team) return json({ error: "Sessao do Noxus nao autorizada." }, 401);
      if (team.isAssistant) return json({ error: "Documento de saude restrito ao proprietario." }, 403);
      if (!isUuid(body.submission_id)) return json({ error: "Versao invalida." }, 422);
      const { data: sub } = await db.from("anamnesis_submissions").select("pdf_path").eq("id", body.submission_id).maybeSingle();
      if (!sub?.pdf_path) return json({ error: "PDF nao gerado para esta versao." }, 404);
      const { data, error } = await storage.storage.from("anamnesis-documents").createSignedUrl(sub.pdf_path, 300);
      if (error) throw new Error(error.message);
      return json({ ok: true, url: data.signedUrl, expires_in_seconds: 300 });
    }

    return json({ error: "Acao desconhecida." }, 404);
  } catch (error) {
    console.error(error);
    return json({ error: "Nao consegui processar a anamnese agora.", detail: error instanceof Error ? error.message : String(error) }, 500);
  }
});
