import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CurrencyInput } from "@/components/ui/currency-input";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, PiggyBank, Plus, Trash2, Wallet } from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  addClientCredit,
  cancelClientCredit,
  fetchClientCredits,
  formatBRL,
  redeemClientCredit,
  type ClientCredit,
  type ClientCreditRedemption,
} from "@/lib/clientCredits";

interface UpcomingAppointment {
  id: string;
  date: string;
  start_time: string;
  status: string;
  value: number;
  deposit: number;
  credit_applied: number;
}

const formatDateBR = (iso?: string | null) => {
  if (!iso) return "";
  const [y, m, d] = iso.substring(0, 10).split("-");
  return d && m && y ? `${d}/${m}/${y}` : iso;
};

const STATUS_LABEL: Record<string, string> = {
  disponivel: "Disponível",
  parcial: "Parcialmente usado",
  usado: "Usado",
  cancelado: "Cancelado",
};

export function ClientCreditCard({
  clientId,
  clientName,
}: {
  clientId: string;
  clientName: string;
}) {
  const [credits, setCredits] = useState<ClientCredit[]>([]);
  const [redemptions, setRedemptions] = useState<ClientCreditRedemption[]>([]);
  const [balance, setBalance] = useState(0);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(true);
  const [saving, setSaving] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [addAmount, setAddAmount] = useState(0);
  const [addOrigin, setAddOrigin] = useState("");
  const [addDate, setAddDate] = useState(new Date().toISOString().split("T")[0]);
  const [addRegisterFinancial, setAddRegisterFinancial] = useState(true);

  const [redeemOpen, setRedeemOpen] = useState(false);
  const [redeemAmount, setRedeemAmount] = useState(0);
  const [redeemAppointmentId, setRedeemAppointmentId] = useState<string>("avulso");
  const [redeemNote, setRedeemNote] = useState("");
  const [upcoming, setUpcoming] = useState<UpcomingAppointment[]>([]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const result = await fetchClientCredits(clientId);
      setCredits(result.credits);
      setRedemptions(result.redemptions);
      setBalance(result.balance);
    } catch (error: any) {
      console.error("Erro ao carregar créditos:", error);
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  const openRedeem = async () => {
    setRedeemAmount(balance);
    setRedeemAppointmentId("avulso");
    setRedeemNote("");
    try {
      const today = new Date().toISOString().split("T")[0];
      const { data } = await supabase
        .from("appointments")
        .select("id, date, start_time, status, value, deposit, credit_applied")
        .eq("client_id", clientId)
        .gte("date", today)
        .in("status", ["Agendado", "Confirmado", "Reagendado"])
        .order("date", { ascending: true });
      setUpcoming(
        (data || []).map((a: any) => ({
          ...a,
          value: Number(a.value || 0),
          deposit: Number(a.deposit || 0),
          credit_applied: Number(a.credit_applied || 0),
        }))
      );
    } catch (error) {
      console.error("Erro ao buscar agendamentos:", error);
      setUpcoming([]);
    }
    setRedeemOpen(true);
  };

  const handleAdd = async () => {
    if (!addAmount || addAmount <= 0) {
      toast.error("Informe o valor do crédito.");
      return;
    }
    setSaving(true);
    try {
      await addClientCredit({
        clientId,
        amount: addAmount,
        origin: addOrigin.trim(),
        creditDate: addDate,
        registerFinancial: addRegisterFinancial,
      });
      toast.success(
        addRegisterFinancial
          ? `Crédito de ${formatBRL(addAmount)} registrado e entrada lançada no caixa!`
          : `Crédito de ${formatBRL(addAmount)} registrado (sem nova entrada no caixa).`
      );
      setAddOpen(false);
      setAddAmount(0);
      setAddOrigin("");
      setAddRegisterFinancial(true);
      await load();
    } catch (error: any) {
      console.error(error);
      toast.error(error?.message || "Erro ao registrar o crédito.");
    } finally {
      setSaving(false);
    }
  };

  const handleRedeem = async () => {
    if (!redeemAmount || redeemAmount <= 0) {
      toast.error("Informe o valor da baixa.");
      return;
    }
    if (redeemAmount > balance) {
      toast.error(`Saldo insuficiente: disponível ${formatBRL(balance)}.`);
      return;
    }
    setSaving(true);
    try {
      const result = await redeemClientCredit({
        clientId,
        amount: redeemAmount,
        appointmentId: redeemAppointmentId === "avulso" ? null : redeemAppointmentId,
        note: redeemNote.trim() || "Baixa pelo perfil do cliente",
      });
      toast.success(
        `Baixa de ${formatBRL(redeemAmount)} feita no crédito. Saldo restante: ${formatBRL(result.balance_after)}. Sem nova entrada no caixa.`
      );
      setRedeemOpen(false);
      await load();
    } catch (error: any) {
      console.error(error);
      toast.error(error?.message || "Erro ao dar baixa no crédito.");
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async (credit: ClientCredit) => {
    if (
      !window.confirm(
        `Cancelar o crédito de ${formatBRL(credit.amount)} de ${clientName}? A entrada no caixa criada junto também será removida.`
      )
    )
      return;
    try {
      await cancelClientCredit(credit.id);
      toast.success("Crédito cancelado e entrada removida do caixa.");
      await load();
    } catch (error: any) {
      console.error(error);
      toast.error(error?.message || "Erro ao cancelar o crédito.");
    }
  };

  return (
    <div className="bg-card rounded-xl border shadow-sm p-4 sm:p-6 text-foreground space-y-4">
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
            <PiggyBank className="h-4 w-4 text-primary shrink-0" />
            <h3 className="font-bold text-base text-foreground">Crédito do Cliente</h3>
            <span
              className={`text-xs font-bold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${
                balance > 0
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                  : "bg-muted text-muted-foreground border-border"
              }`}
            >
              {loading ? "Carregando..." : `Saldo disponível: ${formatBRL(balance)}`}
            </span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-8 px-2 shrink-0 text-xs text-muted-foreground hover:text-foreground gap-1"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 flex-1 min-w-[140px] sm:flex-none text-xs gap-1.5"
            onClick={() => setAddOpen(true)}
          >
            <Plus className="w-3.5 h-3.5" /> Adicionar crédito
          </Button>
          {balance > 0 && (
            <Button
              size="sm"
              className="h-8 flex-1 min-w-[140px] sm:flex-none text-xs gap-1.5"
              onClick={openRedeem}
            >
              <Wallet className="w-3.5 h-3.5" /> Dar baixa / resgatar
            </Button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="pt-3 border-t space-y-3 animate-in fade-in duration-150">
          <p className="text-xs text-muted-foreground">
            Valor que o cliente antecipou para uma sessão futura. A entrada no caixa é lançada
            uma única vez, ao adicionar o crédito. A baixa só consome o saldo — não gera nova
            entrada.
          </p>

          {credits.length === 0 && !loading && (
            <p className="text-sm text-muted-foreground">Nenhum crédito registrado ainda.</p>
          )}

          {credits.map((credit) => (
            <div
              key={credit.id}
              className="flex items-start justify-between gap-3 p-3 rounded-lg border bg-muted/20"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-foreground">{formatBRL(credit.amount)}</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-muted border border-border text-muted-foreground">
                    {STATUS_LABEL[credit.status] || credit.status}
                  </span>
                  {credit.status === "parcial" && (
                    <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                      restam {formatBRL(credit.remaining_amount)}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatDateBR(credit.credit_date)}
                  {credit.origin ? ` • ${credit.origin}` : ""}
                </p>
              </div>
              {credit.status === "disponivel" &&
                credit.remaining_amount === credit.amount && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                    title="Cancelar crédito (remove também a entrada do caixa)"
                    onClick={() => handleCancel(credit)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
            </div>
          ))}

          {redemptions.length > 0 && (
            <div className="space-y-2 pt-1">
              <span className="text-[11px] font-medium text-muted-foreground block">
                Baixas / resgates
              </span>
              {redemptions.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-3 text-xs p-2.5 rounded-lg bg-muted/20 border border-border/60"
                >
                  <span className="text-muted-foreground min-w-0">
                    {formatDateBR(r.created_at)}
                    {r.appointment_id ? " • abatido em agendamento" : " • baixa avulsa"}
                    {r.note ? ` • ${r.note}` : ""}
                  </span>
                  <span className="font-bold text-foreground shrink-0">
                    − {formatBRL(r.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Adicionar crédito */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Adicionar crédito — {clientName}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="space-y-2">
              <Label>Valor antecipado</Label>
              <CurrencyInput value={addAmount} onChange={setAddAmount} />
            </div>
            <div className="space-y-2">
              <Label>Data do pagamento</Label>
              <Input type="date" value={addDate} onChange={(e) => setAddDate(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Origem / observação</Label>
              <Input
                placeholder="Ex: desmarcou e deixou a sessão paga"
                value={addOrigin}
                onChange={(e) => setAddOrigin(e.target.value)}
              />
            </div>
            <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={addRegisterFinancial}
                onChange={(e) => setAddRegisterFinancial(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Lançar a entrada no caixa agora (o dinheiro já entrou). Desmarque só se essa
                entrada já foi lançada antes, para não duplicar.
              </span>
            </label>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={handleAdd} disabled={saving}>
              {saving ? "Salvando..." : "Registrar crédito"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resgatar / dar baixa */}
      <Dialog open={redeemOpen} onOpenChange={setRedeemOpen}>
        <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Dar baixa no crédito — {clientName}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <p className="text-xs text-muted-foreground">
              Saldo disponível: <strong className="text-foreground">{formatBRL(balance)}</strong>.
              A baixa só consome o saldo — o dinheiro já entrou no caixa quando o crédito foi
              criado, então não gera nova entrada.
            </p>
            <div className="space-y-2">
              <Label>Valor da baixa</Label>
              <CurrencyInput value={redeemAmount} onChange={setRedeemAmount} />
            </div>
            <div className="space-y-2">
              <Label>Abater em</Label>
              <Select value={redeemAppointmentId} onValueChange={setRedeemAppointmentId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="avulso">Baixa avulsa (sem agendamento)</SelectItem>
                  {upcoming.map((a) => {
                    const restante = Math.max(0, a.value - a.deposit - a.credit_applied);
                    return (
                      <SelectItem key={a.id} value={a.id}>
                        Sessão {formatDateBR(a.date)} {a.start_time?.substring(0, 5)} — restante{" "}
                        {formatBRL(restante)}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Observação</Label>
              <Input
                placeholder="Ex: abatido na sessão remarcada"
                value={redeemNote}
                onChange={(e) => setRedeemNote(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setRedeemOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={handleRedeem} disabled={saving}>
              {saving ? "Salvando..." : "Confirmar baixa"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
