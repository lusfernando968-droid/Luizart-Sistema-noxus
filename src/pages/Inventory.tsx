import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import {
  AlertTriangle,
  BarChart3,
  DollarSign,
  History,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wrench,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InventoryItemModal } from "@/components/inventory/InventoryItemModal";
import { InventoryMovementModal } from "@/components/inventory/InventoryMovementModal";
import { InventoryMovementsTab } from "@/components/inventory/InventoryMovementsTab";
import { InventoryChartsTab } from "@/components/inventory/InventoryChartsTab";
import {
  INVENTORY_CATEGORIES,
  equipmentAgeYears,
  equipmentDepreciatedValue,
  equipmentPurchaseValue,
  formatCurrencyBRL,
  formatIsoDateBR,
  formatQuantity,
  getErrorMessage,
  getExpirationStatus,
  isEquipment,
  isLowStock,
  itemStockValue,
  type InventoryItem,
  type InventoryMovement,
  type InventoryMovementType,
} from "@/lib/inventory";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";

export default function Inventory() {
  const userStr = localStorage.getItem("noxus_user");
  const user = userStr ? JSON.parse(userStr) : null;
  const isAssistant =
    user?.role === "ASSISTANT" || user?.name?.includes("Gabriel");

  const [activeTab, setActiveTab] = useState("itens");
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);

  const [movementModalOpen, setMovementModalOpen] = useState(false);
  const [movementItem, setMovementItem] = useState<InventoryItem | null>(null);
  const [movementInitialType, setMovementInitialType] =
    useState<InventoryMovementType>("entrada");

  const [deleteTarget, setDeleteTarget] = useState<InventoryItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [quickExitTarget, setQuickExitTarget] =
    useState<InventoryItem | null>(null);
  const [quickExiting, setQuickExiting] = useState(false);

  const fetchInventoryData = useCallback(async () => {
    try {
      setLoading(true);
      const [itemsRes, movsRes] = await Promise.all([
        supabase
          .from("inventory_items")
          .select("*")
          .order("name", { ascending: true }),
        supabase
          .from("inventory_movements")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(200),
      ]);

      if (itemsRes.error) throw itemsRes.error;
      if (movsRes.error) throw movsRes.error;

      setItems((itemsRes.data || []) as InventoryItem[]);
      setMovements((movsRes.data || []) as InventoryMovement[]);
    } catch (error: unknown) {
      console.error("Erro ao carregar estoque:", error);
      toast.error(getErrorMessage(error, "Erro ao carregar estoque."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAssistant) {
      fetchInventoryData();
    }
  }, [fetchInventoryData, isAssistant]);

  const consumables = useMemo(
    () => items.filter((item) => !isEquipment(item)),
    [items]
  );
  const equipment = useMemo(
    () =>
      items
        .filter(isEquipment)
        .sort((a, b) => equipmentPurchaseValue(b) - equipmentPurchaseValue(a)),
    [items]
  );

  const metrics = useMemo(() => {
    let lowCount = 0;
    let expiringCount = 0;
    let consumablesValue = 0;

    for (const item of consumables) {
      if (item.count_status === "a_contar") continue;
      if (isLowStock(item)) lowCount += 1;
      const exp = getExpirationStatus(item.expiration_date);
      if (exp.status === "expired" || exp.status === "expiring") {
        expiringCount += 1;
      }
      consumablesValue += itemStockValue(item);
    }

    const equipmentValue = equipment.reduce(
      (sum, item) => sum + equipmentPurchaseValue(item),
      0
    );
    const equipmentDepreciated = equipment.reduce(
      (sum, item) => sum + equipmentDepreciatedValue(item),
      0
    );

    return {
      totalItems: consumables.length,
      lowCount,
      expiringCount,
      consumablesValue,
      equipmentValue,
      equipmentDepreciated,
      grandTotal: consumablesValue + equipmentValue,
    };
  }, [consumables, equipment]);

  const attentionItems = useMemo(() => {
    return consumables.filter((item) => {
      if (item.count_status === "a_contar") return false;
      const exp = getExpirationStatus(item.expiration_date);
      return (
        isLowStock(item) ||
        exp.status === "expired" ||
        exp.status === "expiring"
      );
    });
  }, [consumables]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return consumables.filter((item) => {
      if (categoryFilter !== "all" && item.category !== categoryFilter) {
        return false;
      }
      const low = isLowStock(item);
      const exp = getExpirationStatus(item.expiration_date);
      const expAlert = exp.status === "expired" || exp.status === "expiring";

      if (statusFilter === "low" && !low) return false;
      if (statusFilter === "expiring" && !expAlert) return false;
      if (statusFilter === "ok" && (low || expAlert)) return false;

      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.brand || "").toLowerCase().includes(q) ||
        (item.batch_number || "").toLowerCase().includes(q) ||
        (item.supplier || "").toLowerCase().includes(q)
      );
    });
  }, [consumables, search, categoryFilter, statusFilter]);

  if (isAssistant) {
    return <Navigate to="/agenda" replace />;
  }

  const openCreateModal = () => {
    setEditingItem(null);
    setItemModalOpen(true);
  };

  const openEditModal = (item: InventoryItem) => {
    setEditingItem(item);
    setItemModalOpen(true);
  };

  const openMovementModal = (
    item: InventoryItem,
    type: InventoryMovementType
  ) => {
    setMovementItem(item);
    setMovementInitialType(type);
    setMovementModalOpen(true);
  };

  const handleQuickExit = async () => {
    if (!quickExitTarget) return;
    setQuickExiting(true);
    try {
      const { error } = await supabase.rpc("inventory_register_movement", {
        p_item_id: quickExitTarget.id,
        p_movement_type: "saida",
        p_quantity: 1,
        p_reason: "Baixa rápida — uso em sessão",
        p_unit_cost: null,
        p_batch_number: null,
        p_expiration_date: null,
        p_financial_transaction_id: null,
        p_total_cost: null,
      });
      if (error) throw error;
      toast.success(
        `Baixa registrada: ${quickExitTarget.name} −1 ${quickExitTarget.unit}. Veja em Estoque → Histórico.`
      );
      setQuickExitTarget(null);
      fetchInventoryData();
    } catch (error: unknown) {
      console.error("Erro na baixa rápida:", error);
      toast.error(getErrorMessage(error, "Erro ao registrar baixa."));
    } finally {
      setQuickExiting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const { error } = await supabase
        .from("inventory_items")
        .delete()
        .eq("id", deleteTarget.id);
      if (error) throw error;
      toast.success("Material removido.");
      setDeleteTarget(null);
      fetchInventoryData();
    } catch (error: unknown) {
      console.error("Erro ao remover material:", error);
      toast.error(getErrorMessage(error, "Erro ao remover material."));
    } finally {
      setDeleting(false);
    }
  };

  const renderStatusBadges = (item: InventoryItem) => {
    const low = isLowStock(item);
    const exp = getExpirationStatus(item.expiration_date);
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {Number(item.quantity) === 0 ? (
          <Badge variant="destructive" className="text-[11px]">
            Zerado
          </Badge>
        ) : low ? (
          <Badge
            variant="outline"
            className="text-[11px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
          >
            Baixo
          </Badge>
        ) : null}

        {item.count_status === "a_contar" && (
          <Badge variant="outline" className="text-[11px]">
            A contar
          </Badge>
        )}

        {item.percent_remaining !== null &&
          item.percent_remaining !== undefined && (
            <Badge variant="secondary" className="text-[11px]">
              {Number(item.percent_remaining).toLocaleString("pt-BR")}% restante
            </Badge>
          )}

        {item.is_sellable && Number(item.sale_price) > 0 && (
          <Badge
            variant="outline"
            className="text-[11px] border-primary/30 bg-primary/10 text-primary"
          >
            Venda {formatCurrencyBRL(Number(item.sale_price))}
          </Badge>
        )}

        {exp.status === "expired" && (
          <Badge variant="destructive" className="text-[11px]">
            Vencido
          </Badge>
        )}
        {exp.status === "expiring" && (
          <Badge
            variant="outline"
            className="text-[11px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
          >
            Vence em {exp.daysLeft}d
          </Badge>
        )}
      </div>
    );
  };

  const renderItemsView = (list: InventoryItem[], emptyMessage: string) => {
    if (loading) {
      return (
        <div className="bg-card rounded-xl border p-8 text-center text-sm text-muted-foreground">
          Carregando estoque...
        </div>
      );
    }

    if (list.length === 0) {
      return (
        <div className="bg-card rounded-xl border p-8 text-center text-sm text-muted-foreground">
          {emptyMessage}
        </div>
      );
    }

    return (
      <>
        {/* Desktop Table */}
        <div className="hidden md:block bg-card rounded-xl border shadow-sm overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Material</TableHead>
                <TableHead>Categoria</TableHead>
                <TableHead>Quantidade</TableHead>
                <TableHead>Preço ref.</TableHead>
                <TableHead className="text-right">Valor em estoque</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((item) => {
                const low = isLowStock(item);
                return (
                  <TableRow key={item.id}>
                    <TableCell>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">
                            {item.name}
                          </span>
                          {renderStatusBadges(item)}
                        </div>
                        {(item.brand || item.supplier) && (
                          <p className="text-xs text-muted-foreground">
                            {[item.brand, item.supplier].filter(Boolean).join(" • ")}
                          </p>
                        )}
                        {item.capacity_value ? (
                          <p className="text-xs text-muted-foreground">
                            Capacidade:{" "}
                            {Number(item.capacity_value).toLocaleString("pt-BR")}{" "}
                            {item.capacity_unit}
                            {item.percent_remaining !== null &&
                            item.percent_remaining !== undefined
                              ? ` • ~${Math.round(
                                  (Number(item.capacity_value) *
                                    Number(item.percent_remaining)) /
                                    100
                                ).toLocaleString("pt-BR")} ${item.capacity_unit} restantes`
                              : ""}
                          </p>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {item.category}
                    </TableCell>
                    <TableCell>
                      <span
                        className={
                          low
                            ? "font-bold text-destructive"
                            : "font-semibold text-foreground"
                        }
                      >
                        {formatQuantity(item.quantity, item.unit)}
                      </span>
                      {Number(item.min_quantity) > 0 && (
                        <span className="block text-xs text-muted-foreground">
                          mín. {formatQuantity(item.min_quantity, item.unit)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      {item.unit_cost > 0
                        ? formatCurrencyBRL(item.unit_cost)
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      {item.count_status === "a_contar"
                        ? "—"
                        : formatCurrencyBRL(itemStockValue(item))}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="sm"
                          onClick={() => setQuickExitTarget(item)}
                          disabled={Number(item.quantity) <= 0}
                          title="Baixa rápida de 1 unidade"
                          className="h-8 px-2.5 gap-1"
                        >
                          <Minus className="h-3.5 w-3.5" />
                          Baixa −1
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openMovementModal(item, "saida")}
                          disabled={Number(item.quantity) <= 0}
                          title="Baixa com quantidade e observação"
                          className="h-8 px-2.5 gap-1"
                        >
                          <span className="hidden lg:inline">Baixa qtd</span>
                          <span className="lg:hidden">Qtd</span>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openMovementModal(item, "entrada")}
                          title="Registrar entrada"
                          className="h-8 px-2.5 gap-1"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span className="hidden lg:inline">Entrada</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openEditModal(item)}
                          title="Editar"
                          className="h-8 w-8"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setDeleteTarget(item)}
                          title="Excluir"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* Mobile Cards */}
        <div className="grid grid-cols-1 gap-3 md:hidden">
          {list.map((item) => {
            const low = isLowStock(item);
            return (
              <div
                key={item.id}
                className="bg-card rounded-xl border p-4 shadow-sm space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold text-sm text-foreground truncate">
                      {item.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {item.category}
                      {item.brand ? ` • ${item.brand}` : ""}
                      {item.supplier ? ` • ${item.supplier}` : ""}
                    </p>
                  </div>
                  {renderStatusBadges(item)}
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/50 p-2.5 text-xs">
                  <div>
                    <span className="text-muted-foreground block">Atual</span>
                    <span
                      className={
                        low ? "font-bold text-destructive" : "font-semibold"
                      }
                    >
                      {formatQuantity(item.quantity, item.unit)}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Mínimo</span>
                    <span className="font-medium">
                      {formatQuantity(item.min_quantity, item.unit)}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Valor</span>
                    <span className="font-medium">
                      {item.count_status === "a_contar"
                        ? "a contar"
                        : formatCurrencyBRL(itemStockValue(item))}
                    </span>
                  </div>
                </div>

                {(item.batch_number || item.expiration_date) && (
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {item.batch_number ? `Lote ${item.batch_number}` : "—"}
                    </span>
                    <span>Val: {formatIsoDateBR(item.expiration_date)}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1 border-t">
                  <Button
                    size="sm"
                    onClick={() => setQuickExitTarget(item)}
                    disabled={Number(item.quantity) <= 0}
                    className="flex-1 min-w-[7rem] h-9 gap-1"
                  >
                    <Minus className="h-3.5 w-3.5" />
                    Baixa −1
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openMovementModal(item, "saida")}
                    disabled={Number(item.quantity) <= 0}
                    className="flex-1 min-w-[6rem] h-9 gap-1"
                  >
                    Baixa qtd
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openMovementModal(item, "entrada")}
                    className="flex-1 min-w-[6rem] h-9 gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Entrada
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => openEditModal(item)}
                    className="h-8 w-8 shrink-0"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setDeleteTarget(item)}
                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </>
    );
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho Padrão */}
      <div className="page-header flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Estoque</h1>
          <p className="page-subtitle">Materiais, valores, equipamentos e movimentações</p>
        </div>
        <Button onClick={openCreateModal} className="gap-2 w-full sm:w-auto">
          <Plus className="h-4 w-4" />
          Novo Material
        </Button>
      </div>

      {/* KPIs de valor */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
        {[
          {
            label: "Consumíveis em estoque",
            value: metrics.consumablesValue,
            icon: Package,
          },
          {
            label: "Equipamentos (compra)",
            value: metrics.equipmentValue,
            icon: Wrench,
          },
          {
            label: "Equipamentos (depreciado)",
            value: metrics.equipmentDepreciated,
            icon: Wrench,
          },
          {
            label: "Total geral",
            value: metrics.grandTotal,
            icon: DollarSign,
          },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="stat-card">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-muted p-2.5">
                <Icon className="h-5 w-5 text-foreground" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm text-muted-foreground truncate">
                  {label}
                </p>
                <p className="text-lg sm:text-xl font-bold text-foreground truncate">
                  {formatCurrencyBRL(value)}
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>
      {/* Abas abaixo do cabeçalho */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="bg-muted p-1 grid w-full grid-cols-5 sm:inline-flex sm:w-auto">
          <TabsTrigger
            value="itens"
            className="rounded-sm flex items-center justify-center gap-2 text-xs font-semibold px-3 sm:px-4"
          >
            <Package className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Consumíveis</span>
          </TabsTrigger>
          <TabsTrigger
            value="equipamentos"
            className="rounded-sm flex items-center justify-center gap-2 text-xs font-semibold px-3 sm:px-4"
          >
            <Wrench className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Equipamentos</span>
          </TabsTrigger>
          <TabsTrigger
            value="graficos"
            className="rounded-sm flex items-center justify-center gap-2 text-xs font-semibold px-3 sm:px-4"
          >
            <BarChart3 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Gráficos</span>
          </TabsTrigger>
          <TabsTrigger
            value="reposicao"
            className="rounded-sm flex items-center justify-center gap-2 text-xs font-semibold px-3 sm:px-4"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Reposição</span>
            {attentionItems.length > 0 && (
              <Badge
                variant="secondary"
                className="h-4 px-1.5 text-[10px] leading-none"
              >
                {attentionItems.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger
            value="movimentacoes"
            className="rounded-sm flex items-center justify-center gap-2 text-xs font-semibold px-3 sm:px-4"
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Histórico</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="itens" className="m-0 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar material, marca, lote ou fornecedor..."
                className="pl-9 bg-card"
              />
            </div>

            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-full sm:w-52 bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas categorias</SelectItem>
                {INVENTORY_CATEGORIES.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {cat}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-44 bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos status</SelectItem>
                <SelectItem value="low">Estoque baixo</SelectItem>
                <SelectItem value="expiring">Vencido / Vencendo</SelectItem>
                <SelectItem value="ok">Normal</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {renderItemsView(filteredItems, "Nenhum material encontrado.")}
        </TabsContent>


        <TabsContent value="equipamentos" className="m-0 space-y-4">
          {loading ? (
            <div className="bg-card rounded-xl border p-8 text-center text-sm text-muted-foreground">
              Carregando equipamentos...
            </div>
          ) : equipment.length === 0 ? (
            <div className="bg-card rounded-xl border p-8 text-center text-sm text-muted-foreground">
              Nenhum equipamento registrado.
            </div>
          ) : (
            <div className="bg-card rounded-xl border shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Equipamento</TableHead>
                      <TableHead>Aquisição</TableHead>
                      <TableHead>Idade</TableHead>
                      <TableHead>Vida útil</TableHead>
                      <TableHead className="text-right">Valor de compra</TableHead>
                      <TableHead className="text-right">Depreciado</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {equipment.map((item) => {
                      const age = equipmentAgeYears(item);
                      return (
                        <TableRow key={item.id}>
                          <TableCell>
                            <div className="space-y-0.5">
                              <span className="font-medium text-foreground">
                                {item.name}
                              </span>
                              {item.brand && (
                                <p className="text-xs text-muted-foreground">
                                  {item.brand}
                                </p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {item.acquisition_date
                              ? `${formatIsoDateBR(item.acquisition_date)}${item.acquisition_estimated ? " (estimada)" : ""}`
                              : "Não informada"}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {age === null
                              ? "—"
                              : `${age.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} anos`}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {item.useful_life_years
                              ? `${Number(item.useful_life_years)} anos`
                              : "—"}
                          </TableCell>
                          <TableCell className="text-right font-medium">
                            {formatCurrencyBRL(equipmentPurchaseValue(item))}
                          </TableCell>
                          <TableCell className="text-right font-semibold">
                            {formatCurrencyBRL(equipmentDepreciatedValue(item))}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openEditModal(item)}
                              title="Editar equipamento"
                              className="h-8 w-8"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <p className="px-4 py-3 text-xs text-muted-foreground border-t">
                Depreciação linear estimada. Sem data de aquisição, o valor
                depreciado mantém o valor de compra — edite o equipamento para
                informar a data e acompanhar a depreciação ao longo dos anos.
              </p>
            </div>
          )}
        </TabsContent>

        <TabsContent value="graficos" className="m-0">
          <InventoryChartsTab
            consumables={consumables}
            equipment={equipment}
            loading={loading}
          />
        </TabsContent>

        <TabsContent value="reposicao" className="m-0 space-y-4">
          {renderItemsView(
            attentionItems,
            "Nenhum material abaixo do mínimo ou próximo do vencimento."
          )}
        </TabsContent>

        <TabsContent value="movimentacoes" className="m-0">
          <InventoryMovementsTab movements={movements} />
        </TabsContent>
      </Tabs>

      {/* Modais */}
      <InventoryItemModal
        open={itemModalOpen}
        onOpenChange={setItemModalOpen}
        editingItem={editingItem}
        onSaved={fetchInventoryData}
      />

      <InventoryMovementModal
        open={movementModalOpen}
        onOpenChange={setMovementModalOpen}
        item={movementItem}
        initialType={movementInitialType}
        onSaved={fetchInventoryData}
      />

      <AlertDialog
        open={Boolean(quickExitTarget)}
        onOpenChange={(open) => !open && setQuickExitTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Baixa rápida</AlertDialogTitle>
            <AlertDialogDescription>
              Registrar baixa de 1 {quickExitTarget?.unit} de "
              {quickExitTarget?.name}"? Saldo:{" "}
              {quickExitTarget
                ? formatQuantity(quickExitTarget.quantity, quickExitTarget.unit)
                : ""}{" "}
              →{" "}
              {quickExitTarget
                ? formatQuantity(
                    Math.max(0, Number(quickExitTarget.quantity) - 1),
                    quickExitTarget.unit
                  )
                : ""}
              . Fica registrado em Estoque → Histórico.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={quickExiting}>
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleQuickExit}
              disabled={quickExiting}
            >
              {quickExiting ? "Registrando..." : "Confirmar baixa −1"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir material</AlertDialogTitle>
            <AlertDialogDescription>
              Remover "{deleteTarget?.name}" e todo o histórico de movimentações?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Excluindo..." : "Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
