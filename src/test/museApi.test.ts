import { describe, expect, it } from "vitest";
import {
  buildSafeClientNameMap,
  extractFirstName,
  getBrazilDateParts,
  normalizeDateToIso,
  sanitizeFreeText,
} from "../../supabase/functions/luizart-muse-api/privacy.ts";
import {
  constantTimeEqual,
  extractApiTokenFromHeaders,
  generateMuseApiToken,
  getTokenPrefix,
  sha256Hex,
} from "../../supabase/functions/luizart-muse-api/security.ts";
import {
  buildDailyBriefing,
  buildScheduleOverview,
  type StudioDataset,
} from "../../supabase/functions/luizart-muse-api/reports.ts";
import {
  buildAppointmentCheckoutPreview,
  isFinalSessionTransaction,
  performCheckoutAppointment,
  performCreateAppointment,
  performGetClientsPricing,
  performSetClientFixedValue,
  performUpdateAppointmentStatus,
  performUpdateAppointmentValue,
  validateSafeHttpsLink,
  type CheckoutAppointmentDetails,
  type CheckoutClientDetails,
  type CheckoutDatabaseAdapter,
  type CheckoutInventoryDetails,
} from "../../supabase/functions/luizart-muse-api/checkout.ts";
import {
  performAddTransaction,
  performRegisterRevenue,
  type FinanceBoxRow,
  type FinanceCategoryRow,
  type FinanceDistributionRow,
  type FinanceWalletRow,
  type FinancasDatabaseAdapter,
} from "../../supabase/functions/luizart-muse-api/financas.ts";
import { handleMcpJsonRpc } from "../../supabase/functions/luizart-muse-api/mcp.ts";

function makeSampleDataset(): StudioDataset {
  return {
    generatedAt: new Date("2026-12-11T15:00:00Z"), // 12:00 BRT
    clients: [
      {
        id: "c1",
        name: "Rodrigo Silva",
        status: "Agendado",
        is_student: false,
        is_barter: false,
        is_waitlist: false,
        created_at: "2026-12-11T13:00:00Z", // 10:00 BRT today
      },
      {
        id: "c2",
        name: "Mariana Costa",
        status: "Agendado",
        is_student: true,
        is_barter: false,
        is_waitlist: false,
        created_at: "2026-12-12T01:30:00Z", // 22:30 BRT on Dec 11 (still today!)
      },
      {
        id: "c3",
        name: "Gustavo Mendes (11988887777) CPF 123.456.789-00",
        status: "Orçamento",
        is_student: false,
        is_barter: true,
        is_waitlist: true,
        created_at: "2026-11-10T12:00:00Z",
      },
      {
        id: "c4",
        name: "Rodrigo Almeida",
        status: "Agendado",
        is_student: false,
        is_barter: false,
        is_waitlist: false,
        created_at: "2026-10-05T12:00:00Z",
      },
    ],
    appointments: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        date: "2026-12-11",
        start_time: "14:00",
        end_time: "17:00",
        status: "Confirmado",
        type: "Tatuagem Blackwork",
        value: 900,
        cancelled_by: null,
        cancellation_reason: null,
        cancelled_at: null,
        client_id: "c1",
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        date: "2026-12-12",
        start_time: "10:00",
        end_time: "12:30",
        status: "Agendado",
        type: "Fineline",
        value: 650,
        cancelled_by: null,
        cancellation_reason: null,
        cancelled_at: null,
        client_id: "c1",
      },
      {
        id: "33333333-3333-4333-8333-333333333333",
        date: "2026-12-12",
        start_time: "14:00",
        end_time: "16:00",
        status: "Agendado",
        type: "Tatuagem",
        value: 800,
        cancelled_by: null,
        cancellation_reason: null,
        cancelled_at: null,
        client_id: "c2",
      },
      {
        id: "44444444-4444-4444-8444-444444444444",
        date: "2026-12-12",
        start_time: "17:00",
        end_time: "19:00",
        status: "Confirmado",
        type: "Fechamento",
        value: 1200,
        cancelled_by: null,
        cancellation_reason: null,
        cancelled_at: null,
        client_id: "c3",
      },
      {
        id: "55555555-5555-4555-8555-555555555555",
        date: "2026-12-05",
        start_time: "10:00",
        end_time: "12:00",
        status: "Cancelado",
        type: "Tatuagem",
        value: 500,
        cancelled_by: "cliente",
        cancellation_reason: "Imprevisto pessoal",
        cancelled_at: "2026-12-04T18:00:00Z",
        client_id: "c4",
      },
    ],
    financials: [
      {
        id: "f1",
        value: 1200,
        date: "2026-12-11",
        type: "entrada",
        status: "Pago",
        category: "tatuagem",
        is_deductible: false,
      },
      {
        id: "f2",
        value: 300,
        date: "2026-12-11",
        type: "saida",
        status: "Pago",
        category: null,
        is_deductible: true,
      },
      {
        id: "f3",
        value: 2500,
        date: "2026-12-02",
        type: "entrada",
        status: "Pago",
        category: "mentoria",
        is_deductible: false,
      },
    ],
    anamnesis: [{ client_id: "c1" }],
    inventoryItems: [
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        name: "Agulha 3RL",
        category: "Agulhas & Cartuchos",
        unit: "cx",
        quantity: 2,
        min_quantity: 5,
        unit_cost: 60,
        expiration_date: "2026-12-25",
        is_sellable: false,
        sale_price: 0,
      },
      {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "Pomada Pós-Tattoo",
        category: "Produtos / Pós-sessão",
        unit: "un",
        quantity: 10,
        min_quantity: 3,
        unit_cost: 15,
        expiration_date: "2026-12-01",
        is_sellable: true,
        sale_price: 45,
      },
    ],
    courses: [{ id: "co1", name: "Masterclass Fineline", is_paid: true, base_price: 1500 }],
    courseModules: [{ id: "m1" }, { id: "m2" }],
    courseClasses: [{ id: "cl1", course_id: "co1", class_date: "2026-12-20", max_capacity: 10 }],
    courseStudents: [{ id: "cs1", class_id: "cl1", is_checked_in: false }],
    contentProductions: [{ id: "cp1", stage: "Captação", category: "Aula" }],
    mentorshipProfiles: [{ client_id: "c2", status: "Ativo" }],
    mentorshipMeetings: [
      { client_id: "c2", date: "2026-12-13", start_time: "15:00", status: "Agendado" },
    ],
    mentorshipTasks: [{ status: "Pendente", due_date: "2026-12-10" }],
    strategicItems: [
      {
        item_type: "kpi_config",
        title: "Metas",
        status: "Ativo",
        horizon: "3_meses",
        target_value: 10000,
        current_value: 120000,
      },
      {
        item_type: "project",
        title: "Campanha Dezembro",
        status: "Ativo",
        horizon: "3_meses",
        target_value: 0,
        current_value: 0,
      },
    ],
    agendaBlocks: [
      {
        title: "Folga Estúdio",
        date: "2026-12-14",
        start_time: null,
        end_time: null,
        all_day: true,
      },
    ],
  };
}

function createInMemoryCheckoutAdapter() {
  const dataset = makeSampleDataset();
  const clients: CheckoutClientDetails[] = dataset.clients.map((c) => ({
    ...c,
    barter_description: c.id === "c3" ? "Social Media" : "",
    barter_balance: c.id === "c3" ? 1500 : 0,
    barter_history: [],
    fixed_session_value: null,
  }));
  const appointments: CheckoutAppointmentDetails[] = dataset.appointments.map((a) => ({
    ...a,
    deposit: a.id === "11111111-1111-4111-8111-111111111111" ? 200 : 0,
    additional_products: [],
    drive_link: null,
  }));
  const inventory: CheckoutInventoryDetails[] = dataset.inventoryItems.map((i) => ({
    ...i,
    batch_number: "L01",
  }));
  const financials: Array<Record<string, unknown>> = [];
  const movements: Array<Record<string, unknown>> = [];
  const mentorshipSyncs: Array<{ appointmentId: string; fields: Record<string, unknown> }> = [];

  const db: CheckoutDatabaseAdapter = {
    async getAppointmentById(id) {
      return appointments.find((a) => a.id === id) || null;
    },
    async getClientById(id) {
      return clients.find((c) => c.id === id) || null;
    },
    async findClientsByName(name) {
      const needle = name.trim().toLocaleLowerCase("pt-BR");
      return clients.filter((c) => c.name.toLocaleLowerCase("pt-BR").includes(needle));
    },
    async getAppointmentsByDate(date) {
      return appointments.filter((a) => a.date === date);
    },
    async getAgendaBlocksByDate(date) {
      return dataset.agendaBlocks.filter((b) => b.date === date);
    },
    async getInventoryItems() {
      return inventory;
    },
    async hasFinalSessionFinancialForAppointment(appointmentId) {
      return financials.some(
        (f) =>
          f.appointment_id === appointmentId &&
          isFinalSessionTransaction({
            type: typeof f.type === "string" ? f.type : null,
            category: typeof f.category === "string" ? f.category : null,
            description: typeof f.description === "string" ? f.description : null,
          })
      );
    },
    async updateAppointment(id, fields) {
      const target = appointments.find((a) => a.id === id);
      if (target) Object.assign(target, fields);
    },
    async insertAppointment(fields) {
      const id = `appt-${appointments.length + 1}`;
      appointments.push({ id, ...fields } as CheckoutAppointmentDetails);
      return id;
    },
    async updateMentorshipMeetingByAppointment(appointmentId, fields) {
      mentorshipSyncs.push({ appointmentId, fields });
    },
    async insertFinancialTransaction(fields) {
      const id = `fin-${financials.length + 1}`;
      financials.push({ id, ...fields });
      return id;
    },
    async updateClientBarter(clientId, fields) {
      const target = clients.find((c) => c.id === clientId);
      if (target) Object.assign(target, fields);
    },
    async updateClientFixedValue(clientId, value) {
      const target = clients.find((c) => c.id === clientId);
      if (target) target.fixed_session_value = value;
    },
    async listClientsWithFixedValue() {
      return clients.filter(
        (c) => c.fixed_session_value !== null && c.fixed_session_value !== undefined
      );
    },
    async listAvailableClientCredits() {
      return [];
    },
    async updateInventoryQuantity(itemId, quantity) {
      const target = inventory.find((i) => i.id === itemId);
      if (target) target.quantity = quantity;
    },
    async insertInventoryMovement(fields) {
      movements.push(fields);
    },
  };

  return { db, clients, appointments, inventory, financials, movements, mentorshipSyncs };
}

function createInMemoryFinancasAdapter(opts?: {
  distributions?: FinanceDistributionRow[];
}) {
  const wallets: FinanceWalletRow[] = [
    { id: "mrt5podkpp2fe", name: "Estúdio", color: "#e74c3c", type: "wallet", archived: false },
    { id: "mrt4jgx701ga3", name: "Pessoal", color: "#3498db", type: "wallet", archived: false },
    { id: "mrt4jlze8j8h4", name: "Investimento", color: "#27ae60", type: "wallet", archived: false },
    { id: "mrvz4ghco65hf", name: "Transporte", color: "#f39c12", type: "wallet", archived: false },
  ];
  const categories: FinanceCategoryRow[] = [
    { id: "c_alimentacao", name: "Alimentação", type: "expense" },
    { id: "c_transporte", name: "Transporte", type: "expense" },
    { id: "c_outros_exp", name: "Outros", type: "expense" },
    { id: "c_salario", name: "Salário", type: "income" },
    { id: "c_faturamento", name: "Faturamento", type: "income" },
    { id: "c_outros_inc", name: "Outros", type: "income" },
  ];
  const distributions: FinanceDistributionRow[] = opts?.distributions ?? [
    { id: "d1", wallet_id: "mrt5podkpp2fe", percentage: 40 },
    { id: "d2", wallet_id: "mrt4jgx701ga3", percentage: 35 },
    { id: "d3", wallet_id: "mrt4jlze8j8h4", percentage: 25 },
  ];
  const boxes: FinanceBoxRow[] = [
    { id: "box-bitcoin", wallet_id: "mrt4jlze8j8h4", name: "Bitcoin", percentage: 10 },
    { id: "box-casa", wallet_id: "mrt4jlze8j8h4", name: "Casa", percentage: 20 },
    { id: "box-cofrinho", wallet_id: "mrt4jlze8j8h4", name: "Cofrinho mercado pago", percentage: 50 },
    { id: "box-dentista", wallet_id: "mrt4jlze8j8h4", name: "Dentista", percentage: 20 },
    { id: "box-estoque", wallet_id: "mrt5podkpp2fe", name: "Estoque", percentage: 20 },
    { id: "box-marketing", wallet_id: "mrt5podkpp2fe", name: "Marketing", percentage: 0 },
    { id: "box-emergencia", wallet_id: "mrt4jgx701ga3", name: "Fundo de emergência", percentage: 10 },
  ];
  const transactions: Array<Record<string, unknown>> = [];
  const billings: Array<Record<string, unknown>> = [];
  const boxTransactions: Array<Record<string, unknown>> = [];

  const db: FinancasDatabaseAdapter = {
    async getFinanceWallets() {
      return wallets;
    },
    async getFinanceCategories() {
      return categories;
    },
    async getFinanceDistributions() {
      return distributions;
    },
    async getFinanceBoxes() {
      return boxes;
    },
    async insertFinanceTransaction(fields) {
      transactions.push({ ...fields });
      return String(fields.id ?? "");
    },
    async insertBilling(fields) {
      billings.push({ ...fields });
      return String(fields.id ?? "");
    },
    async insertBoxTransaction(fields) {
      boxTransactions.push({ ...fields });
      return String(fields.id ?? "");
    },
  };

  return { db, wallets, categories, distributions, boxes, transactions, billings, boxTransactions };
}

describe("Privacy & Brazil Timezone guards", () => {
  it("resolves America/Sao_Paulo dates accurately across UTC midnight boundaries", () => {
    const lateNightBr = new Date("2026-12-12T01:30:00Z");
    const parts = getBrazilDateParts(lateNightBr);
    expect(parts.today).toBe("2026-12-11");
    expect(parts.tomorrow).toBe("2026-12-12");
    expect(parts.month).toBe("2026-12");
    expect(normalizeDateToIso("2026-12-12T01:30:00Z")).toBe("2026-12-11");
  });

  it("extracts only clean first names and strips PII like CPF, phone, email, and URLs", () => {
    expect(extractFirstName("Rodrigo Silva")).toBe("Rodrigo");
    expect(extractFirstName("Mariana Costa")).toBe("Mariana");
    expect(extractFirstName("Gustavo Mendes (11988887777) CPF 123.456.789-00")).toBe("Gustavo");
    expect(
      sanitizeFreeText("Sessão email@teste.com https://drive.google.com/abc 123.456.789-00")
    ).toBe("Sessão");
  });

  it("disambiguates duplicate first names with second-word initial only", () => {
    const map = buildSafeClientNameMap([
      { id: "c1", name: "Rodrigo Silva" },
      { id: "c4", name: "Rodrigo Almeida" },
      { id: "c2", name: "Mariana Costa" },
    ]);

    expect(map.get("c1")).toBe("Rodrigo S.");
    expect(map.get("c4")).toBe("Rodrigo A.");
    expect(map.get("c2")).toBe("Mariana");
  });
});

describe("Security utilities", () => {
  it("generates high-entropy tokens and hashes deterministically", async () => {
    const token = generateMuseApiToken();
    expect(token.startsWith("nlz_live_")).toBe(true);
    expect(token.length).toBeGreaterThan(40);
    expect(getTokenPrefix(token)).toContain("nlz_live_");

    const hashA = await sha256Hex(token);
    const hashB = await sha256Hex(token);
    expect(hashA).toBe(hashB);
    expect(hashA.length).toBe(64);
    expect(constantTimeEqual(hashA, hashB)).toBe(true);
    expect(constantTimeEqual(hashA, "0".repeat(64))).toBe(false);
  });

  it("extracts tokens only from valid Authorization Bearer or x-api-key headers", () => {
    const h1 = new Headers({ authorization: "Bearer nlz_live_1234567890abcdef" });
    expect(extractApiTokenFromHeaders(h1)).toBe("nlz_live_1234567890abcdef");

    const h2 = new Headers({ "x-api-key": "nlz_live_1234567890abcdef" });
    expect(extractApiTokenFromHeaders(h2)).toBe("nlz_live_1234567890abcdef");

    const hShort = new Headers({ authorization: "Bearer short" });
    expect(extractApiTokenFromHeaders(hShort)).toBeNull();
  });

  it("validates HTTPS-only Drive links and rejects insecure/local URLs", () => {
    expect(validateSafeHttpsLink("https://drive.google.com/file/d/123/view")).toBe(
      "https://drive.google.com/file/d/123/view"
    );
    expect(validateSafeHttpsLink("")).toBe("");
    expect(() => validateSafeHttpsLink("http://drive.google.com/file/d/123")).toThrow();
    expect(() => validateSafeHttpsLink("https://localhost/steal")).toThrow();
    expect(() => validateSafeHttpsLink("javascript:alert(1)")).toThrow();
  });
});

describe("Reports & Zero-PII verification", () => {
  it("computes daily briefing accurately across all studio modules with zero PII", () => {
    const dataset = makeSampleDataset();
    const briefing = buildDailyBriefing(dataset);

    expect(briefing.clients.total_clients).toBe(4);
    expect(briefing.clients.new_today).toBe(2);
    expect(briefing.clients.waitlist_count).toBe(1);

    expect(briefing.financial.today.income).toBe(1200);
    expect(briefing.financial.today.expense).toBe(300);
    expect(briefing.financial.today.net).toBe(900);
    expect(briefing.financial.month.income).toBe(3700);
    expect(briefing.financial.month.expense).toBe(300);
    expect(briefing.financial.month.net).toBe(3400);

    expect(briefing.agenda.today.count).toBe(1);
    expect(briefing.agenda.today.clients[0].first_name).toBe("Rodrigo");
    expect(briefing.agenda.tomorrow.count).toBe(3);
    expect(briefing.agenda.tomorrow.clients.map((c) => c.first_name)).toEqual([
      "Rodrigo",
      "Mariana",
      "Gustavo",
    ]);

    expect(briefing.agenda.month_summary.total_active_appointments).toBe(4);
    expect(briefing.agenda.month_summary.cancellation_analytics.total_cancelled).toBe(1);
    expect(briefing.agenda.month_summary.cancellation_analytics.by_client).toBe(1);

    expect(briefing.inventory.low_stock_count).toBe(1);
    expect(briefing.inventory.expired_count).toBe(1);
    expect(briefing.inventory.expiring_30d_count).toBe(1);

    expect(briefing.courses.total_courses).toBe(1);
    expect(briefing.mentorship.active_mentees).toBe(1);
    expect(briefing.mentorship.overdue_tasks_count).toBe(1);
    expect(briefing.strategy.monthly_goal_progress_pct).toBe(37);

    const serialized = JSON.stringify(briefing);
    expect(serialized).not.toContain("11988887777");
    expect(serialized).not.toContain("123.456.789-00");
    expect(serialized).not.toContain("Silva");
    expect(serialized).not.toContain("Costa");
    expect(serialized).not.toContain("Mendes");
  });
});

describe("Muse confirmation & complete checkout workflows", () => {
  it("builds zero-PII checkout preview with remaining value and sellable products", () => {
    const { clients, appointments, inventory } = createInMemoryCheckoutAdapter();
    const preview = buildAppointmentCheckoutPreview({
      date: "2026-12-11",
      clients,
      appointments,
      inventoryItems: inventory,
    });

    expect(preview.sessions_count).toBe(1);
    expect(preview.sessions[0].first_name).toBe("Rodrigo");
    expect(preview.sessions[0].remaining_value).toBe(700);
    expect(preview.sellable_products.length).toBe(1);
    expect(preview.sellable_products[0].name).toBe("Pomada Pós-Tattoo");
    expect(JSON.stringify(preview)).not.toContain("Silva");
  });

  it("handles confirm, reschedule conflict guards, and validated cancel actions", async () => {
    const { db, appointments } = createInMemoryCheckoutAdapter();

    const confirmed = await performUpdateAppointmentStatus(db, {
      appointment_id: "22222222-2222-4222-8222-222222222222",
      action: "confirm",
    });
    expect(confirmed.new_status).toBe("Confirmado");

    // Blocked day (2026-12-14 has all_day block)
    await expect(
      performUpdateAppointmentStatus(db, {
        appointment_id: "22222222-2222-4222-8222-222222222222",
        action: "reschedule",
        new_date: "2026-12-14",
        new_start_time: "10:00",
      })
    ).rejects.toThrow(/bloqueio/i);

    // Overlapping session on 2026-12-12 14:00-16:00
    await expect(
      performUpdateAppointmentStatus(db, {
        appointment_id: "22222222-2222-4222-8222-222222222222",
        action: "reschedule",
        new_date: "2026-12-12",
        new_start_time: "14:30",
      })
    ).rejects.toThrow(/Conflito/i);

    // Cancel requires actor & reason
    await expect(
      performUpdateAppointmentStatus(db, {
        appointment_id: "33333333-3333-4333-8333-333333333333",
        action: "cancel",
      })
    ).rejects.toThrow(/quem cancelou/i);

    const cancelled = await performUpdateAppointmentStatus(db, {
      appointment_id: "33333333-3333-4333-8333-333333333333",
      action: "cancel",
      cancelled_by: "cliente",
      cancellation_reason: "Imprevisto pessoal",
    });
    expect(cancelled.new_status).toBe("Cancelado");
    expect(appointments.find((a) => a.id === "33333333-3333-4333-8333-333333333333")?.cancelled_by).toBe(
      "cliente"
    );
  });

  it("completes full Recebido checkout with Drive link + product sale, updates stock, and blocks double checkout", async () => {
    const { db, appointments, inventory, financials, movements } =
      createInMemoryCheckoutAdapter();

    const result = await performCheckoutAppointment(db, {
      appointment_id: "11111111-1111-4111-8111-111111111111",
      checkout_status: "Recebido",
      payment_method: "Pix",
      drive_link: "https://drive.google.com/file/d/comprovante123/view",
      products: [{ product_name: "Pomada Pós-Tattoo", quantity: 2 }],
    });

    expect(result.ok).toBe(true);
    expect(result.session_value).toBe(700); // 900 total - 200 deposit
    expect(result.products_total).toBe(90); // 2 * 45
    expect(result.total_settled).toBe(790);
    expect(result.drive_link_saved).toBe(true);
    expect(result.financial_entries_created_count).toBe(2);

    const updatedAppt = appointments.find((a) => a.id === "11111111-1111-4111-8111-111111111111")!;
    expect(updatedAppt.status).toBe("Concluído");
    expect(updatedAppt.drive_link).toBe("https://drive.google.com/file/d/comprovante123/view");

    expect(inventory.find((i) => i.name === "Pomada Pós-Tattoo")?.quantity).toBe(8);
    expect(movements.length).toBe(1);
    expect(financials.every((f) => f.drive_link === "https://drive.google.com/file/d/comprovante123/view")).toBe(true);

    // Prevent duplicate checkout on already Concluído session
    await expect(
      performCheckoutAppointment(db, {
        appointment_id: "11111111-1111-4111-8111-111111111111",
        checkout_status: "Recebido",
      })
    ).rejects.toThrow(/duplicado/i);
  });

  it("allows Recebido checkout when appointment already has a legacy or modern deposit (Sinal) row", async () => {
    const { db, financials } = createInMemoryCheckoutAdapter();

    // Simulate legacy deposit row (category: null, description: "Sinal de Agendamento - ...")
    financials.push({
      id: "fin-deposit-legacy",
      appointment_id: "22222222-2222-4222-8222-222222222222",
      type: "entrada",
      category: null,
      description: "Sinal de Agendamento - Rodrigo Silva",
      value: 50,
    });

    expect(
      isFinalSessionTransaction({
        type: "entrada",
        category: null,
        description: "Sinal de Agendamento - Rodrigo Silva",
      })
    ).toBe(false);
    expect(
      isFinalSessionTransaction({
        type: "entrada",
        category: "sinal",
        description: "Sinal de Agendamento - Rodrigo Silva",
      })
    ).toBe(false);
    expect(
      isFinalSessionTransaction({
        type: "entrada",
        category: "tatuagem",
        description: "Sessão de Tattoo - Rodrigo Silva (Pix)",
      })
    ).toBe(true);

    const res = await performCheckoutAppointment(db, {
      appointment_id: "22222222-2222-4222-8222-222222222222",
      checkout_status: "Recebido",
      received_value: 600,
      payment_method: "Pix",
    });
    expect(res.ok).toBe(true);
    expect(res.session_value).toBe(600);
    // Both deposit + final session payment exist for the same appointment
    const apptsFinRows = financials.filter(
      (f) => f.appointment_id === "22222222-2222-4222-8222-222222222222"
    );
    expect(apptsFinRows.length).toBe(2);
  });

  it("handles Permuta checkout deducting session + products from client barter_balance", async () => {
    const { db, clients } = createInMemoryCheckoutAdapter();

    const result = await performCheckoutAppointment(db, {
      appointment_id: "44444444-4444-4444-8444-444444444444",
      checkout_status: "Permuta",
      received_value: 1000,
      barter_description: "Campanha Reels",
      products: [{ product_name: "Pomada Pós-Tattoo", quantity: 1 }],
    });

    expect(result.barter_balance_after).toBe(455); // 1500 - (1000 + 45)
    expect(clients.find((c) => c.id === "c3")?.barter_balance).toBe(455);
  });

  it("creates appointments by client name with default 150-minute duration and blocks conflicts", async () => {
    const { db, appointments } = createInMemoryCheckoutAdapter();

    const created = await performCreateAppointment(db, {
      client_name: "Rodrigo Silva",
      date: "2026-12-13",
      start_time: "10:00",
    });
    expect(created.ok).toBe(true);
    expect(created.status).toBe("Agendado");
    expect(created.start_time).toBe("10:00");
    expect(created.end_time).toBe("12:30"); // 150 min default
    expect(created.total_value).toBe(0);
    expect(appointments.find((a) => a.id === created.appointment_id)?.type).toBe("Tatuagem");

    // Overlapping session on the same day is blocked
    await expect(
      performCreateAppointment(db, {
        client_name: "Mariana Costa",
        date: "2026-12-13",
        start_time: "11:00",
      })
    ).rejects.toThrow(/Conflito/i);

    // Blocked day (2026-12-14 has all_day block)
    await expect(
      performCreateAppointment(db, {
        client_name: "Mariana Costa",
        date: "2026-12-14",
        start_time: "10:00",
      })
    ).rejects.toThrow(/bloqueio/i);

    // Ambiguous name (two Rodrigos) and unknown client
    await expect(
      performCreateAppointment(db, {
        client_name: "Rodrigo",
        date: "2026-12-13",
        start_time: "14:00",
      })
    ).rejects.toThrow(/client_id/i);
    await expect(
      performCreateAppointment(db, {
        client_name: "Zé Ninguém",
        date: "2026-12-13",
        start_time: "14:00",
      })
    ).rejects.toThrow(/não encontrado/i);

    // Deposit cannot exceed total
    await expect(
      performCreateAppointment(db, {
        client_name: "Mariana Costa",
        date: "2026-12-13",
        start_time: "14:00",
        total_value: 100,
        deposit: 150,
      })
    ).rejects.toThrow(/sinal/i);
  });

  it("creates mentorship appointment by client_id with explicit times and values", async () => {
    const { db, appointments } = createInMemoryCheckoutAdapter();

    const created = await performCreateAppointment(db, {
      client_id: "c2",
      date: "2026-12-13",
      start_time: "15:00",
      end_time: "16:00",
      type: "Mentoria 1 a 1",
      total_value: 300,
      deposit: 50,
    });
    expect(created.ok).toBe(true);
    expect(created.end_time).toBe("16:00");
    expect(created.remaining_value).toBe(250);
    const stored = appointments.find((a) => a.id === created.appointment_id)!;
    expect(stored.type).toBe("Mentoria 1 a 1");
    expect(stored.value).toBe(300);
    expect(stored.deposit).toBe(50);
  });
});

describe("update_appointment_value", () => {
  it("updates total value keeping the current deposit", async () => {
    const { db, appointments } = createInMemoryCheckoutAdapter();
    // 2222...: value 650, deposit 0, Agendado
    const result = await performUpdateAppointmentValue(db, {
      appointment_id: "22222222-2222-4222-8222-222222222222",
      total_value: 230,
    });
    expect(result.ok).toBe(true);
    expect(result.previous_total_value).toBe(650);
    expect(result.total_value).toBe(230);
    expect(result.deposit).toBe(0);
    expect(result.remaining_value).toBe(230);
    expect(result.client_first_name).toBe("Rodrigo");
    const stored = appointments.find(
      (a) => a.id === "22222222-2222-4222-8222-222222222222"
    );
    expect(stored?.value).toBe(230);
    expect(stored?.deposit).toBe(0);
  });

  it("updates total value and deposit together", async () => {
    const { db, appointments } = createInMemoryCheckoutAdapter();
    // 1111...: value 900, deposit 200, Confirmado
    const result = await performUpdateAppointmentValue(db, {
      appointment_id: "11111111-1111-4111-8111-111111111111",
      total_value: 230,
      deposit: 50,
    });
    expect(result.previous_total_value).toBe(900);
    expect(result.previous_deposit).toBe(200);
    expect(result.total_value).toBe(230);
    expect(result.deposit).toBe(50);
    expect(result.remaining_value).toBe(180);
    const stored = appointments.find(
      (a) => a.id === "11111111-1111-4111-8111-111111111111"
    );
    expect(stored?.value).toBe(230);
    expect(stored?.deposit).toBe(50);
  });

  it("zeroes a session with no receipt when deposit is also zeroed", async () => {
    const { db } = createInMemoryCheckoutAdapter();
    const result = await performUpdateAppointmentValue(db, {
      appointment_id: "11111111-1111-4111-8111-111111111111",
      total_value: 0,
      deposit: 0,
    });
    expect(result.total_value).toBe(0);
    expect(result.deposit).toBe(0);
    expect(result.remaining_value).toBe(0);
  });

  it("rejects deposit greater than total, including kept deposit", async () => {
    const { db } = createInMemoryCheckoutAdapter();
    await expect(
      performUpdateAppointmentValue(db, {
        appointment_id: "22222222-2222-4222-8222-222222222222",
        total_value: 100,
        deposit: 150,
      })
    ).rejects.toThrow(/sinal não pode ser maior/i);
    // Existing deposit 200 kept while zeroing total must also be rejected.
    await expect(
      performUpdateAppointmentValue(db, {
        appointment_id: "11111111-1111-4111-8111-111111111111",
        total_value: 0,
      })
    ).rejects.toThrow(/deposit: 0/i);
  });

  it("rejects unknown appointment and negative values", async () => {
    const { db } = createInMemoryCheckoutAdapter();
    await expect(
      performUpdateAppointmentValue(db, {
        appointment_id: "99999999-9999-4999-8999-999999999999",
        total_value: 230,
      })
    ).rejects.toThrow(/não encontrado/i);
    await expect(
      performUpdateAppointmentValue(db, {
        appointment_id: "22222222-2222-4222-8222-222222222222",
        total_value: -10,
      })
    ).rejects.toThrow(/Valor total inválido/i);
    await expect(
      performUpdateAppointmentValue(db, {
        appointment_id: "22222222-2222-4222-8222-222222222222",
        total_value: 230,
        deposit: -1,
      })
    ).rejects.toThrow(/sinal inválido/i);
  });

  it("blocks editing a concluded/checked-out session", async () => {
    const { db, appointments } = createInMemoryCheckoutAdapter();
    const target = appointments.find(
      (a) => a.id === "22222222-2222-4222-8222-222222222222"
    );
    if (target) target.status = "Concluído";
    await expect(
      performUpdateAppointmentValue(db, {
        appointment_id: "22222222-2222-4222-8222-222222222222",
        total_value: 230,
      })
    ).rejects.toThrow(/já teve baixa/i);
    expect(target?.value).toBe(650);
  });
});

describe("set_client_fixed_value & get_clients_pricing", () => {
  it("sets fixed value by exact name and clears it with null", async () => {
    const { db, clients } = createInMemoryCheckoutAdapter();
    const set = await performSetClientFixedValue(db, {
      client_name: "rodrigo silva",
      fixed_value: 235,
    });
    expect(set.ok).toBe(true);
    expect(set.client_first_name).toBe("Rodrigo");
    expect(set.previous_fixed_value).toBeNull();
    expect(set.fixed_value).toBe(235);
    expect(clients.find((c) => c.id === "c1")?.fixed_session_value).toBe(235);

    const cleared = await performSetClientFixedValue(db, {
      client_name: "Rodrigo Silva",
      fixed_value: null,
    });
    expect(cleared.previous_fixed_value).toBe(235);
    expect(cleared.fixed_value).toBeNull();
    expect(clients.find((c) => c.id === "c1")?.fixed_session_value).toBeNull();
  });

  it("rejects negative fixed value, unknown and ambiguous clients", async () => {
    const { db } = createInMemoryCheckoutAdapter();
    await expect(
      performSetClientFixedValue(db, { client_name: "Mariana Costa", fixed_value: -5 })
    ).rejects.toThrow(/Valor fixo inválido/i);
    await expect(
      performSetClientFixedValue(db, { client_name: "Ninguém", fixed_value: 235 })
    ).rejects.toThrow(/não encontrado/i);
    // Two Rodrigos: partial name is ambiguous.
    await expect(
      performSetClientFixedValue(db, { client_name: "Rodrigo", fixed_value: 235 })
    ).rejects.toThrow(/mais de um cliente/i);
  });

  it("create_appointment uses client fixed value when total_value is omitted", async () => {
    const { db, appointments } = createInMemoryCheckoutAdapter();
    await performSetClientFixedValue(db, {
      client_name: "Mariana Costa",
      fixed_value: 235,
    });

    const created = await performCreateAppointment(db, {
      client_name: "Mariana Costa",
      date: "2026-12-22",
      start_time: "10:00",
    });
    expect(created.total_value).toBe(235);
    expect(created.used_client_fixed_value).toBe(true);
    expect(created.remaining_value).toBe(235);
    expect(
      appointments.find((a) => a.id === created.appointment_id)?.value
    ).toBe(235);

    // Explicit total_value wins over the fixed value.
    const explicit = await performCreateAppointment(db, {
      client_name: "Mariana Costa",
      date: "2026-12-23",
      start_time: "10:00",
      total_value: 350,
    });
    expect(explicit.total_value).toBe(350);
    expect(explicit.used_client_fixed_value).toBe(false);

    // Client without fixed value keeps default 0.
    const noFixed = await performCreateAppointment(db, {
      client_name: "Rodrigo Almeida",
      date: "2026-12-24",
      start_time: "10:00",
    });
    expect(noFixed.total_value).toBe(0);
    expect(noFixed.used_client_fixed_value).toBe(false);
  });

  it("get_clients_pricing lists first names ordered by value with counts", async () => {
    const { db } = createInMemoryCheckoutAdapter();
    await performSetClientFixedValue(db, {
      client_name: "Rodrigo Silva",
      fixed_value: 350,
    });
    await performSetClientFixedValue(db, {
      client_name: "Mariana Costa",
      fixed_value: 235,
    });
    await performSetClientFixedValue(db, {
      client_name: "Rodrigo Almeida",
      fixed_value: 235,
    });

    const pricing = await performGetClientsPricing(db);
    expect(pricing.total_clients_with_fixed_value).toBe(3);
    expect(pricing.clients.map((c) => c.fixed_value)).toEqual([235, 235, 350]);
    expect(pricing.by_value).toEqual([
      { fixed_value: 235, clients_count: 2 },
      { fixed_value: 350, clients_count: 1 },
    ]);
    // First name only, no surname/PII leakage.
    for (const c of pricing.clients) {
      expect(c.first_name).not.toMatch(/Silva|Costa|Almeida/);
    }
  });
});

describe("Finanças: add_transaction & register_revenue", () => {
  const fixedNow = new Date("2026-12-11T15:00:00Z"); // 12:00 BRT

  it("lança despesa com padrões (Pessoal + Outros) e entrada com carteira/categoria nomeadas", async () => {
    const { db, transactions } = createInMemoryFinancasAdapter();

    const expense = await performAddTransaction(db, { amount: 50, description: "Mercado" }, fixedNow);
    expect(expense.ok).toBe(true);
    expect(expense.type).toBe("expense");
    expect(expense.date).toBe("2026-12-11");
    expect(expense.wallet_name).toBe("Pessoal");
    expect(expense.category_name).toBe("Outros");
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({
      type: "expense",
      amount: 50,
      wallet_id: "mrt4jgx701ga3",
      category_id: "c_outros_exp",
      description: "Mercado",
    });

    const income = await performAddTransaction(
      db,
      { type: "income", amount: 5000, wallet_name: "estudio", category_name: "salário" },
      fixedNow
    );
    expect(income.wallet_name).toBe("Estúdio");
    expect(income.category_name).toBe("Salário");
    expect(transactions).toHaveLength(2);
  });

  it("rejeita valor inválido, carteira desconhecida e categoria de tipo errado", async () => {
    const { db } = createInMemoryFinancasAdapter();
    await expect(performAddTransaction(db, { amount: 0 })).rejects.toThrow(/maior que zero/i);
    await expect(performAddTransaction(db, { amount: -10 })).rejects.toThrow(/maior que zero/i);
    await expect(
      performAddTransaction(db, { amount: 50, wallet_name: "Carteira X" })
    ).rejects.toThrow(/não encontrada/i);
    await expect(
      performAddTransaction(db, { amount: 50, category_name: "Inexistente" })
    ).rejects.toThrow(/não encontrada/i);
    // Salário é categoria de entrada, não de despesa
    await expect(
      performAddTransaction(db, { amount: 50, category_name: "Salário" })
    ).rejects.toThrow(/não encontrada/i);
  });

  it("registra faturamento de R$ 1.000 com distribuição 40/35/25 e cascata pras caixinhas", async () => {
    const { db, transactions, billings, boxTransactions } = createInMemoryFinancasAdapter();

    const res = await performRegisterRevenue(db, { amount: 1000, description: "Semana" }, fixedNow);
    expect(res.ok).toBe(true);
    expect(res.amount).toBe(1000);
    expect(res.date).toBe("2026-12-11");
    expect(res.distributed).toBe(1000);
    expect(res.undistributed).toBe(0);
    expect(res.distributions).toEqual([
      { wallet_id: "mrt5podkpp2fe", wallet_name: "Estúdio", percentage: 40, amount: 400 },
      { wallet_id: "mrt4jgx701ga3", wallet_name: "Pessoal", percentage: 35, amount: 350 },
      { wallet_id: "mrt4jlze8j8h4", wallet_name: "Investimento", percentage: 25, amount: 250 },
    ]);

    expect(billings).toHaveLength(1);
    expect(billings[0]).toMatchObject({ amount: 1000, description: "Semana" });
    // jsonb no mesmo formato do app: chaves wallet_id/percentage/amount
    expect(billings[0].distributions).toEqual([
      { wallet_id: "mrt5podkpp2fe", percentage: 40, amount: 400 },
      { wallet_id: "mrt4jgx701ga3", percentage: 35, amount: 350 },
      { wallet_id: "mrt4jlze8j8h4", percentage: 25, amount: 250 },
    ]);

    expect(transactions).toHaveLength(3);
    expect(
      transactions.every(
        (t) =>
          t.type === "income" && t.category_id === "c_faturamento" && t.billing_id === res.billing_id
      )
    ).toBe(true);

    // Cascata: Investimento (250) → Bitcoin 25, Casa 50, Cofrinho 125, Dentista 50;
    // Estúdio (400) → Estoque 80; Pessoal (350) → Fundo 35; Marketing 0% ignorado.
    expect(boxTransactions).toHaveLength(6);
    const byBox = new Map(boxTransactions.map((b) => [b.box_id, b.amount]));
    expect(byBox.get("box-bitcoin")).toBe(25);
    expect(byBox.get("box-casa")).toBe(50);
    expect(byBox.get("box-cofrinho")).toBe(125);
    expect(byBox.get("box-dentista")).toBe(50);
    expect(byBox.get("box-estoque")).toBe(80);
    expect(byBox.get("box-emergencia")).toBe(35);
    expect(boxTransactions.every((b) => b.type === "in" && b.billing_id === res.billing_id)).toBe(true);
  });

  it("deixa resto não distribuído quando a soma das regras é menor que 100", async () => {
    const { db } = createInMemoryFinancasAdapter({
      distributions: [
        { id: "d1", wallet_id: "mrt5podkpp2fe", percentage: 40 },
        { id: "d2", wallet_id: "mrt4jgx701ga3", percentage: 35 },
      ],
    });
    const res = await performRegisterRevenue(db, { amount: 1000 }, fixedNow);
    expect(res.distributed).toBe(750);
    expect(res.undistributed).toBe(250);
    expect(res.distributions).toHaveLength(2);
  });

  it("rejeita faturamento sem regras, com soma maior que 100 e valor inválido", async () => {
    const noRules = createInMemoryFinancasAdapter({ distributions: [] });
    await expect(performRegisterRevenue(noRules.db, { amount: 100 })).rejects.toThrow(/nenhuma regra/i);
    const over = createInMemoryFinancasAdapter({
      distributions: [
        { id: "d1", wallet_id: "mrt5podkpp2fe", percentage: 70 },
        { id: "d2", wallet_id: "mrt4jgx701ga3", percentage: 40 },
      ],
    });
    await expect(performRegisterRevenue(over.db, { amount: 100 })).rejects.toThrow(/100%/);
    await expect(performRegisterRevenue(noRules.db, { amount: 0 })).rejects.toThrow(/maior que zero/i);
  });
});

describe("MCP protocol & scope isolation", () => {
  it("blocks write tools for read-only keys and executes them for write:agenda_checkout keys", async () => {
    const dataset = makeSampleDataset();
    const { db } = createInMemoryCheckoutAdapter();

    // Read-only key cannot run checkout_appointment
    const forbiddenRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "checkout_appointment",
          arguments: {
            appointment_id: "11111111-1111-4111-8111-111111111111",
            checkout_status: "Recebido",
          },
        },
      },
      {
        scopes: ["read:reports"],
        loadDataset: async () => dataset,
        loadCheckoutPreview: async (date) =>
          buildAppointmentCheckoutPreview({
            date,
            clients: dataset.clients,
            appointments: dataset.appointments,
            inventoryItems: dataset.inventoryItems,
          }),
        checkoutDb: db,
        financasDb: createInMemoryFinancasAdapter().db,
      }
    );
    expect((forbiddenRes.body as { error: { code: number } }).error.code).toBe(-32003);

    // Key with write:agenda_checkout sees all 16 tools and can run update_appointment_status
    const listRes = await handleMcpJsonRpc(
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      async () => dataset
    );
    const tools = (listRes.body as { result: { tools: Array<{ name: string }> } }).result.tools;
    expect(tools.length).toBe(16);
    expect(tools.map((t) => t.name)).toContain("create_appointment");
    expect(tools.map((t) => t.name)).toContain("update_appointment_value");
    expect(tools.map((t) => t.name)).toContain("set_client_fixed_value");
    expect(tools.map((t) => t.name)).toContain("get_clients_pricing");
    expect(tools.map((t) => t.name)).toContain("add_transaction");
    expect(tools.map((t) => t.name)).toContain("register_revenue");

    const writeRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "update_appointment_status",
          arguments: {
            appointment_id: "22222222-2222-4222-8222-222222222222",
            action: "confirm",
          },
        },
      },
      {
        scopes: ["read:reports", "write:agenda_checkout"],
        loadDataset: async () => dataset,
        loadCheckoutPreview: async (date) =>
          buildAppointmentCheckoutPreview({
            date,
            clients: dataset.clients,
            appointments: dataset.appointments,
            inventoryItems: dataset.inventoryItems,
          }),
        checkoutDb: db,
        financasDb: createInMemoryFinancasAdapter().db,
      }
    );
    const structured = (
      writeRes.body as { result: { structuredContent: { ok: boolean; new_status: string } } }
    ).result.structuredContent;
    expect(structured.ok).toBe(true);
    expect(structured.new_status).toBe("Confirmado");
  });

  it("blocks finance tools for agenda-only keys and executes them for write:financas keys", async () => {
    const dataset = makeSampleDataset();
    const { db: financasDb, transactions } = createInMemoryFinancasAdapter();

    const loadCheckoutPreview = async (date?: string) =>
      buildAppointmentCheckoutPreview({
        date,
        clients: dataset.clients,
        appointments: dataset.appointments,
        inventoryItems: dataset.inventoryItems,
      });

    // Key with only write:agenda_checkout cannot run add_transaction
    const forbiddenFin = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "add_transaction",
          arguments: { amount: 50, description: "Mercado" },
        },
      },
      {
        scopes: ["read:reports", "write:agenda_checkout"],
        loadDataset: async () => dataset,
        loadCheckoutPreview,
        checkoutDb: createInMemoryCheckoutAdapter().db,
        financasDb,
      }
    );
    expect((forbiddenFin.body as { error: { code: number } }).error.code).toBe(-32003);

    // Key with write:financas runs add_transaction and register_revenue
    const ctx = {
      scopes: ["read:reports", "write:financas"],
      loadDataset: async () => dataset,
      loadCheckoutPreview,
      checkoutDb: createInMemoryCheckoutAdapter().db,
      financasDb,
    };
    const addRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "add_transaction",
          arguments: { amount: 50, description: "Mercado" },
        },
      },
      ctx
    );
    const addStructured = (
      addRes.body as { result: { structuredContent: { ok: boolean; wallet_name: string } } }
    ).result.structuredContent;
    expect(addStructured.ok).toBe(true);
    expect(addStructured.wallet_name).toBe("Pessoal");
    expect(transactions).toHaveLength(1);

    const revRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: {
          name: "register_revenue",
          arguments: { amount: 1000, description: "Semana" },
        },
      },
      ctx
    );
    const revStructured = (
      revRes.body as {
        result: { structuredContent: { ok: boolean; distributed: number; undistributed: number } };
      }
    ).result.structuredContent;
    expect(revStructured.ok).toBe(true);
    expect(revStructured.distributed).toBe(1000);
    expect(revStructured.undistributed).toBe(0);
  });

  it("serves schedule overview cleanly via MCP", async () => {
    const dataset = makeSampleDataset();
    const callRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "get_schedule_overview", arguments: { days: 3 } },
      },
      async () => dataset
    );
    expect(callRes.status).toBe(200);
    const callBody = callRes.body as {
      result: { structuredContent: ReturnType<typeof buildScheduleOverview> };
    };
    expect(callBody.result.structuredContent.tomorrow.count).toBe(3);
  });
});

import {
  performCreateInventoryItem,
  performListInventoryItems,
  performRegisterInventoryEntry,
  performRegisterInventoryExit,
  type EstoqueDatabaseAdapter,
  type InventoryItemRow,
} from "../../supabase/functions/luizart-muse-api/estoque.ts";

describe("Estoque: itens, entrada e baixa", () => {
  function makeEstoqueDb(): EstoqueDatabaseAdapter & { items: InventoryItemRow[] } {
    const items: InventoryItemRow[] = [
      {
        id: "item-1",
        name: "Fita Crepe Adesiva",
        category: "Descartáveis & EPI",
        unit: "un",
        quantity: 10,
        min_quantity: 2,
        unit_cost: 2.9,
      },
    ];
    return {
      items,
      async listInventoryItems() {
        return items;
      },
      async createInventoryItem(params) {
        const item: InventoryItemRow = {
          id: `item-${items.length + 1}`,
          name: String(params.p_name),
          category: String(params.p_category),
          unit: String(params.p_unit),
          quantity: Number(params.p_quantity),
          min_quantity: Number(params.p_min_quantity),
          unit_cost: Number(params.p_unit_cost),
        };
        items.push(item);
        return item;
      },
      async registerInventoryMovement(params) {
        const item = items.find((i) => i.id === params.p_item_id)!;
        const previous = item.quantity;
        const qty = Number(params.p_quantity);
        item.quantity =
          params.p_movement_type === "entrada" ? previous + qty : previous - qty;
        return {
          item,
          movement: { previous_quantity: previous, new_quantity: item.quantity },
        };
      },
      async updateInventoryItem(id, fields) {
        const item = items.find((i) => i.id === id)!;
        Object.assign(item, fields);
        return item;
      },
    };
  }

  it("lista saldos e bloqueia cadastro duplicado", async () => {
    const db = makeEstoqueDb();
    const list = await performListInventoryItems(db, {});
    expect(list.total_items).toBe(1);
    expect(list.items[0].quantity).toBe(10);
    await expect(
      performCreateInventoryItem(db, { name: "fita crepe adesiva" })
    ).rejects.toThrow(/Já existe/);
  });

  it("cadastra item novo e dá entrada e baixa com saldo consistente", async () => {
    const db = makeEstoqueDb();
    const created = await performCreateInventoryItem(db, {
      name: "Papel toalha",
      category: "Descartáveis & EPI",
      unit: "pct",
      quantity: 3,
      min_quantity: 1,
    });
    expect(created.item.quantity).toBe(3);

    const entry = await performRegisterInventoryEntry(db, {
      item_name: "Papel toalha",
      quantity: 2,
      reason: "Compra mercado",
    });
    expect(entry.new_quantity).toBe(5);

    const exit = await performRegisterInventoryExit(db, {
      item_name: "Papel toalha",
      quantity: 5,
      reason: "Uso em sessão",
    });
    expect(exit.new_quantity).toBe(0);
    expect(exit.item.low_stock).toBe(true);
  });

  it("bloqueia baixa maior que o saldo", async () => {
    const db = makeEstoqueDb();
    await expect(
      performRegisterInventoryExit(db, { item_name: "Fita Crepe Adesiva", quantity: 11 })
    ).rejects.toThrow(/maior que o estoque/);
  });
});
