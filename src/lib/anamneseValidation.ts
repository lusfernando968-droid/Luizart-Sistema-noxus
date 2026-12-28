import type { AnamnesisKind } from "@/lib/anamnese";

export type AnamnesisFieldErrors = Record<string, string>;

const digits = (value: unknown) => String(value ?? "").replace(/\D/g, "");
const text = (value: unknown) => String(value ?? "").trim();

export function normalizePhoneDigits(value: unknown): string {
  let phone = digits(value);
  if (phone.startsWith("55") && phone.length > 11) phone = phone.slice(2);
  return phone;
}

export function isValidCpf(value: unknown): boolean {
  const cpf = digits(value);
  if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false;
  for (const pos of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < pos; i++) sum += Number(cpf[i]) * (pos + 1 - i);
    const digit = ((sum * 10) % 11) % 10;
    if (digit !== Number(cpf[pos])) return false;
  }
  return true;
}

function normalizeName(value: unknown): string {
  return text(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
}

function normalizeInstagram(value: unknown): string {
  const raw = text(value);
  if (!raw) return "";
  const match = raw.match(/instagram\.com\/([A-Za-z0-9_.]+)/i);
  return (match?.[1] || raw.replace(/^@/, "")).replace(/\/$/, "").toLowerCase();
}

function ageOn(birthDate: string, now = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const [year, month, day] = birthDate.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  let age = now.getFullYear() - year;
  if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) age--;
  return age;
}

const QUICK_FIELDS = [
  "changed_medication", "changed_illness", "changed_allergy", "pregnancy",
  "alcohol_24h", "skin_injury", "previous_reaction",
] as const;

export function validateAnamnesisForm(kind: AnamnesisKind, form: Record<string, any>): AnamnesisFieldErrors {
  const errors: AnamnesisFieldErrors = {};
  const fullName = text(form.full_name);
  if (!fullName) errors.full_name = "Este campo é obrigatório: informe seu nome completo.";
  else if (fullName.split(/\s+/).length < 2) errors.full_name = "Informe nome e sobrenome.";

  const whatsapp = normalizePhoneDigits(form.whatsapp);
  if (!whatsapp) errors.whatsapp = "Este campo é obrigatório: informe seu WhatsApp com DDD.";
  else if (![10, 11].includes(whatsapp.length)) errors.whatsapp = "Confira o WhatsApp: informe DDD + número válido.";

  if (form.instagram && !/^[A-Za-z0-9_.]{1,30}$/.test(normalizeInstagram(form.instagram))) {
    errors.instagram = "Confira o Instagram informado.";
  }

  const age = ageOn(text(form.birth_date));
  if (!form.birth_date) errors.birth_date = "Este campo é obrigatório: informe sua data de nascimento.";
  else if (age === null || age < 0 || age > 120) errors.birth_date = "Confira sua data de nascimento.";

  if (!digits(form.cpf)) errors.cpf = "Este campo é obrigatório: informe seu CPF.";
  else if (!isValidCpf(form.cpf)) errors.cpf = "Confira o CPF informado.";

  if (age !== null && age >= 0 && age < 18) {
    if (!text(form.guardian_name)) errors.guardian_name = "Este campo é obrigatório: informe o responsável legal.";
    if (!digits(form.guardian_cpf)) errors.guardian_cpf = "Este campo é obrigatório: informe o CPF do responsável.";
    else if (!isValidCpf(form.guardian_cpf)) errors.guardian_cpf = "Confira o CPF do responsável.";
    if (!form.guardian_consent) errors.guardian_consent = "O responsável precisa marcar esta autorização.";
  }

  if (kind === "quick") {
    for (const field of QUICK_FIELDS) {
      if (typeof form[field] !== "boolean") errors[field] = "Responda Sim ou Não para continuar.";
    }
    if ((form.changed_medication || form.changed_illness || form.changed_allergy || form.previous_reaction) && !text(form.changes_detail)) {
      errors.changes_detail = "Descreva o que mudou para o Luiz revisar antes da sessão.";
    }
  } else {
    if (!form.conditions_reviewed) errors.conditions_reviewed = "Marque que revisou a lista de condições de saúde.";
    if (typeof form.has_allergies !== "boolean") errors.has_allergies = "Responda Sim ou Não para continuar.";
    else if (form.has_allergies && !text(form.allergies)) errors.allergies = "Informe quais são suas alergias.";
    if (typeof form.uses_medication !== "boolean") errors.uses_medication = "Responda Sim ou Não para continuar.";
    else if (form.uses_medication && !text(form.medications)) errors.medications = "Informe quais medicamentos você usa.";
    if (!text(form.emergency_name)) errors.emergency_name = "Este campo é obrigatório: informe o contato de emergência.";
    const emergencyPhone = normalizePhoneDigits(form.emergency_phone);
    if (!emergencyPhone) errors.emergency_phone = "Este campo é obrigatório: informe o telefone de emergência.";
    else if (![10, 11].includes(emergencyPhone.length)) errors.emergency_phone = "Confira o telefone de emergência com DDD.";
  }

  if (!form.accept_truth) errors.accept_truth = "Marque este aceite obrigatório para continuar.";
  if (!form.accept_risks) errors.accept_risks = "Marque este aceite obrigatório para continuar.";
  if (!form.accept_privacy) errors.accept_privacy = "Marque este aceite obrigatório para continuar.";
  if (typeof form.accept_image !== "boolean") errors.accept_image = "Escolha Sim ou Não sobre o uso de imagem.";

  if (!text(form.signed_name)) errors.signed_name = "Este campo é obrigatório: digite seu nome completo para assinar.";
  else if (fullName && normalizeName(form.signed_name) !== normalizeName(fullName)) {
    errors.signed_name = "O nome da assinatura precisa ser igual ao nome completo.";
  }

  const signature = String(form.signature_data_url || "");
  if (!signature.startsWith("data:image/png;base64,") || signature.length < 1000) {
    errors.signature_data_url = "Desenhe sua assinatura no quadro para continuar.";
  } else if (signature.length > 700000) {
    errors.signature_data_url = "Assinatura muito grande. Limpe e assine novamente.";
  }
  return errors;
}

export const ANAMNESIS_FIELD_ORDER = [
  "full_name", "whatsapp", "instagram", "birth_date", "cpf",
  "guardian_name", "guardian_cpf", "guardian_consent",
  "changed_medication", "changed_illness", "changed_allergy", "pregnancy",
  "alcohol_24h", "skin_injury", "previous_reaction", "changes_detail",
  "conditions_reviewed", "has_allergies", "allergies", "uses_medication", "medications",
  "emergency_name", "emergency_phone",
  "accept_truth", "accept_risks", "accept_privacy", "accept_image",
  "signed_name", "signature_data_url",
] as const;

export function firstAnamnesisErrorField(errors: AnamnesisFieldErrors): string | null {
  return ANAMNESIS_FIELD_ORDER.find((field) => errors[field]) || Object.keys(errors)[0] || null;
}
