import { createClient } from "npm:@supabase/supabase-js@2";
import {
  buildAppointmentCheckoutPreview,
  isFinalSessionTransaction,
  performCheckoutAppointment,
  performCreateAppointment,
  performGetClientsPricing,
  performSetClientFixedValue,
  performUpdateAppointmentStatus,
  performUpdateAppointmentValue,
  type CheckoutAppointmentDetails,
  type CheckoutAppointmentInput,
  type CheckoutClientDetails,
  type CheckoutDatabaseAdapter,
  type CheckoutInventoryDetails,
  type CreateAppointmentInput,
  type SetClientFixedValueInput,
  type UpdateAppointmentValueInput,
  type UpdateStatusInput,
} from "./checkout.ts";
import {
  performAddTransaction,
  performRegisterRevenue,
  type AddTransactionInput,
  type FinanceBoxRow,
  type FinanceCategoryRow,
  type FinanceDistributionRow,
  type FinanceWalletRow,
  type FinancasDatabaseAdapter,
  type RegisterRevenueInput,
} from "./financas.ts";
import {
  type EstoqueDatabaseAdapter,
  type InventoryItemRow,
} from "./estoque.ts";
import { handleMcpJsonRpc } from "./mcp.ts";
import {
  buildClientsSummary,
  buildCoursesAndMentorshipSummary,
  buildDailyBriefing,
  buildFinancialSummary,
  buildInventoryAlerts,
  buildScheduleOverview,
  buildStrategySummary,
  fetchStudioDataset,
  type AgendaBlockRow,
  type SupabaseLikeClient,
} from "./reports.ts";
import {
  buildResponseHeaders,
  constantTimeEqual,
  extractApiTokenFromHeaders,
  generateMuseApiToken,
  getTokenPrefix,
  hashIpAddress,
  sha256Hex,
} from "./security.ts";

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  key_hash: string;
  scopes: string[];
  is_active: boolean;
  rate_limit_per_min: number;
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
}

function getSubPath(url: URL): string {
  const fnMarker = "/luizart-muse-api";
  const idx = url.pathname.indexOf(fnMarker);
  const raw = idx >= 0 ? url.pathname.slice(idx + fnMarker.length) : url.pathname;
  const normalized = raw.replace(/\/+$/, "");
  return normalized || "/";
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  const payload = body === null ? null : JSON.stringify(body);
  return new Response(payload, {
    status,
    headers: buildResponseHeaders(extraHeaders),
  });
}

interface SupabaseQueryChain {
  select(columns: string): SupabaseQueryChain;
  eq(column: string, value: unknown): SupabaseQueryChain;
  ilike(column: string, pattern: string): SupabaseQueryChain;
  in(column: string, values: unknown[]): SupabaseQueryChain;
  not(column: string, operator: string, value: unknown): SupabaseQueryChain;
  order(column: string, options?: { ascending?: boolean }): SupabaseQueryChain;
  limit(count: number): SupabaseQueryChain;
  insert(rows: Record<string, unknown>[]): SupabaseQueryChain;
  update(fields: Record<string, unknown>): SupabaseQueryChain;
  maybeSingle(): Promise<{ data: unknown; error: { message: string } | null }>;
  single(): Promise<{ data: unknown; error: { message: string } | null }>;
  then<TResult1 = { data: unknown[] | null; error: { message: string } | null }>(
    onfulfilled?: ((value: { data: unknown[] | null; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null
  ): Promise<TResult1>;
}

interface SupabaseSchemaClient {
  from(table: string): SupabaseQueryChain;
  rpc(
    fn: string,
    params: Record<string, unknown>
  ): Promise<{ data: unknown; error: { message: string } | null }>;
}

function createCheckoutAdapter(supabaseAdmin: SupabaseSchemaClient): CheckoutDatabaseAdapter {
  return {
    async getAppointmentById(id: string) {
      const { data, error } = await supabaseAdmin
        .from("appointments")
        .select(
          "id, date, start_time, end_time, status, type, value, deposit, credit_applied, additional_products, drive_link, cancelled_by, cancellation_reason, cancellation_notes, cancelled_at, client_id"
        )
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as CheckoutAppointmentDetails | null) || null;
    },

    async getClientById(id: string) {
      const { data, error } = await supabaseAdmin
        .from("clientes")
        .select(
          "id, name, status, is_student, is_barter, is_waitlist, created_at, barter_description, barter_balance, barter_history, fixed_session_value"
        )
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as CheckoutClientDetails | null) || null;
    },

    async findClientsByName(name: string) {
      const needle = name
        .replace(/\\/g, "\\\\")
        .replace(/%/g, "\\%")
        .replace(/_/g, "\\_");
      const { data, error } = await supabaseAdmin
        .from("clientes")
        .select(
          "id, name, status, is_student, is_barter, is_waitlist, created_at, barter_description, barter_balance, barter_history, fixed_session_value"
        )
        .ilike("name", `%${needle}%`)
        .limit(50);
      if (error) throw new Error(error.message);
      return (data as CheckoutClientDetails[]) || [];
    },

    async getAppointmentsByDate(date: string) {
      const { data, error } = await supabaseAdmin
        .from("appointments")
        .select("id, date, start_time, end_time, status, type, value, client_id")
        .eq("date", date);
      if (error) throw new Error(error.message);
      return (data as CheckoutAppointmentDetails[]) || [];
    },

    async getAgendaBlocksByDate(date: string) {
      const { data, error } = await supabaseAdmin
        .from("agenda_blocks")
        .select("title, date, start_time, end_time, all_day")
        .eq("date", date);
      if (error) throw new Error(error.message);
      return (data as AgendaBlockRow[]) || [];
    },

    async getInventoryItems() {
      const { data, error } = await supabaseAdmin
        .from("inventory_items")
        .select(
          "id, name, category, unit, quantity, min_quantity, unit_cost, expiration_date, is_sellable, sale_price, batch_number"
        );
      if (error) throw new Error(error.message);
      return (data as CheckoutInventoryDetails[]) || [];
    },

    async hasFinalSessionFinancialForAppointment(appointmentId: string) {
      const { data, error } = await supabaseAdmin
        .from("financial_transactions")
        .select("id, type, category, description")
        .eq("appointment_id", appointmentId);
      if (error) throw new Error(error.message);
      const rows =
        (data as Array<{
          id: string;
          type: string | null;
          category: string | null;
          description: string | null;
        }>) || [];
      return rows.some((r) => isFinalSessionTransaction(r));
    },

    async updateAppointment(id: string, fields: Record<string, unknown>) {
      const { error } = await supabaseAdmin
        .from("appointments")
        .update(fields)
        .eq("id", id);
      if (error) throw new Error(error.message);
    },

    async insertAppointment(fields: Record<string, unknown>) {
      const { data, error } = await supabaseAdmin
        .from("appointments")
        .insert([fields])
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      return (data as { id?: string } | null)?.id ?? null;
    },

    async updateMentorshipMeetingByAppointment(
      appointmentId: string,
      fields: Record<string, unknown>
    ) {
      const { error } = await supabaseAdmin
        .from("mentorship_meetings")
        .update(fields)
        .eq("appointment_id", appointmentId);
      if (error) throw new Error(error.message);
    },

    async insertFinancialTransaction(fields: Record<string, unknown>) {
      const { data, error } = await supabaseAdmin
        .from("financial_transactions")
        .insert([fields])
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      return (data as { id?: string } | null)?.id ?? null;
    },

    async updateClientBarter(clientId: string, fields: Record<string, unknown>) {
      const { error } = await supabaseAdmin
        .from("clientes")
        .update(fields)
        .eq("id", clientId);
      if (error) throw new Error(error.message);
    },

    async updateClientFixedValue(clientId: string, value: number | null) {
      const { error } = await supabaseAdmin
        .from("clientes")
        .update({ fixed_session_value: value })
        .eq("id", clientId);
      if (error) throw new Error(error.message);
    },

    async listClientsWithFixedValue() {
      const { data, error } = await supabaseAdmin
        .from("clientes")
        .select("id, name, fixed_session_value")
        .not("fixed_session_value", "is", null)
        .order("fixed_session_value", { ascending: true });
      if (error) throw new Error(error.message);
      return (data as CheckoutClientDetails[]) || [];
    },

    async listAvailableClientCredits() {
      const { data, error } = await supabaseAdmin
        .from("client_credits")
        .select("client_id, remaining_amount, status, client:clientes(name)")
        .in("status", ["disponivel", "parcial"]);
      if (error) throw new Error(error.message);
      const rows =
        (data as Array<{
          client_id: string;
          remaining_amount: number;
          client?: { name?: string } | null;
        }>) || [];
      return rows.map((r) => ({
        client_id: r.client_id,
        remaining_amount: Number(r.remaining_amount || 0),
        client_name: r.client?.name || "Cliente",
      }));
    },

    async insertCardReceivables(rows: Array<Record<string, unknown>>) {
      const { error } = await supabaseAdmin.from("card_receivables").insert(rows);
      if (error) throw new Error(error.message);
    },

    async listCardReceivables() {
      const { data, error } = await supabaseAdmin
        .from("card_receivables")
        .select("client_name, gross_amount, fee_amount, net_amount, installments, installment_number, sale_date, expected_date, received_date, status")
        .order("expected_date", { ascending: true });
      if (error) throw new Error(error.message);
      return (data as Array<Record<string, unknown>>) || [];
    },

    async settleDueCardReceivables(today: string) {
      const { data, error } = await supabaseAdmin.rpc("card_receivables_settle_due", {
        p_today: today,
      });
      if (error) throw new Error(error.message);
      return Number(data) || 0;
    },

    async updateInventoryQuantity(itemId: string, quantity: number, updatedAt: string) {
      const { error } = await supabaseAdmin
        .from("inventory_items")
        .update({ quantity, updated_at: updatedAt })
        .eq("id", itemId);
      if (error) throw new Error(error.message);
    },

    async insertInventoryMovement(fields: Record<string, unknown>) {
      const { error } = await supabaseAdmin
        .from("inventory_movements")
        .insert([fields]);
      if (error) throw new Error(error.message);
    },
  };
}

function createFinancasAdapter(supabasePublic: SupabaseSchemaClient): FinancasDatabaseAdapter {
  return {
    async getFinanceWallets() {
      const { data, error } = await supabasePublic
        .from("wallets")
        .select("id, name, color, type, archived");
      if (error) throw new Error(error.message);
      return (data as FinanceWalletRow[]) || [];
    },
    async getFinanceCategories() {
      const { data, error } = await supabasePublic
        .from("categories")
        .select("id, name, type");
      if (error) throw new Error(error.message);
      return (data as FinanceCategoryRow[]) || [];
    },
    async getFinanceDistributions() {
      const { data, error } = await supabasePublic
        .from("distributions")
        .select("id, wallet_id, percentage");
      if (error) throw new Error(error.message);
      return (data as FinanceDistributionRow[]) || [];
    },
    async getFinanceBoxes() {
      const { data, error } = await supabasePublic
        .from("boxes")
        .select("id, wallet_id, name, percentage");
      if (error) throw new Error(error.message);
      return (data as FinanceBoxRow[]) || [];
    },
    async insertFinanceTransaction(fields: Record<string, unknown>) {
      const { data, error } = await supabasePublic
        .from("transactions")
        .insert([fields])
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      return (data as { id?: string } | null)?.id ?? null;
    },
    async insertBilling(fields: Record<string, unknown>) {
      const { data, error } = await supabasePublic
        .from("billings")
        .insert([fields])
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      return (data as { id?: string } | null)?.id ?? null;
    },
    async insertBoxTransaction(fields: Record<string, unknown>) {
      const { data, error } = await supabasePublic
        .from("box_transactions")
        .insert([fields])
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      return (data as { id?: string } | null)?.id ?? null;
    },
  };
}

function createEstoqueAdapter(supabaseAdmin: SupabaseSchemaClient): EstoqueDatabaseAdapter {
  return {
    async listInventoryItems() {
      const { data, error } = await supabaseAdmin
        .from("inventory_items")
        .select(
          "id, name, category, unit, quantity, min_quantity, unit_cost, batch_number, expiration_date, supplier, notes, is_sellable, sale_price"
        )
        .order("name", { ascending: true });
      if (error) throw new Error(error.message);
      return (data as InventoryItemRow[]) || [];
    },
    async createInventoryItem(params: Record<string, unknown>) {
      const { data, error } = await supabaseAdmin.rpc("inventory_create_item", params);
      if (error) throw new Error(error.message);
      return data;
    },
    async registerInventoryMovement(params: Record<string, unknown>) {
      const { data, error } = await supabaseAdmin.rpc(
        "inventory_register_movement",
        params
      );
      if (error) throw new Error(error.message);
      return data;
    },
    async updateInventoryItem(id: string, fields: Record<string, unknown>) {
      const { data, error } = await supabaseAdmin
        .from("inventory_items")
        .update(fields)
        .eq("id", id)
        .select(
          "id, name, category, unit, quantity, min_quantity, unit_cost, batch_number, expiration_date, supplier, notes, is_sellable, sale_price"
        )
        .single();
      if (error) throw new Error(error.message);
      return data;
    },
  };
}

async function fetchCheckoutPreview(supabaseAdmin: SupabaseSchemaClient, date?: string) {
  const [clientsRes, apptsRes, inventoryRes] = await Promise.all([
    supabaseAdmin
      .from("clientes")
      .select(
        "id, name, status, is_student, is_barter, is_waitlist, created_at, barter_description, barter_balance"
      ),
    supabaseAdmin
      .from("appointments")
      .select(
        "id, date, start_time, end_time, status, type, value, deposit, drive_link, client_id"
      ),
    supabaseAdmin
      .from("inventory_items")
      .select(
        "id, name, category, unit, quantity, min_quantity, unit_cost, expiration_date, is_sellable, sale_price"
      ),
  ]);

  const err = clientsRes.error || apptsRes.error || inventoryRes.error;
  if (err) throw new Error(err.message);

  return buildAppointmentCheckoutPreview({
    date,
    clients: (clientsRes.data || []) as CheckoutClientDetails[],
    appointments: (apptsRes.data || []) as CheckoutAppointmentDetails[],
    inventoryItems: (inventoryRes.data || []) as CheckoutInventoryDetails[],
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  const startedAt = Date.now();

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: buildResponseHeaders() });
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return jsonResponse(
      { error: "Method not allowed. Use GET ou POST conforme documentação." },
      405
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Server configuration missing" }, 500);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    db: { schema: "luizart" },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // O app Financeiro usa o schema public do mesmo projeto Supabase,
  // enquanto o Noxus usa o schema luizart: segundo cliente, mesmo service_role.
  const supabasePublic = createClient(supabaseUrl, serviceRoleKey, {
    db: { schema: "public" },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const url = new URL(req.url);
  const subPath = getSubPath(url);
  const ipHash = await hashIpAddress(req.headers);
  const userAgent = (req.headers.get("user-agent") || "").slice(0, 160);

  const writeAudit = async (params: {
    keyId?: string | null;
    keyPrefix?: string;
    transport: "mcp" | "rest" | "admin" | "unknown";
    action: string;
    statusCode: number;
  }) => {
    try {
      await supabaseAdmin.from("luizart_muse_audit_logs").insert({
        key_id: params.keyId ?? null,
        key_prefix: params.keyPrefix ?? "",
        transport: params.transport,
        action: params.action.slice(0, 120),
        status_code: params.statusCode,
        ip_hash: ipHash,
        user_agent: userAgent,
        duration_ms: Math.max(0, Date.now() - startedAt),
      });
    } catch {
      // Audit logging must not crash valid responses
    }
  };

  if (
    url.searchParams.has("token") ||
    url.searchParams.has("api_key") ||
    url.searchParams.has("key")
  ) {
    await writeAudit({
      transport: "unknown",
      action: "rejected_query_token",
      statusCode: 400,
    });
    return jsonResponse(
      {
        error:
          "Por segurança, nunca envie o token na URL. Use o cabeçalho Authorization: Bearer <token> ou x-api-key.",
      },
      400
    );
  }

  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { count: recentFailures } = await supabaseAdmin
    .from("luizart_muse_audit_logs")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .eq("status_code", 401)
    .gte("created_at", fiveMinAgo);

  if ((recentFailures || 0) >= 20) {
    return jsonResponse(
      { error: "Muitas tentativas inválidas. Aguarde alguns minutos." },
      429,
      { "Retry-After": "300" }
    );
  }

  const rawToken = extractApiTokenFromHeaders(req.headers);
  if (!rawToken) {
    await writeAudit({
      transport: subPath === "/mcp" ? "mcp" : "rest",
      action: `missing_token:${req.method} ${subPath}`,
      statusCode: 401,
    });
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const tokenHash = await sha256Hex(rawToken);
  const { data: keyData, error: keyError } = await supabaseAdmin
    .from("luizart_muse_api_keys")
    .select(
      "id, name, key_prefix, key_hash, scopes, is_active, rate_limit_per_min, last_used_at, expires_at, created_at"
    )
    .eq("key_hash", tokenHash)
    .maybeSingle();

  const keyRow = keyData as ApiKeyRow | null;
  const isExpired =
    Boolean(keyRow?.expires_at) && new Date(keyRow!.expires_at!).getTime() <= Date.now();

  if (
    keyError ||
    !keyRow ||
    !constantTimeEqual(keyRow.key_hash, tokenHash) ||
    !keyRow.is_active ||
    isExpired
  ) {
    await writeAudit({
      keyId: keyRow?.id ?? null,
      keyPrefix: getTokenPrefix(rawToken),
      transport: subPath === "/mcp" ? "mcp" : "rest",
      action: `invalid_token:${req.method} ${subPath}`,
      statusCode: 401,
    });
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const oneMinuteAgo = new Date(Date.now() - 60 * 1000).toISOString();
  const { count: keyRequestsLastMin } = await supabaseAdmin
    .from("luizart_muse_audit_logs")
    .select("id", { count: "exact", head: true })
    .eq("key_id", keyRow.id)
    .gte("created_at", oneMinuteAgo);

  if ((keyRequestsLastMin || 0) >= keyRow.rate_limit_per_min) {
    await writeAudit({
      keyId: keyRow.id,
      keyPrefix: keyRow.key_prefix,
      transport: subPath === "/mcp" ? "mcp" : "rest",
      action: `rate_limited:${req.method} ${subPath}`,
      statusCode: 429,
    });
    return jsonResponse(
      { error: "Rate limit exceeded. Tente novamente em 1 minuto." },
      429,
      { "Retry-After": "60" }
    );
  }

  await supabaseAdmin
    .from("luizart_muse_api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", keyRow.id);

  if (req.method === "GET" && subPath === "/status") {
    const { data: logs } = await supabaseAdmin
      .from("luizart_muse_audit_logs")
      .select("id, key_prefix, transport, action, status_code, duration_ms, created_at")
      .order("created_at", { ascending: false })
      .limit(20);

    await writeAudit({
      keyId: keyRow.id,
      keyPrefix: keyRow.key_prefix,
      transport: "admin",
      action: "GET /status",
      statusCode: 200,
    });

    return jsonResponse({
      ok: true,
      key: {
        id: keyRow.id,
        name: keyRow.name,
        key_prefix: keyRow.key_prefix,
        scopes: keyRow.scopes,
        rate_limit_per_min: keyRow.rate_limit_per_min,
        last_used_at: keyRow.last_used_at,
        created_at: keyRow.created_at,
      },
      recent_audit_logs: logs || [],
    });
  }

  if (req.method === "POST" && subPath === "/rotate-key") {
    const newToken = generateMuseApiToken();
    const newHash = await sha256Hex(newToken);
    const newPrefix = getTokenPrefix(newToken);

    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from("luizart_muse_api_keys")
      .insert({
        name: keyRow.name,
        key_prefix: newPrefix,
        key_hash: newHash,
        scopes: keyRow.scopes,
        is_active: true,
        rate_limit_per_min: keyRow.rate_limit_per_min,
      })
      .select("id, name, key_prefix, scopes, created_at")
      .single();

    if (insertErr || !inserted) {
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "admin",
        action: "POST /rotate-key:failed",
        statusCode: 500,
      });
      return jsonResponse({ error: "Não foi possível gerar nova chave." }, 500);
    }

    await supabaseAdmin
      .from("luizart_muse_api_keys")
      .update({ is_active: false, revoked_at: new Date().toISOString() })
      .eq("id", keyRow.id);

    await writeAudit({
      keyId: inserted.id,
      keyPrefix: newPrefix,
      transport: "admin",
      action: `POST /rotate-key:from:${keyRow.key_prefix}`,
      statusCode: 200,
    });

    return jsonResponse({
      ok: true,
      message: "Nova chave gerada e chave anterior revogada com sucesso.",
      token: newToken,
      key: inserted,
    });
  }

  const checkoutDb = createCheckoutAdapter(supabaseAdmin as unknown as SupabaseSchemaClient);
  const financasDb = createFinancasAdapter(supabasePublic as unknown as SupabaseSchemaClient);
  const loadDataset = () => fetchStudioDataset(supabaseAdmin as unknown as SupabaseLikeClient);

  // REST write endpoints (require write:agenda_checkout scope)
  if (
    req.method === "POST" &&
    (subPath === "/appointment-status" ||
      subPath === "/checkout" ||
      subPath === "/create-appointment" ||
      subPath === "/update-appointment-value" ||
      subPath === "/set-client-fixed-value")
  ) {
    if (!keyRow.scopes.includes("write:agenda_checkout")) {
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "rest",
        action: `forbidden:${subPath}`,
        statusCode: 403,
      });
      return jsonResponse(
        { error: "Chave sem permissão write:agenda_checkout." },
        403
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: "JSON inválido." }, 400);
    }

    try {
      const result =
        subPath === "/appointment-status"
          ? await performUpdateAppointmentStatus(checkoutDb, body as UpdateStatusInput)
          : subPath === "/create-appointment"
          ? await performCreateAppointment(checkoutDb, body as CreateAppointmentInput)
          : subPath === "/update-appointment-value"
          ? await performUpdateAppointmentValue(
              checkoutDb,
              body as UpdateAppointmentValueInput
            )
          : subPath === "/set-client-fixed-value"
          ? await performSetClientFixedValue(
              checkoutDb,
              body as SetClientFixedValueInput
            )
          : await performCheckoutAppointment(checkoutDb, body as CheckoutAppointmentInput);

      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "rest",
        action: `POST ${subPath}`,
        statusCode: 200,
      });
      return jsonResponse(result, 200);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao processar operação";
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "rest",
        action: `error:${subPath}`,
        statusCode: 400,
      });
      return jsonResponse({ ok: false, error: msg }, 400);
    }
  }

  // REST write endpoints Finanças (require write:financas scope)
  if (
    req.method === "POST" &&
    (subPath === "/add-transaction" || subPath === "/register-revenue")
  ) {
    if (!keyRow.scopes.includes("write:financas")) {
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "rest",
        action: `forbidden:${subPath}`,
        statusCode: 403,
      });
      return jsonResponse({ error: "Chave sem permissão write:financas." }, 403);
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: "JSON inválido." }, 400);
    }

    try {
      const result =
        subPath === "/add-transaction"
          ? await performAddTransaction(financasDb, body as AddTransactionInput)
          : await performRegisterRevenue(financasDb, body as RegisterRevenueInput);

      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "rest",
        action: `POST ${subPath}`,
        statusCode: 200,
      });
      return jsonResponse(result, 200);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao processar operação";
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "rest",
        action: `error:${subPath}`,
        statusCode: 400,
      });
      return jsonResponse({ ok: false, error: msg }, 400);
    }
  }

  // MCP Streamable HTTP endpoint (POST /mcp or POST /)
  if (req.method === "POST" && (subPath === "/mcp" || subPath === "/")) {
    let parsedBody: unknown;
    try {
      parsedBody = await req.json();
    } catch {
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "mcp",
        action: "mcp:parse_error",
        statusCode: 400,
      });
      return jsonResponse(
        { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
        400
      );
    }

    try {
      const mcpResult = await handleMcpJsonRpc(parsedBody, {
        scopes: keyRow.scopes,
        loadDataset,
        loadCheckoutPreview: (date?: string) =>
          fetchCheckoutPreview(supabaseAdmin as unknown as SupabaseSchemaClient, date),
        checkoutDb,
        financasDb,
        estoqueDb: createEstoqueAdapter(
          supabaseAdmin as unknown as SupabaseSchemaClient
        ),
        crmDb: supabaseAdmin as unknown as SupabaseSchemaClient,
      });
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "mcp",
        action: mcpResult.action,
        statusCode: mcpResult.status,
      });
      const extra: Record<string, string> = mcpResult.sessionId
        ? { "Mcp-Session-Id": mcpResult.sessionId }
        : {};
      return jsonResponse(mcpResult.body, mcpResult.status, extra);
    } catch (err) {
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "mcp",
        action: "mcp:internal_error",
        statusCode: 500,
      });
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32603,
            message: err instanceof Error ? err.message : "Internal MCP error",
          },
        },
        500
      );
    }
  }

  if (req.method === "GET") {
    try {
      const dateParam = url.searchParams.get("date") || undefined;
      const daysParam = url.searchParams.get("days")
        ? Number(url.searchParams.get("days"))
        : undefined;
      const monthParam = url.searchParams.get("month") || undefined;
      const yearParam = url.searchParams.get("year")
        ? Number(url.searchParams.get("year"))
        : undefined;

      if (subPath === "/clients-pricing") {
        const pricing = await performGetClientsPricing(checkoutDb);
        await writeAudit({
          keyId: keyRow.id,
          keyPrefix: keyRow.key_prefix,
          transport: "rest",
          action: "GET /clients-pricing",
          statusCode: 200,
        });
        return jsonResponse(pricing, 200);
      }

      if (subPath === "/checkout-preview") {
        const preview = await fetchCheckoutPreview(
          supabaseAdmin as unknown as SupabaseSchemaClient,
          dateParam
        );
        await writeAudit({
          keyId: keyRow.id,
          keyPrefix: keyRow.key_prefix,
          transport: "rest",
          action: "GET /checkout-preview",
          statusCode: 200,
        });
        return jsonResponse(preview, 200);
      }

      const dataset = await loadDataset();
      let payload: unknown;
      let action = `GET ${subPath}`;

      switch (subPath) {
        case "/":
        case "/briefing":
          payload = buildDailyBriefing(dataset, { date: dateParam });
          action = "GET /briefing";
          break;
        case "/agenda":
          payload = buildScheduleOverview(dataset, { date: dateParam, days: daysParam });
          break;
        case "/financial":
          payload = buildFinancialSummary(dataset, {
            month: monthParam,
            year: yearParam,
            date: dateParam,
          });
          break;
        case "/clients":
          payload = buildClientsSummary(dataset, { date: dateParam });
          break;
        case "/inventory":
          payload = buildInventoryAlerts(dataset, { date: dateParam });
          break;
        case "/courses":
        case "/mentorship":
          payload = buildCoursesAndMentorshipSummary(dataset, { date: dateParam });
          break;
        case "/strategy":
          payload = buildStrategySummary(dataset, { date: dateParam });
          break;
        default:
          await writeAudit({
            keyId: keyRow.id,
            keyPrefix: keyRow.key_prefix,
            transport: "rest",
            action: `not_found:${subPath}`,
            statusCode: 404,
          });
          return jsonResponse({ error: "Endpoint não encontrado" }, 404);
      }

      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "rest",
        action,
        statusCode: 200,
      });

      return jsonResponse(payload, 200);
    } catch (err) {
      await writeAudit({
        keyId: keyRow.id,
        keyPrefix: keyRow.key_prefix,
        transport: "rest",
        action: `error:${subPath}`,
        statusCode: 500,
      });
      return jsonResponse(
        { error: err instanceof Error ? err.message : "Erro interno ao gerar relatório" },
        500
      );
    }
  }

  return jsonResponse({ error: "Not found" }, 404);
});
