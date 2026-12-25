// Lógica pura do webhook do Instagram (app Meta "Noxus Luizart").
// Sem Deno/Supabase aqui: testável com vitest (src/test/instagramWebhook.test.ts).

export interface InstagramEventRow {
  event_type: string;
  field: string | null;
  ig_user_id: string | null;
  sender_id: string | null;
  sender_username: string | null;
  text: string | null;
  media_id: string | null;
  comment_id: string | null;
  message_id: string | null;
  event_timestamp: string | null;
  raw: unknown;
}

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/** Timestamp da Meta: segundos (entry.time) ou ms (messaging.timestamp). */
export function metaTimestampToIso(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const ms = value < 1e12 ? value * 1000 : value;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Verificação do webhook (GET da Meta): só aceita hub.mode=subscribe com
 * o verify token exato; devolve o hub.challenge para responder texto puro.
 */
export function verifyChallenge(
  params: URLSearchParams,
  expectedToken: string | undefined,
): string | null {
  if (!expectedToken) return null;
  if (params.get("hub.mode") !== "subscribe") return null;
  if (params.get("hub.verify_token") !== expectedToken) return null;
  return params.get("hub.challenge");
}

function rowFromMessaging(entry: Json, item: unknown): InstagramEventRow | null {
  const messaging = asRecord(item);
  if (!messaging) return null;
  const sender = asRecord(messaging.sender);
  const message = asRecord(messaging.message);
  const postback = asRecord(messaging.postback);
  const isMessage = message !== null;
  return {
    event_type: isMessage ? "message" : postback ? "postback" : "messaging",
    field: "messages",
    ig_user_id: asString(entry.id),
    sender_id: asString(sender?.id),
    sender_username: asString(sender?.username),
    text: asString(message?.text) ?? asString(postback?.title),
    media_id: null,
    comment_id: null,
    message_id: asString(message?.mid),
    event_timestamp:
      metaTimestampToIso(messaging.timestamp) ?? metaTimestampToIso(entry.time),
    raw: item,
  };
}

function rowFromChange(entry: Json, item: unknown): InstagramEventRow | null {
  const change = asRecord(item);
  if (!change) return null;
  const field = asString(change.field);
  const value = asRecord(change.value) ?? {};
  const from = asRecord(value.from);
  const media = asRecord(value.media);
  const eventType =
    field === "comments"
      ? "comment"
      : field === "mentions"
        ? "mention"
        : (field ?? "change");
  return {
    event_type: eventType,
    field,
    ig_user_id: asString(entry.id),
    sender_id: asString(from?.id),
    sender_username: asString(from?.username),
    text: asString(value.text),
    media_id: asString(media?.id) ?? asString(value.media_id),
    comment_id:
      eventType === "comment"
        ? asString(value.id)
        : asString(value.comment_id),
    message_id: null,
    event_timestamp: metaTimestampToIso(entry.time),
    raw: item,
  };
}

/**
 * Extrai uma linha por evento do payload da Meta:
 * entry[].messaging[] (DMs) e entry[].changes[] (comments/mentions/...).
 * Payload sem eventos reconhecíveis vira uma linha "unknown" com o bruto,
 * para nada se perder.
 */
export function extractInstagramEvents(payload: unknown): InstagramEventRow[] {
  const root = asRecord(payload);
  const rows: InstagramEventRow[] = [];
  for (const entryItem of asArray(root?.entry)) {
    const entry = asRecord(entryItem);
    if (!entry) continue;
    for (const item of asArray(entry.messaging)) {
      const row = rowFromMessaging(entry, item);
      if (row) rows.push(row);
    }
    for (const item of asArray(entry.changes)) {
      const row = rowFromChange(entry, item);
      if (row) rows.push(row);
    }
  }
  if (rows.length === 0) {
    rows.push({
      event_type: "unknown",
      field: null,
      ig_user_id: null,
      sender_id: null,
      sender_username: null,
      text: null,
      media_id: null,
      comment_id: null,
      message_id: null,
      event_timestamp: null,
      raw: payload ?? null,
    });
  }
  return rows;
}

/**
 * Valida X-Hub-Signature-256 (HMAC-SHA256 do corpo bruto com o app secret).
 * Retorna null quando não há app secret configurado (aceitar e registrar
 * aviso), true/false quando há.
 */
export async function verifySignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string | undefined,
): Promise<boolean | null> {
  if (!appSecret) return null;
  if (!signatureHeader?.startsWith("sha256=")) return false;
  const expected = signatureHeader.slice("sha256=".length).toLowerCase();
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(rawBody),
  );
  const actual = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}
