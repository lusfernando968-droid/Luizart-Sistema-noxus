import { supabase } from "@/lib/supabase";

// Crédito do cliente: ele antecipa o pagamento de uma sessão que ainda
// vai agendar. A entrada no caixa acontece UMA vez, na criação do
// crédito. O resgate/baixa só consome o saldo, sem nova entrada.

export interface ClientCredit {
  id: string;
  client_id: string;
  amount: number;
  remaining_amount: number;
  status: "disponivel" | "parcial" | "usado" | "cancelado";
  origin: string;
  credit_date: string;
  financial_transaction_id?: string | null;
  created_at: string;
}

export interface ClientCreditRedemption {
  id: string;
  credit_id: string;
  client_id: string;
  appointment_id?: string | null;
  amount: number;
  note: string;
  created_at: string;
}

export const formatBRL = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    Number(value || 0)
  );

export async function fetchClientCredits(clientId: string) {
  const [{ data: credits, error: creditsError }, { data: redemptions, error: redError }] =
    await Promise.all([
      supabase
        .from("client_credits")
        .select("*")
        .eq("client_id", clientId)
        .order("credit_date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("client_credit_redemptions")
        .select("*")
        .eq("client_id", clientId)
        .order("created_at", { ascending: false }),
    ]);
  if (creditsError) throw creditsError;
  if (redError) throw redError;
  const creditList = (credits || []).map((c: any) => ({
    ...c,
    amount: Number(c.amount || 0),
    remaining_amount: Number(c.remaining_amount || 0),
  })) as ClientCredit[];
  const redemptionList = (redemptions || []).map((r: any) => ({
    ...r,
    amount: Number(r.amount || 0),
  })) as ClientCreditRedemption[];
  const balance = creditList
    .filter((c) => c.status === "disponivel" || c.status === "parcial")
    .reduce((acc, c) => acc + c.remaining_amount, 0);
  return { credits: creditList, redemptions: redemptionList, balance };
}

export async function fetchClientCreditBalance(clientId: string): Promise<number> {
  if (!clientId) return 0;
  const { data, error } = await supabase
    .from("client_credits")
    .select("remaining_amount, status")
    .eq("client_id", clientId)
    .in("status", ["disponivel", "parcial"]);
  if (error) throw error;
  return (data || []).reduce((acc: number, c: any) => acc + Number(c.remaining_amount || 0), 0);
}

export async function addClientCredit(params: {
  clientId: string;
  amount: number;
  origin?: string;
  creditDate?: string;
  registerFinancial?: boolean;
}) {
  const { data, error } = await supabase.rpc("client_credit_add", {
    p_client_id: params.clientId,
    p_amount: params.amount,
    p_origin: params.origin || "",
    p_credit_date: params.creditDate || new Date().toISOString().split("T")[0],
    p_register_financial: params.registerFinancial !== false,
  });
  if (error) throw error;
  return data;
}

export async function redeemClientCredit(params: {
  clientId: string;
  amount: number;
  appointmentId?: string | null;
  note?: string;
}) {
  const { data, error } = await supabase.rpc("client_credit_redeem", {
    p_client_id: params.clientId,
    p_amount: params.amount,
    p_appointment_id: params.appointmentId || null,
    p_note: params.note || "",
  });
  if (error) throw error;
  return data as { redeemed: number; balance_after: number };
}

export async function cancelClientCredit(creditId: string) {
  const { data, error } = await supabase.rpc("client_credit_cancel", {
    p_credit_id: creditId,
  });
  if (error) throw error;
  return data;
}
