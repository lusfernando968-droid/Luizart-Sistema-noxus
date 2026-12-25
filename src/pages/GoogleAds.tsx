import { useCallback, useEffect, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BarChart3,
  ChevronDown,
  ChevronRight,
  Eye,
  Link2,
  Loader2,
  Megaphone,
  MousePointerClick,
  Percent,
  RefreshCw,
  Search,
  Target,
  TrendingDown,
  TrendingUp,
  Unlink,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { formatCount, formatDateBR, formatMoney } from "@/lib/instagram";
import {
  disconnectGoogleAds,
  exchangeGoogleAdsCode,
  fetchGoogleAdsChildren,
  fetchGoogleAdsDashboard,
  fetchGoogleAdsStatus,
  isGoogleAdsDashboard,
  saveGoogleAdsSettings,
  type GoogleAdsDashboard,
  type GoogleAdsEntity,
  type GoogleAdsMetrics,
  type GoogleAdsPeriod,
  type GoogleAdsStatus,
} from "@/lib/googleAds";

// Aba Google Ads do setor Marketing: mesma lógica da aba Ads (Meta) —
// campanhas que abrem em grupos de anúncios e anúncios, subaba
// Analíticos com gráficos e tendência vs período anterior. Conexão
// reaproveita o cliente OAuth do projeto Google Cloud "Noxus Luizart"
// (aba YouTube); aqui só entram o ID da conta e a autorização OAuth.
// Só proprietário (rota e Edge Function bloqueiam o assistente).

const PERIODS: { value: GoogleAdsPeriod; label: string }[] = [
  { value: "7d", label: "7 dias" },
  { value: "30d", label: "30 dias" },
  { value: "90d", label: "90 dias" },
  { value: "12m", label: "12 meses" },
];

const STATUS_LABEL: Record<string, string> = {
  ENABLED: "Ativa",
  PAUSED: "Pausada",
  REMOVED: "Removida",
};

const CHANNEL_LABEL: Record<string, string> = {
  SEARCH: "Pesquisa",
  DISPLAY: "Display",
  SHOPPING: "Shopping",
  VIDEO: "Vídeo/YouTube",
  MULTI_CHANNEL: "Multicanal",
  LOCAL: "Local",
  SMART: "Smart",
  PERFORMANCE_MAX: "Performance Max",
  LOCAL_SERVICES: "Serviços locais",
  DISCOVERY: "Discovery",
  TRAVEL: "Viagens",
  DEMAND_GEN: "Demand Gen",
};

function statusLabel(status: string | null): string {
  if (!status) return "—";
  return STATUS_LABEL[status] ?? status;
}

function detailLabel(detail: string | null): string | null {
  if (!detail) return null;
  return CHANNEL_LABEL[detail] ?? detail;
}

type ViewState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "setup"; status: GoogleAdsStatus }
  | { kind: "ready"; dashboard: GoogleAdsDashboard };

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
        <div className="rounded-lg bg-muted p-2.5 shrink-0">
          <Icon className="h-5 w-5 text-foreground" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm text-muted-foreground truncate">{label}</p>
          <p className="text-base sm:text-xl font-bold text-foreground truncate">{value}</p>
        </div>
      </div>
    </div>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted px-4 py-3 text-sm text-muted-foreground">
      {text}
    </div>
  );
}

function trendPct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

function TrendCard({
  label,
  value,
  previous,
  format,
}: {
  label: string;
  value: number;
  previous: number;
  format: (value: number) => string;
}) {
  const pct = trendPct(value, previous);
  const up = pct !== null && pct >= 0;
  return (
    <div className="stat-card">
      <p className="text-xs sm:text-sm text-muted-foreground truncate">{label}</p>
      <p className="text-base sm:text-xl font-bold text-foreground truncate">
        {format(value)}
      </p>
      {pct === null ? (
        <p className="text-xs text-muted-foreground">sem comparação (período anterior zerado)</p>
      ) : (
        <p
          className={cn(
            "flex items-center gap-1 text-xs",
            up ? "text-emerald-600" : "text-destructive"
          )}
        >
          {up ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
          {`${pct >= 0 ? "+" : ""}${pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% vs período anterior (${format(previous)})`}
        </p>
      )}
    </div>
  );
}

function MetricsLine({
  metrics,
  currency,
}: {
  metrics: GoogleAdsMetrics;
  currency: string;
}) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span>Gasto {formatMoney(metrics.cost, currency)}</span>
      <span>Impressões {formatCount(metrics.impressions)}</span>
      <span>Cliques {formatCount(metrics.clicks)}</span>
      <span>
        CTR{" "}
        {metrics.ctr === null
          ? "—"
          : `${(metrics.ctr * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`}
      </span>
      <span>
        CPC {metrics.averageCpc === null ? "—" : formatMoney(metrics.averageCpc, currency)}
      </span>
      <span>
        Conversões{" "}
        {metrics.conversions.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}
      </span>
    </div>
  );
}

export default function GoogleAds() {
  const [state, setState] = useState<ViewState>({ kind: "loading" });
  const [period, setPeriod] = useState<GoogleAdsPeriod>("30d");
  const [subtab, setSubtab] = useState<"campanhas" | "analiticos">("campanhas");
  const [busy, setBusy] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [editingSettings, setEditingSettings] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [loginCustomerId, setLoginCustomerId] = useState("");
  const [developerToken, setDeveloperToken] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [expandedCampaign, setExpandedCampaign] = useState<string | null>(null);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const [groupsByCampaign, setGroupsByCampaign] = useState<
    Record<string, GoogleAdsEntity[] | "loading" | "error">
  >({});
  const [adsByGroup, setAdsByGroup] = useState<
    Record<string, GoogleAdsEntity[] | "loading" | "error">
  >({});
  const callbackHandled = useRef(false);

  const load = useCallback(async (nextPeriod: GoogleAdsPeriod) => {
    setState((prev) => (prev.kind === "ready" ? prev : { kind: "loading" }));
    try {
      const status = await fetchGoogleAdsStatus();
      if (!status.connected) {
        setState({ kind: "setup", status });
        return;
      }
      const data = await fetchGoogleAdsDashboard(nextPeriod);
      if (isGoogleAdsDashboard(data)) {
        setState({ kind: "ready", dashboard: data });
      } else {
        setState({ kind: "setup", status: data });
      }
    } catch (err) {
      setState({
        kind: "error",
        message:
          err instanceof Error ? err.message : "Erro ao carregar o Google Ads.",
      });
    }
  }, []);

  useEffect(() => {
    // Callback do OAuth do Google: ?code=...&state=... nesta mesma rota.
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const oauthState = params.get("state");
    const oauthError = params.get("error");
    if ((code || oauthError) && !callbackHandled.current) {
      callbackHandled.current = true;
      window.history.replaceState(null, "", window.location.pathname);
      if (oauthError) {
        toast.error("Autorização cancelada no Google. Tente de novo quando quiser.");
        void load(period);
        return;
      }
      setBusy(true);
      exchangeGoogleAdsCode(code ?? "", oauthState ?? "")
        .then((status) => {
          toast.success(
            status.accountName
              ? `Google Ads conectado: ${status.accountName}`
              : "Google Ads conectado."
          );
          return load(period);
        })
        .catch((err: unknown) => {
          const message =
            err instanceof Error ? err.message : "Falha ao autorizar a conta.";
          setAuthError(message);
          toast.error(message);
          return load(period);
        })
        .finally(() => setBusy(false));
      return;
    }
    void load(period);
    // period entra via handlePeriod; aqui só a primeira carga/callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const handlePeriod = (next: GoogleAdsPeriod) => {
    setPeriod(next);
    setExpandedCampaign(null);
    setExpandedGroup(null);
    setGroupsByCampaign({});
    setAdsByGroup({});
    void load(next);
  };

  const handleSaveSettings = async () => {
    if (!customerId.trim()) {
      toast.error("Cole o ID da conta do Google Ads (10 números).");
      return;
    }
    setBusy(true);
    try {
      const status = await saveGoogleAdsSettings({
        customerId: customerId.trim(),
        loginCustomerId: loginCustomerId.trim(),
        developerToken: developerToken.trim(),
      });
      setDeveloperToken("");
      setEditingSettings(false);
      setAuthError(null);
      toast.success("Conta salva. Agora autoriza no Google.");
      setState({ kind: "setup", status });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao salvar.");
    } finally {
      setBusy(false);
    }
  };

  const handleAuthorize = (status: GoogleAdsStatus) => {
    if (!status.authUrl) {
      toast.error("URL de autorização indisponível. Recarregue a página.");
      return;
    }
    window.location.href = status.authUrl;
  };

  // Confirmação inline em dois passos (sem window.confirm).
  const handleDisconnect = async () => {
    setBusy(true);
    try {
      const status = await disconnectGoogleAds();
      if (status.connected) {
        throw new Error(
          "O servidor respondeu que a conta continua conectada. Tente de novo."
        );
      }
      setConfirmingDisconnect(false);
      toast.success("Google Ads desconectado.");
      setState({ kind: "setup", status });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao desconectar.");
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    setBusy(true);
    try {
      await load(period);
      toast.success("Dados atualizados.");
    } finally {
      setBusy(false);
    }
  };

  const toggleCampaign = async (campaign: GoogleAdsEntity) => {
    if (expandedCampaign === campaign.id) {
      setExpandedCampaign(null);
      setExpandedGroup(null);
      return;
    }
    setExpandedCampaign(campaign.id);
    setExpandedGroup(null);
    if (groupsByCampaign[campaign.id]) return;
    setGroupsByCampaign((prev) => ({ ...prev, [campaign.id]: "loading" }));
    try {
      const data = await fetchGoogleAdsChildren("adGroups", campaign.id, period);
      setGroupsByCampaign((prev) => ({ ...prev, [campaign.id]: data.items }));
    } catch (err) {
      setGroupsByCampaign((prev) => ({ ...prev, [campaign.id]: "error" }));
      toast.error(
        err instanceof Error ? err.message : "Falha ao abrir os grupos."
      );
    }
  };

  const toggleGroup = async (group: GoogleAdsEntity) => {
    if (expandedGroup === group.id) {
      setExpandedGroup(null);
      return;
    }
    setExpandedGroup(group.id);
    if (adsByGroup[group.id]) return;
    setAdsByGroup((prev) => ({ ...prev, [group.id]: "loading" }));
    try {
      const data = await fetchGoogleAdsChildren("ads", group.id, period);
      setAdsByGroup((prev) => ({ ...prev, [group.id]: data.items }));
    } catch (err) {
      setAdsByGroup((prev) => ({ ...prev, [group.id]: "error" }));
      toast.error(
        err instanceof Error ? err.message : "Falha ao abrir os anúncios."
      );
    }
  };

  const dashboard = state.kind === "ready" ? state.dashboard : null;
  const setupStatus = state.kind === "setup" ? state.status : null;
  const showSettingsForm =
    setupStatus !== null && (!setupStatus.configured || editingSettings);
  const currency = dashboard?.account.currency ?? "BRL";
  const campaigns = (dashboard?.campaigns ?? []).filter((campaign) =>
    campaign.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="page-header flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Google Ads</h1>
          <p className="page-subtitle">
            {dashboard
              ? `${dashboard.account.name ?? dashboard.account.customerId} · últimos ${dashboard.periodDays} dias`
              : "Campanhas do Google (Pesquisa, YouTube e Display) num lugar só"}
          </p>
        </div>
        {dashboard && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={handleRefresh}
              disabled={busy}
              className="gap-2 flex-1 sm:flex-none"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Atualizar
            </Button>
            {confirmingDisconnect ? (
              <>
                <span className="text-sm text-muted-foreground self-center">
                  Apaga a autorização da conta (o ID salvo fica).
                </span>
                <Button
                  variant="destructive"
                  onClick={() => void handleDisconnect()}
                  disabled={busy}
                  className="gap-2 flex-1 sm:flex-none"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Unlink className="h-4 w-4" />
                  )}
                  Confirmar desconexão
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => setConfirmingDisconnect(false)}
                  disabled={busy}
                >
                  Cancelar
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                onClick={() => setConfirmingDisconnect(true)}
                disabled={busy}
                className="gap-2 text-destructive hover:text-destructive"
              >
                <Unlink className="h-4 w-4" />
                Desconectar
              </Button>
            )}
          </div>
        )}
      </div>

      {state.kind === "loading" && (
        <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          Carregando dados do Google Ads...
        </div>
      )}

      {state.kind === "error" && (
        <Card>
          <CardContent className="py-10 text-center space-y-4">
            <p className="text-sm text-muted-foreground">{state.message}</p>
            <Button onClick={() => void load(period)} variant="outline">
              Tentar de novo
            </Button>
          </CardContent>
        </Card>
      )}

      {setupStatus && (
        <div className="space-y-4">
          {authError && <Notice text={authError} />}
          {setupStatus.notice && <Notice text={setupStatus.notice} />}
          {!setupStatus.hasOauthClient && (
            <Notice text="O cliente OAuth do projeto ainda não foi salvo: conecte primeiro a aba YouTube (mesmo projeto Google Cloud Noxus Luizart) e volte aqui." />
          )}
          {showSettingsForm ? (
            <Card className="max-w-2xl">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Megaphone className="h-5 w-5" />
                  Conectar a conta do Google Ads
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
                  <li>
                    No{" "}
                    <span className="font-medium text-foreground">
                      Google Cloud Console
                    </span>
                    , projeto{" "}
                    <span className="font-medium text-foreground">Noxus Luizart</span>:
                    em APIs e serviços → Biblioteca, ative a{" "}
                    <span className="font-medium text-foreground">Google Ads API</span>{" "}
                    e, na página da API, solicite o nível{" "}
                    <span className="font-medium text-foreground">Explorer</span>{" "}
                    (libera contas de produção; sem ele, só contas de teste).
                  </li>
                  <li>
                    Ainda no Console, em Google Auth Platform → Clientes, abra o
                    cliente <span className="font-medium text-foreground">Noxus Luizart</span>{" "}
                    e adicione o URI de redirecionamento autorizado{" "}
                    <span className="font-medium text-foreground break-all">
                      https://luizart-sistema-noxus.vercel.app/marketing/google-ads
                    </span>
                    .
                  </li>
                  <li>
                    No <span className="font-medium text-foreground">Google Ads</span>,
                    copie o <span className="font-medium text-foreground">ID da conta</span>{" "}
                    (10 números no topo, tipo 123-456-7890) e cole aqui. O developer
                    token não é mais necessário (o Google aposentou em 2026); o campo
                    abaixo é só legado opcional.
                  </li>
                  <li>
                    Salve e clique em Autorizar conta, entrando com a conta Google
                    que tem acesso aos anúncios.
                  </li>
                </ol>
                <div className="space-y-2">
                  <Label htmlFor="gads-customer-id">ID da conta (customer ID)</Label>
                  <Input
                    id="gads-customer-id"
                    autoComplete="off"
                    inputMode="numeric"
                    placeholder="123-456-7890"
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="gads-login-customer-id">
                    ID da conta administradora (MCC) — só se tiver
                  </Label>
                  <Input
                    id="gads-login-customer-id"
                    autoComplete="off"
                    inputMode="numeric"
                    placeholder="Deixe vazio se a conta é direta"
                    value={loginCustomerId}
                    onChange={(e) => setLoginCustomerId(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="gads-developer-token">
                    Developer token (legado, opcional)
                  </Label>
                  <Input
                    id="gads-developer-token"
                    type="password"
                    autoComplete="off"
                    placeholder={
                      setupStatus.hasDeveloperToken
                        ? "Já salvo — deixe vazio para manter"
                        : "Normalmente deixe vazio"
                    }
                    value={developerToken}
                    onChange={(e) => setDeveloperToken(e.target.value)}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={handleSaveSettings}
                    disabled={busy}
                    className="gap-2 w-full sm:w-auto"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Link2 className="h-4 w-4" />
                    )}
                    Salvar conta
                  </Button>
                  {editingSettings && (
                    <Button
                      variant="ghost"
                      onClick={() => setEditingSettings(false)}
                      disabled={busy}
                    >
                      Cancelar
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="max-w-2xl">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Megaphone className="h-5 w-5" />
                  Conta salva — falta autorizar
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Conta{" "}
                  <span className="font-medium text-foreground">
                    {setupStatus.customerId}
                  </span>
                  {setupStatus.loginCustomerId
                    ? ` (administradora ${setupStatus.loginCustomerId})`
                    : ""}
                  . Antes de autorizar, confirme no Google Cloud: Google Ads API
                  ativada com nível Explorer e o URI de redirecionamento{" "}
                  <span className="font-medium text-foreground break-all">
                    https://luizart-sistema-noxus.vercel.app/marketing/google-ads
                  </span>{" "}
                  cadastrado no cliente OAuth. Depois clique em Autorizar conta e
                  aceite a permissão do Google Ads.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={() => handleAuthorize(setupStatus)}
                    disabled={busy || !setupStatus.hasOauthClient}
                    className="gap-2 w-full sm:w-auto"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Link2 className="h-4 w-4" />
                    )}
                    Autorizar conta
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setCustomerId(setupStatus.customerId ?? "");
                      setLoginCustomerId(setupStatus.loginCustomerId ?? "");
                      setEditingSettings(true);
                    }}
                    disabled={busy}
                  >
                    Trocar conta
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {dashboard && (
        <>
          {dashboard.notice && <Notice text={dashboard.notice} />}

          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
            <StatCard
              icon={Wallet}
              label={`Gasto (${dashboard.periodDays} dias)`}
              value={formatMoney(dashboard.totals.cost, currency)}
            />
            <StatCard
              icon={Eye}
              label="Impressões"
              value={formatCount(dashboard.totals.impressions)}
            />
            <StatCard
              icon={MousePointerClick}
              label="Cliques"
              value={formatCount(dashboard.totals.clicks)}
            />
            <StatCard
              icon={Percent}
              label="CTR"
              value={
                dashboard.totals.ctr === null
                  ? "—"
                  : `${(dashboard.totals.ctr * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`
              }
            />
            <StatCard
              icon={Wallet}
              label="CPC médio"
              value={
                dashboard.totals.averageCpc === null
                  ? "—"
                  : formatMoney(dashboard.totals.averageCpc, currency)
              }
            />
            <StatCard
              icon={Target}
              label="Conversões"
              value={dashboard.totals.conversions.toLocaleString("pt-BR", {
                maximumFractionDigits: 1,
              })}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {PERIODS.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => handlePeriod(item.value)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                  period === item.value
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                {item.label}
              </button>
            ))}
            <span className="mx-1 hidden h-5 w-px bg-border sm:block" />
            {(
              [
                { value: "campanhas", label: "Campanhas", icon: Megaphone },
                { value: "analiticos", label: "Analíticos", icon: BarChart3 },
              ] as const
            ).map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => setSubtab(item.value)}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                  subtab === item.value
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                <item.icon className="h-4 w-4" />
                {item.label}
              </button>
            ))}
          </div>

          {subtab === "campanhas" && (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <CardTitle className="text-base">
                    Campanhas ({campaigns.length})
                  </CardTitle>
                  <div className="relative w-full sm:w-64">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      className="pl-9"
                      placeholder="Buscar campanha"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {campaigns.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Nenhuma campanha com entrega neste período. Se a conta ainda
                    não rodou anúncios, os zeros são reais.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {campaigns.map((campaign) => {
                      const groups = groupsByCampaign[campaign.id];
                      const expanded = expandedCampaign === campaign.id;
                      return (
                        <li key={campaign.id} className="py-3">
                          <button
                            type="button"
                            onClick={() => void toggleCampaign(campaign)}
                            className="flex w-full items-start gap-2 text-left"
                          >
                            {expanded ? (
                              <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            ) : (
                              <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">
                                {campaign.name}
                              </span>
                              <span className="block text-xs text-muted-foreground">
                                {statusLabel(campaign.status)}
                                {detailLabel(campaign.detail)
                                  ? ` · ${detailLabel(campaign.detail)}`
                                  : ""}
                              </span>
                              <MetricsLine metrics={campaign} currency={currency} />
                            </span>
                          </button>
                          {expanded && (
                            <div className="ml-6 mt-2 space-y-2 border-l border-border pl-4">
                              {groups === "loading" && (
                                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                  Abrindo grupos de anúncios...
                                </p>
                              )}
                              {groups === "error" && (
                                <p className="text-sm text-muted-foreground">
                                  Não consegui abrir os grupos. Feche e abra de novo.
                                </p>
                              )}
                              {Array.isArray(groups) && groups.length === 0 && (
                                <p className="text-sm text-muted-foreground">
                                  Nenhum grupo com entrega neste período.
                                </p>
                              )}
                              {Array.isArray(groups) &&
                                groups.map((group) => {
                                  const ads = adsByGroup[group.id];
                                  const groupExpanded = expandedGroup === group.id;
                                  return (
                                    <div key={group.id}>
                                      <button
                                        type="button"
                                        onClick={() => void toggleGroup(group)}
                                        className="flex w-full items-start gap-2 text-left"
                                      >
                                        {groupExpanded ? (
                                          <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                                        ) : (
                                          <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                                        )}
                                        <span className="min-w-0 flex-1">
                                          <span className="block truncate text-sm">
                                            {group.name}
                                          </span>
                                          <span className="block text-xs text-muted-foreground">
                                            {statusLabel(group.status)}
                                          </span>
                                          <MetricsLine metrics={group} currency={currency} />
                                        </span>
                                      </button>
                                      {groupExpanded && (
                                        <div className="ml-6 mt-2 space-y-2 border-l border-border pl-4">
                                          {ads === "loading" && (
                                            <p className="flex items-center gap-2 text-sm text-muted-foreground">
                                              <Loader2 className="h-4 w-4 animate-spin" />
                                              Abrindo anúncios...
                                            </p>
                                          )}
                                          {ads === "error" && (
                                            <p className="text-sm text-muted-foreground">
                                              Não consegui abrir os anúncios. Feche e
                                              abra de novo.
                                            </p>
                                          )}
                                          {Array.isArray(ads) && ads.length === 0 && (
                                            <p className="text-sm text-muted-foreground">
                                              Nenhum anúncio com entrega neste período.
                                            </p>
                                          )}
                                          {Array.isArray(ads) &&
                                            ads.map((ad) => (
                                              <div key={ad.id}>
                                                <p className="truncate text-sm">{ad.name}</p>
                                                <p className="text-xs text-muted-foreground">
                                                  {statusLabel(ad.status)}
                                                  {detailLabel(ad.detail)
                                                    ? ` · ${detailLabel(ad.detail)}`
                                                    : ""}
                                                </p>
                                                <MetricsLine metrics={ad} currency={currency} />
                                              </div>
                                            ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}

          {subtab === "analiticos" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
                <TrendCard
                  label="Gasto"
                  value={dashboard.totals.cost}
                  previous={dashboard.previousTotals.cost}
                  format={(value) => formatMoney(value, currency)}
                />
                <TrendCard
                  label="Impressões"
                  value={dashboard.totals.impressions}
                  previous={dashboard.previousTotals.impressions}
                  format={(value) => formatCount(value)}
                />
                <TrendCard
                  label="Cliques"
                  value={dashboard.totals.clicks}
                  previous={dashboard.previousTotals.clicks}
                  format={(value) => formatCount(value)}
                />
                <TrendCard
                  label="Conversões"
                  value={dashboard.totals.conversions}
                  previous={dashboard.previousTotals.conversions}
                  format={(value) =>
                    value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })
                  }
                />
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Gasto por dia</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart data={dashboard.series}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                        <XAxis
                          dataKey="date"
                          tick={{ fontSize: 12 }}
                          tickFormatter={(value: string) => formatDateBR(value).slice(0, 5)}
                          minTickGap={24}
                        />
                        <YAxis tick={{ fontSize: 12 }} width={56} />
                        <Tooltip
                          formatter={(value: number) => [
                            formatMoney(value, currency),
                            "Gasto",
                          ]}
                          labelFormatter={(value: string) => formatDateBR(value)}
                        />
                        <Bar dataKey="cost" fill="hsl(var(--primary))" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Cliques e impressões por dia</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ResponsiveContainer width="100%" height={240}>
                      <AreaChart data={dashboard.series}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                        <XAxis
                          dataKey="date"
                          tick={{ fontSize: 12 }}
                          tickFormatter={(value: string) => formatDateBR(value).slice(0, 5)}
                          minTickGap={24}
                        />
                        <YAxis tick={{ fontSize: 12 }} width={48} allowDecimals={false} />
                        <Tooltip
                          formatter={(value: number, name: string) => [
                            formatCount(value),
                            name === "clicks" ? "Cliques" : "Impressões",
                          ]}
                          labelFormatter={(value: string) => formatDateBR(value)}
                        />
                        <Area
                          type="monotone"
                          dataKey="impressions"
                          stroke="hsl(var(--muted-foreground))"
                          fill="hsl(var(--muted-foreground))"
                          fillOpacity={0.12}
                        />
                        <Area
                          type="monotone"
                          dataKey="clicks"
                          stroke="hsl(var(--primary))"
                          fill="hsl(var(--primary))"
                          fillOpacity={0.18}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
              </div>
            </>
          )}

          <p className="text-xs text-muted-foreground">
            Atualizado em {formatDateBR(dashboard.fetchedAt)} · conta{" "}
            {dashboard.account.name ?? dashboard.account.customerId} (
            {dashboard.account.customerId})
          </p>
        </>
      )}
    </div>
  );
}
