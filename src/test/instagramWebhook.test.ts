import { describe, expect, it } from "vitest";
import {
  extractInstagramEvents,
  metaTimestampToIso,
  verifyChallenge,
  verifySignature,
} from "../../supabase/functions/instagram-webhook/webhook.ts";

// Fixtures sintéticas no formato dos webhooks do Instagram (Meta).
// NÃO são dados reais da @luizzz.art.

describe("verifyChallenge", () => {
  const params = (extra: Record<string, string>) =>
    new URLSearchParams({
      "hub.mode": "subscribe",
      "hub.verify_token": "token-certo",
      "hub.challenge": "1234567890",
      ...extra,
    });

  it("devolve o challenge com mode e token certos", () => {
    expect(verifyChallenge(params({}), "token-certo")).toBe("1234567890");
  });

  it("recusa token errado, mode errado e secret ausente", () => {
    expect(verifyChallenge(params({ "hub.verify_token": "x" }), "token-certo")).toBeNull();
    expect(verifyChallenge(params({ "hub.mode": "unsubscribe" }), "token-certo")).toBeNull();
    expect(verifyChallenge(params({}), undefined)).toBeNull();
  });
});

describe("extractInstagramEvents", () => {
  it("extrai DM de entry.messaging", () => {
    const rows = extractInstagramEvents({
      object: "instagram",
      entry: [
        {
          id: "17841400000000000",
          time: 1766620000,
          messaging: [
            {
              sender: { id: "998877" },
              recipient: { id: "17841400000000000" },
              timestamp: 1766620000123,
              message: { mid: "mid.abc", text: "oi, quero um orçamento" },
            },
          ],
        },
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      event_type: "message",
      field: "messages",
      ig_user_id: "17841400000000000",
      sender_id: "998877",
      text: "oi, quero um orçamento",
      message_id: "mid.abc",
    });
    expect(rows[0].event_timestamp).toBe(new Date(1766620000123).toISOString());
  });

  it("extrai comentário e menção de entry.changes", () => {
    const rows = extractInstagramEvents({
      object: "instagram",
      entry: [
        {
          id: "17841400000000000",
          time: 1766620000,
          changes: [
            {
              field: "comments",
              value: {
                id: "comment-1",
                text: "TATTOO",
                from: { id: "112233", username: "cliente.exemplo" },
                media: { id: "media-9" },
              },
            },
            {
              field: "mentions",
              value: { media_id: "media-10", comment_id: "comment-2" },
            },
          ],
        },
      ],
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      event_type: "comment",
      sender_username: "cliente.exemplo",
      text: "TATTOO",
      media_id: "media-9",
      comment_id: "comment-1",
    });
    expect(rows[1]).toMatchObject({
      event_type: "mention",
      media_id: "media-10",
      comment_id: "comment-2",
    });
  });

  it("payload sem eventos vira uma linha unknown com o bruto", () => {
    const rows = extractInstagramEvents({ object: "instagram", entry: [] });
    expect(rows).toHaveLength(1);
    expect(rows[0].event_type).toBe("unknown");
    expect(rows[0].raw).toEqual({ object: "instagram", entry: [] });
  });
});

describe("metaTimestampToIso", () => {
  it("aceita segundos e milissegundos", () => {
    expect(metaTimestampToIso(1766620000)).toBe(new Date(1766620000000).toISOString());
    expect(metaTimestampToIso(1766620000123)).toBe(new Date(1766620000123).toISOString());
    expect(metaTimestampToIso("1766620000")).toBeNull();
    expect(metaTimestampToIso(0)).toBeNull();
  });
});

describe("verifySignature", () => {
  it("sem app secret retorna null (aceitar com aviso)", async () => {
    expect(await verifySignature("{}", "sha256=abc", undefined)).toBeNull();
  });

  it("valida HMAC-SHA256 correto e recusa o errado", async () => {
    const body = JSON.stringify({ object: "instagram" });
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode("app-secret-exemplo"),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
    const hex = [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    expect(await verifySignature(body, `sha256=${hex}`, "app-secret-exemplo")).toBe(true);
    expect(await verifySignature(body, `sha256=${"0".repeat(64)}`, "app-secret-exemplo")).toBe(false);
    expect(await verifySignature(body, null, "app-secret-exemplo")).toBe(false);
  });
});
