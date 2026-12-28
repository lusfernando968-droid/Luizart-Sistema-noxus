import { describe, expect, it } from "vitest";
import { firstAnamnesisErrorField, isValidCpf, validateAnamnesisForm } from "@/lib/anamneseValidation";

const validFull = {
  full_name: "Maria da Silva",
  whatsapp: "(14) 99999-1234",
  instagram: "@maria.silva",
  birth_date: "1995-05-10",
  cpf: "529.982.247-25",
  signed_name: "Maria da Silva",
  signature_data_url: `data:image/png;base64,${"a".repeat(1200)}`,
  conditions_reviewed: true,
  has_allergies: false,
  allergies: "",
  uses_medication: false,
  medications: "",
  emergency_name: "João Silva",
  emergency_phone: "14988881234",
  accept_truth: true,
  accept_risks: true,
  accept_privacy: true,
  accept_image: false,
};

describe("validação UX da anamnese", () => {
  it("aceita ficha completa válida sem pomada anestésica", () => {
    expect(validateAnamnesisForm("full", validFull)).toEqual({});
    expect(validFull).not.toHaveProperty("anesthetic_cream");
  });

  it("aponta WhatsApp, CPF, aceites e assinatura nos próprios campos", () => {
    const errors = validateAnamnesisForm("full", {
      ...validFull,
      whatsapp: "9999",
      cpf: "111.111.111-11",
      accept_privacy: false,
      signature_data_url: "",
    });
    expect(errors.whatsapp).toContain("DDD");
    expect(errors.cpf).toContain("CPF");
    expect(errors.accept_privacy).toContain("obrigatório");
    expect(errors.signature_data_url).toContain("assinatura");
    expect(firstAnamnesisErrorField(errors)).toBe("whatsapp");
  });

  it("valida CPF e detalhes condicionais de saúde", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    const errors = validateAnamnesisForm("full", {
      ...validFull,
      has_allergies: true,
      allergies: "",
      uses_medication: true,
      medications: "",
    });
    expect(errors.allergies).toBeTruthy();
    expect(errors.medications).toBeTruthy();
  });
});
