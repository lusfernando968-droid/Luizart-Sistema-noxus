import { useCallback, useEffect, useState } from "react";
import {
  Eye,
  Link2,
  Loader2,
  Megaphone,
  MousePointerClick,
  RefreshCw,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  fetchAdsOverview,
  formatCount,
  formatMoney,
  type AdsOverview,
} from "@/lib/instagram";

type ViewState =
  | { kind: "loading" }
  | { kind: "ready"; ads: AdsOverview }
  | { kind: "error"; message: string };

function StatCard({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Eye;
  label: string;
  value: string;
}) {
  return (
    <div className="stat-card">
      <div className="flex items-center gap-3">
        <div className="rounded-lg bg-muted p-2.5">
          <Icon className="h-5 w-5 text-foreground" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm text-muted-foreground truncate">{label}</p>
          <p className="text-lg sm:text-xl font-bold text-foreground truncate">{value}</p>
        </div>
      </div>
    </div>
  );
}

export default function Ads() {
  const [state, setState] = useState<ViewState>({ kind: "loading" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const ads = await fetchAdsOverview();
      setState({ kind: "ready", ads });
    } catch (err) {
      setState({
        kind: "error",
        message:
          err instanceof Error ? err.message : "Erro ao carregar os anúncios.",
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRefresh = async () => {
    setBusy(true);
    try {
      await load();
      toast.success("Dados de anúncios atualizados.");
    } finally {
      setBusy(false);
    }
  };

  const ads = state.kind === "ready" ? state.ads : null;
  const currency = ads?.account?.currency || "BRL";

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Meta Ads</h2>
          <p className="text-sm text-muted-foreground">
            {ads?.connected && ads.account
              ? `${ads.account.name || ads.account.id} · últimos ${ads.periodDays} dias`
              : "Conta de anúncios, campanhas, gasto e resultados"}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={handleRefresh}
          disabled={busy}
          className="gap-2"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Atualizar
        </Button>
      </div>

      {state.kind === "loading" && (
        <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          Carregando conta de anúncios...
        </div>
      )}

      {state.kind === "error" && (
        <Card>
          <CardContent className="py-10 text-center space-y-4">
            <p className="text-sm text-muted-foreground">{state.message}</p>
            <Button onClick={() => void load()} variant="outline">
              Tentar de novo
            </Button>
          </CardContent>
        </Card>
      )}

      {ads && !ads.connected && (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Megaphone className="h-5 w-5" />
              Conectar conta de anúncios
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {ads.reason ||
                "O token atual ainda não enxerga a conta de anúncios."}
            </p>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
              <li>
                No{" "}
                <span className="font-medium text-foreground">
                  Meta Business Suite → Configurações → Usuários do sistema
                </span>
                , abra <span className="font-medium text-foreground">Noxus Luizart</span> e
                atribua a conta de anúncios a ele.
              </li>
              <li>
                Em <span className="font-medium text-foreground">developers.facebook.com</span>,
                app <span className="font-medium text-foreground">Noxus Luizart</span> →
                Configuração da API com login unificado → Gerar token, marcando a{" "}
                <span className="font-medium text-foreground">@luizzz.art</span> e a{" "}
                <span className="font-medium text-foreground">conta de anúncios</span>.
              </li>
              <li>
                Cole o token novo na aba{" "}
                <span className="font-medium text-foreground">Instagram</span>{" "}
                (Desconectar → colar → Conectar). O Ads passa a ler gasto,
                campanhas e resultados daqui.
              </li>
            </ol>
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Link2 className="h-3.5 w-3.5" />
              A permissão de leitura de anúncios (ads_read) já está na
              configuração do app — falta só a conta entrar no token.
            </p>
          </CardContent>
        </Card>
      )}

      {ads?.connected && (
        <>
          {ads.notice && (
            <p className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {ads.notice}
            </p>
          )}
          {!ads.notice && ads.campaigns.length === 0 && (
            <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              Conta conectada
              {ads.account?.name ? ` (${ads.account.name})` : ""} — nenhuma
              campanha criada ainda, então os zeros abaixo são reais. Quando
              a primeira campanha rodar, gasto e resultados aparecem aqui.
            </p>
          )}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
            <StatCard
              icon={Wallet}
              label={`Gasto (${ads.periodDays} dias)`}
              value={formatMoney(ads.totals.spend, currency)}
            />
            <StatCard
              icon={Eye}
              label="Impressões"
              value={formatCount(ads.totals.impressions)}
            />
            <StatCard
              icon={Users}
              label="Alcance"
              value={formatCount(ads.totals.reach)}
            />
            <StatCard
              icon={MousePointerClick}
              label="Cliques"
              value={formatCount(ads.totals.clicks)}
            />
          </div>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Campanhas</CardTitle>
            </CardHeader>
            <CardContent>
              {ads.campaigns.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma campanha encontrada nesta conta.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {ads.campaigns.map((campaign) => (
                    <li
                      key={campaign.id}
                      className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {campaign.name || campaign.id}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {campaign.status || "—"}
                          {campaign.objective ? ` · ${campaign.objective}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>Gasto {formatMoney(campaign.spend, currency)}</span>
                        <span>Impressões {formatCount(campaign.impressions)}</span>
                        <span>Alcance {formatCount(campaign.reach)}</span>
                        <span>Cliques {formatCount(campaign.clicks)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
