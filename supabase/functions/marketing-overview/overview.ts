// Lógica pura da Visão geral do Marketing (sem rede, testável).
// Agrega a base própria do Noxus (clientes, agendamentos, financeiro)
// e a projeção de clientes tatuados na carreira. Os dados de cada
// plataforma (Instagram, YouTube, Meta Ads, Google Ads) vêm das Edge
// Functions próprias de cada aba, chamadas pelo front em paralelo —
// aqui só entra o que vive no banco do Noxus.
//
// Regra da casa: número que não existe fica null/"não medido", nunca
// zero inventado. A projeção de carreira é ESTIMATIVA com premissas
// abertas, separada dos clientes cadastrados reais.

export type OverviewPeriod = "7d" | "30d" | "90d" | "12m" | "total";

export const OVERVIEW_PERIOD_DAYS: Record<Exclude<OverviewPeriod, "total">, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "12m": 365,
};

export function overviewPeriodOf(value: unknown): OverviewPeriod {
  return value === "7d" || value === "90d" || value === "12m" || value === "total"
    ? value
    : "30d";
}

/** Data de hoje em America/Sao_Paulo como YYYY-MM-DD. */
export function saoPauloDateKey(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function shiftDateKey(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export interface PeriodRange {
  /** Início do período (inclusive), YYYY-MM-DD. */
  since: string;
  /** Fim do período (inclusive), YYYY-MM-DD. */
  until: string;
  /** Início do período anterior de mesma duração. */
  previousSince: string;
  /** Fim do período anterior (dia antes de `since`). */
  previousUntil: string;
  days: number;
  /** Total: desde o primeiro registro disponível, sem período anterior. */
  isTotal: boolean;
}

export function periodRange(todayKey: string, days: number): PeriodRange {
  const since = shiftDateKey(todayKey, -(days - 1));
  return {
    since,
    until: todayKey,
    previousSince: shiftDateKey(since, -days),
    previousUntil: shiftDateKey(since, -1),
    days,
    isTotal: false,
  };
}

/**
 * Período total: do registro mais antigo disponível até hoje. Não há
 * período anterior comparável — previous* fica vazio (antes do início)
 * e a tela esconde a tendência com aviso honesto.
 */
export function totalRange(todayKey: string, earliestKey: string | null): PeriodRange {
  const since = earliestKey && earliestKey <= todayKey ? earliestKey : todayKey;
  const days =
    Math.floor((Date.parse(todayKey) - Date.parse(since)) / 86400000) + 1;
  return {
    since,
    until: todayKey,
    previousSince: shiftDateKey(since, -1),
    previousUntil: shiftDateKey(since, -1),
    days,
    isTotal: true,
  };
}

/** Registro mais antigo entre clientes, agendamentos e financeiro. */
export function earliestRecordDate(
  clients: ClientRow[],
  appointments: AppointmentRow[],
  financial: FinancialRow[]
): string | null {
  const dates = [
    ...clients.map((c) => dateKeyOf(c.created_at)),
    ...appointments.map((a) => dateKeyOf(a.date)),
    ...financial.map((f) => dateKeyOf(f.date)),
  ]
    .filter((d): d is string => d !== null)
    .sort();
  return dates[0] ?? null;
}

export function inRange(dateKey: string | null, since: string, until: string): boolean {
  return dateKey !== null && dateKey >= since && dateKey <= until;
}

/** YYYY-MM-DD de um timestamp ISO (ou null). */
export function dateKeyOf(value: unknown): string | null {
  if (typeof value !== "string" || value.length < 10) return null;
  const key = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : null;
}

export function trendPct(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

// ---------------------------------------------------------------------------
// Linhas cruas do banco (só as colunas que a agregação usa)
// ---------------------------------------------------------------------------

export interface ClientRow {
  id: string;
  created_at: string | null;
  status: string | null;
  is_student: boolean | null;
  phone: string | null;
}

export interface AppointmentRow {
  date: string | null;
  status: string | null;
  type: string | null;
  value: number | string | null;
  client_id: string | null;
}

export interface FinancialRow {
  date: string | null;
  type: string | null;
  status: string | null;
  value: number | string | null;
  category: string | null;
}

export interface StatusCount {
  status: string;
  count: number;
}

export interface BaseOverview {
  /** Clientes cadastrados no Noxus (total real, não projeção). */
  totalClients: number;
  /** Cadastros criados no período / período anterior. */
  newClients: number;
  newClientsPrevious: number;
  /** Quebra por status atual do cadastro (Orçamento, Concluído...). */
  byStatus: StatusCount[];
  /** Clientes com telefone cadastrado (base alcançável no WhatsApp). */
  clientsWithPhone: number;
  /** Alunos de mentoria marcados no cadastro. */
  students: number;
  /** Inativos há 30/60/100+ dias (última sessão concluída, sem próxima). */
  inactive30: number;
  inactive60: number;
  inactive100: number;
  /** Agendamentos (tatuagem+mentoria) com data no período, sem cancelados. */
  appointments: number;
  appointmentsPrevious: number;
  /** Sessões concluídas no período / anterior. */
  completedSessions: number;
  completedSessionsPrevious: number;
  /** Pessoas distintas com sessão concluída no período. */
  distinctClientsServed: number;
  /** Receita recebida no período (financeiro: entrada + Pago). */
  revenue: number;
  revenuePrevious: number;
  /** Receita ÷ sessões concluídas do período (null sem sessão). */
  avgTicket: number | null;
  /** Primeiro cadastro / primeiro agendamento registrados (cobertura). */
  clientsSince: string | null;
  appointmentsSince: string | null;
  /** Primeiro lançamento financeiro registrado (cobertura da receita). */
  financialSince: string | null;
  /** Série mensal (últimos 12 meses) p/ gráfico: cadastros e receita. */
  monthly: { label: string; since: string; newClients: number; revenue: number; completedSessions: number }[];
}

const CANCELLED = new Set(["Cancelado", "Para Remarcar", "Reagendado"]);

function num(value: number | string | null | undefined): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : 0;
}

const MONTH_LABELS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function monthLabel(dateKey: string): string {
  const [year, month] = dateKey.split("-");
  return `${MONTH_LABELS[Number(month) - 1] ?? month}/${year.slice(2)}`;
}

/**
 * Inativos: mesma regra da tela de Clientes (projectSessions.ts) —
 * última sessão concluída há pelo menos `days` dias, sem próxima
 * sessão futura; aluno de mentoria fora; quem nunca concluiu não é
 * inativo, é novo.
 */
export function countInactive(
  clients: ClientRow[],
  appointments: AppointmentRow[],
  days: number,
  todayKey: string
): number {
  let count = 0;
  for (const client of clients) {
    if (client.is_student) continue;
    const mine = appointments.filter((a) => a.client_id === client.id);
    const hasNext = mine.some(
      (a) =>
        ["Agendado", "Oferecido", "Confirmado"].includes(a.status ?? "") &&
        (a.date ?? "") >= todayKey
    );
    if (hasNext) continue;
    const done = mine
      .filter((a) => a.status === "Concluído" && a.date)
      .sort((x, y) => (y.date ?? "").localeCompare(x.date ?? ""));
    if (done.length === 0) continue;
    const daysSince = Math.floor(
      (Date.parse(todayKey) - Date.parse(done[0].date as string)) / 86400000
    );
    if (daysSince >= days) count++;
  }
  return count;
}

/** Meses de calendário entre duas datas (inclusive), recortados nas pontas. */
export function calendarMonths(
  sinceKey: string,
  untilKey: string
): { since: string; until: string }[] {
  const months: { since: string; until: string }[] = [];
  let cursor = `${sinceKey.slice(0, 7)}-01`;
  while (cursor <= untilKey) {
    const [year, month] = cursor.split("-").map(Number);
    const next =
      month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
    const monthEnd = shiftDateKey(next, -1);
    months.push({
      since: cursor < sinceKey ? sinceKey : cursor,
      until: monthEnd > untilKey ? untilKey : monthEnd,
    });
    cursor = next;
  }
  return months;
}

export function buildBaseOverview(
  clients: ClientRow[],
  appointments: AppointmentRow[],
  financial: FinancialRow[],
  range: PeriodRange,
  todayKey: string
): BaseOverview {
  const createdKey = (c: ClientRow) => dateKeyOf(c.created_at);
  const newIn = (since: string, until: string) =>
    clients.filter((c) => inRange(createdKey(c), since, until)).length;

  const byStatusMap = new Map<string, number>();
  for (const client of clients) {
    const status = client.status?.trim() || "(sem status)";
    byStatusMap.set(status, (byStatusMap.get(status) ?? 0) + 1);
  }
  const byStatus = [...byStatusMap.entries()]
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => b.count - a.count);

  const apptsIn = (since: string, until: string) =>
    appointments.filter(
      (a) => inRange(a.date, since, until) && !CANCELLED.has(a.status ?? "")
    );
  const completedIn = (since: string, until: string) =>
    appointments.filter((a) => a.status === "Concluído" && inRange(a.date, since, until));
  const revenueIn = (since: string, until: string) =>
    financial
      .filter((f) => f.type === "entrada" && f.status === "Pago" && inRange(f.date, since, until))
      .reduce((sum, f) => sum + num(f.value), 0);

  const completed = completedIn(range.since, range.until);
  const revenue = revenueIn(range.since, range.until);

  // Total: um bloco por mês de calendário, do primeiro registro até
  // hoje. Demais períodos: últimos 12 blocos de 30 dias.
  const monthly = range.isTotal
    ? calendarMonths(range.since, todayKey).map(({ since, until }) => ({
        label: monthLabel(since),
        since,
        newClients: newIn(since, until),
        revenue: revenueIn(since, until),
        completedSessions: completedIn(since, until).length,
      }))
    : Array.from({ length: 12 }, (_, i) => {
        const until = shiftDateKey(todayKey, -(11 - i) * 30);
        const since = shiftDateKey(until, -29);
        return {
          label: monthLabel(until),
          since,
          newClients: newIn(since, until),
          revenue: revenueIn(since, until),
          completedSessions: completedIn(since, until).length,
        };
      });

  const clientDates = clients.map(createdKey).filter((d): d is string => d !== null).sort();
  const apptDates = appointments
    .map((a) => a.date)
    .filter((d): d is string => typeof d === "string" && d.length === 10)
    .sort();
  const financialDates = financial
    .map((f) => dateKeyOf(f.date))
    .filter((d): d is string => d !== null)
    .sort();

  return {
    totalClients: clients.length,
    newClients: newIn(range.since, range.until),
    newClientsPrevious: newIn(range.previousSince, range.previousUntil),
    byStatus,
    clientsWithPhone: clients.filter((c) => (c.phone ?? "").replace(/\D/g, "").length >= 10).length,
    students: clients.filter((c) => c.is_student).length,
    inactive30: countInactive(clients, appointments, 30, todayKey),
    inactive60: countInactive(clients, appointments, 60, todayKey),
    inactive100: countInactive(clients, appointments, 100, todayKey),
    appointments: apptsIn(range.since, range.until).length,
    appointmentsPrevious: apptsIn(range.previousSince, range.previousUntil).length,
    completedSessions: completed.length,
    completedSessionsPrevious: completedIn(range.previousSince, range.previousUntil).length,
    distinctClientsServed: new Set(completed.map((a) => a.client_id).filter(Boolean)).size,
    revenue,
    revenuePrevious: revenueIn(range.previousSince, range.previousUntil),
    avgTicket: completed.length > 0 ? revenue / completed.length : null,
    clientsSince: clientDates[0] ?? null,
    appointmentsSince: apptDates[0] ?? null,
    financialSince: financialDates[0] ?? null,
    monthly,
  };
}

// ---------------------------------------------------------------------------
// Projeção de clientes tatuados na carreira (ESTIMATIVA, conta aberta)
// ---------------------------------------------------------------------------

export interface CareerProjection {
  /** Janela medida no Noxus (primeira sessão concluída → hoje). */
  measuredFrom: string | null;
  measuredTo: string;
  measuredMonths: number;
  /** Sessões de tatuagem concluídas na janela medida. */
  measuredSessions: number;
  /** Pessoas distintas tatuadas na janela medida. */
  measuredPeople: number;
  sessionsPerMonth: number | null;
  sessionsPerClient: number | null;
  newPeoplePerMonth: number | null;
  /** Anos de carreira projetados (premissas: 7 conservador, 8 otimista). */
  yearsConservative: number;
  yearsOptimistic: number;
  /**
   * Faixa estimada de pessoas tatuadas na carreira. Conservadora usa
   * 70% do ritmo atual (começo de carreira rende menos); otimista usa
   * o ritmo atual cheio. null quando a janela medida é curta demais
   * para projetar sem fingir precisão.
   */
  estimateLow: number | null;
  estimateHigh: number | null;
  /** Referência declarada na página de links (não é fato medido). */
  declaredReference: number;
  /** Aviso honesto quando a base medida é curta. */
  warning: string | null;
}

export const CAREER_YEARS_CONSERVATIVE = 7;
export const CAREER_YEARS_OPTIMISTIC = 8;
export const DECLARED_CLIENTS_REFERENCE = 1600;
/** Abaixo disso a janela é curta demais para projetar. */
export const MIN_MEASURED_MONTHS = 1;

export function buildCareerProjection(
  appointments: AppointmentRow[],
  todayKey: string
): CareerProjection {
  const tattooDone = appointments
    .filter((a) => a.status === "Concluído" && a.type !== "Mentoria" && a.date && a.date <= todayKey)
    .sort((x, y) => (x.date ?? "").localeCompare(y.date ?? ""));
  const measuredFrom = tattooDone[0]?.date ?? null;
  const measuredSessions = tattooDone.length;
  const measuredPeople = new Set(tattooDone.map((a) => a.client_id).filter(Boolean)).size;
  const measuredMonths = measuredFrom
    ? Math.max(
        (Date.parse(todayKey) - Date.parse(measuredFrom)) / (30.44 * 86400000),
        0
      )
    : 0;

  const sessionsPerMonth = measuredMonths > 0 ? measuredSessions / measuredMonths : null;
  const sessionsPerClient = measuredPeople > 0 ? measuredSessions / measuredPeople : null;
  const newPeoplePerMonth = measuredMonths > 0 ? measuredPeople / measuredMonths : null;

  const tooShort = measuredMonths < MIN_MEASURED_MONTHS || newPeoplePerMonth === null;
  const estimateLow = tooShort
    ? null
    : Math.round(newPeoplePerMonth * 12 * CAREER_YEARS_CONSERVATIVE * 0.7);
  const estimateHigh = tooShort
    ? null
    : Math.round(newPeoplePerMonth * 12 * CAREER_YEARS_OPTIMISTIC);

  return {
    measuredFrom,
    measuredTo: todayKey,
    measuredMonths: Math.round(measuredMonths * 10) / 10,
    measuredSessions,
    measuredPeople,
    sessionsPerMonth:
      sessionsPerMonth === null ? null : Math.round(sessionsPerMonth * 10) / 10,
    sessionsPerClient:
      sessionsPerClient === null ? null : Math.round(sessionsPerClient * 100) / 100,
    newPeoplePerMonth:
      newPeoplePerMonth === null ? null : Math.round(newPeoplePerMonth * 10) / 10,
    yearsConservative: CAREER_YEARS_CONSERVATIVE,
    yearsOptimistic: CAREER_YEARS_OPTIMISTIC,
    estimateLow,
    estimateHigh,
    declaredReference: DECLARED_CLIENTS_REFERENCE,
    warning: tooShort
      ? `O Noxus só tem ${measuredMonths.toFixed(1).replace(".", ",")} mês(es) de sessões concluídas registradas — janela curta demais para projetar a carreira sem fingir precisão. A estimativa aparece quando houver pelo menos ${MIN_MEASURED_MONTHS} meses medidos.`
      : measuredMonths < 6
        ? `Janela medida curta (${measuredMonths.toFixed(1).replace(".", ",")} meses de Noxus): a faixa é uma estimativa grossa a partir do ritmo atual, não uma contagem.`
        : null,
  };
}

// ---------------------------------------------------------------------------
// Resposta da Edge Function
// ---------------------------------------------------------------------------

export interface MarketingOverview {
  period: OverviewPeriod;
  periodDays: number;
  range: PeriodRange;
  base: BaseOverview;
  projection: CareerProjection;
  /** Avisos/erros reais por bloco (nunca zero inventado). */
  notice: string | null;
  fetchedAt: string;
}
