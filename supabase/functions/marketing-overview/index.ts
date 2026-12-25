// Edge Function: Visão geral do Marketing do Noxus Luizart.
//
// Agrega a base própria (clientes, agendamentos, financeiro) e a
// projeção de carreira. Instagram/YouTube/Meta Ads/Google Ads têm
// funções próprias por aba — o front chama todas em paralelo e monta
// os totais somando plataformas com a quebra ao lado.
//
// Autenticação: mesmo padrão das outras funções de Marketing —
// headers x-noxus-user-id + x-noxus-access-code conferidos em
// luizart.team via service_role; ASSISTANT bloqueado (403).

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  buildBaseOverview,
  buildCareerProjection,
  earliestRecordDate,
  OVERVIEW_PERIOD_DAYS,
  overviewPeriodOf,
  periodRange,
  saoPauloDateKey,
  totalRange,
  type AppointmentRow,
  type ClientRow,
  type FinancialRow,
  type MarketingOverview,
} from "./overview.ts";

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

function responseHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "authorization, apikey, content-type, x-noxus-user-id, x-noxus-access-code",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders() });
}

function constantTimeEqual(a: string, b: string): boolean {
  const bytesA = new TextEncoder().encode(a);
  const bytesB = new TextEncoder().encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (i < bytesA.length ? bytesA[i] : 0) ^ (i < bytesB.length ? bytesB[i] : 0);
  }
  return diff === 0;
}

interface QueryChain {
  select(columns: string): QueryChain;
  eq(column: string, value: unknown): QueryChain;
  order(column: string, options?: { ascending?: boolean }): QueryChain;
  limit(count: number): QueryChain;
  range(from: number, to: number): QueryChain;
  maybeSingle(): Promise<{ data: unknown; error: { message: string } | null }>;
  then<TResult = { data: unknown[] | null; error: { message: string } | null }>(
    onfulfilled?: (
      value: { data: unknown[] | null; error: { message: string } | null }
    ) => TResult | PromiseLike<TResult>
  ): Promise<TResult>;
}

interface DbClient {
  from(table: string): QueryChain;
}

async function requireNoxusUser(
  db: DbClient,
  req: Request
): Promise<{ ok: true } | { ok: false; response: Response }> {
  const userId = req.headers.get("x-noxus-user-id")?.trim();
  const accessCode = req.headers.get("x-noxus-access-code")?.trim();
  if (!userId || !accessCode) {
    return {
      ok: false,
      response: json({ error: "Sessão do Noxus não informada. Entre de novo no sistema." }, 401),
    };
  }
  const { data, error } = await db
    .from("team")
    .select("id, name, role, isActive, accessCode")
    .eq("id", userId)
    .maybeSingle();
  const member = data as {
    id: string;
    name: string | null;
    role: string | null;
    isActive: boolean | null;
    accessCode: string | null;
  } | null;
  if (
    error ||
    !member ||
    member.isActive !== true ||
    !member.accessCode ||
    !constantTimeEqual(member.accessCode.toUpperCase(), accessCode.toUpperCase())
  ) {
    return {
      ok: false,
      response: json({ error: "Acesso não autorizado. Entre de novo no sistema." }, 401),
    };
  }
  if (member.role === "ASSISTANT" || member.name?.includes("Gabriel")) {
    return {
      ok: false,
      response: json({ error: "A Visão geral do Marketing é só para o proprietário." }, 403),
    };
  }
  return { ok: true };
}

/** Lê a tabela inteira em páginas (base pequena, mas sem teto silencioso). */
async function fetchAll<T>(db: DbClient, table: string, columns: string): Promise<T[]> {
  const rows: T[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await db
      .from(table)
      .select(columns)
      .range(from, from + pageSize - 1);
    if (error) throw new Error(`Falha ao ler ${table}: ${error.message}`);
    const batch = (Array.isArray(data) ? data : []) as T[];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: responseHeaders() });
  }
  if (req.method !== "POST") {
    return json({ error: "Método não suportado." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: "Servidor sem credenciais do Supabase configuradas." }, 500);
  }
  const db = createClient(supabaseUrl, serviceRoleKey, {
    db: { schema: "luizart" },
    auth: { persistSession: false },
  }) as unknown as DbClient;

  const auth = await requireNoxusUser(db, req);
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const period = overviewPeriodOf(body.period);
  const now = new Date();
  const todayKey = saoPauloDateKey(now);

  try {
    const [clients, appointments, financial] = await Promise.all([
      fetchAll<ClientRow>(db, "clientes", "id, created_at, status, is_student, phone"),
      fetchAll<AppointmentRow>(db, "appointments", "date, status, type, value, client_id"),
      fetchAll<FinancialRow>(db, "financial_transactions", "date, type, status, value, category"),
    ]);

    // Total conta desde o primeiro registro disponível no Noxus.
    const range =
      period === "total"
        ? totalRange(todayKey, earliestRecordDate(clients, appointments, financial))
        : periodRange(todayKey, OVERVIEW_PERIOD_DAYS[period]);
    const overview: MarketingOverview = {
      period,
      periodDays: range.days,
      range,
      base: buildBaseOverview(clients, appointments, financial, range, todayKey),
      projection: buildCareerProjection(appointments, todayKey),
      notice: null,
      fetchedAt: now.toISOString(),
    };
    return json(overview);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: `Não consegui montar a Visão geral: ${message}` }, 500);
  }
});
