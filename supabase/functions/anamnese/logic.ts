export const TERMS_VERSION = "2026-12-28-v2";
export const TERMS_TEXT = [
  "TERMO DE ANAMNESE, CIENCIA DE RISCOS E CONSENTIMENTO - LUIZ ART TATTOO",
  "1. Verdade das informacoes: declaro que as respostas de saude sao verdadeiras e completas, e comunicarei mudancas antes de cada sessao.",
  "2. Procedimento e riscos: a tatuagem e procedimento invasivo e permanente. Riscos incluem dor, sangramento, infeccao, alergia a pigmentos/latex/anestesicos, cicatrizacao anormal/queloide, alteracao de cor, necessidade de retoque e resultado diferente do desenho por caracteristicas da pele. Autorizo o procedimento no projeto/local informados, apos aprovacao do desenho/estencil.",
  "3. Cuidados: seguirei as orientacoes de preparo e pos-tatuagem. Sei que sol, piscina/mar, atrito, arrancar cascas, alcool e descumprir cuidados podem prejudicar a cicatrizacao e o resultado.",
  "4. Saude: informei alergias, doencas, medicamentos, gravidez/lactacao, pele lesionada e reacoes anteriores. Entendo que o tatuador pode adiar/recusar a sessao por seguranca e que anamnese nao substitui avaliacao medica.",
  "5. Privacidade/LGPD: autorizo o tratamento dos dados pessoais e de saude informados para cadastro, seguranca do procedimento, historico, contato e cumprimento de obrigacoes legais, com acesso restrito. Posso pedir acesso/correcao pelos canais do estudio, observadas as obrigacoes de guarda.",
  "6. Imagem: o uso de foto/video e opcional e depende do aceite separado marcado no formulario; recusar nao impede a tatuagem.",
  "7. Assinatura eletronica: nome, CPF, data de nascimento, assinatura desenhada, data/hora, IP, dispositivo e hash do conteudo formam a trilha de autoria/integridade deste registro. Este texto deve ser revisado por advogado e pela vigilancia sanitaria de Botucatu; nenhum elemento isolado garante validade juridica absoluta.",
].join("\n\n");

export type AnamnesisKind = "full" | "intermediate" | "quick";

export function digits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

export function normalizePhone(value: unknown): string {
  let d = digits(value);
  if (d.startsWith("55") && d.length > 11) d = d.slice(2);
  return d;
}

export function formatPhone(value: unknown): string {
  const d = normalizePhone(value);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}

export function normalizeInstagram(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const match = raw.match(/instagram\.com\/([A-Za-z0-9_.]+)/i);
  return (match?.[1] || raw.replace(/^@/, "")).replace(/\/$/, "").toLowerCase();
}

export function instagramUrl(value: unknown): string | null {
  const handle = normalizeInstagram(value);
  return handle ? `https://instagram.com/${handle}` : null;
}

export function validCpf(value: unknown): boolean {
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

export function ageOn(birthDate: string, now = new Date()): number {
  const [y, m, d] = birthDate.split("-").map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
  return age;
}

export function normalizeName(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim();
}

export interface SubmissionSummary {
  kind: AnamnesisKind;
  created_at: string;
  journey_id?: string | null;
  appointment_id?: string | null;
}

export function requiredKind(input: {
  submissions: SubmissionSummary[];
  journeyId?: string | null;
  appointmentId?: string | null;
  requestedKind?: AnamnesisKind | null;
  now?: Date;
}): { kind: AnamnesisKind; reason: string; due: boolean } {
  const now = input.now ?? new Date();
  const subs = [...input.submissions].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  const lastFull = subs.find((s) => s.kind === "full");
  if (!lastFull) return { kind: "full", reason: "primeira ficha completa", due: true };
  if (input.journeyId && !subs.some((s) => s.journey_id === input.journeyId)) {
    return { kind: "full", reason: "novo projeto/local: novo termo e ficha completa", due: true };
  }
  const lastRelevant = subs.find((s) => s.kind === "full" || s.kind === "intermediate")!;
  const days = Math.floor((+now - +new Date(lastRelevant.created_at)) / 86400000);
  if (days > 180) return { kind: "full", reason: "retorno apos mais de 6 meses", due: true };
  if (days >= 90) return { kind: "intermediate", reason: "pausa de 90 dias a 6 meses", due: true };
  const quickDone = input.appointmentId
    ? subs.some((s) => s.kind === "quick" && s.appointment_id === input.appointmentId)
    : subs.some((s) => s.kind === "quick" && new Date(s.created_at).toDateString() === now.toDateString());
  return {
    kind: "quick",
    reason: quickDone ? "confirmacao rapida ja feita para esta sessao" : "confirmacao rapida de mudancas da sessao",
    due: !quickDone,
  };
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function maskCpf(value: string): string {
  const d = digits(value);
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : "***";
}
