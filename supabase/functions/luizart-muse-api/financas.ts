import {
  getBrazilDateParts,
  normalizeDateToIso,
  sanitizeFreeText,
} from "./privacy.ts";

/** Carteira do app Financeiro (tabela public.wallets). */
export interface FinanceWalletRow {
  id: string;
  name: string | null;
  color?: string | null;
  type?: string | null;
  archived?: boolean | null;
}

/** Categoria do app Financeiro (tabela public.categories). */
export interface FinanceCategoryRow {
  id: string;
  name: string | null;
  type: string | null;
}

/** Regra de distribuição (tabela public.distributions). */
export interface FinanceDistributionRow {
  id: string;
  wallet_id: string;
  percentage: number | null;
}

/** Caixinha (tabela public.boxes). */
export interface FinanceBoxRow {
  id: string;
  wallet_id: string;
  name: string | null;
  percentage: number | null;
}

export interface FinancasDatabaseAdapter {
  getFinanceWallets(): Promise<FinanceWalletRow[]>;
  getFinanceCategories(): Promise<FinanceCategoryRow[]>;
  getFinanceDistributions(): Promise<FinanceDistributionRow[]>;
  getFinanceBoxes(): Promise<FinanceBoxRow[]>;
  insertFinanceTransaction(fields: Record<string, unknown>): Promise<string | null>;
  insertBilling(fields: Record<string, unknown>): Promise<string | null>;
  insertBoxTransaction(fields: Record<string, unknown>): Promise<string | null>;
}

export const VALID_FINANCE_TRANSACTION_TYPES = ["expense", "income"] as const;
export type FinanceTransactionType = (typeof VALID_FINANCE_TRANSACTION_TYPES)[number];

export const DEFAULT_FINANCE_WALLET_NAME = "Pessoal";
export const FINANCE_FATURAMENTO_CATEGORY_ID = "c_faturamento";

/** Mesmo formato de id do app Financeiro (db.js _uuid): base36 do timestamp + 5 chars aleatórios. */
export function generateFinanceId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** Mesmo arredondamento do app: 2 casas decimais (parseFloat(x.toFixed(2))). */
export function roundBrl(value: number): number {
  return parseFloat(value.toFixed(2));
}

function normalizeName(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function resolveFinanceDate(raw: string | undefined, now: Date): string {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return getBrazilDateParts(now).today;
  }
  const parsed = normalizeDateToIso(raw);
  if (!parsed) {
    throw new Error("Data inválida. Use o formato YYYY-MM-DD.");
  }
  return parsed;
}

function resolveFinanceWallet(
  wallets: FinanceWalletRow[],
  walletName: string | undefined
): FinanceWalletRow {
  const wanted =
    walletName && walletName.trim()
      ? normalizeName(walletName)
      : normalizeName(DEFAULT_FINANCE_WALLET_NAME);
  const match = wallets.find((w) => normalizeName(w.name || "") === wanted);
  if (!match) {
    const available = wallets.map((w) => w.name || "?").join(", ");
    throw new Error(
      `Carteira "${sanitizeFreeText(walletName, 40) || DEFAULT_FINANCE_WALLET_NAME}" não encontrada. Carteiras disponíveis: ${available || "nenhuma"}.`
    );
  }
  return match;
}

function resolveFinanceCategory(
  categories: FinanceCategoryRow[],
  type: FinanceTransactionType,
  categoryName: string | undefined
): FinanceCategoryRow {
  const ofType = categories.filter((c) => (c.type || "") === type);
  const wanted =
    categoryName && categoryName.trim() ? normalizeName(categoryName) : "outros";
  const match = ofType.find((c) => normalizeName(c.name || "") === wanted);
  if (!match) {
    const available = ofType.map((c) => c.name || "?").join(", ");
    const typeLabel = type === "expense" ? "despesas" : "entradas";
    throw new Error(
      `Categoria "${sanitizeFreeText(categoryName, 40) || "Outros"}" não encontrada para ${typeLabel}. Categorias disponíveis: ${available || "nenhuma"}.`
    );
  }
  return match;
}

function validateFinanceAmount(raw: unknown): number {
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 500000) {
    throw new Error("Informe um valor maior que zero (máximo R$ 500.000).");
  }
  return roundBrl(amount);
}

export interface AddTransactionInput {
  type?: string;
  amount: number;
  date?: string;
  description?: string;
  wallet_name?: string;
  category_name?: string;
}

export async function performAddTransaction(
  db: FinancasDatabaseAdapter,
  input: AddTransactionInput,
  now: Date = new Date()
) {
  const typeRaw =
    typeof input.type === "string" && input.type.trim() ? input.type.trim() : "expense";
  if (!VALID_FINANCE_TRANSACTION_TYPES.includes(typeRaw as FinanceTransactionType)) {
    throw new Error("type inválido. Valores aceitos: expense (despesa) ou income (entrada).");
  }
  const type = typeRaw as FinanceTransactionType;
  const amount = validateFinanceAmount(input.amount);
  const date = resolveFinanceDate(input.date, now);
  const description = sanitizeFreeText(input.description, 100);

  const [wallets, categories] = await Promise.all([
    db.getFinanceWallets(),
    db.getFinanceCategories(),
  ]);
  const wallet = resolveFinanceWallet(wallets, input.wallet_name);
  const category = resolveFinanceCategory(categories, type, input.category_name);

  const id = generateFinanceId();
  const insertedId = await db.insertFinanceTransaction({
    id,
    type,
    amount,
    date,
    description: description || null,
    wallet_id: wallet.id,
    category_id: category.id,
  });

  return {
    ok: true,
    id: insertedId || id,
    type,
    amount,
    date,
    description,
    wallet_name: wallet.name || "",
    category_name: category.name || "",
  };
}

export interface RegisterRevenueInput {
  amount: number;
  date?: string;
  description?: string;
}

export interface RevenueWalletDistribution {
  wallet_id: string;
  wallet_name: string;
  percentage: number;
  amount: number;
}

export interface RevenueBoxDistribution {
  box_id: string;
  box_name: string;
  wallet_id: string;
  wallet_name: string;
  percentage: number;
  amount: number;
}

export async function performRegisterRevenue(
  db: FinancasDatabaseAdapter,
  input: RegisterRevenueInput,
  now: Date = new Date()
) {
  const amount = validateFinanceAmount(input.amount);
  const date = resolveFinanceDate(input.date, now);
  const description = sanitizeFreeText(input.description, 100);

  const [distributions, wallets, boxes] = await Promise.all([
    db.getFinanceDistributions(),
    db.getFinanceWallets(),
    db.getFinanceBoxes(),
  ]);

  if (distributions.length === 0) {
    throw new Error(
      "Nenhuma regra de distribuição configurada no app Financeiro. Configure os percentuais em Faturamento → Editar antes de registrar."
    );
  }

  const totalPct = roundBrl(
    distributions.reduce((sum, d) => sum + Number(d.percentage || 0), 0)
  );
  if (totalPct > 100) {
    throw new Error(
      `A soma das regras de distribuição é ${totalPct}% e passa de 100%. Corrija os percentuais no app Financeiro antes de registrar.`
    );
  }

  const walletById = new Map(wallets.map((w) => [w.id, w]));

  // Espelha o submit de billing.js: valor por carteira, 2 casas, descarta <= 0.
  const distResults: RevenueWalletDistribution[] = [];
  for (const rule of distributions) {
    const wallet = walletById.get(rule.wallet_id);
    if (!wallet) {
      throw new Error(
        `Uma regra de distribuição aponta para uma carteira que não existe mais (${rule.wallet_id}). Revise as regras no app Financeiro.`
      );
    }
    const value = roundBrl((amount * Number(rule.percentage || 0)) / 100);
    if (value <= 0) continue;
    distResults.push({
      wallet_id: rule.wallet_id,
      wallet_name: wallet.name || "?",
      percentage: Number(rule.percentage || 0),
      amount: value,
    });
  }

  const distributed = roundBrl(distResults.reduce((sum, d) => sum + d.amount, 0));
  const undistributed = roundBrl(amount - distributed);

  // Billing com o MESMO formato do app: jsonb com chaves wallet_id/percentage/amount
  // (o _snakify do app converte walletId → wallet_id na gravação).
  const billingId = generateFinanceId();
  await db.insertBilling({
    id: billingId,
    amount,
    date,
    description: description || null,
    distributions: distResults.map((d) => ({
      wallet_id: d.wallet_id,
      percentage: d.percentage,
      amount: d.amount,
    })),
  });

  const boxResults: RevenueBoxDistribution[] = [];
  for (const dist of distResults) {
    await db.insertFinanceTransaction({
      id: generateFinanceId(),
      type: "income",
      amount: dist.amount,
      wallet_id: dist.wallet_id,
      date,
      description: description ? `Faturamento: ${description}` : "Faturamento",
      category_id: FINANCE_FATURAMENTO_CATEGORY_ID,
      billing_id: billingId,
    });

    const wBoxes = boxes.filter(
      (b) => b.wallet_id === dist.wallet_id && Number(b.percentage || 0) > 0
    );
    for (const box of wBoxes) {
      const boxAmount = roundBrl((dist.amount * Number(box.percentage)) / 100);
      if (boxAmount <= 0) continue;
      await db.insertBoxTransaction({
        id: generateFinanceId(),
        created_at: new Date().toISOString(),
        box_id: box.id,
        type: "in",
        amount: boxAmount,
        billing_id: billingId,
      });
      boxResults.push({
        box_id: box.id,
        box_name: box.name || "?",
        wallet_id: dist.wallet_id,
        wallet_name: dist.wallet_name,
        percentage: Number(box.percentage),
        amount: boxAmount,
      });
    }
  }

  return {
    ok: true,
    billing_id: billingId,
    amount,
    date,
    description,
    distributions: distResults,
    boxes: boxResults,
    distributed,
    undistributed,
  };
}
