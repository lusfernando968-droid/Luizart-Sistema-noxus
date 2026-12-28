import { describe, expect, it } from "vitest";
import {
  canonicalJson, normalizeInstagram, normalizePhone, requiredKind, sha256Hex, validCpf,
} from "../../supabase/functions/anamnese/logic";

const now = new Date("2026-12-28T12:00:00Z");
const daysAgo = (days: number) => new Date(+now - days * 86400000).toISOString();

describe("anamnese digital", () => {
  it("exige completa na primeira vez e em novo projeto", () => {
    expect(requiredKind({ submissions: [], now }).kind).toBe("full");
    expect(requiredKind({
      submissions: [{ kind: "full", created_at: daysAgo(10), journey_id: "old" }],
      journeyId: "new", now,
    }).kind).toBe("full");
  });
  it("aplica 90 dias, 6 meses e confirmacao rapida", () => {
    expect(requiredKind({ submissions: [{ kind: "full", created_at: daysAgo(90) }], now }).kind).toBe("intermediate");
    expect(requiredKind({ submissions: [{ kind: "full", created_at: daysAgo(181) }], now }).kind).toBe("full");
    expect(requiredKind({ submissions: [{ kind: "full", created_at: daysAgo(10) }], appointmentId: "a1", now }).kind).toBe("quick");
    expect(requiredKind({
      submissions: [
        { kind: "quick", created_at: daysAgo(0), appointment_id: "a1" },
        { kind: "full", created_at: daysAgo(10) },
      ], appointmentId: "a1", now,
    }).due).toBe(false);
  });
  it("normaliza contato e valida CPF", () => {
    expect(normalizePhone("+55 (14) 99999-1234")).toBe("14999991234");
    expect(normalizeInstagram("https://instagram.com/Luizzz.Art/")).toBe("luizzz.art");
    expect(validCpf("529.982.247-25")).toBe(true);
    expect(validCpf("111.111.111-11")).toBe(false);
  });
  it("hash canonico independe da ordem das chaves", async () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
    expect(await sha256Hex("noxus")).toHaveLength(64);
  });
});
