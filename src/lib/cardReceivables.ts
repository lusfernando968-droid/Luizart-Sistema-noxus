import { supabase } from "@/lib/supabase";

export interface CardReceivable {
  id: string;
  appointment_id: string | null;
  client_id: string | null;
  client_name: string;
  gross_amount: number;
  fee_amount: number;
  net_amount: number;
  installments: number;
  installment_number: number;
  sale_date: string;
  expected_date: string;
  received_date: string | null;
  status: "pendente" | "recebido" | "cancelado";
  financial_transaction_id: string | null;
  note: string;
}

export const CARD_DEFAULT_DAYS = 30;

export function addDaysISO(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}

export function todayISO(): string {
  return new Date().toISOString().split("T")[0];
}

/**
 * Registra recebível(is) de cartão no checkout.
 * gross = valor passado na maquininha; net = líquido que cai
 * (taxa = bruto - líquido, repassada ou absorvida).
 * Parcelado: uma linha por parcela, previsto a cada 30 dias.
 * A receita já foi lançada no financeiro na venda; aqui é só
 * controle de quando cai — baixa nunca cria entrada nova.
 */
export async function createCardReceivables(input: {
  appointmentId?: string | null;
  clientId?: string | null;
  clientName: string;
  grossAmount: number;
  netAmount: number;
  installments?: number;
  saleDate?: string;
  expectedDate?: string;
  financialTransactionId?: string | null;
  note?: string;
}): Promise<CardReceivable[]> {
  const gross = Math.round(Number(input.grossAmount) * 100) / 100;
  const net = Math.round(Number(input.netAmount) * 100) / 100;
  if (!(gross > 0) || !(net > 0) || net > gross) {
    throw new Error("Recebível: informe bruto e líquido válidos (líquido ≤ bruto).");
  }
  const installments = Math.max(1, Math.min(24, Math.floor(input.installments || 1)));
  const saleDate = input.saleDate || todayISO();
  const firstExpected = input.expectedDate || addDaysISO(saleDate, CARD_DEFAULT_DAYS);

  const rows = Array.from({ length: installments }, (_, i) => {
    const grossPart = Math.round((gross / installments) * 100) / 100;
    const netPart = Math.round((net / installments) * 100) / 100;
    // Última parcela absorve o resto do arredondamento.
    const isLast = i === installments - 1;
    const g = isLast ? Math.round((gross - grossPart * (installments - 1)) * 100) / 100 : grossPart;
    const n = isLast ? Math.round((net - netPart * (installments - 1)) * 100) / 100 : netPart;
    return {
      appointment_id: input.appointmentId || null,
      client_id: input.clientId || null,
      client_name: input.clientName || "",
      gross_amount: g,
      fee_amount: Math.round((g - n) * 100) / 100,
      net_amount: n,
      installments,
      installment_number: i + 1,
      sale_date: saleDate,
      expected_date: addDaysISO(firstExpected, i * 30),
      status: "pendente",
      financial_transaction_id: input.financialTransactionId || null,
      note: input.note || "",
    };
  });

  const { data, error } = await supabase
    .from("card_receivables")
    .insert(rows)
    .select("*");
  if (error) throw error;
  return (data || []) as CardReceivable[];
}

export async function fetchCardReceivables(): Promise<CardReceivable[]> {
  const { data, error } = await supabase
    .from("card_receivables")
    .select("*")
    .order("expected_date", { ascending: true });
  if (error) throw error;
  return (data || []).map((r: any) => ({
    ...r,
    gross_amount: Number(r.gross_amount) || 0,
    fee_amount: Number(r.fee_amount) || 0,
    net_amount: Number(r.net_amount) || 0,
  })) as CardReceivable[];
}

/** Baixa automática dos vencidos. Retorna quantos caíram. */
export async function settleDueCardReceivables(): Promise<number> {
  const { data, error } = await supabase.rpc("card_receivables_settle_due", {
    p_today: todayISO(),
  });
  if (error) throw error;
  return Number(data) || 0;
}

/** Baixa manual ("caiu") — idempotente, sem nova entrada financeira. */
export async function settleCardReceivable(id: string): Promise<void> {
  const { error } = await supabase.rpc("card_receivable_settle", {
    p_id: id,
    p_received_date: todayISO(),
  });
  if (error) throw error;
}

export async function cancelCardReceivable(id: string): Promise<void> {
  const { error } = await supabase
    .from("card_receivables")
    .update({ status: "cancelado", updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "pendente");
  if (error) throw error;
}
