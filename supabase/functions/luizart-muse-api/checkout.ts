import {
  buildSafeClientNameMap,
  getBrazilDateParts,
  normalizeDateToIso,
  sanitizeFreeText,
} from "./privacy.ts";
import type {
  AgendaBlockRow,
  AppointmentRow,
  ClientRow,
  InventoryItemRow,
} from "./reports.ts";

export const VALID_CHECKOUT_STATUSES = [
  "Recebido",
  "Permuta",
  "Apenas Consulta",
  "Para Remarcar",
  "Cancelado",
] as const;

export type CheckoutStatus = (typeof VALID_CHECKOUT_STATUSES)[number];

export const VALID_PAYMENT_METHODS = [
  "Pix",
  "Dinheiro",
  "Cartão de Crédito",
  "Cartão de Débito",
] as const;

export type PaymentMethod = (typeof VALID_PAYMENT_METHODS)[number];

export const CLIENT_CANCELLATION_REASONS = [
  "Imprevisto pessoal",
  "Saúde",
  "Financeiro",
  "Não compareceu",
  "Sem retorno",
  "Desistência",
  "Outro",
] as const;

export const STUDIO_CANCELLATION_REASONS = [
  "Imprevisto / Saúde",
  "Conflito de agenda",
  "Falta de sinal",
  "Projeto inviável",
  "Outro",
] as const;

export interface CheckoutAppointmentDetails extends AppointmentRow {
  deposit?: number | null;
  credit_applied?: number | null;
  additional_products?: unknown;
  drive_link?: string | null;
}

export interface CheckoutClientDetails extends ClientRow {
  barter_description?: string | null;
  barter_balance?: number | null;
  barter_history?: unknown;
  fixed_session_value?: number | null;
}

export interface CheckoutInventoryDetails extends InventoryItemRow {
  batch_number?: string | null;
}

export interface CheckoutProductInput {
  item_id?: string;
  product_name?: string;
  quantity: number;
}

export interface ResolvedCheckoutProduct {
  item_id: string;
  name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  unit_cost: number;
  previous_quantity: number;
  new_quantity: number;
  batch_number: string;
  expiration_date: string | null;
}

export interface CheckoutDatabaseAdapter {
  getAppointmentById(id: string): Promise<CheckoutAppointmentDetails | null>;
  getClientById(id: string): Promise<CheckoutClientDetails | null>;
  findClientsByName(name: string): Promise<CheckoutClientDetails[]>;
  getAppointmentsByDate(date: string): Promise<CheckoutAppointmentDetails[]>;
  getAgendaBlocksByDate(date: string): Promise<AgendaBlockRow[]>;
  getInventoryItems(): Promise<CheckoutInventoryDetails[]>;
  hasFinalSessionFinancialForAppointment(appointmentId: string): Promise<boolean>;
  updateAppointment(id: string, fields: Record<string, unknown>): Promise<void>;
  insertAppointment(fields: Record<string, unknown>): Promise<string | null>;
  updateMentorshipMeetingByAppointment(
    appointmentId: string,
    fields: Record<string, unknown>
  ): Promise<void>;
  insertFinancialTransaction(fields: Record<string, unknown>): Promise<string | null>;
  updateClientBarter(clientId: string, fields: Record<string, unknown>): Promise<void>;
  updateClientFixedValue(clientId: string, value: number | null): Promise<void>;
  listClientsWithFixedValue(): Promise<CheckoutClientDetails[]>;
  listAvailableClientCredits(): Promise<
    Array<{ client_id: string; remaining_amount: number; client_name: string }>
  >;
  updateInventoryQuantity(itemId: string, quantity: number, updatedAt: string): Promise<void>;
  insertInventoryMovement(fields: Record<string, unknown>): Promise<void>;
  insertCardReceivables?(rows: Array<Record<string, unknown>>): Promise<void>;
  listCardReceivables?(): Promise<Array<Record<string, unknown>>>;
  settleDueCardReceivables?(today: string): Promise<number>;
}

/**
 * Distinguishes an actual final session checkout transaction from a booking deposit ("Sinal")
 * or additional product sale, including legacy rows where `category` may be null.
 */
export function isFinalSessionTransaction(tx: {
  type?: string | null;
  category?: string | null;
  description?: string | null;
}): boolean {
  if (tx.type && tx.type !== "entrada") return false;
  const cat = (tx.category || "").trim().toLowerCase();
  if (cat === "sinal" || cat === "produto" || cat === "credito") return false;
  if (cat === "tatuagem" || cat === "mentoria") return true;

  const desc = (tx.description || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  if (/\bsinal\b|sinal de/.test(desc)) return false;
  if (desc.startsWith("produtos adicionais")) return false;
  return /sessao/.test(desc);
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

export function validateSafeHttpsLink(raw: unknown): string {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return "";
  }
  const trimmed = String(raw).trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Link do comprovante inválido. Informe uma URL https:// válida.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Por segurança, o link do comprovante deve usar HTTPS.");
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.")
  ) {
    throw new Error("Host inválido para link do comprovante.");
  }

  return trimmed.slice(0, 500);
}

export function validateTimeHm(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  return match ? `${match[1]}:${match[2]}` : null;
}

function toMinutes(timeHm: string): number {
  const [h, m] = timeHm.split(":").map(Number);
  return h * 60 + m;
}

function minutesToTimeHm(totalMinutes: number): string {
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = String(Math.floor(wrapped / 60)).padStart(2, "0");
  const m = String(wrapped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

export function intervalsOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const sA = toMinutes(startA);
  const eA = toMinutes(endA);
  const sB = toMinutes(startB);
  const eB = toMinutes(endB);
  return sA < eB && sB < eA;
}

export function validateCancellationFields(input: {
  cancelled_by?: string;
  cancellation_reason?: string;
  cancellation_notes?: string;
}): {
  cancelled_by: "cliente" | "estudio";
  cancellation_reason: string;
  cancellation_notes: string | null;
} {
  const actor = input.cancelled_by;
  if (actor !== "cliente" && actor !== "estudio") {
    throw new Error("Informe quem cancelou a sessão: 'cliente' ou 'estudio'.");
  }

  const reason = (input.cancellation_reason || "").trim();
  if (!reason) {
    throw new Error("Selecione ou informe o motivo do cancelamento.");
  }

  const notes = (input.cancellation_notes || "").trim();
  if (reason === "Outro" && !notes) {
    throw new Error("Quando o motivo for 'Outro', descreva a observação do cancelamento.");
  }

  return {
    cancelled_by: actor,
    cancellation_reason: sanitizeFreeText(reason, 80),
    cancellation_notes: notes ? sanitizeFreeText(notes, 200) : null,
  };
}

export interface PreviewSessionItem {
  appointment_id: string;
  first_name: string;
  date: string;
  start_time: string;
  end_time: string;
  type: string;
  status: string;
  total_value: number;
  deposit: number;
  credit_applied: number;
  remaining_value: number;
  is_barter: boolean;
  barter_description: string;
  barter_balance: number;
  already_checked_out: boolean;
  drive_link_saved: boolean;
}

export function buildAppointmentCheckoutPreview(params: {
  date?: string;
  clients: CheckoutClientDetails[];
  appointments: CheckoutAppointmentDetails[];
  inventoryItems: CheckoutInventoryDetails[];
  now?: Date;
}) {
  const defaultDates = getBrazilDateParts(params.now);
  const refDate = normalizeDateToIso(params.date) || defaultDates.today;

  const clientMap = new Map(params.clients.map((c) => [c.id, c]));
  const dayAppts = params.appointments
    .filter((a) => normalizeDateToIso(a.date) === refDate)
    .sort((a, b) => (a.start_time || "").localeCompare(b.start_time || ""));

  const namedInputs = dayAppts
    .map((a) => (a.client_id ? clientMap.get(a.client_id) : undefined))
    .filter((c): c is CheckoutClientDetails => Boolean(c));
  const safeNameMap = buildSafeClientNameMap(namedInputs);

  const sessions: PreviewSessionItem[] = dayAppts.map((appt) => {
    const client = appt.client_id ? clientMap.get(appt.client_id) : undefined;
    const totalVal = Number(appt.value || 0);
    const depositVal = Number(appt.deposit || 0);
    const creditAppliedVal = Number(appt.credit_applied || 0);
    return {
      appointment_id: appt.id,
      first_name: (appt.client_id && safeNameMap.get(appt.client_id)) || "Cliente",
      date: refDate,
      start_time: sanitizeFreeText(appt.start_time, 10) || "—",
      end_time: sanitizeFreeText(appt.end_time, 10) || "—",
      type: sanitizeFreeText(appt.type, 40) || "Tatuagem",
      status: sanitizeFreeText(appt.status, 30) || "Agendado",
      total_value: totalVal,
      deposit: depositVal,
      credit_applied: creditAppliedVal,
      remaining_value: Math.max(
        0,
        Number((totalVal - depositVal - creditAppliedVal).toFixed(2))
      ),
      is_barter: Boolean(client?.is_barter),
      barter_description: sanitizeFreeText(client?.barter_description, 60),
      barter_balance: Number(client?.barter_balance || 0),
      already_checked_out: appt.status === "Concluído",
      drive_link_saved: Boolean(appt.drive_link),
    };
  });

  const sellableProducts = params.inventoryItems
    .filter((item) => Boolean(item.is_sellable))
    .map((item) => ({
      item_id: item.id,
      name: sanitizeFreeText(item.name, 60) || "Produto",
      unit: sanitizeFreeText(item.unit, 15) || "un",
      available_quantity: Number(item.quantity || 0),
      sale_price: Number(item.sale_price || 0),
    }));

  return {
    reference_date: refDate,
    sessions_count: sessions.length,
    sessions,
    sellable_products: sellableProducts,
    valid_checkout_statuses: VALID_CHECKOUT_STATUSES,
    valid_payment_methods: VALID_PAYMENT_METHODS,
    client_cancellation_reasons: CLIENT_CANCELLATION_REASONS,
    studio_cancellation_reasons: STUDIO_CANCELLATION_REASONS,
  };
}

export interface UpdateStatusInput {
  appointment_id: string;
  action: "confirm" | "reschedule" | "mark_to_reschedule" | "cancel";
  new_date?: string;
  new_start_time?: string;
  new_end_time?: string;
  confirm_on_reschedule?: boolean;
  cancelled_by?: "cliente" | "estudio";
  cancellation_reason?: string;
  cancellation_notes?: string;
  // Cartão de crédito: bruto da maquininha, líquido que cai
  // (padrão = received_value), parcelas e data prevista (padrão D+30).
  card_gross_amount?: number;
  card_net_amount?: number;
  card_installments?: number;
  card_expected_date?: string;
}

export async function performUpdateAppointmentStatus(
  db: CheckoutDatabaseAdapter,
  input: UpdateStatusInput
) {
  if (!isValidUuid(input.appointment_id)) {
    throw new Error("appointment_id inválido (UUID esperado).");
  }

  const appt = await db.getAppointmentById(input.appointment_id);
  if (!appt) {
    throw new Error("Agendamento não encontrado.");
  }

  const client = appt.client_id ? await db.getClientById(appt.client_id) : null;
  const safeNameMap = buildSafeClientNameMap(client ? [client] : []);
  const firstName = (client && safeNameMap.get(client.id)) || "Cliente";

  if (appt.status === "Concluído") {
    throw new Error(
      "Este agendamento já está concluído/baixado e não pode ter o status alterado por este comando."
    );
  }

  let updateFields: Record<string, unknown> = {};
  let newDate = normalizeDateToIso(appt.date) || appt.date;
  let newStart = appt.start_time;
  let newEnd = appt.end_time;
  let nextStatus = appt.status || "Agendado";

  switch (input.action) {
    case "confirm": {
      nextStatus = "Confirmado";
      updateFields = {
        status: nextStatus,
        cancelled_by: null,
        cancellation_reason: null,
        cancellation_notes: null,
        cancelled_at: null,
      };
      break;
    }

    case "mark_to_reschedule": {
      nextStatus = "Para Remarcar";
      updateFields = {
        status: nextStatus,
        cancelled_by: null,
        cancellation_reason: null,
        cancellation_notes: null,
        cancelled_at: null,
      };
      break;
    }

    case "reschedule": {
      const parsedDate = normalizeDateToIso(input.new_date);
      const parsedStart = validateTimeHm(input.new_start_time);
      if (!parsedDate || !parsedStart) {
        throw new Error(
          "Para reagendar, informe new_date (YYYY-MM-DD) e new_start_time (HH:MM)."
        );
      }

      let parsedEnd = validateTimeHm(input.new_end_time);
      if (!parsedEnd) {
        const origStart = validateTimeHm(appt.start_time);
        const origEnd = validateTimeHm(appt.end_time);
        const duration =
          origStart && origEnd
            ? Math.max(30, toMinutes(origEnd) - toMinutes(origStart))
            : 120;
        parsedEnd = minutesToTimeHm(toMinutes(parsedStart) + duration);
      }

      if (toMinutes(parsedEnd) <= toMinutes(parsedStart)) {
        throw new Error("O horário de término deve ser maior que o horário de início.");
      }

      const [blocks, sameDayAppts] = await Promise.all([
        db.getAgendaBlocksByDate(parsedDate),
        db.getAppointmentsByDate(parsedDate),
      ]);

      for (const block of blocks) {
        if (block.all_day) {
          throw new Error(
            `Conflito: o dia ${parsedDate} possui bloqueio de agenda (${sanitizeFreeText(block.title, 40)}).`
          );
        }
        const bStart = validateTimeHm(block.start_time);
        const bEnd = validateTimeHm(block.end_time);
        if (bStart && bEnd && intervalsOverlap(parsedStart, parsedEnd, bStart, bEnd)) {
          throw new Error(
            `Conflito com bloqueio de agenda (${sanitizeFreeText(block.title, 40)}: ${bStart}-${bEnd}).`
          );
        }
      }

      for (const other of sameDayAppts) {
        if (other.id === appt.id || other.status === "Cancelado") continue;
        const oStart = validateTimeHm(other.start_time);
        const oEnd = validateTimeHm(other.end_time);
        if (oStart && oEnd && intervalsOverlap(parsedStart, parsedEnd, oStart, oEnd)) {
          throw new Error(
            `Conflito de horário: já existe sessão marcada das ${oStart} às ${oEnd} em ${parsedDate}.`
          );
        }
      }

      newDate = parsedDate;
      newStart = parsedStart;
      newEnd = parsedEnd;
      nextStatus = input.confirm_on_reschedule ? "Confirmado" : "Agendado";
      updateFields = {
        date: newDate,
        start_time: newStart,
        end_time: newEnd,
        status: nextStatus,
        cancelled_by: null,
        cancellation_reason: null,
        cancellation_notes: null,
        cancelled_at: null,
      };
      break;
    }

    case "cancel": {
      const cancelData = validateCancellationFields({
        cancelled_by: input.cancelled_by,
        cancellation_reason: input.cancellation_reason,
        cancellation_notes: input.cancellation_notes,
      });
      nextStatus = "Cancelado";
      updateFields = {
        status: nextStatus,
        ...cancelData,
        cancelled_at: appt.cancelled_at || new Date().toISOString(),
      };
      break;
    }

    default:
      throw new Error("Ação inválida para atualização de agendamento.");
  }

  await db.updateAppointment(appt.id, updateFields);

  if (
    input.action === "reschedule" &&
    (appt.type === "Mentoria" || appt.type === "Mentoria 1 a 1")
  ) {
    await db.updateMentorshipMeetingByAppointment(appt.id, {
      date: newDate,
      start_time: newStart,
    });
  }

  return {
    ok: true,
    appointment_id: appt.id,
    client_first_name: firstName,
    previous_status: appt.status || "Agendado",
    new_status: nextStatus,
    date: newDate,
    start_time: newStart,
    end_time: newEnd,
  };
}

export const VALID_APPOINTMENT_TYPES = ["Tatuagem", "Mentoria", "Mentoria 1 a 1"] as const;

export type AppointmentType = (typeof VALID_APPOINTMENT_TYPES)[number];

/** Duração padrão de uma sessão (2h30) quando end_time não é informado. */
export const DEFAULT_SESSION_MINUTES = 150;

export interface CreateAppointmentInput {
  client_name?: string;
  client_id?: string;
  date: string;
  start_time: string;
  end_time?: string;
  type?: string;
  total_value?: number;
  deposit?: number;
}

/**
 * Resolve um cliente por client_id (prioridade) ou por nome exato
 * (case-insensitive). Nome parcial só resolve se houver um único match.
 */
export async function resolveClientByNameOrId(
  db: CheckoutDatabaseAdapter,
  input: { client_name?: string; client_id?: string }
): Promise<CheckoutClientDetails> {
  const rawClientId = typeof input.client_id === "string" ? input.client_id.trim() : "";
  const rawClientName =
    typeof input.client_name === "string" ? input.client_name.trim() : "";

  if (rawClientId) {
    if (!isValidUuid(rawClientId)) {
      throw new Error("client_id inválido (UUID esperado).");
    }
    const client = await db.getClientById(rawClientId);
    if (!client) {
      throw new Error("Cliente não encontrado para o client_id informado.");
    }
    return client;
  }

  if (rawClientName) {
    const matches = await db.findClientsByName(rawClientName);
    const needle = rawClientName.toLocaleLowerCase("pt-BR");
    const exact = matches.filter(
      (c) => (c.name || "").trim().toLocaleLowerCase("pt-BR") === needle
    );
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) {
      throw new Error(
        "Encontrei mais de um cliente com esse nome. Informe o client_id exato do cliente."
      );
    }
    if (matches.length === 1) return matches[0];
    if (matches.length === 0) {
      throw new Error(
        `Cliente "${sanitizeFreeText(rawClientName, 60)}" não encontrado.`
      );
    }
    throw new Error(
      "Encontrei mais de um cliente com esse nome. Informe o client_id exato do cliente."
    );
  }

  throw new Error("Informe client_name ou client_id do cliente.");
}

export async function performCreateAppointment(
  db: CheckoutDatabaseAdapter,
  input: CreateAppointmentInput
) {
  // 1. Resolver o cliente: client_id tem prioridade; senão, buscar por nome.
  const client = await resolveClientByNameOrId(db, input);

  // 2. Validar data e horários.
  const parsedDate = normalizeDateToIso(input.date);
  const parsedStart = validateTimeHm(input.start_time);
  if (!parsedDate || !parsedStart) {
    throw new Error(
      "Para criar o agendamento, informe date (YYYY-MM-DD) e start_time (HH:MM)."
    );
  }

  let parsedEnd = validateTimeHm(input.end_time);
  if (!parsedEnd) {
    parsedEnd = minutesToTimeHm(toMinutes(parsedStart) + DEFAULT_SESSION_MINUTES);
  }

  if (toMinutes(parsedEnd) <= toMinutes(parsedStart)) {
    throw new Error("O horário de término deve ser maior que o horário de início.");
  }

  // 3. Validar tipo e valores.
  const type =
    typeof input.type === "string" && input.type.trim()
      ? input.type.trim()
      : "Tatuagem";
  if (!VALID_APPOINTMENT_TYPES.includes(type as AppointmentType)) {
    throw new Error(
      `type inválido. Valores aceitos: ${VALID_APPOINTMENT_TYPES.join(", ")}.`
    );
  }

  // Sem total_value informado, cliente de sessões com valor fixo no perfil
  // usa esse valor como total. total_value informado sempre prevalece.
  const clientFixedValue =
    client.fixed_session_value === null || client.fixed_session_value === undefined
      ? null
      : Number(client.fixed_session_value);
  const usedClientFixedValue =
    input.total_value === undefined && clientFixedValue !== null;
  const totalValue =
    input.total_value === undefined
      ? clientFixedValue ?? 0
      : Number(input.total_value);
  const depositValue = input.deposit === undefined ? 0 : Number(input.deposit);
  if (!Number.isFinite(totalValue) || totalValue < 0 || totalValue > 500000) {
    throw new Error("Valor total inválido (deve estar entre 0 e 500000).");
  }
  if (!Number.isFinite(depositValue) || depositValue < 0 || depositValue > 500000) {
    throw new Error("Valor do sinal inválido (deve estar entre 0 e 500000).");
  }
  if (depositValue > totalValue) {
    throw new Error("O sinal não pode ser maior que o valor total da sessão.");
  }

  // 4. Checar conflitos com bloqueios e com outros agendamentos do dia
  // (mesma regra do reagendamento em performUpdateAppointmentStatus).
  const [blocks, sameDayAppts] = await Promise.all([
    db.getAgendaBlocksByDate(parsedDate),
    db.getAppointmentsByDate(parsedDate),
  ]);

  for (const block of blocks) {
    if (block.all_day) {
      throw new Error(
        `Conflito: o dia ${parsedDate} possui bloqueio de agenda (${sanitizeFreeText(block.title, 40)}).`
      );
    }
    const bStart = validateTimeHm(block.start_time);
    const bEnd = validateTimeHm(block.end_time);
    if (bStart && bEnd && intervalsOverlap(parsedStart, parsedEnd, bStart, bEnd)) {
      throw new Error(
        `Conflito com bloqueio de agenda (${sanitizeFreeText(block.title, 40)}: ${bStart}-${bEnd}).`
      );
    }
  }

  for (const other of sameDayAppts) {
    if (other.status === "Cancelado") continue;
    const oStart = validateTimeHm(other.start_time);
    const oEnd = validateTimeHm(other.end_time);
    if (oStart && oEnd && intervalsOverlap(parsedStart, parsedEnd, oStart, oEnd)) {
      throw new Error(
        `Conflito de horário: já existe sessão marcada das ${oStart} às ${oEnd} em ${parsedDate}.`
      );
    }
  }

  // 5. Inserir o agendamento como "Agendado". A criação não lança nada no
  // financeiro: o valor fica como a receber (ou 0 para permuta, quando o
  // cliente já tem permuta registrada no cadastro).
  const appointmentId = await db.insertAppointment({
    client_id: client.id,
    date: parsedDate,
    start_time: parsedStart,
    end_time: parsedEnd,
    status: "Agendado",
    type,
    value: totalValue,
    deposit: depositValue,
  });
  if (!appointmentId) {
    throw new Error("Não foi possível criar o agendamento.");
  }

  const safeNameMap = buildSafeClientNameMap([client]);
  const firstName = safeNameMap.get(client.id) || "Cliente";

  return {
    ok: true,
    appointment_id: appointmentId,
    client_first_name: firstName,
    is_barter: Boolean(client.is_barter),
    date: parsedDate,
    start_time: parsedStart,
    end_time: parsedEnd,
    type,
    status: "Agendado",
    total_value: totalValue,
    deposit: depositValue,
    remaining_value: Math.max(0, Number((totalValue - depositValue).toFixed(2))),
    used_client_fixed_value: usedClientFixedValue,
  };
}

export interface UpdateAppointmentValueInput {
  appointment_id: string;
  total_value: number;
  deposit?: number;
}

/**
 * Corrige o valor total (e opcionalmente o sinal) de um agendamento ainda
 * sem baixa. Não cria nem altera lançamento financeiro: sessões já
 * concluídas/baixadas são bloqueadas para não corromper o financeiro.
 * Para zerar uma sessão com sinal registrado, informe deposit: 0.
 */
export async function performUpdateAppointmentValue(
  db: CheckoutDatabaseAdapter,
  input: UpdateAppointmentValueInput
) {
  if (!isValidUuid(input.appointment_id)) {
    throw new Error("appointment_id inválido (UUID esperado).");
  }

  if (input.total_value === undefined || input.total_value === null) {
    throw new Error("Informe total_value (valor total da sessão em R$, pode ser 0).");
  }
  const totalValue = Number(
    Number(input.total_value).toFixed(2)
  );
  if (!Number.isFinite(totalValue) || totalValue < 0 || totalValue > 500000) {
    throw new Error("Valor total inválido (deve estar entre 0 e 500000).");
  }

  let depositValue: number | undefined;
  if (input.deposit !== undefined && input.deposit !== null) {
    depositValue = Number(Number(input.deposit).toFixed(2));
    if (!Number.isFinite(depositValue) || depositValue < 0 || depositValue > 500000) {
      throw new Error("Valor do sinal inválido (deve estar entre 0 e 500000).");
    }
  }

  const appt = await db.getAppointmentById(input.appointment_id);
  if (!appt) {
    throw new Error("Agendamento não encontrado.");
  }

  if (
    appt.status === "Concluído" ||
    (await db.hasFinalSessionFinancialForAppointment(appt.id))
  ) {
    throw new Error(
      "Este agendamento já teve baixa (sessão concluída) e o valor não pode ser editado por este comando, para não corromper o lançamento financeiro."
    );
  }

  const previousTotalValue = Number(appt.value || 0);
  const previousDeposit = Number(appt.deposit || 0);
  const finalDeposit = depositValue === undefined ? previousDeposit : depositValue;

  if (finalDeposit > totalValue) {
    throw new Error(
      "O sinal não pode ser maior que o valor total da sessão. Se a sessão não terá recebimento, informe também deposit: 0."
    );
  }

  await db.updateAppointment(appt.id, {
    value: totalValue,
    deposit: finalDeposit,
  });

  const client = appt.client_id ? await db.getClientById(appt.client_id) : null;
  const safeNameMap = buildSafeClientNameMap(client ? [client] : []);
  const firstName = (client && safeNameMap.get(client.id)) || "Cliente";

  return {
    ok: true,
    appointment_id: appt.id,
    client_first_name: firstName,
    date: normalizeDateToIso(appt.date) || appt.date,
    start_time: sanitizeFreeText(appt.start_time, 10) || "—",
    end_time: sanitizeFreeText(appt.end_time, 10) || "—",
    type: sanitizeFreeText(appt.type, 40) || "Tatuagem",
    status: sanitizeFreeText(appt.status, 30) || "Agendado",
    previous_total_value: previousTotalValue,
    previous_deposit: previousDeposit,
    total_value: totalValue,
    deposit: finalDeposit,
    remaining_value: Math.max(0, Number((totalValue - finalDeposit).toFixed(2))),
  };
}

export interface SetClientFixedValueInput {
  client_name?: string;
  client_id?: string;
  fixed_value: number | null;
}

/**
 * Define (ou limpa, com fixed_value: null) o valor fixo por sessão no
 * perfil do cliente. Não altera agendamentos já criados: para corrigir
 * uma sessão específica, use update_appointment_value.
 */
export async function performSetClientFixedValue(
  db: CheckoutDatabaseAdapter,
  input: SetClientFixedValueInput
) {
  if (input.fixed_value === undefined) {
    throw new Error(
      "Informe fixed_value (valor fixo por sessão em R$) ou null para limpar o valor fixo."
    );
  }

  let fixedValue: number | null = null;
  if (input.fixed_value !== null) {
    fixedValue = Number(Number(input.fixed_value).toFixed(2));
    if (!Number.isFinite(fixedValue) || fixedValue < 0 || fixedValue > 500000) {
      throw new Error("Valor fixo inválido (deve estar entre 0 e 500000, ou null).");
    }
  }

  const client = await resolveClientByNameOrId(db, input);
  const previousFixedValue =
    client.fixed_session_value === null || client.fixed_session_value === undefined
      ? null
      : Number(client.fixed_session_value);

  await db.updateClientFixedValue(client.id, fixedValue);

  const safeNameMap = buildSafeClientNameMap([client]);
  return {
    ok: true,
    client_first_name: safeNameMap.get(client.id) || "Cliente",
    previous_fixed_value: previousFixedValue,
    fixed_value: fixedValue,
  };
}

/**
 * Métrica de precificação: clientes com valor fixo por sessão
 * (apenas primeiro nome), ordenados por valor, com contagem por valor.
 */
export async function performGetClientsPricing(db: CheckoutDatabaseAdapter) {
  const clients = (await db.listClientsWithFixedValue()).filter(
    (c) => c.fixed_session_value !== null && c.fixed_session_value !== undefined
  );
  const safeNameMap = buildSafeClientNameMap(clients);

  const items = clients
    .map((c) => ({
      first_name: safeNameMap.get(c.id) || "Cliente",
      fixed_value: Number(Number(c.fixed_session_value).toFixed(2)),
    }))
    .sort(
      (a, b) =>
        a.fixed_value - b.fixed_value ||
        a.first_name.localeCompare(b.first_name, "pt-BR")
    );

  const byValueMap = new Map<number, number>();
  for (const item of items) {
    byValueMap.set(item.fixed_value, (byValueMap.get(item.fixed_value) || 0) + 1);
  }
  const byValue = [...byValueMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([fixed_value, clients_count]) => ({ fixed_value, clients_count }));

  return {
    ok: true,
    total_clients_with_fixed_value: items.length,
    clients: items,
    by_value: byValue,
  };
}

/**
 * Saldo de crédito antecipado por cliente (apenas primeiro nome):
 * valor que o cliente já pagou e ainda pode abater em sessões futuras.
 */
export async function performGetClientsCredit(db: CheckoutDatabaseAdapter) {
  const rows = await db.listAvailableClientCredits();
  const byClient = new Map<string, { name: string; balance: number }>();
  for (const row of rows) {
    const current = byClient.get(row.client_id) || {
      name: row.client_name,
      balance: 0,
    };
    current.balance += Number(row.remaining_amount || 0);
    byClient.set(row.client_id, current);
  }
  const namedInputs = [...byClient.entries()].map(([id, v]) => ({
    id,
    name: v.name,
  })) as CheckoutClientDetails[];
  const safeNameMap = buildSafeClientNameMap(namedInputs);
  const items = [...byClient.entries()]
    .map(([id, v]) => ({
      first_name: safeNameMap.get(id) || "Cliente",
      credit_balance: Number(v.balance.toFixed(2)),
    }))
    .filter((i) => i.credit_balance > 0)
    .sort(
      (a, b) =>
        b.credit_balance - a.credit_balance ||
        a.first_name.localeCompare(b.first_name, "pt-BR")
    );
  return {
    ok: true,
    total_clients_with_credit: items.length,
    total_credit_balance: Number(
      items.reduce((acc, i) => acc + i.credit_balance, 0).toFixed(2)
    ),
    clients: items,
  };
}

export interface CheckoutAppointmentInput {
  appointment_id: string;
  checkout_status: CheckoutStatus;
  received_value?: number;
  payment_method?: PaymentMethod;
  drive_link?: string;
  barter_description?: string;
  products?: CheckoutProductInput[];
  cancelled_by?: "cliente" | "estudio";
  cancellation_reason?: string;
  cancellation_notes?: string;
}

function resolveRequestedProducts(
  requested: CheckoutProductInput[] | undefined,
  inventory: CheckoutInventoryDetails[]
): ResolvedCheckoutProduct[] {
  if (!Array.isArray(requested) || requested.length === 0) {
    return [];
  }

  const byId = new Map(inventory.map((i) => [i.id, i]));
  const aggregatedQty = new Map<string, number>();

  for (const req of requested) {
    const qty = Number(req.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error("Quantidade de produto deve ser maior que zero.");
    }

    let matched: CheckoutInventoryDetails | undefined;
    if (req.item_id) {
      if (!isValidUuid(req.item_id)) {
        throw new Error(`item_id de produto inválido: ${req.item_id}`);
      }
      matched = byId.get(req.item_id);
      if (!matched) {
        throw new Error(`Produto não encontrado no estoque (${req.item_id}).`);
      }
    } else if (req.product_name && req.product_name.trim()) {
      const needle = req.product_name.trim().toLowerCase();
      const sellable = inventory.filter((i) => i.is_sellable);
      const exact = sellable.filter((i) => i.name.trim().toLowerCase() === needle);
      const candidates =
        exact.length > 0
          ? exact
          : sellable.filter((i) => i.name.trim().toLowerCase().includes(needle));

      if (candidates.length === 0) {
        throw new Error(`Produto vendável "${req.product_name}" não encontrado no estoque.`);
      }
      if (candidates.length > 1) {
        throw new Error(
          `Nome de produto ambíguo ("${req.product_name}"). Especifique o item_id exato.`
        );
      }
      matched = candidates[0];
    } else {
      throw new Error("Informe item_id ou product_name para cada produto da baixa.");
    }

    aggregatedQty.set(matched.id, (aggregatedQty.get(matched.id) || 0) + qty);
  }

  const resolved: ResolvedCheckoutProduct[] = [];
  for (const [itemId, totalQty] of aggregatedQty.entries()) {
    const item = byId.get(itemId)!;
    const available = Number(item.quantity || 0);
    if (totalQty > available) {
      throw new Error(
        `Estoque insuficiente para ${item.name} (disponível: ${available} ${item.unit || "un"}).`
      );
    }

    const unitPrice = Number(item.sale_price || 0);
    const unitCost = Number(item.unit_cost || 0);
    resolved.push({
      item_id: item.id,
      name: sanitizeFreeText(item.name, 60) || "Produto",
      unit: sanitizeFreeText(item.unit, 15) || "un",
      quantity: totalQty,
      unit_price: unitPrice,
      total_price: Number((totalQty * unitPrice).toFixed(2)),
      unit_cost: unitCost,
      previous_quantity: available,
      new_quantity: Math.max(0, Number((available - totalQty).toFixed(4))),
      batch_number: item.batch_number || "",
      expiration_date: item.expiration_date || null,
    });
  }

  return resolved;
}

export async function performCheckoutAppointment(
  db: CheckoutDatabaseAdapter,
  input: CheckoutAppointmentInput,
  now: Date = new Date()
) {
  if (!isValidUuid(input.appointment_id)) {
    throw new Error("appointment_id inválido (UUID esperado).");
  }

  if (!VALID_CHECKOUT_STATUSES.includes(input.checkout_status)) {
    throw new Error(
      `checkout_status inválido. Valores aceitos: ${VALID_CHECKOUT_STATUSES.join(", ")}.`
    );
  }

  const appt = await db.getAppointmentById(input.appointment_id);
  if (!appt) {
    throw new Error("Agendamento não encontrado.");
  }

  const apptStatus =
    input.checkout_status === "Recebido" ||
    input.checkout_status === "Permuta" ||
    input.checkout_status === "Apenas Consulta"
      ? "Concluído"
      : input.checkout_status === "Para Remarcar"
      ? "Para Remarcar"
      : "Cancelado";

  if (
    appt.status === "Concluído" &&
    (input.checkout_status === "Recebido" ||
      input.checkout_status === "Permuta" ||
      input.checkout_status === "Apenas Consulta")
  ) {
    throw new Error(
      "Esta sessão já recebeu baixa anteriormente. Para evitar lançamento financeiro ou abatimento duplicado, a operação foi bloqueada."
    );
  }

  const paymentMethod: PaymentMethod = input.payment_method || "Pix";
  if (input.checkout_status === "Recebido" && !VALID_PAYMENT_METHODS.includes(paymentMethod)) {
    throw new Error(
      `payment_method inválido. Valores aceitos: ${VALID_PAYMENT_METHODS.join(", ")}.`
    );
  }

  const safeDriveLink = validateSafeHttpsLink(input.drive_link);

  let cancellationPayload: Record<string, unknown> = {
    cancelled_by: null,
    cancellation_reason: null,
    cancellation_notes: null,
    cancelled_at: null,
  };
  if (apptStatus === "Cancelado") {
    const validatedCancel = validateCancellationFields({
      cancelled_by: input.cancelled_by,
      cancellation_reason: input.cancellation_reason,
      cancellation_notes: input.cancellation_notes,
    });
    cancellationPayload = {
      ...validatedCancel,
      cancelled_at: appt.cancelled_at || now.toISOString(),
    };
  }

  const client = appt.client_id ? await db.getClientById(appt.client_id) : null;
  const clientFullName = client?.name || "Cliente";
  const safeNameMap = buildSafeClientNameMap(client ? [client] : []);
  const clientFirstName = (client && safeNameMap.get(client.id)) || "Cliente";

  const canSellProducts =
    input.checkout_status === "Recebido" ||
    input.checkout_status === "Permuta" ||
    input.checkout_status === "Apenas Consulta";

  const inventory = canSellProducts && input.products?.length ? await db.getInventoryItems() : [];
  const resolvedProducts = canSellProducts
    ? resolveRequestedProducts(input.products, inventory)
    : [];

  const defaultRemaining = Math.max(
    0,
    Number(appt.value || 0) -
      Number(appt.deposit || 0) -
      Number(appt.credit_applied || 0)
  );
  const sessionValue =
    input.checkout_status === "Recebido" || input.checkout_status === "Permuta"
      ? Number(
          input.received_value !== undefined ? input.received_value : defaultRemaining
        )
      : 0;

  if (!Number.isFinite(sessionValue) || sessionValue < 0 || sessionValue > 500000) {
    throw new Error("Valor da sessão inválido (deve estar entre 0 e 500000).");
  }

  if (input.checkout_status === "Recebido") {
    const alreadyHasFinalSession = await db.hasFinalSessionFinancialForAppointment(appt.id);
    if (alreadyHasFinalSession) {
      throw new Error(
        "Já existe um lançamento financeiro de conclusão de sessão para este agendamento. Baixa bloqueada para evitar duplicidade."
      );
    }
  }

  const todayBrt = getBrazilDateParts(now).today;
  const productsTotal = Number(
    resolvedProducts.reduce((sum, item) => sum + item.total_price, 0).toFixed(2)
  );

  const financialEntriesCreated: string[] = [];
  let cardReceivable: Record<string, unknown> | null = null;

  // 1. Process additional products (financial + stock + movements)
  if (resolvedProducts.length > 0) {
    let productFinId: string | null = null;
    if (input.checkout_status !== "Permuta" && productsTotal > 0) {
      const productsSummary = resolvedProducts
        .map((p) => `${p.quantity}x ${p.name}`)
        .join(", ");
      productFinId = await db.insertFinancialTransaction({
        description: `Produtos Adicionais - ${clientFullName}: ${productsSummary}`,
        type: "entrada",
        value: productsTotal,
        date: todayBrt,
        status: "Pago",
        category: "produto",
        drive_link: safeDriveLink,
        appointment_id: appt.id,
      });
      if (productFinId) financialEntriesCreated.push(productFinId);
    }

    const nowIso = now.toISOString();
    for (const prod of resolvedProducts) {
      await db.updateInventoryQuantity(prod.item_id, prod.new_quantity, nowIso);
      await db.insertInventoryMovement({
        item_id: prod.item_id,
        item_name: prod.name,
        movement_type: "saida",
        quantity: prod.quantity,
        previous_quantity: prod.previous_quantity,
        new_quantity: prod.new_quantity,
        unit_cost: prod.unit_cost,
        total_cost: Number((prod.quantity * prod.unit_cost).toFixed(2)),
        batch_number: prod.batch_number,
        expiration_date: prod.expiration_date,
        reason: `Venda na baixa — ${clientFullName}`,
        financial_transaction_id: productFinId,
      });
    }
  }

  // 2. Update appointment record
  const previousProducts = Array.isArray(appt.additional_products)
    ? appt.additional_products
    : [];
  const storedProducts = resolvedProducts.map((p) => ({
    item_id: p.item_id,
    name: p.name,
    unit: p.unit,
    quantity: p.quantity,
    unit_price: p.unit_price,
    total_price: p.total_price,
    unit_cost: p.unit_cost,
  }));

  const apptUpdate: Record<string, unknown> = {
    status: apptStatus,
    ...cancellationPayload,
  };
  if (storedProducts.length > 0) {
    apptUpdate.additional_products = [...previousProducts, ...storedProducts];
  }
  if (safeDriveLink) {
    apptUpdate.drive_link = safeDriveLink;
  }

  await db.updateAppointment(appt.id, apptUpdate);

  // 3. Insert session revenue if Recebido
  if (
    input.checkout_status === "Recebido" &&
    (sessionValue > 0 || resolvedProducts.length === 0)
  ) {
    const isMentoria =
      clientFullName.toLowerCase().includes("mentoria") ||
      String(appt.type || "").toLowerCase().includes("mentoria");
    const cardNet =
      paymentMethod === "Cartão de Crédito"
        ? Number(input.card_net_amount !== undefined ? input.card_net_amount : sessionValue)
        : 0;
    const sessionFinId = await db.insertFinancialTransaction({
      description: `Sessão de Tattoo - ${clientFullName} (${paymentMethod})`,
      type: "entrada",
      value: sessionValue,
      date: todayBrt,
      status: cardNet > 0 && cardNet >= sessionValue ? "A receber" : "Pago",
      category: isMentoria ? "mentoria" : "tatuagem",
      drive_link: safeDriveLink,
      appointment_id: appt.id,
    });
    if (sessionFinId) financialEntriesCreated.push(sessionFinId);

    // Recebível de cartão: bruto/taxa/líquido + data prevista.
    // Baixa futura só muda status — nunca nova entrada financeira.
    if (cardNet > 0 && db.insertCardReceivables) {
      const cardGross = Number(
        input.card_gross_amount !== undefined ? input.card_gross_amount : cardNet
      );
      if (!Number.isFinite(cardGross) || cardGross < cardNet) {
        throw new Error("card_gross_amount deve ser maior ou igual ao líquido do cartão.");
      }
      const installments = Math.max(
        1, Math.min(24, Math.floor(input.card_installments || 1))
      );
      const firstExpected =
        input.card_expected_date && /^\d{4}-\d{2}-\d{2}$/.test(input.card_expected_date)
          ? input.card_expected_date
          : addDaysISODate(todayBrt, 30);
      const rows = Array.from({ length: installments }, (_, i) => {
        const gPart = Math.round((cardGross / installments) * 100) / 100;
        const nPart = Math.round((cardNet / installments) * 100) / 100;
        const last = i === installments - 1;
        const g = last ? Math.round((cardGross - gPart * (installments - 1)) * 100) / 100 : gPart;
        const n = last ? Math.round((cardNet - nPart * (installments - 1)) * 100) / 100 : nPart;
        return {
          appointment_id: appt.id,
          client_id: appt.client_id,
          client_name: clientFullName,
          gross_amount: g,
          fee_amount: Math.round((g - n) * 100) / 100,
          net_amount: n,
          installments,
          installment_number: i + 1,
          sale_date: todayBrt,
          expected_date: addDaysISODate(firstExpected, i * 30),
          status: "pendente",
          financial_transaction_id: sessionFinId,
          note: "Checkout cartão de crédito",
        };
      });
      await db.insertCardReceivables(rows);
      cardReceivable = {
        gross_amount: cardGross,
        fee_amount: Math.round((cardGross - cardNet) * 100) / 100,
        net_amount: cardNet,
        installments,
        expected_date: firstExpected,
      };
    }
  }

  // 4. Deduct barter balance if Permuta
  let barterBalanceAfter: number | null = null;
  if (input.checkout_status === "Permuta" && appt.client_id && client) {
    const currentBalance = Number(client.barter_balance || 0);
    const deductAmount = Number((sessionValue + productsTotal).toFixed(2));
    barterBalanceAfter = Number((currentBalance - deductAmount).toFixed(2));

    const prodText =
      resolvedProducts.length > 0
        ? ` + ${resolvedProducts.map((p) => `${p.quantity}x ${p.name}`).join(", ")}`
        : "";
    const dateLabel = appt.date ? appt.date.split("-").reverse().join("/") : "Tatuagem";
    const historyEntry = {
      id: String(now.getTime()),
      date: todayBrt,
      type: "abatimento",
      amount: -deductAmount,
      balance_after: barterBalanceAfter,
      note: `Baixa de sessão (${dateLabel})${prodText}`,
    };
    const prevHistory = Array.isArray(client.barter_history) ? client.barter_history : [];

    await db.updateClientBarter(client.id, {
      is_barter: true,
      barter_description:
        sanitizeFreeText(input.barter_description, 80) ||
        client.barter_description ||
        "Permuta",
      barter_balance: barterBalanceAfter,
      barter_history: [historyEntry, ...prevHistory],
    });
  }

  return {
    ok: true,
    appointment_id: appt.id,
    client_first_name: clientFirstName,
    appointment_status: apptStatus,
    checkout_status: input.checkout_status,
    session_value: sessionValue,
    products_total: productsTotal,
    total_settled: Number((sessionValue + productsTotal).toFixed(2)),
    payment_method: input.checkout_status === "Recebido" ? paymentMethod : null,
    products_processed: resolvedProducts.map((p) => ({
      name: p.name,
      quantity: p.quantity,
      unit: p.unit,
      total_price: p.total_price,
    })),
    barter_balance_after: barterBalanceAfter,
    drive_link_saved: Boolean(safeDriveLink),
    drive_link: safeDriveLink || null,
    financial_entries_created_count: financialEntriesCreated.length,
    card_receivable: cardReceivable,
  };
}

function addDaysISODate(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split("T")[0];
}

export async function performGetCardReceivables(db: CheckoutDatabaseAdapter) {
  if (!db.listCardReceivables) return { ok: true, total_pending: 0, receivables: [] };
  // Baixa automática dos vencidos antes de listar.
  if (db.settleDueCardReceivables) {
    await db.settleDueCardReceivables(getBrazilDateParts(new Date()).today).catch(() => 0);
  }
  const rows = await db.listCardReceivables();
  const pending = rows.filter((r) => r.status === "pendente");
  return {
    ok: true,
    total_pending: pending.length,
    total_pending_net: Number(
      pending.reduce((acc, r) => acc + Number(r.net_amount || 0), 0).toFixed(2)
    ),
    receivables: rows.map((r) => ({
      client_first_name: String(r.client_name || "Cliente").trim().split(/\s+/)[0],
      gross_amount: Number(r.gross_amount || 0),
      fee_amount: Number(r.fee_amount || 0),
      net_amount: Number(r.net_amount || 0),
      installments: Number(r.installments || 1),
      installment_number: Number(r.installment_number || 1),
      sale_date: r.sale_date,
      expected_date: r.expected_date,
      received_date: r.received_date || null,
      status: r.status,
    })),
  };
}
