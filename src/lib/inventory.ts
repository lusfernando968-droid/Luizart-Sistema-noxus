export const INVENTORY_CATEGORIES = [
  "Agulhas & Cartuchos",
  "Tintas & Pigmentos",
  "Descartáveis & EPI",
  "Higienização & Cuidados",
  "Produtos / Pós-sessão",
  "Equipamentos & Outros",
] as const;

export const INVENTORY_UNITS = [
  { value: "un", label: "Unidade (un)" },
  { value: "cx", label: "Caixa (cx)" },
  { value: "pct", label: "Pacote (pct)" },
  { value: "ml", label: "Mililitro (ml)" },
  { value: "frasco", label: "Frasco" },
  { value: "par", label: "Par" },
  { value: "rolo", label: "Rolo" },
  { value: "pote", label: "Pote" },
] as const;

export type InventoryItemType = "consumivel" | "equipamento";
export type InventoryCountStatus = "contado" | "a_contar";

export type InventoryMovementType = "entrada" | "saida" | "ajuste";

export interface InventoryItem {
  id: string;
  name: string;
  category: string;
  unit: string;
  quantity: number;
  min_quantity: number;
  unit_cost: number;
  is_sellable?: boolean;
  sale_price?: number;
  batch_number: string;
  expiration_date: string | null;
  supplier: string;
  notes: string;
  brand?: string;
  capacity_value?: number | null;
  capacity_unit?: string;
  percent_remaining?: number | null;
  item_type?: InventoryItemType;
  count_status?: InventoryCountStatus;
  purchase_value?: number | null;
  acquisition_date?: string | null;
  acquisition_estimated?: boolean;
  useful_life_years?: number | null;
  created_at?: string;
  updated_at?: string;
}

/** Valor em estoque do consumível: qtd × preço de referência × % restante. */
export function itemStockValue(item: InventoryItem): number {
  const percent =
    item.percent_remaining === null || item.percent_remaining === undefined
      ? 100
      : Number(item.percent_remaining);
  const raw =
    (Number(item.quantity) || 0) * (Number(item.unit_cost) || 0) * (percent / 100);
  return Math.round(raw * 100) / 100;
}

export function isEquipment(item: InventoryItem): boolean {
  return item.item_type === "equipamento";
}

export function equipmentPurchaseValue(item: InventoryItem): number {
  return Number(item.purchase_value ?? item.unit_cost) || 0;
}

/** Idade em anos a partir da aquisição; null quando a data não foi informada. */
export function equipmentAgeYears(
  item: InventoryItem,
  referenceDate: Date = new Date()
): number | null {
  if (!item.acquisition_date) return null;
  const acquired = parseLocalDate(item.acquisition_date);
  if (!acquired) return null;
  const ms = referenceDate.getTime() - acquired.getTime();
  return Math.max(0, ms / (1000 * 60 * 60 * 24 * 365.25));
}

/** Depreciação linear: valor × max(0, 1 − idade/vida útil). Sem data, mantém o valor de compra. */
export function equipmentDepreciatedValue(
  item: InventoryItem,
  referenceDate: Date = new Date()
): number {
  const value = equipmentPurchaseValue(item);
  const age = equipmentAgeYears(item, referenceDate);
  const life = Number(item.useful_life_years) || 0;
  if (age === null || life <= 0) return value;
  return Math.round(value * Math.max(0, 1 - age / life) * 100) / 100;
}

export interface InventoryMovement {
  id: string;
  item_id: string;
  item_name: string;
  movement_type: InventoryMovementType;
  quantity: number;
  previous_quantity: number;
  new_quantity: number;
  unit_cost: number;
  total_cost: number;
  batch_number: string;
  expiration_date: string | null;
  reason: string;
  financial_transaction_id: string | null;
  created_at: string;
}

export type ExpirationStatus = "none" | "expired" | "expiring" | "valid";

export function parseLocalDate(isoDate: string): Date | null {
  const clean = isoDate.trim().slice(0, 10);
  const parts = clean.split("-");
  if (parts.length !== 3) return null;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

export function formatIsoDateBR(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  const clean = isoDate.trim().slice(0, 10);
  const parts = clean.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function getExpirationStatus(
  expirationDate: string | null | undefined,
  referenceDate: Date = new Date()
): { status: ExpirationStatus; daysLeft: number | null } {
  if (!expirationDate) return { status: "none", daysLeft: null };
  const target = parseLocalDate(expirationDate);
  if (!target) return { status: "none", daysLeft: null };

  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const diffDays = Math.round(
    (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffDays < 0) return { status: "expired", daysLeft: diffDays };
  if (diffDays <= 30) return { status: "expiring", daysLeft: diffDays };
  return { status: "valid", daysLeft: diffDays };
}

export function isLowStock(item: Pick<InventoryItem, "quantity" | "min_quantity">): boolean {
  return Number(item.quantity) <= Number(item.min_quantity);
}

export function formatCurrencyBRL(value: number): string {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
  });
}

export function formatQuantity(qty: number, unit: string): string {
  const num = Number(qty || 0);
  const formatted = Number.isInteger(num) ? String(num) : num.toLocaleString("pt-BR");
  return `${formatted} ${unit}`;
}

export function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { message: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }
  return fallback;
}
