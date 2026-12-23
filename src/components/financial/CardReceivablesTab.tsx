import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { CurrencyInput } from "@/components/ui/currency-input";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { CreditCard, Plus, CheckCircle2, Clock, XCircle } from "lucide-react";
import { toast } from "sonner";
import { formatBRL } from "@/lib/clientCredits";
import {
  CardReceivable, addDaysISO, cancelCardReceivable, createCardReceivables,
  fetchCardReceivables, settleCardReceivable, settleDueCardReceivables, todayISO,
} from "@/lib/cardReceivables";

const fmtDate = (iso: string | null) =>
  iso ? iso.substring(0, 10).split("-").reverse().join("/") : "-";

export function CardReceivablesTab() {
  const [items, setItems] = useState<CardReceivable[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    clientName: "", gross: 0, net: 0, installments: 1,
    saleDate: todayISO(), expectedDate: addDaysISO(todayISO(), 30), note: "",
  });

  const load = useCallback(async () => {
    try {
      setLoading(true);
      // Baixa automática: vencidos viram recebido ao abrir.
      const settled = await settleDueCardReceivables().catch(() => 0);
      if (settled > 0) toast.success(`${settled} recebível(is) de cartão baixado(s) automaticamente.`);
      setItems(await fetchCardReceivables());
    } catch (e: any) {
      toast.error(e?.message || "Erro ao carregar recebíveis.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const pending = useMemo(() => items.filter((i) => i.status === "pendente"), [items]);
  const received = useMemo(() => items.filter((i) => i.status === "recebido"), [items]);
  const pendingTotal = pending.reduce((s, i) => s + i.net_amount, 0);
  const nextDue = pending[0]?.expected_date;

  const handleSettle = async (id: string) => {
    try {
      await settleCardReceivable(id);
      toast.success("Recebível baixado — caiu na conta.");
      load();
    } catch (e: any) {
      toast.error(e?.message || "Erro ao baixar recebível.");
    }
  };

  const handleCancel = async (id: string) => {
    if (!confirm("Cancelar este recebível pendente?")) return;
    try {
      await cancelCardReceivable(id);
      load();
    } catch (e: any) {
      toast.error(e?.message || "Erro ao cancelar.");
    }
  };

  const handleCreate = async () => {
    try {
      await createCardReceivables({
        clientName: form.clientName.trim(),
        grossAmount: form.gross,
        netAmount: form.net || form.gross,
        installments: form.installments,
        saleDate: form.saleDate,
        expectedDate: form.expectedDate,
        note: form.note.trim(),
      });
      toast.success("Recebível registrado.");
      setModalOpen(false);
      setForm({
        clientName: "", gross: 0, net: 0, installments: 1,
        saleDate: todayISO(), expectedDate: addDaysISO(todayISO(), 30), note: "",
      });
      load();
    } catch (e: any) {
      toast.error(e?.message || "Erro ao registrar recebível.");
    }
  };

  const renderRow = (r: CardReceivable) => (
    <div key={r.id} className="p-4 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold break-words">
            {r.client_name || "Cliente"}
            {r.installments > 1 && (
              <span className="text-muted-foreground font-medium">
                {" "}· parcela {r.installment_number}/{r.installments}
              </span>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span>Venda {fmtDate(r.sale_date)}</span>
            <span>·</span>
            <span>
              {r.status === "recebido"
                ? `Caiu ${fmtDate(r.received_date)}`
                : `Previsto ${fmtDate(r.expected_date)}`}
            </span>
            <Badge variant="secondary" className="text-[10px] py-0 px-1.5">
              Bruto {formatBRL(r.gross_amount)}
            </Badge>
            {r.fee_amount > 0 && (
              <Badge variant="secondary" className="text-[10px] py-0 px-1.5">
                Taxa {formatBRL(r.fee_amount)}
              </Badge>
            )}
            {r.status === "pendente" && (
              <Badge className="text-[10px] py-0 px-1.5 bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30">
                <Clock className="w-3 h-3 mr-1" /> A cair
              </Badge>
            )}
            {r.status === "recebido" && (
              <Badge className="text-[10px] py-0 px-1.5 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30">
                <CheckCircle2 className="w-3 h-3 mr-1" /> Recebido
              </Badge>
            )}
          </div>
          {r.note && <p className="text-[11px] text-muted-foreground break-words">{r.note}</p>}
        </div>
        <span className="text-sm font-bold whitespace-nowrap shrink-0">
          {formatBRL(r.net_amount)}
        </span>
      </div>
      {r.status === "pendente" && (
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" size="sm" className="h-8 text-xs text-muted-foreground"
            onClick={() => handleCancel(r.id)}>
            <XCircle className="h-3.5 w-3.5 mr-1" /> Cancelar
          </Button>
          <Button size="sm" className="h-8 text-xs" onClick={() => handleSettle(r.id)}>
            <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Caiu — dar baixa
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat-card">
          <p className="text-sm text-muted-foreground flex items-center gap-1.5">
            <CreditCard className="h-4 w-4" /> A cair (líquido)
          </p>
          <p className="text-xl font-bold">{formatBRL(pendingTotal)}</p>
          <p className="text-xs text-muted-foreground">{pending.length} pendente(s)</p>
        </div>
        <div className="stat-card">
          <p className="text-sm text-muted-foreground">Próxima queda</p>
          <p className="text-xl font-bold">{nextDue ? fmtDate(nextDue) : "-"}</p>
          <p className="text-xs text-muted-foreground">baixa automática no vencimento</p>
        </div>
        <div className="stat-card flex items-center justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">Já caiu</p>
            <p className="text-xl font-bold">
              {formatBRL(received.reduce((s, i) => s + i.net_amount, 0))}
            </p>
          </div>
          <Button onClick={() => setModalOpen(true)} className="gap-2 shrink-0">
            <Plus className="h-4 w-4" /> Novo
          </Button>
        </div>
      </div>

      <div className="bg-card rounded-xl border shadow-sm overflow-hidden">
        <div className="p-4 border-b">
          <h3 className="font-semibold text-sm">Recebíveis de cartão</h3>
          <p className="text-xs text-muted-foreground">
            Crédito registrado no checkout com bruto, taxa, líquido e data prevista.
            A baixa não duplica o financeiro — a receita já entrou na venda.
          </p>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Carregando...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            Nenhum recebível ainda. Venda no crédito pelo checkout ou registre aqui.
          </div>
        ) : (
          <div className="divide-y">
            {pending.map(renderRow)}
            {received.map(renderRow)}
          </div>
        )}
      </div>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="w-[95vw] sm:max-w-[460px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Novo recebível de cartão</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Cliente</Label>
              <Input value={form.clientName}
                onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                placeholder="Nome do cliente" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Valor bruto (maquininha)</Label>
                <CurrencyInput value={form.gross}
                  onChange={(val) => setForm((f) => ({ ...f, gross: val, net: f.net || val }))} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Líquido que cai</Label>
                <CurrencyInput value={form.net}
                  onChange={(val) => setForm({ ...form, net: val })} />
              </div>
            </div>
            {form.gross > 0 && form.net > 0 && (
              <p className="text-[11px] text-muted-foreground">
                Taxa: {formatBRL(Math.max(0, form.gross - form.net))}
              </p>
            )}
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Parcelas</Label>
                <Input type="number" min={1} max={24} value={form.installments}
                  onChange={(e) => setForm({ ...form, installments: Number(e.target.value) || 1 })} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Venda</Label>
                <Input type="date" value={form.saleDate}
                  onChange={(e) => setForm({
                    ...form, saleDate: e.target.value,
                    expectedDate: addDaysISO(e.target.value, 30),
                  })} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Previsto cair</Label>
                <Input type="date" value={form.expectedDate}
                  onChange={(e) => setForm({ ...form, expectedDate: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Observação</Label>
              <Input value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                placeholder="Ex: taxa repassada ao cliente" />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancelar</Button>
            <Button onClick={handleCreate}>Registrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
