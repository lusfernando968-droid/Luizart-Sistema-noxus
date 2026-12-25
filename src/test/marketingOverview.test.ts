import { describe, expect, it } from "vitest";
import {
  buildBaseOverview,
  buildCareerProjection,
  countInactive,
  earliestRecordDate,
  overviewPeriodOf,
  periodRange,
  totalRange,
  type AppointmentRow,
  type ClientRow,
  type FinancialRow,
} from "../../supabase/functions/marketing-overview/overview.ts";

// Fixtures sintéticas no formato das tabelas luizart. NÃO são dados reais.
const clients: ClientRow[] = [
  { id: "c1", created_at: "2026-12-20T10:00:00Z", status: "Orçamento", is_student: false, phone: "14999990001" },
  { id: "c2", created_at: "2026-12-01T10:00:00Z", status: "Concluído", is_student: false, phone: "14999990002" },
  { id: "c3", created_at: "2026-10-05T10:00:00Z", status: "Orçamento", is_student: true, phone: null },
  { id: "c4", created_at: "2026-11-10T10:00:00Z", status: "Projeto em Andamento", is_student: false, phone: "123" },
];
const appointments: AppointmentRow[] = [
  { date: "2026-12-22", status: "Concluído", type: "Tatuagem", value: 350, client_id: "c2" },
  { date: "2026-12-10", status: "Concluído", type: "Tatuagem", value: 350, client_id: "c2" },
  { date: "2026-09-01", status: "Concluído", type: "Tatuagem", value: 300, client_id: "c4" },
  { date: "2026-12-28", status: "Agendado", type: "Tatuagem", value: 350, client_id: "c1" },
  { date: "2026-12-15", status: "Cancelado", type: "Tatuagem", value: 350, client_id: "c1" },
];
const financial: FinancialRow[] = [
  { date: "2026-12-22", type: "entrada", status: "Pago", value: 350, category: "tatuagem" },
  { date: "2026-12-10", type: "entrada", status: "Pago", value: "350", category: "tatuagem" },
  { date: "2026-12-12", type: "saida", status: "Pago", value: 100, category: null },
  { date: "2026-11-20", type: "entrada", status: "Pago", value: 200, category: "sinal" },
];

describe("overviewPeriodOf / periodRange", () => {
  it("aceita períodos válidos e cai para 30d", () => {
    expect(overviewPeriodOf("7d")).toBe("7d");
    expect(overviewPeriodOf("12m")).toBe("12m");
    expect(overviewPeriodOf("total")).toBe("total");
    expect(overviewPeriodOf("x")).toBe("30d");
  });
  it("monta período e anterior de mesma duração", () => {
    const range = periodRange("2026-12-25", 30);
    expect(range.since).toBe("2026-11-26");
    expect(range.until).toBe("2026-12-25");
    expect(range.previousSince).toBe("2026-10-27");
    expect(range.previousUntil).toBe("2026-11-25");
  });
});

describe("buildBaseOverview", () => {
  const base = buildBaseOverview(
    clients,
    appointments,
    financial,
    periodRange("2026-12-25", 30),
    "2026-12-25"
  );
  it("conta base, novos, status, telefone e alunos", () => {
    expect(base.totalClients).toBe(4);
    expect(base.newClients).toBe(2);
    expect(base.newClientsPrevious).toBe(1);
    expect(base.byStatus[0]).toEqual({ status: "Orçamento", count: 2 });
    expect(base.clientsWithPhone).toBe(2);
    expect(base.students).toBe(1);
  });
  it("conta agendamentos sem cancelados, sessões e receita", () => {
    expect(base.appointments).toBe(2);
    expect(base.completedSessions).toBe(2);
    expect(base.distinctClientsServed).toBe(1);
    expect(base.revenue).toBe(700);
    expect(base.revenuePrevious).toBe(200);
    expect(base.avgTicket).toBe(350);
  });
  it("inativos seguem a regra da tela de clientes", () => {
    expect(countInactive(clients, appointments, 30, "2026-12-25")).toBe(1);
    expect(base.inactive100).toBe(1);
    expect(base.inactive30).toBe(1);
  });
});

describe("buildCareerProjection", () => {
  it("projeta faixa com conta aberta a partir do ritmo medido", () => {
    const many: AppointmentRow[] = Array.from({ length: 60 }, (_, i) => ({
      date: i < 30 ? "2026-10-15" : "2026-12-15",
      status: "Concluído",
      type: "Tatuagem",
      value: 350,
      client_id: `p${i % 40}`,
    }));
    const projection = buildCareerProjection(many, "2026-12-25");
    expect(projection.measuredSessions).toBe(60);
    expect(projection.measuredPeople).toBe(40);
    expect(projection.sessionsPerClient).toBe(1.5);
    expect(projection.estimateLow).not.toBeNull();
    expect(projection.estimateHigh).toBeGreaterThan(projection.estimateLow ?? 0);
    expect(projection.declaredReference).toBe(1600);
    expect(projection.warning).toContain("curta");
  });
  it("janela curta demais não inventa estimativa", () => {
    const projection = buildCareerProjection(
      [{ date: "2026-12-20", status: "Concluído", type: "Tatuagem", value: 350, client_id: "c1" }],
      "2026-12-25"
    );
    expect(projection.estimateLow).toBeNull();
    expect(projection.estimateHigh).toBeNull();
    expect(projection.warning).toContain("curta demais");
  });
  it("mentoria não entra na projeção de tatuados", () => {
    const projection = buildCareerProjection(
      [{ date: "2026-01-10", status: "Concluído", type: "Mentoria", value: 0, client_id: "c1" }],
      "2026-12-25"
    );
    expect(projection.measuredSessions).toBe(0);
    expect(projection.estimateLow).toBeNull();
  });
});

describe("período total", () => {
  it("conta desde o registro mais antigo, sem anterior comparável", () => {
    const earliest = earliestRecordDate(clients, appointments, financial);
    expect(earliest).toBe("2026-09-01");
    const range = totalRange("2026-12-25", earliest);
    expect(range.since).toBe("2026-09-01");
    expect(range.until).toBe("2026-12-25");
    expect(range.isTotal).toBe(true);
    const base = buildBaseOverview(clients, appointments, financial, range, "2026-12-25");
    expect(base.newClients).toBe(4);
    expect(base.completedSessions).toBe(3);
    expect(base.revenue).toBe(900);
    expect(base.financialSince).toBe("2026-11-20");
    // gráfico cobre os meses do histórico inteiro
    expect(base.monthly.map((m) => m.label)).toEqual(["set/26", "out/26", "nov/26", "dez/26"]);
  });
  it("sem registro nenhum, total é só hoje (não inventa passado)", () => {
    expect(earliestRecordDate([], [], [])).toBeNull();
    const range = totalRange("2026-12-25", null);
    expect(range.since).toBe("2026-12-25");
    expect(range.days).toBe(1);
  });
});
