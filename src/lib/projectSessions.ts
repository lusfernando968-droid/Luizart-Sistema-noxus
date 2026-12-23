// Controle de projeto por faixa de sessões (estimativa mín–máx).
// A faixa vive em journeys.playbook_data: sessionsMin/sessionsMax
// (sessionCount/estimatedHours mantidos por compatibilidade).

export interface SessionRange { min: number | null; max: number | null }

const toNum = (v: any): number | null => {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) && n > 0 ? n : null;
};

export function sessionRange(playbookData: any): SessionRange {
  const pd = playbookData || {};
  let min = toNum(pd.sessionsMin);
  let max = toNum(pd.sessionsMax);
  const single = toNum(pd.sessionCount);
  if (min == null && max == null && single != null) { min = single; max = single; }
  if (min != null && max == null) max = min;
  if (max != null && min == null) min = max;
  if (min != null && max != null && min > max) [min, max] = [max, min];
  return { min, max };
}

export function rangeLabel(range: SessionRange): string | null {
  if (range.min == null || range.max == null) return null;
  return range.min === range.max ? `${range.min}` : `${range.min}–${range.max}`;
}

/** Sessões concluídas do projeto: appointments Concluído da jornada (fallback: do cliente). */
export function completedSessions(appointments: any[], journey: any): number {
  const list = appointments || [];
  const byJourney = list.filter(a => a.journey_id && a.journey_id === journey?.id && a.status === "Concluído");
  if (byJourney.length > 0) return byJourney.length;
  return list.filter(a => a.client_id === journey?.client_id && a.status === "Concluído").length;
}

/** Badge "4 de 5–6 · faltam 1–2" (null sem estimativa). */
export function sessionBadge(playbookData: any, completed: number): string | null {
  const range = sessionRange(playbookData);
  const label = rangeLabel(range);
  if (!label || range.min == null || range.max == null) return null;
  const faltaMin = Math.max(0, range.min - completed);
  const faltaMax = Math.max(0, range.max - completed);
  if (faltaMax === 0) return `${completed} de ${label} · faixa completa`;
  const falta = faltaMin === faltaMax ? `${faltaMin}` : `${faltaMin}–${faltaMax}`;
  return `${completed} de ${label} · faltam ${falta}`;
}

export interface ContinueItem {
  journey: any;
  completed: number;
  badge: string | null;
  daysSinceLast: number | null;
  lastDate: string | null;
}

/** Projetos ativos sem próxima sessão (Agendado/Oferecido futuro), mais parados primeiro. */
export function projectsToContinue(journeys: any[], appointments: any[], today = new Date()): ContinueItem[] {
  const todayStr = today.toISOString().slice(0, 10);
  const active = (journeys || []).filter(j =>
    ["Projeto em Andamento", "Sessão Agendada"].includes(j.status) &&
    j.playbook_data?.status !== "Pausado" && j.status !== "Pausado");
  const items: ContinueItem[] = [];
  for (const journey of active) {
    const mine = (appointments || []).filter(a =>
      (a.journey_id && a.journey_id === journey.id) || a.client_id === journey.client_id);
    const hasNext = mine.some(a =>
      ["Agendado", "Oferecido", "Confirmado"].includes(a.status) && (a.date || "") >= todayStr);
    if (hasNext) continue;
    const done = mine.filter(a => a.status === "Concluído").sort((x, y) => (y.date || "").localeCompare(x.date || ""));
    const lastDate = done[0]?.date || null;
    const days = lastDate
      ? Math.max(0, Math.floor((Date.parse(todayStr) - Date.parse(lastDate)) / 86400000))
      : null;
    const completed = completedSessions(appointments, journey);
    items.push({ journey, completed, badge: sessionBadge(journey.playbook_data, completed), daysSinceLast: days, lastDate });
  }
  return items.sort((a, b) => (b.daysSinceLast ?? 9999) - (a.daysSinceLast ?? 9999));
}

export interface InactiveItem {
  client: any;
  completed: number;
  lastDate: string;
  daysSinceLast: number;
}

/**
 * Clientes inativos há pelo menos `days` dias desde a última sessão concluída,
 * sem próxima sessão marcada (Agendado/Oferecido/Confirmado futuro).
 * Alunos de mentoria ficam fora; quem nunca concluiu sessão também (não é inativo, é novo).
 * Mais inativos primeiro — lista pra reativar (ex.: chamar pra um café no estúdio).
 */
export function inactiveClients(clients: any[], appointments: any[], days: number, today = new Date()): InactiveItem[] {
  const todayStr = today.toISOString().slice(0, 10);
  const items: InactiveItem[] = [];
  for (const client of clients || []) {
    if (client.is_student) continue;
    const mine = (appointments || []).filter(a => a.client_id === client.id);
    const hasNext = mine.some(a =>
      ["Agendado", "Oferecido", "Confirmado"].includes(a.status) && (a.date || "") >= todayStr);
    if (hasNext) continue;
    const done = mine.filter(a => a.status === "Concluído" && a.date)
      .sort((x, y) => (y.date || "").localeCompare(x.date || ""));
    if (done.length === 0) continue;
    const lastDate = done[0].date;
    const daysSinceLast = Math.max(0, Math.floor((Date.parse(todayStr) - Date.parse(lastDate)) / 86400000));
    if (daysSinceLast < days) continue;
    items.push({ client, completed: done.length, lastDate, daysSinceLast });
  }
  return items.sort((a, b) => b.daysSinceLast - a.daysSinceLast);
}
