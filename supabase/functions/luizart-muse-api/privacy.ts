const BRAZIL_TIMEZONE = "America/Sao_Paulo";

export interface BrazilDateParts {
  today: string;
  tomorrow: string;
  month: string;
  year: number;
  timestampBrt: string;
}

const PII_REGEXES: RegExp[] = [
  // CPF (formatted or plain 11 digits)
  /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g,
  // CNPJ
  /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g,
  // Emails
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  // URLs (Drive links, social profiles, etc.)
  /https?:\/\/\S+/gi,
  // Phone numbers / long digit sequences (8+ digits)
  /(?:\+?\d[\d\s().-]{6,}\d)/g,
];

function getFormatterParts(date: Date): Record<string, string> {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: BRAZIL_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") {
      parts[part.type] = part.value;
    }
  }
  return parts;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return utc.toISOString().slice(0, 10);
}

export function getBrazilDateParts(referenceNow: Date = new Date()): BrazilDateParts {
  const p = getFormatterParts(referenceNow);
  const hour = p.hour === "24" ? "00" : p.hour;
  const today = `${p.year}-${p.month}-${p.day}`;
  const tomorrow = addDaysToIsoDate(today, 1);

  return {
    today,
    tomorrow,
    month: `${p.year}-${p.month}`,
    year: Number(p.year),
    timestampBrt: `${today} ${hour}:${p.minute}:${p.second} BRT`,
  };
}

export function normalizeDateToIso(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const brMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }
  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      const p = getFormatterParts(parsed);
      return `${p.year}-${p.month}-${p.day}`;
    }
    return trimmed.slice(0, 10);
  }
  return null;
}

export function formatIsoDateBr(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function sanitizeFreeText(raw: string | null | undefined, maxLen = 80): string {
  if (!raw) return "";
  let cleaned = String(raw);
  for (const rx of PII_REGEXES) {
    cleaned = cleaned.replace(rx, " ");
  }
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  if (cleaned.length > maxLen) {
    return `${cleaned.slice(0, Math.max(0, maxLen - 1)).trim()}…`;
  }
  return cleaned;
}

function capitalizeWord(word: string): string {
  if (!word) return "";
  return word.charAt(0).toLocaleUpperCase("pt-BR") + word.slice(1).toLocaleLowerCase("pt-BR");
}

function extractCleanNameTokens(rawName: string | null | undefined): string[] {
  const sanitized = sanitizeFreeText(rawName, 100);
  if (!sanitized) return [];

  // Split around separators often used for inline notes ("Rodrigo - fechamento")
  const primarySegment = sanitized.split(/\s[-–|/(,]\s|\(|\[/)[0] || sanitized;
  const rawTokens = primarySegment.trim().split(/\s+/);

  const tokens: string[] = [];
  for (const token of rawTokens) {
    const clean = token.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    if (clean && /^[\p{L}'-]+$/u.test(clean)) {
      tokens.push(clean);
    }
  }
  return tokens;
}

export function extractFirstName(rawName: string | null | undefined): string {
  const tokens = extractCleanNameTokens(rawName);
  if (tokens.length === 0) return "Cliente";
  return capitalizeWord(tokens[0]);
}

export interface NamedClientInput {
  id: string;
  name?: string | null;
}

/**
 * Maps client IDs to privacy-safe display names:
 * - Always strips surnames, phones, CPFs, emails, and notes.
 * - Uses only the first name (e.g., "Rodrigo", "Mari", "Gustavo").
 * - If two distinct clients in the same list share the same first name,
 *   adds the initial of the next name token (e.g., "Rodrigo S.", "Rodrigo M.").
 */
export function buildSafeClientNameMap(clients: NamedClientInput[]): Map<string, string> {
  const uniqueById = new Map<string, string[]>();
  const firstNameCounts = new Map<string, number>();

  for (const client of clients) {
    if (!client.id || uniqueById.has(client.id)) continue;
    const tokens = extractCleanNameTokens(client.name);
    uniqueById.set(client.id, tokens);
    const firstKey = (tokens[0] || "cliente").toLocaleLowerCase("pt-BR");
    firstNameCounts.set(firstKey, (firstNameCounts.get(firstKey) || 0) + 1);
  }

  const result = new Map<string, string>();
  for (const [id, tokens] of uniqueById.entries()) {
    if (tokens.length === 0) {
      result.set(id, "Cliente");
      continue;
    }

    const first = capitalizeWord(tokens[0]);
    const firstKey = tokens[0].toLocaleLowerCase("pt-BR");
    const isDuplicate = (firstNameCounts.get(firstKey) || 0) > 1;

    if (isDuplicate && tokens.length > 1) {
      const nextToken = tokens.find((t, idx) => idx > 0 && !/^(da|de|do|das|dos|e)$/i.test(t)) || tokens[1];
      const initial = nextToken.charAt(0).toLocaleUpperCase("pt-BR");
      result.set(id, `${first} ${initial}.`);
    } else {
      result.set(id, first);
    }
  }

  return result;
}
