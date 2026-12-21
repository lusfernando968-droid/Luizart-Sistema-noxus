import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CurrencyInput } from "@/components/ui/currency-input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/lib/supabase";
import {
  INVENTORY_CATEGORIES,
  INVENTORY_UNITS,
  getErrorMessage,
  type InventoryItem,
} from "@/lib/inventory";
import { toast } from "sonner";

interface InventoryItemModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingItem: InventoryItem | null;
  defaultSellable?: boolean;
  onSaved: () => void;
}

const DEFAULT_FORM = {
  name: "",
  category: INVENTORY_CATEGORIES[0] as string,
  unit: "un",
  quantity: "0",
  min_quantity: "5",
  unit_cost: 0,
  is_sellable: false,
  sale_price: 0,
  batch_number: "",
  expiration_date: "",
  supplier: "",
  notes: "",
  brand: "",
  capacity_value: "",
  capacity_unit: "",
  percent_remaining: "",
  item_type: "consumivel",
  purchase_value: 0,
  acquisition_date: "",
  acquisition_estimated: false,
  useful_life_years: "",
};

export function InventoryItemModal({
  open,
  onOpenChange,
  editingItem,
  defaultSellable = false,
  onSaved,
}: InventoryItemModalProps) {
  const [form, setForm] = useState(DEFAULT_FORM);
  const [launchFinancial, setLaunchFinancial] = useState(false);
  const [expenseValue, setExpenseValue] = useState(0);
  const [expenseDate, setExpenseDate] = useState(
    () => new Date().toISOString().split("T")[0]
  );
  const [isDeductible, setIsDeductible] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingItem) {
      setForm({
        name: editingItem.name,
        category: editingItem.category || INVENTORY_CATEGORIES[0],
        unit: editingItem.unit || "un",
        quantity: String(editingItem.quantity ?? 0),
        min_quantity: String(editingItem.min_quantity ?? 5),
        unit_cost: Number(editingItem.unit_cost) || 0,
        is_sellable: Boolean(editingItem.is_sellable),
        sale_price: Number(editingItem.sale_price) || 0,
        batch_number: editingItem.batch_number || "",
        expiration_date: editingItem.expiration_date
          ? editingItem.expiration_date.slice(0, 10)
          : "",
        supplier: editingItem.supplier || "",
        notes: editingItem.notes || "",
        brand: editingItem.brand || "",
        capacity_value:
          editingItem.capacity_value === null ||
          editingItem.capacity_value === undefined
            ? ""
            : String(editingItem.capacity_value),
        capacity_unit: editingItem.capacity_unit || "",
        percent_remaining:
          editingItem.percent_remaining === null ||
          editingItem.percent_remaining === undefined
            ? ""
            : String(editingItem.percent_remaining),
        item_type: editingItem.item_type || "consumivel",
        purchase_value: Number(editingItem.purchase_value) || 0,
        acquisition_date: editingItem.acquisition_date
          ? editingItem.acquisition_date.slice(0, 10)
          : "",
        acquisition_estimated: Boolean(editingItem.acquisition_estimated),
        useful_life_years:
          editingItem.useful_life_years === null ||
          editingItem.useful_life_years === undefined
            ? ""
            : String(editingItem.useful_life_years),
      });
    } else {
      setForm({
        ...DEFAULT_FORM,
        category: defaultSellable ? "Produtos / Pós-sessão" : DEFAULT_FORM.category,
        is_sellable: defaultSellable,
      });
    }
    setLaunchFinancial(false);
    setExpenseValue(0);
    setExpenseDate(new Date().toISOString().split("T")[0]);
    setIsDeductible(true);
  }, [open, editingItem, defaultSellable]);

  useEffect(() => {
    if (!editingItem) {
      const qty = Math.max(0, Number(form.quantity) || 0);
      setExpenseValue(Number((qty * form.unit_cost).toFixed(2)));
    }
  }, [form.quantity, form.unit_cost, editingItem]);

  const handleSave = async () => {
    const trimmedName = form.name.trim();
    if (!trimmedName) {
      toast.error("Informe o nome do material.");
      return;
    }

    const quantity = Number(form.quantity);
    const minQuantity = Number(form.min_quantity);
    if (isNaN(quantity) || quantity < 0) {
      toast.error("Quantidade inválida.");
      return;
    }
    if (isNaN(minQuantity) || minQuantity < 0) {
      toast.error("Estoque mínimo inválido.");
      return;
    }
    if (form.is_sellable && (Number(form.sale_price) || 0) <= 0) {
      toast.error("Informe o preço de venda do produto.");
      return;
    }

    setSaving(true);
    let createdFinancialId: string | null = null;

    try {
      const payload = {
        name: trimmedName,
        category: form.category,
        unit: form.unit,
        quantity,
        min_quantity: minQuantity,
        unit_cost: Number(form.unit_cost) || 0,
        is_sellable: Boolean(form.is_sellable),
        sale_price: form.is_sellable ? Number(form.sale_price) || 0 : 0,
        batch_number: form.batch_number.trim(),
        expiration_date: form.expiration_date || null,
        supplier: form.supplier.trim(),
        notes: form.notes.trim(),
        brand: form.brand.trim(),
        capacity_value:
          form.capacity_value.trim() === ""
            ? null
            : Number(form.capacity_value),
        capacity_unit: form.capacity_unit.trim(),
        percent_remaining:
          form.percent_remaining.trim() === ""
            ? null
            : Math.min(100, Math.max(0, Number(form.percent_remaining))),
        item_type: form.item_type,
        purchase_value:
          form.item_type === "equipamento"
            ? Number(form.purchase_value) || Number(form.unit_cost) || 0
            : null,
        acquisition_date:
          form.item_type === "equipamento" && form.acquisition_date
            ? form.acquisition_date
            : null,
        acquisition_estimated:
          form.item_type === "equipamento" && form.acquisition_estimated,
        useful_life_years:
          form.item_type === "equipamento" &&
          form.useful_life_years.trim() !== ""
            ? Number(form.useful_life_years)
            : null,
        updated_at: new Date().toISOString(),
      };

      if (editingItem) {
        const { quantity: _quantity, ...cadastro } = payload;
        const { error } = await supabase
          .from("inventory_items")
          .update(cadastro)
          .eq("id", editingItem.id);
        if (error) throw error;

        if (quantity !== Number(editingItem.quantity)) {
          const { error: ajusteError } = await supabase.rpc(
            "inventory_register_movement",
            {
              p_item_id: editingItem.id,
              p_movement_type: "ajuste",
              p_quantity: quantity,
              p_reason: "Ajuste direto no cadastro",
            }
          );
          if (ajusteError) throw ajusteError;
        }

        toast.success("Material atualizado.");
      } else {
        if (launchFinancial && quantity > 0 && expenseValue > 0) {
          const { data: finData, error: finError } = await supabase
            .from("financial_transactions")
            .insert([
              {
                description: `Compra Estoque: ${trimmedName} (${quantity} ${form.unit})`,
                value: expenseValue,
                date: expenseDate,
                type: "saida",
                status: "Pago",
                category: null,
                is_deductible: isDeductible,
              },
            ])
            .select("id")
            .single();

          if (finError) throw finError;
          createdFinancialId = finData?.id ?? null;
        }

        // Cadastro + entrada inicial numa transação só (RPC).
        const { data: createdItem, error } = await supabase.rpc("inventory_create_item", {
          p_name: payload.name,
          p_category: payload.category,
          p_unit: payload.unit,
          p_quantity: payload.quantity,
          p_min_quantity: payload.min_quantity,
          p_unit_cost: payload.unit_cost,
          p_supplier: payload.supplier,
          p_notes: payload.notes,
          p_batch_number: payload.batch_number,
          p_expiration_date: payload.expiration_date,
          p_is_sellable: payload.is_sellable,
          p_sale_price: payload.sale_price,
          p_reason: "Saldo inicial",
          p_financial_transaction_id: createdFinancialId,
        });

        if (error) {
          if (createdFinancialId) {
            await supabase
              .from("financial_transactions")
              .delete()
              .eq("id", createdFinancialId);
          }
          throw error;
        }

        const createdId = (createdItem as { id?: string } | null)?.id;
        if (createdId) {
          const {
            name: _n,
            category: _c,
            unit: _u,
            quantity: _q,
            min_quantity: _m,
            unit_cost: _uc,
            is_sellable: _s,
            sale_price: _sp,
            batch_number: _b,
            expiration_date: _e,
            supplier: _sup,
            notes: _notes,
            ...extraFields
          } = payload;
          const { error: extraError } = await supabase
            .from("inventory_items")
            .update(extraFields)
            .eq("id", createdId);
          if (extraError) throw extraError;
        }

        toast.success("Material cadastrado.");
      }

      onOpenChange(false);
      onSaved();
    } catch (error: unknown) {
      console.error("Erro ao salvar material:", error);
      toast.error(getErrorMessage(error, "Erro ao salvar material."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editingItem ? "Editar Material" : "Novo Material"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label htmlFor="inv-name">Nome</Label>
            <Input
              id="inv-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Ex: Cartucho RL 05"
              className="mt-1"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Categoria</Label>
              <Select
                value={form.category}
                onValueChange={(value) => setForm({ ...form, category: value })}
              >
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INVENTORY_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label>Unidade</Label>
              <Select
                value={form.unit}
                onValueChange={(value) => setForm({ ...form, unit: value })}
              >
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INVENTORY_UNITS.map((unit) => (
                    <SelectItem key={unit.value} value={unit.value}>
                      {unit.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <Label htmlFor="inv-qty">Quantidade</Label>
              <Input
                id="inv-qty"
                type="number"
                min="0"
                step="any"
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                className="mt-1"
              />
            </div>

            <div>
              <Label htmlFor="inv-min">Estoque Mínimo</Label>
              <Input
                id="inv-min"
                type="number"
                min="0"
                step="any"
                value={form.min_quantity}
                onChange={(e) =>
                  setForm({ ...form, min_quantity: e.target.value })
                }
                className="mt-1"
              />
            </div>

            <div className="col-span-2 sm:col-span-1">
              <Label htmlFor="inv-cost">Custo Unitário</Label>
              <CurrencyInput
                id="inv-cost"
                value={form.unit_cost}
                onChange={(value) => setForm({ ...form, unit_cost: value })}
                className="mt-1"
              />
            </div>
          </div>

          <div className="rounded-lg border p-3 space-y-3 bg-muted/30">
            <div className="flex items-center space-x-2">
              <Checkbox
                id="inv-sellable"
                checked={form.is_sellable}
                onCheckedChange={(checked) =>
                  setForm({ ...form, is_sellable: Boolean(checked) })
                }
              />
              <label
                htmlFor="inv-sellable"
                className="text-sm font-medium cursor-pointer"
              >
                Produto adicional para venda na baixa
              </label>
            </div>

            {form.is_sellable && (
              <div>
                <Label htmlFor="inv-sale-price" className="text-xs">
                  Preço de Venda (Fixo)
                </Label>
                <CurrencyInput
                  id="inv-sale-price"
                  value={form.sale_price}
                  onChange={(value) => setForm({ ...form, sale_price: value })}
                  className="mt-1 bg-background"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="inv-batch">Lote</Label>
              <Input
                id="inv-batch"
                value={form.batch_number}
                onChange={(e) =>
                  setForm({ ...form, batch_number: e.target.value })
                }
                placeholder="Ex: L2026-09"
                className="mt-1"
              />
            </div>

            <div>
              <Label htmlFor="inv-exp">Validade</Label>
              <Input
                id="inv-exp"
                type="date"
                value={form.expiration_date}
                onChange={(e) =>
                  setForm({ ...form, expiration_date: e.target.value })
                }
                className="mt-1"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="inv-supplier">Fornecedor</Label>
              <Input
                id="inv-supplier"
                value={form.supplier}
                onChange={(e) => setForm({ ...form, supplier: e.target.value })}
                placeholder="Opcional"
                className="mt-1"
              />
            </div>

            <div>
              <Label htmlFor="inv-notes">Observações</Label>
              <Input
                id="inv-notes"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Opcional"
                className="mt-1"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="inv-brand">Marca</Label>
              <Input
                id="inv-brand"
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                placeholder="Ex: ON SKIN, Electric Ink"
                className="mt-1"
              />
            </div>
            <div>
              <Label>Tipo</Label>
              <Select
                value={form.item_type}
                onValueChange={(value) =>
                  setForm({ ...form, item_type: value })
                }
              >
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="consumivel">Consumível</SelectItem>
                  <SelectItem value="equipamento">Equipamento</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {form.item_type === "consumivel" ? (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label htmlFor="inv-capacity">Capacidade</Label>
                <Input
                  id="inv-capacity"
                  type="number"
                  min="0"
                  step="any"
                  value={form.capacity_value}
                  onChange={(e) =>
                    setForm({ ...form, capacity_value: e.target.value })
                  }
                  placeholder="Ex: 240"
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="inv-capacity-unit">Un. capacidade</Label>
                <Input
                  id="inv-capacity-unit"
                  value={form.capacity_unit}
                  onChange={(e) =>
                    setForm({ ...form, capacity_unit: e.target.value })
                  }
                  placeholder="ml, g, m, un"
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="inv-percent">% restante</Label>
                <Input
                  id="inv-percent"
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={form.percent_remaining}
                  onChange={(e) =>
                    setForm({ ...form, percent_remaining: e.target.value })
                  }
                  placeholder="Ex: 70"
                  className="mt-1"
                />
              </div>
            </div>
          ) : (
            <div className="rounded-lg border p-3 space-y-3 bg-muted/30">
              <p className="text-sm font-medium">Equipamento e depreciação</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label htmlFor="inv-purchase">Valor de compra</Label>
                  <CurrencyInput
                    id="inv-purchase"
                    value={form.purchase_value}
                    onChange={(value) =>
                      setForm({ ...form, purchase_value: value })
                    }
                    className="mt-1 bg-background"
                  />
                </div>
                <div>
                  <Label htmlFor="inv-acquisition">Data de aquisição</Label>
                  <Input
                    id="inv-acquisition"
                    type="date"
                    value={form.acquisition_date}
                    onChange={(e) =>
                      setForm({ ...form, acquisition_date: e.target.value })
                    }
                    className="mt-1 bg-background"
                  />
                </div>
                <div>
                  <Label htmlFor="inv-life">Vida útil (anos)</Label>
                  <Input
                    id="inv-life"
                    type="number"
                    min="0"
                    step="any"
                    value={form.useful_life_years}
                    onChange={(e) =>
                      setForm({ ...form, useful_life_years: e.target.value })
                    }
                    placeholder="Ex: 5 ou 10"
                    className="mt-1 bg-background"
                  />
                </div>
              </div>
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="inv-acquisition-estimated"
                  checked={form.acquisition_estimated}
                  onCheckedChange={(checked) =>
                    setForm({
                      ...form,
                      acquisition_estimated: Boolean(checked),
                    })
                  }
                />
                <label
                  htmlFor="inv-acquisition-estimated"
                  className="text-sm font-medium cursor-pointer"
                >
                  Data de aquisição estimada
                </label>
              </div>
            </div>
          )}

          {!editingItem && Number(form.quantity) > 0 && (
            <div className="rounded-lg border p-3 space-y-3 bg-muted/40">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="inv-init-fin"
                  checked={launchFinancial}
                  onCheckedChange={(checked) =>
                    setLaunchFinancial(Boolean(checked))
                  }
                />
                <label
                  htmlFor="inv-init-fin"
                  className="text-sm font-medium cursor-pointer"
                >
                  Lançar despesa no Financeiro
                </label>
              </div>

              {launchFinancial && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <Label className="text-xs">Valor Total</Label>
                    <CurrencyInput
                      value={expenseValue}
                      onChange={setExpenseValue}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Data</Label>
                    <Input
                      type="date"
                      value={expenseDate}
                      onChange={(e) => setExpenseDate(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-center space-x-2">
                    <Checkbox
                      id="inv-init-deductible"
                      checked={isDeductible}
                      onCheckedChange={(checked) =>
                        setIsDeductible(Boolean(checked))
                      }
                    />
                    <label
                      htmlFor="inv-init-deductible"
                      className="text-xs font-medium cursor-pointer"
                    >
                      Despesa dedutível (Livro Caixa)
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
            className="w-full sm:w-auto"
          >
            Cancelar
          </Button>
          <Button
            onClick={handleSave}
            disabled={saving}
            className="w-full sm:w-auto"
          >
            {saving ? "Salvando..." : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
