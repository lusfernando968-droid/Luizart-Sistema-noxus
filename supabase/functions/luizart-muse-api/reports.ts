import {
  addDaysToIsoDate,
  buildSafeClientNameMap,
  formatIsoDateBr,
  getBrazilDateParts,
  normalizeDateToIso,
  sanitizeFreeText,
} from "./privacy.ts";

export interface ClientRow {
  id: string;
  name: string;
  status: string | null;
  is_student: boolean | null;
  is_barter: boolean | null;
  is_waitlist: boolean | null;
  created_at: string | null;
}

export interface AppointmentRow {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  status: string | null;
  type: string | null;
  value: number | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  client_id: string | null;
}

export interface FinancialRow {
  id: string;
  value: number;
  date: string;
  type: string;
  status: string | null;
  category: string | null;
  is_deductible: boolean | null;
}

export interface AnamnesisRow {
  client_id: string | null;
  kind?: string | null;
  created_at?: string | null;
  journey_id?: string | null;
  appointment_id?: string | null;
}

export interface InventoryItemRow {
  id: string;
  name: string;
  category: string;
  unit: string;
  quantity: number;
  min_quantity: number;
  unit_cost: number;
  expiration_date: string | null;
  is_sellable: boolean;
  sale_price: number;
}

export interface CourseRow {
  id: string;
  name: string;
  is_paid: boolean | null;
  base_price: number | null;
}

export interface CourseModuleRow {
  id: string;
}

export interface CourseClassRow {
  id: string;
  course_id: string | null;
  class_date: string | null;
  max_capacity: number | null;
}

export interface CourseStudentRow {
  id: string;
  class_id: string | null;
  is_checked_in: boolean | null;
}

export interface ContentProductionRow {
  id: string;
  stage: string | null;
  category: string | null;
}

export interface MentorshipProfileRow {
  client_id: string;
  status: string | null;
}

export interface MentorshipMeetingRow {
  client_id: string;
  date: string;
  start_time: string | null;
  status: string | null;
}

export interface MentorshipTaskRow {
  status: string | null;
  due_date: string | null;
}

export interface StrategicWorkspaceRow {
  item_type: string;
  title: string | null;
  status: string | null;
  horizon: string | null;
  target_value: number | null;
  current_value: number | null;
}

export interface AgendaBlockRow {
  title: string;
  date: string;
  start_time: string | null;
  end_time: string | null;
  all_day: boolean | null;
}

export interface StudioDataset {
  generatedAt: Date;
  clients: ClientRow[];
  appointments: AppointmentRow[];
  financials: FinancialRow[];
  anamnesis: AnamnesisRow[];
  inventoryItems: InventoryItemRow[];
  courses: CourseRow[];
  courseModules: CourseModuleRow[];
  courseClasses: CourseClassRow[];
  courseStudents: CourseStudentRow[];
  contentProductions: ContentProductionRow[];
  mentorshipProfiles: MentorshipProfileRow[];
  mentorshipMeetings: MentorshipMeetingRow[];
  mentorshipTasks: MentorshipTaskRow[];
  strategicItems: StrategicWorkspaceRow[];
  agendaBlocks: AgendaBlockRow[];
}

export interface SafeScheduledSession {
  first_name: string;
  start_time: string;
  end_time: string;
  type: string;
  status: string;
}

export interface CancellationReasonSummary {
  actor: "cliente" | "estudio" | "nao_informado";
  reason: string;
  count: number;
  lost_value: number;
}

function roundCurrency(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function formatCurrencyBrl(value: number): string {
  return `R$ ${roundCurrency(value).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatMinutesLabel(totalMinutes: number): string {
  if (totalMinutes <= 0) return "0h";
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins}m`;
}

function computeDurationMinutes(startTime?: string | null, endTime?: string | null): number {
  if (!startTime || !endTime) return 0;
  const [sH, sM] = startTime.split(":").map(Number);
  const [eH, eM] = endTime.split(":").map(Number);
  if (Number.isNaN(sH) || Number.isNaN(eH)) return 0;
  let duration = eH * 60 + (eM || 0) - (sH * 60 + (sM || 0));
  if (duration < 0) duration += 24 * 60;
  return duration;
}

function resolveReferenceDates(dataset: StudioDataset, requestedDate?: string) {
  const defaultDates = getBrazilDateParts(dataset.generatedAt);
  const normalizedRequested = normalizeDateToIso(requestedDate);
  const refDate = normalizedRequested || defaultDates.today;
  return {
    today: refDate,
    tomorrow: addDaysToIsoDate(refDate, 1),
    month: refDate.slice(0, 7),
    year: Number(refDate.slice(0, 4)),
    timestampBrt: defaultDates.timestampBrt,
  };
}

function buildCancellationSummary(appointments: AppointmentRow[]) {
  const cancelled = appointments.filter((a) => a.status === "Cancelado");
  const reasonMap = new Map<string, CancellationReasonSummary>();
  let byClient = 0;
  let byStudio = 0;
  let unclassified = 0;
  let totalLostValue = 0;

  for (const appt of cancelled) {
    const actor: "cliente" | "estudio" | "nao_informado" =
      appt.cancelled_by === "cliente"
        ? "cliente"
        : appt.cancelled_by === "estudio"
        ? "estudio"
        : "nao_informado";

    if (actor === "cliente") byClient++;
    else if (actor === "estudio") byStudio++;
    else unclassified++;

    const value = Number(appt.value || 0);
    totalLostValue += value;

    const reason = sanitizeFreeText(appt.cancellation_reason, 60) || "Sem motivo registrado";
    const key = `${actor}::${reason}`;
    const existing = reasonMap.get(key);
    if (existing) {
      existing.count += 1;
      existing.lost_value = roundCurrency(existing.lost_value + value);
    } else {
      reasonMap.set(key, {
        actor,
        reason,
        count: 1,
        lost_value: roundCurrency(value),
      });
    }
  }

  const reasons = Array.from(reasonMap.values()).sort((a, b) => b.count - a.count);
  const topClassified = reasons.find((r) => r.actor !== "nao_informado");

  return {
    total_cancelled: cancelled.length,
    by_client: byClient,
    by_studio: byStudio,
    unclassified,
    lost_value: roundCurrency(totalLostValue),
    top_reason: topClassified ? `${topClassified.reason} (${topClassified.count}x)` : null,
    reasons: reasons.slice(0, 8),
  };
}

function mapSessionsForDate(
  appointments: AppointmentRow[],
  targetDate: string,
  clientById: Map<string, ClientRow>
): { active: SafeScheduledSession[]; cancelledCount: number } {
  const dayAppts = appointments.filter((a) => normalizeDateToIso(a.date) === targetDate);
  const cancelledCount = dayAppts.filter((a) => a.status === "Cancelado").length;
  const activeAppts = dayAppts
    .filter((a) => a.status !== "Cancelado" && a.status !== "Oferecido")
    .sort((a, b) => (a.start_time || "").localeCompare(b.start_time || ""));

  const namedInputs = activeAppts
    .map((a) => (a.client_id ? clientById.get(a.client_id) : undefined))
    .filter((c): c is ClientRow => Boolean(c));
  const safeNameMap = buildSafeClientNameMap(namedInputs);

  const active = activeAppts.map((a) => ({
    first_name: (a.client_id && safeNameMap.get(a.client_id)) || "Cliente",
    start_time: sanitizeFreeText(a.start_time, 10) || "—",
    end_time: sanitizeFreeText(a.end_time, 10) || "—",
    type: sanitizeFreeText(a.type, 40) || "Sessão",
    status: sanitizeFreeText(a.status, 30) || "Agendado",
  }));

  return { active, cancelledCount };
}

export function buildClientsSummary(dataset: StudioDataset, options: { date?: string } = {}) {
  const dates = resolveReferenceDates(dataset, options.date);
  const byStatus: Record<string, number> = {};
  let newToday = 0;
  let newThisMonth = 0;
  let waitlistCount = 0;
  let studentsCount = 0;
  let barterCount = 0;

  for (const client of dataset.clients) {
    const statusKey = sanitizeFreeText(client.status, 40) || "Sem status";
    byStatus[statusKey] = (byStatus[statusKey] || 0) + 1;

    const createdDate = normalizeDateToIso(client.created_at);
    if (createdDate === dates.today) newToday++;
    if (createdDate && createdDate.startsWith(dates.month)) newThisMonth++;
    if (client.is_waitlist) waitlistCount++;
    if (client.is_student) studentsCount++;
    if (client.is_barter) barterCount++;
  }

  return {
    reference_date: dates.today,
    reference_month: dates.month,
    total_clients: dataset.clients.length,
    new_today: newToday,
    new_this_month: newThisMonth,
    waitlist_count: waitlistCount,
    students_count: studentsCount,
    barter_count: barterCount,
    by_status: byStatus,
  };
}

export function buildScheduleOverview(
  dataset: StudioDataset,
  options: { date?: string; days?: number } = {}
) {
  const dates = resolveReferenceDates(dataset, options.date);
  const horizonDays = Math.min(14, Math.max(1, Math.floor(options.days ?? 7)));
  const clientById = new Map(dataset.clients.map((c) => [c.id, c]));

  const todayList = mapSessionsForDate(dataset.appointments, dates.today, clientById);
  const tomorrowList = mapSessionsForDate(dataset.appointments, dates.tomorrow, clientById);

  const nextDaysEnd = addDaysToIsoDate(dates.today, horizonDays);
  const upcomingByDay: Array<{
    date: string;
    date_br: string;
    count: number;
    clients: SafeScheduledSession[];
  }> = [];

  for (let offset = 0; offset <= horizonDays; offset++) {
    const targetDate = addDaysToIsoDate(dates.today, offset);
    const dayData = mapSessionsForDate(dataset.appointments, targetDate, clientById);
    if (dayData.active.length > 0) {
      upcomingByDay.push({
        date: targetDate,
        date_br: formatIsoDateBr(targetDate),
        count: dayData.active.length,
        clients: dayData.active,
      });
    }
  }

  const monthAppts = dataset.appointments.filter((a) => {
    const d = normalizeDateToIso(a.date);
    return d ? d.startsWith(dates.month) : false;
  });
  const monthActive = monthAppts.filter((a) => a.status !== "Cancelado" && a.status !== "Oferecido");
  const monthConfirmed = monthAppts.filter(
    (a) => a.status === "Confirmado" || a.status === "Agendado"
  );
  const monthCompleted = monthAppts.filter((a) => a.status === "Concluído");
  const monthToReschedule = monthAppts.filter((a) => a.status === "Para Remarcar");

  const pendingReceivables = dataset.appointments
    .filter((a) => a.status === "Agendado" || a.status === "Confirmado")
    .reduce((acc, a) => acc + Number(a.value || 0), 0);

  let totalMinutesAllTime = 0;
  let durationCount = 0;
  const allNonCancelled = dataset.appointments.filter((a) => a.status !== "Cancelado" && a.status !== "Oferecido");
  for (const appt of allNonCancelled) {
    const mins = computeDurationMinutes(appt.start_time, appt.end_time);
    if (mins > 0) {
      totalMinutesAllTime += mins;
      durationCount++;
    }
  }
  const avgMinutes = durationCount > 0 ? Math.round(totalMinutesAllTime / durationCount) : 0;

  const clientNameById = new Map(dataset.clients.map((c) => [c.id, c.name]));
  const pendingAnamnesis: Array<{ first_name: string; date: string; required_kind: string; reason: string }> = [];
  const seenPending = new Set<string>();
  for (const appt of dataset.appointments) {
    const d = normalizeDateToIso(appt.date);
    if (!d || appt.status === "Cancelado" || appt.status === "Oferecido" || appt.status === "Para Remarcar" || !appt.client_id) continue;
    if (d < dates.today || d > nextDaysEnd || seenPending.has(appt.client_id)) continue;
    const subs = dataset.anamnesis.filter((a) => a.client_id === appt.client_id)
      .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    const lastFull = subs.find((a) => a.kind === "full" || !a.kind);
    const lastRelevant = subs.find((a) => a.kind === "full" || a.kind === "intermediate" || !a.kind);
    let requiredKind: string | null = null;
    let reason = "";
    if (!lastFull) { requiredKind = "full"; reason = "primeira ficha completa"; }
    else {
      const days = lastRelevant?.created_at ? Math.floor((Date.now() - +new Date(lastRelevant.created_at)) / 86400000) : 999;
      if (days > 180) { requiredKind = "full"; reason = "retorno apos mais de 6 meses"; }
      else if (days >= 90) { requiredKind = "intermediate"; reason = "pausa de 90 dias a 6 meses"; }
      else if (!subs.some((a) => a.kind === "quick" && a.appointment_id === appt.id)) {
        requiredKind = "quick"; reason = "confirmacao rapida da sessao";
      }
    }
    if (requiredKind) {
      seenPending.add(appt.client_id);
      pendingAnamnesis.push({
        first_name: String(clientNameById.get(appt.client_id) || "Cliente").split(/\s+/)[0],
        date: d, required_kind: requiredKind, reason,
      });
    }
  }

  return {
    reference_date: dates.today,
    reference_date_br: formatIsoDateBr(dates.today),
    tomorrow_date: dates.tomorrow,
    tomorrow_date_br: formatIsoDateBr(dates.tomorrow),
    today: {
      count: todayList.active.length,
      cancelled_count: todayList.cancelledCount,
      clients: todayList.active,
    },
    tomorrow: {
      count: tomorrowList.active.length,
      cancelled_count: tomorrowList.cancelledCount,
      clients: tomorrowList.active,
    },
    upcoming_window_days: horizonDays,
    upcoming_by_day: upcomingByDay,
    pending_anamnesis_next_window_count: pendingAnamnesis.length,
    pending_anamnesis_next_window: pendingAnamnesis,
    month_summary: {
      month: dates.month,
      total_active_appointments: monthActive.length,
      confirmed_or_scheduled: monthConfirmed.length,
      completed: monthCompleted.length,
      to_reschedule: monthToReschedule.length,
      cancellation_analytics: buildCancellationSummary(monthAppts),
    },
    all_time: {
      total_non_cancelled_appointments: allNonCancelled.length,
      pending_receivables_agenda: roundCurrency(pendingReceivables),
      total_tattooed_hours_label: formatMinutesLabel(totalMinutesAllTime),
      avg_session_duration_label: formatMinutesLabel(avgMinutes),
    },
  };
}

export function buildFinancialSummary(
  dataset: StudioDataset,
  options: { month?: string; year?: number; date?: string } = {}
) {
  const dates = resolveReferenceDates(dataset, options.date);
  const targetMonth =
    options.month && /^\d{4}-\d{2}$/.test(options.month.trim())
      ? options.month.trim()
      : dates.month;
  const targetYear = options.year ? Number(options.year) : Number(targetMonth.slice(0, 4));
  const yearPrefix = `${targetYear}-`;

  let todayIncome = 0;
  let todayExpense = 0;
  let todayCount = 0;

  let monthIncome = 0;
  let monthExpense = 0;
  let monthDeductibleExpense = 0;
  let monthCount = 0;
  const incomeByCategory: Record<string, number> = {};

  let yearIncome = 0;
  let yearExpense = 0;

  for (const tx of dataset.financials) {
    const txDate = normalizeDateToIso(tx.date);
    if (!txDate) continue;
    const val = Number(tx.value || 0);
    const isIncome = tx.type === "entrada";
    const isExpense = tx.type === "saida";

    if (txDate === dates.today) {
      todayCount++;
      if (isIncome) todayIncome += val;
      if (isExpense) todayExpense += val;
    }

    if (txDate.startsWith(targetMonth)) {
      monthCount++;
      if (isIncome) {
        monthIncome += val;
        const cat = sanitizeFreeText(tx.category, 30) || "outros";
        incomeByCategory[cat] = roundCurrency((incomeByCategory[cat] || 0) + val);
      } else if (isExpense) {
        monthExpense += val;
        if (tx.is_deductible) monthDeductibleExpense += val;
      }
    }

    if (txDate.startsWith(yearPrefix)) {
      if (isIncome) yearIncome += val;
      if (isExpense) yearExpense += val;
    }
  }

  const pendingReceivables = dataset.appointments
    .filter((a) => a.status === "Agendado" || a.status === "Confirmado")
    .reduce((acc, a) => acc + Number(a.value || 0), 0);

  return {
    reference_date: dates.today,
    target_month: targetMonth,
    target_year: targetYear,
    today: {
      income: roundCurrency(todayIncome),
      expense: roundCurrency(todayExpense),
      net: roundCurrency(todayIncome - todayExpense),
      transactions_count: todayCount,
    },
    month: {
      income: roundCurrency(monthIncome),
      expense: roundCurrency(monthExpense),
      net: roundCurrency(monthIncome - monthExpense),
      deductible_expenses: roundCurrency(monthDeductibleExpense),
      transactions_count: monthCount,
      income_by_category: incomeByCategory,
    },
    year: {
      income: roundCurrency(yearIncome),
      expense: roundCurrency(yearExpense),
      net: roundCurrency(yearIncome - yearExpense),
    },
    pending_receivables_agenda: roundCurrency(pendingReceivables),
  };
}

export function buildInventoryAlerts(dataset: StudioDataset, options: { date?: string } = {}) {
  const dates = resolveReferenceDates(dataset, options.date);
  const in30Days = addDaysToIsoDate(dates.today, 30);

  const lowStockItems: Array<{
    name: string;
    category: string;
    quantity: number;
    min_quantity: number;
    unit: string;
  }> = [];
  const expiredItems: Array<{ name: string; expiration_date: string }> = [];
  const expiringItems: Array<{ name: string; expiration_date: string }> = [];

  let totalStockCostValue = 0;
  let sellableCount = 0;

  for (const item of dataset.inventoryItems) {
    const qty = Number(item.quantity || 0);
    const minQty = Number(item.min_quantity || 0);
    const unitCost = Number(item.unit_cost || 0);
    totalStockCostValue += qty * unitCost;
    if (item.is_sellable) sellableCount++;

    const safeName = sanitizeFreeText(item.name, 60) || "Item";
    const safeCategory = sanitizeFreeText(item.category, 40) || "Outros";
    const safeUnit = sanitizeFreeText(item.unit, 15) || "un";

    if (qty <= minQty) {
      lowStockItems.push({
        name: safeName,
        category: safeCategory,
        quantity: qty,
        min_quantity: minQty,
        unit: safeUnit,
      });
    }

    const expDate = normalizeDateToIso(item.expiration_date);
    if (expDate) {
      if (expDate < dates.today) {
        expiredItems.push({ name: safeName, expiration_date: expDate });
      } else if (expDate <= in30Days) {
        expiringItems.push({ name: safeName, expiration_date: expDate });
      }
    }
  }

  return {
    reference_date: dates.today,
    total_items: dataset.inventoryItems.length,
    sellable_items_count: sellableCount,
    total_stock_cost_value: roundCurrency(totalStockCostValue),
    low_stock_count: lowStockItems.length,
    low_stock_items: lowStockItems.slice(0, 15),
    expired_count: expiredItems.length,
    expired_items: expiredItems.slice(0, 15),
    expiring_30d_count: expiringItems.length,
    expiring_30d_items: expiringItems.slice(0, 15),
  };
}

export function buildCoursesAndMentorshipSummary(
  dataset: StudioDataset,
  options: { date?: string } = {}
) {
  const dates = resolveReferenceDates(dataset, options.date);
  const next7Days = addDaysToIsoDate(dates.today, 7);
  const clientById = new Map(dataset.clients.map((c) => [c.id, c]));

  const upcomingClasses = dataset.courseClasses.filter((cls) => {
    const d = normalizeDateToIso(cls.class_date);
    return d ? d >= dates.today : false;
  });

  const contentByStage: Record<string, number> = {};
  for (const prod of dataset.contentProductions) {
    const stage = sanitizeFreeText(prod.stage, 30) || "Ideia";
    contentByStage[stage] = (contentByStage[stage] || 0) + 1;
  }

  const activeMentees = dataset.mentorshipProfiles.filter(
    (p) => (p.status || "Ativo") === "Ativo"
  ).length;

  let pendingTasks = 0;
  let overdueTasks = 0;
  for (const task of dataset.mentorshipTasks) {
    const isPending = task.status === "Pendente" || task.status === "Em Execução";
    if (!isPending) continue;
    pendingTasks++;
    const due = normalizeDateToIso(task.due_date);
    if (due && due < dates.today) overdueTasks++;
  }

  const meetingsThisMonth = dataset.mentorshipMeetings.filter((m) => {
    const d = normalizeDateToIso(m.date);
    return d ? d.startsWith(dates.month) : false;
  }).length;

  const upcomingMeetingsRaw = dataset.mentorshipMeetings
    .filter((m) => {
      const d = normalizeDateToIso(m.date);
      return d ? d >= dates.today && d <= next7Days : false;
    })
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));

  const menteeNamedInputs = upcomingMeetingsRaw
    .map((m) => clientById.get(m.client_id))
    .filter((c): c is ClientRow => Boolean(c));
  const safeMenteeNames = buildSafeClientNameMap(menteeNamedInputs);

  const upcomingMeetings = upcomingMeetingsRaw.slice(0, 10).map((m) => ({
    mentee_first_name: safeMenteeNames.get(m.client_id) || "Mentorado",
    date: normalizeDateToIso(m.date) || m.date,
    start_time: sanitizeFreeText(m.start_time, 10) || "—",
    status: sanitizeFreeText(m.status, 25) || "Agendado",
  }));

  return {
    reference_date: dates.today,
    courses: {
      total_courses: dataset.courses.length,
      total_modules: dataset.courseModules.length,
      total_classes: dataset.courseClasses.length,
      upcoming_classes_count: upcomingClasses.length,
      enrolled_students_count: dataset.courseStudents.length,
      content_productions_total: dataset.contentProductions.length,
      content_by_stage: contentByStage,
    },
    mentorship: {
      total_mentees: dataset.mentorshipProfiles.length,
      active_mentees: activeMentees,
      pending_tasks_count: pendingTasks,
      overdue_tasks_count: overdueTasks,
      meetings_this_month: meetingsThisMonth,
      upcoming_meetings_next_7d: upcomingMeetings,
    },
  };
}

export function buildStrategySummary(dataset: StudioDataset, options: { date?: string } = {}) {
  const dates = resolveReferenceDates(dataset, options.date);
  const next7Days = addDaysToIsoDate(dates.today, 7);
  const fin = buildFinancialSummary(dataset, { date: dates.today });

  const kpiConfig = dataset.strategicItems.find((i) => i.item_type === "kpi_config");
  const monthlyGoal = Number(kpiConfig?.target_value || 25000);
  const annualGoal = Number(kpiConfig?.current_value || 300000);

  const activeProjects = dataset.strategicItems.filter(
    (i) => i.item_type === "project" && (i.status || "Ativo") === "Ativo"
  );
  const activeGoals = dataset.strategicItems.filter(
    (i) => i.item_type !== "kpi_config" && i.item_type !== "project" && (i.status || "Ativo") === "Ativo"
  );

  const upcomingBlocks = dataset.agendaBlocks
    .filter((b) => {
      const d = normalizeDateToIso(b.date);
      return d ? d >= dates.today && d <= next7Days : false;
    })
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""))
    .slice(0, 10)
    .map((b) => ({
      title: sanitizeFreeText(b.title, 60) || "Bloqueio",
      date: normalizeDateToIso(b.date) || b.date,
      all_day: Boolean(b.all_day),
      start_time: sanitizeFreeText(b.start_time, 10) || null,
      end_time: sanitizeFreeText(b.end_time, 10) || null,
    }));

  return {
    reference_date: dates.today,
    monthly_revenue_goal: roundCurrency(monthlyGoal),
    monthly_revenue_actual: fin.month.income,
    monthly_goal_progress_pct: monthlyGoal > 0 ? Math.round((fin.month.income / monthlyGoal) * 100) : 0,
    annual_revenue_goal: roundCurrency(annualGoal),
    annual_revenue_actual: fin.year.income,
    annual_goal_progress_pct: annualGoal > 0 ? Math.round((fin.year.income / annualGoal) * 100) : 0,
    active_projects_count: activeProjects.length,
    active_items_count: activeGoals.length,
    upcoming_blocks_next_7d: upcomingBlocks,
  };
}

export function buildDailyBriefing(dataset: StudioDataset, options: { date?: string } = {}) {
  const dates = resolveReferenceDates(dataset, options.date);
  const clients = buildClientsSummary(dataset, { date: dates.today });
  const schedule = buildScheduleOverview(dataset, { date: dates.today, days: 7 });
  const financial = buildFinancialSummary(dataset, { date: dates.today });
  const inventory = buildInventoryAlerts(dataset, { date: dates.today });
  const coursesAndMentorship = buildCoursesAndMentorshipSummary(dataset, { date: dates.today });
  const strategy = buildStrategySummary(dataset, { date: dates.today });

  const briefingData = {
    privacy_notice:
      "Somente totais agregados e primeiro nome dos clientes agendados. Nenhum CPF, telefone, e-mail, anamnese ou dado sensível é exposto.",
    timezone: "America/Sao_Paulo",
    generated_at_brt: dates.timestampBrt,
    reference_date: dates.today,
    reference_date_br: formatIsoDateBr(dates.today),
    tomorrow_date: dates.tomorrow,
    tomorrow_date_br: formatIsoDateBr(dates.tomorrow),
    clients,
    agenda: schedule,
    financial,
    inventory,
    courses: coursesAndMentorship.courses,
    mentorship: coursesAndMentorship.mentorship,
    strategy,
  };

  return {
    ...briefingData,
    human_summary_ptbr: buildHumanSummaryPtBr(briefingData),
  };
}

function formatNameListPtBr(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} e ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

export function buildHumanSummaryPtBr(briefing: {
  reference_date_br: string;
  tomorrow_date_br: string;
  clients: ReturnType<typeof buildClientsSummary>;
  agenda: ReturnType<typeof buildScheduleOverview>;
  financial: ReturnType<typeof buildFinancialSummary>;
  inventory: ReturnType<typeof buildInventoryAlerts>;
  courses: ReturnType<typeof buildCoursesAndMentorshipSummary>["courses"];
  mentorship: ReturnType<typeof buildCoursesAndMentorshipSummary>["mentorship"];
  strategy: ReturnType<typeof buildStrategySummary>;
}): string {
  const todayNames = briefing.agenda.today.clients.map(
    (c) => `${c.first_name} (${c.start_time})`
  );
  const tomorrowNames = briefing.agenda.tomorrow.clients.map(
    (c) => `${c.first_name} (${c.start_time})`
  );

  const lines: string[] = [
    `Resumo Noxus Luizart — ${briefing.reference_date_br}`,
    `• Clientes: ${briefing.clients.total_clients} cadastrados no total (${briefing.clients.new_today} novos hoje, ${briefing.clients.new_this_month} no mês, ${briefing.clients.waitlist_count} na fila de espera).`,
    `• Financeiro Hoje: Entradas ${formatCurrencyBrl(briefing.financial.today.income)} | Saídas ${formatCurrencyBrl(briefing.financial.today.expense)} | Saldo ${formatCurrencyBrl(briefing.financial.today.net)}.`,
    `• Financeiro do Mês: Entradas ${formatCurrencyBrl(briefing.financial.month.income)} | Saídas ${formatCurrencyBrl(briefing.financial.month.expense)} | Lucro ${formatCurrencyBrl(briefing.financial.month.net)} | A receber na agenda ${formatCurrencyBrl(briefing.financial.pending_receivables_agenda)}.`,
    `• Agenda Hoje: ${briefing.agenda.today.count} cliente(s)${todayNames.length > 0 ? ` — ${formatNameListPtBr(todayNames)}` : ""}.`,
    `• Agenda Amanhã (${briefing.tomorrow_date_br}): ${briefing.agenda.tomorrow.count} cliente(s)${tomorrowNames.length > 0 ? ` — ${formatNameListPtBr(tomorrowNames)}` : ""}.`,
    `• Agenda do Mês: ${briefing.agenda.month_summary.total_active_appointments} agendamento(s) ativo(s) (${briefing.agenda.month_summary.completed} concluído(s), ${briefing.agenda.month_summary.confirmed_or_scheduled} confirmado(s)/agendado(s), ${briefing.agenda.month_summary.to_reschedule} para remarcar) e ${briefing.agenda.month_summary.cancellation_analytics.total_cancelled} cancelamento(s).`,
    `• Estoque: ${briefing.inventory.low_stock_count} item(ns) com estoque baixo, ${briefing.inventory.expiring_30d_count} vencendo em 30 dias e ${briefing.inventory.expired_count} vencido(s).`,
    `• Cursos & Mentorias: ${briefing.courses.total_courses} curso(s), ${briefing.courses.enrolled_students_count} aluno(s), ${briefing.mentorship.active_mentees} mentorado(s) ativo(s) e ${briefing.mentorship.pending_tasks_count} tarefa(s) pendente(s).`,
    `• Meta Mensal (QG): ${briefing.strategy.monthly_goal_progress_pct}% atingida (${formatCurrencyBrl(briefing.strategy.monthly_revenue_actual)} de ${formatCurrencyBrl(briefing.strategy.monthly_revenue_goal)}).`,
  ];

  if (briefing.agenda.pending_anamnesis_next_window_count > 0) {
    lines.push(
      `• Alerta Anamnese (so status, sem dados de saude): ${briefing.agenda.pending_anamnesis_next_window.map((a: any) => `${a.first_name} ${a.date} ${a.required_kind}`).join("; ")}.`
    );
  }

  return lines.join("\n");
}

export interface SupabaseLikeQueryResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

export interface SupabaseLikeClient {
  from: (table: string) => {
    select: (columns: string) => Promise<SupabaseLikeQueryResult<Record<string, unknown>>>;
  };
}

/**
 * Fetches all read-only data from schema `luizart` with explicit column whitelists.
 * NEVER uses `select("*")` on tables containing personal contact, document, or clinical info.
 */
export async function fetchStudioDataset(
  supabaseAdmin: SupabaseLikeClient
): Promise<StudioDataset> {
  const [
    clientsRes,
    apptsRes,
    finsRes,
    anamnesisRes,
    inventoryRes,
    coursesRes,
    modulesRes,
    classesRes,
    studentsRes,
    productionsRes,
    mentorshipProfilesRes,
    mentorshipMeetingsRes,
    mentorshipTasksRes,
    strategicRes,
    blocksRes,
  ] = await Promise.all([
    supabaseAdmin
      .from("clientes")
      .select("id, name, status, is_student, is_barter, is_waitlist, created_at"),
    supabaseAdmin
      .from("appointments")
      .select(
        "id, date, start_time, end_time, status, type, value, cancelled_by, cancellation_reason, cancelled_at, client_id"
      ),
    supabaseAdmin
      .from("financial_transactions")
      .select("id, value, date, type, status, category, is_deductible"),
    supabaseAdmin.from("anamnesis_submissions").select("client_id, kind, created_at, journey_id, appointment_id"),
    supabaseAdmin
      .from("inventory_items")
      .select("id, name, category, unit, quantity, min_quantity, unit_cost, expiration_date, is_sellable, sale_price"),
    supabaseAdmin.from("courses").select("id, name, is_paid, base_price"),
    supabaseAdmin.from("course_modules").select("id"),
    supabaseAdmin.from("course_classes").select("id, course_id, class_date, max_capacity"),
    supabaseAdmin.from("course_students").select("id, class_id, is_checked_in"),
    supabaseAdmin.from("content_productions").select("id, stage, category"),
    supabaseAdmin.from("mentorship_profiles").select("client_id, status"),
    supabaseAdmin.from("mentorship_meetings").select("client_id, date, start_time, status"),
    supabaseAdmin.from("mentorship_tasks").select("status, due_date"),
    supabaseAdmin
      .from("strategic_workspace")
      .select("item_type, title, status, horizon, target_value, current_value"),
    supabaseAdmin.from("agenda_blocks").select("title, date, start_time, end_time, all_day"),
  ]);

  const errors = [
    clientsRes.error,
    apptsRes.error,
    finsRes.error,
    anamnesisRes.error,
    inventoryRes.error,
  ].filter(Boolean);

  if (errors.length > 0) {
    throw new Error(errors[0]?.message || "Falha ao consultar dados do estúdio");
  }

  return {
    generatedAt: new Date(),
    clients: (clientsRes.data || []) as unknown as ClientRow[],
    appointments: (apptsRes.data || []) as unknown as AppointmentRow[],
    financials: (finsRes.data || []) as unknown as FinancialRow[],
    anamnesis: (anamnesisRes.data || []) as unknown as AnamnesisRow[],
    inventoryItems: (inventoryRes.data || []) as unknown as InventoryItemRow[],
    courses: (coursesRes.data || []) as unknown as CourseRow[],
    courseModules: (modulesRes.data || []) as unknown as CourseModuleRow[],
    courseClasses: (classesRes.data || []) as unknown as CourseClassRow[],
    courseStudents: (studentsRes.data || []) as unknown as CourseStudentRow[],
    contentProductions: (productionsRes.data || []) as unknown as ContentProductionRow[],
    mentorshipProfiles: (mentorshipProfilesRes.data || []) as unknown as MentorshipProfileRow[],
    mentorshipMeetings: (mentorshipMeetingsRes.data || []) as unknown as MentorshipMeetingRow[],
    mentorshipTasks: (mentorshipTasksRes.data || []) as unknown as MentorshipTaskRow[],
    strategicItems: (strategicRes.data || []) as unknown as StrategicWorkspaceRow[],
    agendaBlocks: (blocksRes.data || []) as unknown as AgendaBlockRow[],
  };
}
