import { sanitizeFreeText } from "./privacy.ts";

/** Item de estoque (tabela luizart.inventory_items). */
export interface InventoryItemRow {
  id: string;
  name: string;
  category: string;
  unit: string;
  quantity: number;
  min_quantity: number;
  unit_cost: number;
  batch_number?: string | null;
  expiration_date?: string | null;
  supplier?: string | null;
  notes?: string | null;
  is_sellable?: boolean | null;
  sale_price?: number | null;
}

export interface EstoqueDatabaseAdapter {
  listInventoryItems(): Promise<InventoryItemRow[]>;
  createInventoryItem(params: Record<string, unknown>): Promise<unknown>;
  registerInventoryMovement(params: Record<string, unknown>): Promise<unknown>;
  updateInventoryItem(id: string, fields: Record<string, unknown>): Promise<unknown>;
}

export const INVENTORY_CATEGORIES = [
  "Agulhas & Cartuchos",
  "Tintas & Pigmentos",
  "Descartáveis & EPI",
  "Higienização & Cuidados",
  "Produtos / Pós-sessão",
  "Equipamentos & Outros",
] as const;

export const INVENTORY_UNITS = ["un", "cx", "pct", "ml", "frasco", "par", "rolo"] as const;

function normalizeName(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function validateNonNegative(raw: unknown, label: string, fallback = 0): number {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${label} inválido: informe um número maior ou igual a zero.`);
  }
  return value;
}

function validatePositive(raw: unknown, label: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} inválida: informe um número maior que zero.`);
  }
  return value;
}

function resolveCategory(raw: unknown): string {
  const wanted = typeof raw === "string" ? normalizeName(raw) : "";
  if (!wanted) return "Equipamentos & Outros";
  const match = INVENTORY_CATEGORIES.find((c) => normalizeName(c) === wanted);
  if (!match) {
    throw new Error(
      `Categoria "${sanitizeFreeText(String(raw), 60)}" inválida. Categorias: ${INVENTORY_CATEGORIES.join(", ")}.`
    );
  }
  return match;
}

function resolveUnit(raw: unknown): string {
  const wanted = typeof raw === "string" ? normalizeName(raw) : "";
  if (!wanted) return "un";
  const aliases: Record<string, string> = {
    unidade: "un",
    unidades: "un",
    caixa: "cx",
    caixas: "cx",
    pacote: "pct",
    pacotes: "pct",
  };
  const unit = aliases[wanted] || wanted;
  if (!(INVENTORY_UNITS as readonly string[]).includes(unit)) {
    throw new Error(
      `Unidade "${sanitizeFreeText(String(raw), 30)}" inválida. Unidades: ${INVENTORY_UNITS.join(", ")}.`
    );
  }
  return unit;
}

function presentItem(item: InventoryItemRow) {
  const quantity = Number(item.quantity) || 0;
  const minQuantity = Number(item.min_quantity) || 0;
  return {
    item_id: item.id,
    name: item.name,
    category: item.category,
    unit: item.unit,
    quantity,
    min_quantity: minQuantity,
    unit_cost: Number(item.unit_cost) || 0,
    stock_value: Math.round(quantity * (Number(item.unit_cost) || 0) * 100) / 100,
    low_stock: quantity <= minQuantity,
    expiration_date: item.expiration_date || null,
    supplier: item.supplier || "",
  };
}

export interface ListInventoryInput {
  search?: string;
  category?: string;
  low_stock_only?: boolean;
}

export async function performListInventoryItems(
  db: EstoqueDatabaseAdapter,
  input: ListInventoryInput
) {
  const items = await db.listInventoryItems();
  const search = input?.search ? normalizeName(String(input.search)) : "";
  const category = input?.category ? resolveCategory(input.category) : null;

  const filtered = items.filter((item) => {
    if (category && item.category !== category) return false;
    if (input?.low_stock_only && Number(item.quantity) > Number(item.min_quantity)) {
      return false;
    }
    if (search && !normalizeName(item.name).includes(search)) return false;
    return true;
  });

  const presented = filtered.map(presentItem);
  return {
    ok: true,
    total_items: presented.length,
    low_stock_count: presented.filter((i) => i.low_stock).length,
    total_stock_value:
      Math.round(presented.reduce((sum, i) => sum + i.stock_value, 0) * 100) / 100,
    items: presented,
  };
}

export interface CreateInventoryItemInput {
  name: string;
  category?: string;
  unit?: string;
  quantity?: number;
  min_quantity?: number;
  unit_cost?: number;
  supplier?: string;
  notes?: string;
  reason?: string;
}

export async function performCreateInventoryItem(
  db: EstoqueDatabaseAdapter,
  input: CreateInventoryItemInput
) {
  const name = sanitizeFreeText(input?.name, 120);
  if (!name) throw new Error("Informe o nome do material.");

  const existing = await db.listInventoryItems();
  const duplicate = existing.find((i) => normalizeName(i.name) === normalizeName(name));
  if (duplicate) {
    throw new Error(
      `Já existe um item chamado "${duplicate.name}" (saldo ${duplicate.quantity} ${duplicate.unit}). Use register_inventory_entry para dar entrada nele.`
    );
  }

  const created = (await db.createInventoryItem({
    p_name: name,
    p_category: resolveCategory(input.category),
    p_unit: resolveUnit(input.unit),
    p_quantity: validateNonNegative(input.quantity, "Quantidade inicial"),
    p_min_quantity: validateNonNegative(input.min_quantity, "Estoque mínimo"),
    p_unit_cost: validateNonNegative(input.unit_cost, "Custo unitário"),
    p_supplier: sanitizeFreeText(input.supplier, 80),
    p_notes: sanitizeFreeText(input.notes, 200),
    p_reason: sanitizeFreeText(input.reason, 200) || "Saldo inicial",
  })) as InventoryItemRow;

  return { ok: true, item: presentItem(created) };
}

export interface InventoryMovementInput {
  item_id?: string;
  item_name?: string;
  quantity: number;
  reason?: string;
  unit_cost?: number;
}

async function resolveItem(
  db: EstoqueDatabaseAdapter,
  input: InventoryMovementInput
): Promise<InventoryItemRow> {
  const items = await db.listInventoryItems();
  if (input?.item_id) {
    const byId = items.find((i) => i.id === input.item_id);
    if (!byId) throw new Error("Item de estoque não encontrado pelo item_id informado.");
    return byId;
  }
  const wanted = input?.item_name ? normalizeName(String(input.item_name)) : "";
  if (!wanted) {
    throw new Error("Informe item_id ou item_name. Use get_inventory_items para listar.");
  }
  const exact = items.filter((i) => normalizeName(i.name) === wanted);
  const matches = exact.length
    ? exact
    : items.filter((i) => normalizeName(i.name).includes(wanted));
  if (matches.length === 0) {
    throw new Error(
      `Nenhum item de estoque encontrado para "${sanitizeFreeText(String(input.item_name), 80)}". Use get_inventory_items para listar ou create_inventory_item para cadastrar.`
    );
  }
  if (matches.length > 1) {
    throw new Error(
      `Mais de um item combina com "${sanitizeFreeText(String(input.item_name), 80)}": ${matches
        .map((m) => m.name)
        .join("; ")}. Informe o item_id.`
    );
  }
  return matches[0];
}

async function performMovement(
  db: EstoqueDatabaseAdapter,
  input: InventoryMovementInput,
  movementType: "entrada" | "saida"
) {
  const item = await resolveItem(db, input);
  const quantity = validatePositive(input?.quantity, "Quantidade");
  const reason = sanitizeFreeText(input?.reason, 200);

  if (movementType === "saida" && quantity > Number(item.quantity)) {
    throw new Error(
      `Saída maior que o estoque atual: "${item.name}" tem ${item.quantity} ${item.unit} disponíveis.`
    );
  }

  const result = (await db.registerInventoryMovement({
    p_item_id: item.id,
    p_movement_type: movementType,
    p_quantity: quantity,
    p_reason: reason || (movementType === "entrada" ? "Entrada via assistente" : "Baixa via assistente"),
    p_unit_cost:
      movementType === "entrada" && input?.unit_cost !== undefined
        ? validateNonNegative(input.unit_cost, "Custo unitário")
        : null,
  })) as { item: InventoryItemRow; movement: Record<string, unknown> };

  return {
    ok: true,
    movement_type: movementType,
    quantity,
    reason: reason || null,
    item: presentItem(result.item),
    previous_quantity: Number(result.movement?.previous_quantity),
    new_quantity: Number(result.movement?.new_quantity),
  };
}

export function performRegisterInventoryEntry(
  db: EstoqueDatabaseAdapter,
  input: InventoryMovementInput
) {
  return performMovement(db, input, "entrada");
}

export function performRegisterInventoryExit(
  db: EstoqueDatabaseAdapter,
  input: InventoryMovementInput
) {
  return performMovement(db, input, "saida");
}

export interface UpdateInventoryItemInput {
  item_id?: string;
  item_name?: string;
  name?: string;
  category?: string;
  unit?: string;
  min_quantity?: number;
  unit_cost?: number;
  supplier?: string;
  notes?: string;
}

export async function performUpdateInventoryItem(
  db: EstoqueDatabaseAdapter,
  input: UpdateInventoryItemInput
) {
  const item = await resolveItem(db, input as InventoryMovementInput);
  const fields: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (input.name !== undefined) {
    const name = sanitizeFreeText(input.name, 120);
    if (!name) throw new Error("Informe um nome válido para o material.");
    fields.name = name;
  }
  if (input.category !== undefined) fields.category = resolveCategory(input.category);
  if (input.unit !== undefined) fields.unit = resolveUnit(input.unit);
  if (input.min_quantity !== undefined) {
    fields.min_quantity = validateNonNegative(input.min_quantity, "Estoque mínimo");
  }
  if (input.unit_cost !== undefined) {
    fields.unit_cost = validateNonNegative(input.unit_cost, "Custo unitário");
  }
  if (input.supplier !== undefined) fields.supplier = sanitizeFreeText(input.supplier, 80);
  if (input.notes !== undefined) fields.notes = sanitizeFreeText(input.notes, 200);

  if (Object.keys(fields).length === 1) {
    throw new Error("Nada para atualizar: informe ao menos um campo (name, category, unit, min_quantity, unit_cost, supplier ou notes).");
  }

  const updated = (await db.updateInventoryItem(item.id, fields)) as InventoryItemRow;
  return { ok: true, item: presentItem(updated) };
}
