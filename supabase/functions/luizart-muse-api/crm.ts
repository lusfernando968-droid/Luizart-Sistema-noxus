// CRM/playbook via Muse (Gabriel): documentar orçamento e projeto sem acesso financeiro.
// Escopo write:crm (compatível com write:agenda_checkout da chave atual).
// Fluxo: print/orçamento -> Muse pergunta fase 1 (dados) e fase 2 (ideia/local/tamanho/estilo)
// -> upsert_client_journey grava cliente + jornada/playbook_data. get_projects_to_continue
// devolve a lista de continuação para o Gabriel trabalhar.

export interface CrmDb {
  from(table: string): any;
}

export const JOURNEY_STATUSES = [
  "Orçamento", "Onboarding", "Sessão Agendada", "Projeto em Andamento",
  "Pausado", "Pós-Tatuagem", "Concluído",
] as const;

export interface UpsertJourneyInput {
  client_name: string;
  phone?: string;
  instagram?: string;
  status?: string;
  project_summary?: string;
  tattoo_idea?: string;
  tattoo_location?: string;
  tattoo_size?: string;
  tattoo_style?: string;
  project_type?: "unica" | "multipla";
  estimated_hours?: number;
  sessions_min?: number;
  sessions_max?: number;
  notes?: string;
}

const num = (v: unknown) => {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? n : null;
};

export async function performUpsertClientJourney(db: CrmDb, input: UpsertJourneyInput) {
  const name = (input.client_name || "").trim();
  if (!name) throw new Error("client_name é obrigatório.");
  const status = input.status && (JOURNEY_STATUSES as readonly string[]).includes(input.status)
    ? input.status : "Orçamento";

  // Cliente: match exato por nome (ou telefone), senão cria.
  const { data: found, error: findErr } = await db.from("clientes")
    .select("id, name, phone, status, notes").ilike("name", name).limit(10);
  if (findErr) throw new Error(findErr.message);
  let client = (found || []).find((c: any) =>
    c.name?.toLowerCase() === name.toLowerCase() ||
    (input.phone && (c.phone || "").replace(/\D/g, "") === input.phone.replace(/\D/g, "")));
  let createdClient = false;
  if (!client) {
    const { data, error } = await db.from("clientes").insert([{
      name, phone: input.phone || null, instagram: input.instagram || null,
      status, notes: input.notes || null,
    }]).select("id, name, phone, status, notes").single();
    if (error) throw new Error(error.message);
    client = data; createdClient = true;
  } else if (input.phone || input.instagram) {
    await db.from("clientes").update({
      ...(input.phone ? { phone: input.phone } : {}),
      ...(input.instagram ? { instagram: input.instagram } : {}),
      status,
    }).eq("id", client.id);
  }

  // Jornada ativa mais recente (não concluída), senão cria.
  const { data: journeys, error: jErr } = await db.from("journeys")
    .select("*").eq("client_id", client.id).order("created_at", { ascending: false }).limit(5);
  if (jErr) throw new Error(jErr.message);
  const active = (journeys || []).find((j: any) => j.status !== "Concluído") || null;

  const sessionsMin = num(input.sessions_min);
  const sessionsMax = num(input.sessions_max);
  const playbookData = {
    ...(active?.playbook_data || {}),
    ...(input.project_summary ? { projectSummary: input.project_summary } : {}),
    ...(input.tattoo_idea ? { tattooIdea: input.tattoo_idea } : {}),
    ...(input.tattoo_location ? { tattooLocation: input.tattoo_location } : {}),
    ...(input.tattoo_size ? { tattooSize: input.tattoo_size } : {}),
    ...(input.tattoo_style ? { tattooStyle: input.tattoo_style } : {}),
    ...(input.project_type ? { projectType: input.project_type } : {}),
    ...(num(input.estimated_hours) ? { estimatedHours: num(input.estimated_hours) } : {}),
    ...(sessionsMin ? { sessionsMin } : {}),
    ...(sessionsMax ? { sessionsMax } : {}),
    ...((sessionsMax || sessionsMin) ? { sessionCount: sessionsMax || sessionsMin } : {}),
    status, source: "muse", updatedAt: new Date().toISOString(),
  };

  let journeyId = active?.id;
  if (active) {
    const { error } = await db.from("journeys")
      .update({ status, playbook_data: playbookData }).eq("id", active.id);
    if (error) throw new Error(error.message);
  } else {
    const { data, error } = await db.from("journeys")
      .insert([{ client_id: client.id, status, playbook_data: playbookData }])
      .select("id").single();
    if (error) throw new Error(error.message);
    journeyId = data.id;
  }
  return { ok: true, client_id: client.id, client_name: client.name, created_client: createdClient, journey_id: journeyId, status, playbook_data: playbookData };
}

export async function performGetProjectsToContinue(db: CrmDb) {
  const today = new Date().toISOString().slice(0, 10);
  const { data: journeys, error } = await db.from("journeys")
    .select("id, client_id, status, playbook_data, client:clientes(name, phone)")
    .in("status", ["Projeto em Andamento", "Sessão Agendada"]);
  if (error) throw new Error(error.message);
  const { data: appts, error: aErr } = await db.from("appointments")
    .select("id, client_id, date, status");
  if (aErr) throw new Error(aErr.message);

  const items = [];
  for (const j of journeys || []) {
    if (j.playbook_data?.status === "Pausado") continue;
    const mine = (appts || []).filter((a: any) => a.client_id === j.client_id);
    const hasNext = mine.some((a: any) =>
      ["Agendado", "Oferecido", "Confirmado"].includes(a.status) && (a.date || "") >= today);
    if (hasNext) continue;
    const done = mine.filter((a: any) => a.status === "Concluído")
      .sort((x: any, y: any) => (y.date || "").localeCompare(x.date || ""));
    const completed = done.length;
    const pd = j.playbook_data || {};
    const min = num(pd.sessionsMin) ?? num(pd.sessionCount);
    const max = num(pd.sessionsMax) ?? num(pd.sessionCount);
    const last = done[0]?.date || null;
    items.push({
      client_name: (Array.isArray(j.client) ? j.client[0] : j.client)?.name || "Cliente",
      phone: (Array.isArray(j.client) ? j.client[0] : j.client)?.phone || null,
      status: j.status, completed_sessions: completed,
      sessions_min: min, sessions_max: max,
      remaining_min: min ? Math.max(0, min - completed) : null,
      remaining_max: max ? Math.max(0, max - completed) : null,
      last_session_date: last,
      days_since_last: last ? Math.max(0, Math.floor((Date.parse(today) - Date.parse(last)) / 86400000)) : null,
      project_summary: pd.projectSummary || null,
    });
  }
  items.sort((a, b) => (b.days_since_last ?? 9999) - (a.days_since_last ?? 9999));
  return { ok: true, total: items.length, projects: items };
}

/**
 * Clientes inativos há pelo menos `days` dias desde a última sessão concluída,
 * sem próxima marcada — lista pra reativar (ex.: chamar pra um café no estúdio).
 * Alunos de mentoria e quem nunca concluiu sessão ficam fora.
 */
export async function performGetInactiveClients(db: CrmDb, input: { days?: number } = {}) {
  const raw = Number(input?.days);
  const days = Number.isFinite(raw) && raw > 0 ? Math.min(3650, Math.floor(raw)) : 100;
  const today = new Date().toISOString().slice(0, 10);
  const { data: clients, error } = await db.from("clientes")
    .select("id, name, phone, is_student");
  if (error) throw new Error(error.message);
  const { data: appts, error: aErr } = await db.from("appointments")
    .select("id, client_id, date, status");
  if (aErr) throw new Error(aErr.message);

  const items = [];
  for (const c of clients || []) {
    if (c.is_student) continue;
    const mine = (appts || []).filter((a: any) => a.client_id === c.id);
    const hasNext = mine.some((a: any) =>
      ["Agendado", "Oferecido", "Confirmado"].includes(a.status) && (a.date || "") >= today);
    if (hasNext) continue;
    const done = mine.filter((a: any) => a.status === "Concluído" && a.date)
      .sort((x: any, y: any) => (y.date || "").localeCompare(x.date || ""));
    if (done.length === 0) continue;
    const last = done[0].date;
    const daysSince = Math.max(0, Math.floor((Date.parse(today) - Date.parse(last)) / 86400000));
    if (daysSince < days) continue;
    items.push({
      client_name: c.name || "Cliente",
      phone: c.phone || null,
      last_session_date: last,
      days_since_last: daysSince,
      completed_sessions: done.length,
    });
  }
  items.sort((a, b) => b.days_since_last - a.days_since_last);
  return { ok: true, days, total: items.length, clients: items };
}
