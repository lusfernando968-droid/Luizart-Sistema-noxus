// Edge Function: Google Ads do Noxus Luizart (Marketing > Google Ads).
//
// Reaproveita o cliente OAuth do projeto Google Cloud "Noxus Luizart"
// já salvo para o YouTube (luizart.youtube_connection, lido só aqui no
// servidor). Nesta tabela própria (luizart.google_ads_connection, RLS
// sem acesso público) ficam customer ID, login customer ID (MCC,
// opcional), developer token legado opcional e os tokens OAuth da
// conta de anúncios. O front-end nunca recebe segredo nem token.
//
// Google Ads API v26 via REST/GAQL (googleAds:searchStream), somente
// leitura: campanhas -> grupos de anúncios -> anúncios, série diária
// e tendência vs período anterior. Developer token foi aposentado
// pelo Google em 09/09/2026: o acesso é pelo nível do projeto Cloud
// (ativar a API = Test; Explorer libera produção). Se um token legado
// estiver salvo, ele é enviado no header; sem ele, vai sem.
//
// Ações (POST JSON { action }):
//   status           -> cliente OAuth?, configurado?, conectado?, authUrl
//   save_settings    -> { customer_id, login_customer_id?, developer_token? }
//   exchange_code    -> { code, state } troca o code do callback OAuth
//   dashboard        -> { period } conta + campanhas + série + tendência
//   children         -> { kind: "adGroups"|"ads", parent_id, period }
//   disconnect       -> apaga tokens/conta (mantém IDs salvos)
//
// Autenticação: mesmo padrão da youtube-insights — headers
// x-noxus-user-id + x-noxus-access-code conferidos em luizart.team via
// service_role. Assistente (role ASSISTANT) não acessa o Google Ads.
//
// Deploy (manual, aprovado pelo Luiz):
//   1. Rodar database/google_ads_schema.sql no SQL Editor.
//   2. supabase functions deploy google-ads (verify_jwt padrão).

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  accountQuery,
  adGroupsQuery,
  adsQuery,
  buildGoogleAdsAuthUrl,
  campaignsQuery,
  dailySeriesQuery,
  googleAdsErrorHint,
  googleAdsErrorSummary,
  googleAdsPeriodOf,
  normalizeCustomerId,
  parseAccount,
  parseDailySeries,
  parseMonthlySeries,
  parseEntities,
  periodWindows,
  sumMetrics,
  validateCustomerId,
  GOOGLE_ADS_API_VERSION,
  GOOGLE_ADS_REDIRECT_URI,
  PERIOD_DAYS,
  type GoogleAdsChildren,
  type GoogleAdsDashboard,
  type GoogleAdsStatus,
} from "./googleAds.ts";

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const ADS_API = `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}`;
const TOKEN_URL = "https://oauth2.googleapis.com/token";

interface ConnectionRow {
  id: string;
  customer_id: string | null;
  login_customer_id: string | null;
  developer_token: string | null;
  refresh_token: string | null;
  access_token: string | null;
  access_token_expires_at: string | null;
  oauth_state: string | null;
  account_name: string | null;
  currency: string | null;
  connected_at: string | null;
  updated_at: string;
}

interface OauthClient {
  clientId: string;
  clientSecret: string;
}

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
  limit(count: number): QueryChain;
  insert(rows: Record<string, unknown>[]): QueryChain;
  update(fields: Record<string, unknown>): QueryChain;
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
      response: json({ error: "O Google Ads é só para o proprietário." }, 403),
    };
  }
  return { ok: true };
}

const CONNECTION_COLUMNS =
  "id, customer_id, login_customer_id, developer_token, refresh_token, access_token, access_token_expires_at, oauth_state, account_name, currency, connected_at, updated_at";

async function getConnection(db: DbClient): Promise<ConnectionRow | null> {
  const { data, error } = await db
    .from("google_ads_connection")
    .select(CONNECTION_COLUMNS)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Falha ao ler a conexão do Google Ads: ${error.message}`);
  return (data as ConnectionRow | null) ?? null;
}

async function saveConnection(
  db: DbClient,
  existing: ConnectionRow | null,
  fields: Record<string, unknown>
): Promise<void> {
  const payload = { ...fields, updated_at: new Date().toISOString() };
  const { error } = existing
    ? await db.from("google_ads_connection").update(payload).eq("id", existing.id)
    : await db.from("google_ads_connection").insert([payload]);
  if (error) throw new Error(error.message);
}

/** Cliente OAuth do projeto, reaproveitado da conexão do YouTube. */
async function getOauthClient(db: DbClient): Promise<OauthClient | null> {
  const { data, error } = await db
    .from("youtube_connection")
    .select("client_id, client_secret")
    .limit(1)
    .maybeSingle();
  if (error) return null;
  const row = data as { client_id: string | null; client_secret: string | null } | null;
  if (!row?.client_id || !row?.client_secret) return null;
  return { clientId: row.client_id, clientSecret: row.client_secret };
}

async function statusOf(
  db: DbClient,
  connection: ConnectionRow | null,
  notice: string | null = null
): Promise<GoogleAdsStatus> {
  const client = await getOauthClient(db);
  const configured = Boolean(connection?.customer_id);
  const connected = Boolean(connection?.refresh_token);
  let authUrl: string | null = null;
  if (client && configured && !connected) {
    const state = crypto.randomUUID();
    await saveConnection(db, connection, { oauth_state: state });
    authUrl = buildGoogleAdsAuthUrl(client.clientId, state);
  }
  return {
    hasOauthClient: Boolean(client),
    configured,
    connected,
    customerId: connection?.customer_id ?? null,
    loginCustomerId: connection?.login_customer_id ?? null,
    hasDeveloperToken: Boolean(connection?.developer_token),
    accountName: connection?.account_name ?? null,
    currency: connection?.currency ?? null,
    connectedAt: connection?.connected_at ?? null,
    authUrl,
    notice,
  };
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
}

async function postToken(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(googleAdsErrorSummary(body, res.status));
  return (body ?? {}) as TokenResponse;
}

async function freshAccessToken(
  db: DbClient,
  connection: ConnectionRow,
  client: OauthClient
): Promise<string> {
  const expiresAt = connection.access_token_expires_at
    ? new Date(connection.access_token_expires_at).getTime()
    : 0;
  if (connection.access_token && expiresAt > Date.now() + 60_000) {
    return connection.access_token;
  }
  if (!connection.refresh_token) {
    throw new Error("Conta não autorizada. Clique em Autorizar conta.");
  }
  const tokens = await postToken({
    client_id: client.clientId,
    client_secret: client.clientSecret,
    refresh_token: connection.refresh_token,
    grant_type: "refresh_token",
  });
  if (!tokens.access_token) {
    throw new Error("O Google não devolveu um token de acesso ao renovar.");
  }
  await saveConnection(db, connection, {
    access_token: tokens.access_token,
    access_token_expires_at: new Date(
      Date.now() + (tokens.expires_in ?? 3600) * 1000
    ).toISOString(),
    ...(tokens.refresh_token ? { refresh_token: tokens.refresh_token } : {}),
  });
  return tokens.access_token;
}

/** GAQL via searchStream; erro real do Google vira exceção com dica. */
async function gaql(
  connection: ConnectionRow,
  accessToken: string,
  query: string
): Promise<unknown> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${accessToken}`,
  };
  if (connection.login_customer_id) {
    headers["login-customer-id"] = connection.login_customer_id;
  }
  if (connection.developer_token) {
    headers["developer-token"] = connection.developer_token;
  }
  const res = await fetch(
    `${ADS_API}/customers/${connection.customer_id}/googleAds:searchStream`,
    { method: "POST", headers, body: JSON.stringify({ query }) }
  );
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const summary = googleAdsErrorSummary(body, res.status);
    const hint = googleAdsErrorHint(summary);
    throw new Error(hint ? `${summary} ${hint}` : summary);
  }
  return body;
}

async function buildDashboard(
  db: DbClient,
  connection: ConnectionRow,
  client: OauthClient,
  periodValue: unknown,
  now: Date
): Promise<GoogleAdsDashboard> {
  const period = googleAdsPeriodOf(periodValue);
  const windows = periodWindows(period, now);
  const notices: string[] = [];
  const accessToken = await freshAccessToken(db, connection, client);

  const accountRaw = await gaql(connection, accessToken, accountQuery());
  const account = parseAccount(accountRaw) ?? {
    customerId: connection.customer_id as string,
    name: connection.account_name,
    currency: connection.currency,
    timeZone: null,
  };
  if (
    connection.account_name !== account.name ||
    connection.currency !== account.currency
  ) {
    await saveConnection(db, connection, {
      account_name: account.name,
      currency: account.currency,
    });
  }

  const campaigns = parseEntities(
    await gaql(connection, accessToken, campaignsQuery(windows.start, windows.end)),
    "campaign"
  );

  let previousTotals = sumMetrics([]);
  if (period !== "total") try {
    const previous = parseEntities(
      await gaql(
        connection,
        accessToken,
        campaignsQuery(windows.prevStart, windows.prevEnd)
      ),
      "campaign"
    );
    previousTotals = sumMetrics(previous);
  } catch (err) {
    notices.push(
      `Comparação com o período anterior indisponível: ${err instanceof Error ? err.message : "erro desconhecido"}`
    );
  }

  let series =
    period === "total" ? [] : parseDailySeries(null, windows.start, windows.end);
  try {
    const seriesRaw = await gaql(
      connection,
      accessToken,
      dailySeriesQuery(windows.start, windows.end)
    );
    series =
      period === "total"
        ? parseMonthlySeries(seriesRaw)
        : parseDailySeries(seriesRaw, windows.start, windows.end);
  } catch (err) {
    notices.push(
      `Gráfico diário indisponível: ${err instanceof Error ? err.message : "erro desconhecido"}`
    );
  }

  return {
    connected: true,
    account,
    period,
    periodDays:
      period === "total"
        ? Math.floor(
            (Date.parse(windows.end) - Date.parse(windows.start)) / 86400000
          ) + 1
        : PERIOD_DAYS[period],
    since: windows.start,
    totals: sumMetrics(campaigns),
    previousTotals,
    campaigns,
    series,
    notice: notices.length ? notices.join(" ") : null,
    fetchedAt: now.toISOString(),
  };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { headers: responseHeaders() });
  if (req.method !== "POST") return json({ error: "Método não suportado." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: "Função sem configuração do Supabase." }, 500);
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
    return json({ error: "Corpo da requisição inválido." }, 400);
  }
  const action = typeof body.action === "string" ? body.action : "";
  const now = new Date();

  try {
    if (action === "status") {
      return json(await statusOf(db, await getConnection(db)));
    }

    if (action === "save_settings") {
      const customerId = normalizeCustomerId(
        typeof body.customer_id === "string" ? body.customer_id : ""
      );
      const loginCustomerId = normalizeCustomerId(
        typeof body.login_customer_id === "string" ? body.login_customer_id : ""
      );
      const developerToken =
        typeof body.developer_token === "string"
          ? body.developer_token.replace(/\s+/g, "")
          : "";
      const customerError = validateCustomerId(customerId, "ID da conta");
      if (customerError) return json({ error: customerError }, 400);
      if (loginCustomerId) {
        const loginError = validateCustomerId(
          loginCustomerId,
          "ID da conta administradora"
        );
        if (loginError) return json({ error: loginError }, 400);
      }
      const existing = await getConnection(db);
      const sameAccount = existing?.customer_id === customerId;
      await saveConnection(db, existing, {
        customer_id: customerId,
        login_customer_id: loginCustomerId || null,
        // Campo vazio mantém o token já salvo; "limpar" apaga de vez.
        ...(developerToken === "limpar"
          ? { developer_token: null }
          : developerToken
            ? { developer_token: developerToken }
            : {}),
        ...(sameAccount
          ? {}
          : {
              refresh_token: null,
              access_token: null,
              access_token_expires_at: null,
              account_name: null,
              currency: null,
              connected_at: null,
            }),
      });
      return json(await statusOf(db, await getConnection(db)));
    }

    if (action === "exchange_code") {
      const code = typeof body.code === "string" ? body.code.trim() : "";
      const state = typeof body.state === "string" ? body.state.trim() : "";
      const connection = await getConnection(db);
      const client = await getOauthClient(db);
      if (!client) {
        return json(
          {
            error:
              "Cliente OAuth do projeto não encontrado. Conecte primeiro a aba YouTube (mesmo projeto Google Cloud) ou salve as credenciais lá.",
          },
          400
        );
      }
      if (!connection?.customer_id) {
        return json({ error: "Salve primeiro o ID da conta nesta tela." }, 400);
      }
      if (!code) return json({ error: "Código de autorização ausente." }, 400);
      if (!connection.oauth_state || state !== connection.oauth_state) {
        return json(
          { error: "Autorização expirada ou inválida. Clique em Autorizar conta de novo." },
          400
        );
      }
      let tokens: TokenResponse;
      try {
        tokens = await postToken({
          client_id: client.clientId,
          client_secret: client.clientSecret,
          code,
          grant_type: "authorization_code",
          redirect_uri: GOOGLE_ADS_REDIRECT_URI,
        });
      } catch (err) {
        const detail = err instanceof Error ? err.message : "erro desconhecido";
        const hint = googleAdsErrorHint(detail);
        return json(
          { error: `O Google recusou a troca do código: ${detail}.${hint ? ` ${hint}` : ""}` },
          400
        );
      }
      if (!tokens.access_token) {
        return json({ error: "O Google não devolveu token de acesso." }, 502);
      }
      if (!tokens.refresh_token && !connection.refresh_token) {
        return json(
          {
            error:
              "O Google não devolveu o token de renovação. Clique em Autorizar conta de novo e aceite a permissão.",
          },
          502
        );
      }
      await saveConnection(db, connection, {
        refresh_token: tokens.refresh_token ?? connection.refresh_token,
        access_token: tokens.access_token,
        access_token_expires_at: new Date(
          now.getTime() + (tokens.expires_in ?? 3600) * 1000
        ).toISOString(),
        oauth_state: null,
        connected_at: connection.connected_at ?? now.toISOString(),
      });
      // Confirma a conta já na conexão; erro real aparece no dashboard.
      try {
        const fresh = (await getConnection(db)) as ConnectionRow;
        const account = parseAccount(
          await gaql(fresh, tokens.access_token, accountQuery())
        );
        if (account) {
          await saveConnection(db, fresh, {
            account_name: account.name,
            currency: account.currency,
          });
        }
      } catch {
        // dashboard mostra o erro real (nível de acesso, permissão...)
      }
      return json(await statusOf(db, await getConnection(db)));
    }

    if (action === "dashboard" || action === "children") {
      const connection = await getConnection(db);
      const client = await getOauthClient(db);
      if (!connection?.refresh_token || !client) {
        return json(await statusOf(db, connection));
      }
      try {
        if (action === "dashboard") {
          return json(
            await buildDashboard(db, connection, client, body.period, now)
          );
        }
        const kind = body.kind === "ads" ? "ads" : "adGroups";
        const parentId =
          typeof body.parent_id === "string"
            ? body.parent_id.replace(/\D/g, "")
            : "";
        if (!parentId) return json({ error: "Item pai não informado." }, 400);
        const period = googleAdsPeriodOf(body.period);
        const windows = periodWindows(period, now);
        const accessToken = await freshAccessToken(db, connection, client);
        const query =
          kind === "ads"
            ? adsQuery(parentId, windows.start, windows.end)
            : adGroupsQuery(parentId, windows.start, windows.end);
        const items = parseEntities(
          await gaql(connection, accessToken, query),
          kind === "ads" ? "ad" : "adGroup"
        );
        const children: GoogleAdsChildren = { items, notice: null };
        return json(children);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Erro desconhecido";
        return json(
          {
            error: "Não consegui buscar os dados no Google Ads agora.",
            detail: message,
          },
          502
        );
      }
    }

    if (action === "disconnect") {
      const existing = await getConnection(db);
      if (existing) {
        await saveConnection(db, existing, {
          refresh_token: null,
          access_token: null,
          access_token_expires_at: null,
          oauth_state: null,
          account_name: null,
          currency: null,
          connected_at: null,
        });
        const after = await getConnection(db);
        if (after?.refresh_token) {
          throw new Error("A desconexão não foi gravada. Tente de novo.");
        }
        return json(await statusOf(db, after));
      }
      return json(await statusOf(db, null));
    }

    return json({ error: "Ação desconhecida." }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro desconhecido";
    return json({ error: "Erro interno no Google Ads.", detail: message }, 500);
  }
});
