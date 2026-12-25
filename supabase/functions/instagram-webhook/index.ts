// Edge Function: webhook do Instagram do Noxus Luizart.
//
// Recebe os eventos do app Meta "Noxus Luizart" (login unificado):
// messages (DM), comments e mentions da @luizzz.art. Só recebe e
// registra em luizart.instagram_events — nenhuma DM/resposta
// automática é enviada daqui (fase futura: alerta de orçamento).
//
// GET  -> verificação da Meta: hub.mode=subscribe + hub.verify_token
//         conferindo com o secret INSTAGRAM_WEBHOOK_VERIFY_TOKEN,
//         devolve hub.challenge em texto puro.
// POST -> valida X-Hub-Signature-256 se INSTAGRAM_APP_SECRET estiver
//         configurado (sem ele, aceita e registra signature_valid
//         null + aviso no log), grava os eventos e responde 200 rápido.
//
// Deploy: verify_jwt=false (a Meta chama sem JWT; a proteção é o
// verify token na assinatura do webhook + HMAC do app secret).
// Migration: database/instagram_webhook_schema.sql.

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  extractInstagramEvents,
  verifyChallenge,
  verifySignature,
} from "./webhook.ts";

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

function textResponse(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const challenge = verifyChallenge(
      url.searchParams,
      Deno.env.get("INSTAGRAM_WEBHOOK_VERIFY_TOKEN"),
    );
    return challenge !== null
      ? textResponse(challenge, 200)
      : textResponse("Forbidden", 403);
  }

  if (req.method !== "POST") {
    return textResponse("Method Not Allowed", 405);
  }

  const rawBody = await req.text();
  const signatureValid = await verifySignature(
    rawBody,
    req.headers.get("x-hub-signature-256"),
    Deno.env.get("INSTAGRAM_APP_SECRET"),
  );
  if (signatureValid === null) {
    console.warn(
      "instagram-webhook: INSTAGRAM_APP_SECRET não configurado; evento aceito sem validar assinatura",
    );
  } else if (!signatureValid) {
    console.warn("instagram-webhook: assinatura X-Hub-Signature-256 inválida");
    return textResponse("Invalid signature", 401);
  }

  let payload: unknown = null;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    console.warn("instagram-webhook: corpo não é JSON válido");
    return textResponse("Bad Request", 400);
  }

  const rows = extractInstagramEvents(payload).map((row) => ({
    ...row,
    signature_valid: signatureValid,
  }));

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { db: { schema: "luizart" } },
  );
  const { error } = await supabase.from("instagram_events").insert(rows);
  if (error) {
    // 200 mesmo assim: a Meta reenvia em erro e duplicaria; o log guarda o furo.
    console.error("instagram-webhook: falha ao gravar eventos", error.message);
  }

  return textResponse("EVENT_RECEIVED", 200);
});
