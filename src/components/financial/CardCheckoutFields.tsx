import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CurrencyInput } from "@/components/ui/currency-input";
import { formatBRL } from "@/lib/clientCredits";
import { addDaysISO, todayISO } from "@/lib/cardReceivables";

export interface CardCheckoutData {
  cardGross: number;
  cardInstallments: number;
  cardExpectedDate: string;
}

export const defaultCardCheckoutData = (): CardCheckoutData => ({
  cardGross: 0,
  cardInstallments: 1,
  cardExpectedDate: addDaysISO(todayISO(), 30),
});

/**
 * Campos do crédito no checkout: bruto da maquininha, parcelas e
 * data prevista. Líquido = valor da baixa; taxa = bruto - líquido.
 */
export function CardCheckoutFields({
  value,
  netAmount,
  onChange,
}: {
  value: CardCheckoutData;
  netAmount: number;
  onChange: (next: CardCheckoutData) => void;
}) {
  const gross = value.cardGross || netAmount;
  const fee = Math.max(0, Math.round((gross - netAmount) * 100) / 100);
  return (
    <div className="space-y-3 p-3 rounded-lg border border-primary/30 bg-primary/5">
      <p className="text-xs font-semibold">Recebível de cartão — cai depois</p>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs">Valor bruto (maquininha)</Label>
          <CurrencyInput
            value={gross}
            onChange={(val) => onChange({ ...value, cardGross: val })}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Parcelas</Label>
          <Input
            type="number" min={1} max={24} className="h-11"
            value={value.cardInstallments}
            onChange={(e) =>
              onChange({ ...value, cardInstallments: Number(e.target.value) || 1 })}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs">Data prevista pra cair (padrão D+30)</Label>
        <Input
          type="date" className="h-11"
          value={value.cardExpectedDate}
          onChange={(e) => onChange({ ...value, cardExpectedDate: e.target.value })}
        />
      </div>
      <p className="text-[11px] text-muted-foreground">
        Líquido que cai: {formatBRL(netAmount)}
        {fee > 0 && <> · taxa {formatBRL(fee)} (bruto − líquido)</>}
        {" "}· fica em Financeiro → Recebíveis Cartão, com baixa automática no vencimento.
      </p>
    </div>
  );
}
