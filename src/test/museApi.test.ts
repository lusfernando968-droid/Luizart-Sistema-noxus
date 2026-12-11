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
        id: "a1",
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
        id: "a2",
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
        id: "a3",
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
        id: "a4",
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
        id: "a5",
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
        id: "i1",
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
        id: "i2",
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

describe("Privacy & Brazil Timezone guards", () => {
  it("resolves America/Sao_Paulo dates accurately across UTC midnight boundaries", () => {
    // 2026-12-12 01:30 UTC is still 2026-12-11 22:30 in BRT (UTC-3)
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

    // Assert zero PII leaked anywhere in serialized briefing or text summary
    const serialized = JSON.stringify(briefing);
    expect(serialized).not.toContain("11988887777");
    expect(serialized).not.toContain("123.456.789-00");
    expect(serialized).not.toContain("Silva");
    expect(serialized).not.toContain("Costa");
    expect(serialized).not.toContain("Mendes");
  });

  it("handles MCP Streamable HTTP JSON-RPC lifecycle safely and strictly read-only", async () => {
    const dataset = makeSampleDataset();
    const loadDataset = async () => dataset;

    const initRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26" },
      },
      loadDataset
    );
    expect(initRes.status).toBe(200);
    expect(initRes.sessionId).toBeTruthy();

    const notifyRes = await handleMcpJsonRpc(
      { jsonrpc: "2.0", method: "notifications/initialized" },
      loadDataset
    );
    expect(notifyRes.status).toBe(202);

    const listRes = await handleMcpJsonRpc(
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      loadDataset
    );
    const tools = (listRes.body as { result: { tools: Array<{ name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }> } }).result.tools;
    expect(tools.length).toBe(7);
    expect(tools.every((t) => t.annotations.readOnlyHint && !t.annotations.destructiveHint)).toBe(
      true
    );

    const callRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_schedule_overview", arguments: { days: 3 } },
      },
      loadDataset
    );
    expect(callRes.status).toBe(200);
    const callBody = callRes.body as {
      result: { structuredContent: ReturnType<typeof buildScheduleOverview> };
    };
    expect(callBody.result.structuredContent.tomorrow.count).toBe(3);

    const unknownRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "delete_all_clients" },
      },
      loadDataset
    );
    expect((unknownRes.body as { error: { code: number } }).error.code).toBe(-32602);
  });
});
