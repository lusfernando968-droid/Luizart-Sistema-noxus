import { useCallback, useEffect, useMemo, useState } from "react";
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
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  fetchAdsAnalytics,
  fetchAdsOverview,
  formatCount,
  formatDateBR,
  formatMoney,
  formatPct,
  type AdsAccount,
  type AdsAdSet,
  type AdsAnalytics,
  type AdsCampaign,
  type AdsEntity,
  type AdsOverview,
  type AdsPeriod,
} from "@/lib/instagram";

// Aba Ads do setor Marketing: réplica enxuta do Gerenciador de Anúncios —
// seletor de conta (todas as que o token enxerga), campanhas que abrem em
// conjuntos e anúncios, e subaba Analíticos com gráficos de longo prazo.

const PERIODS: { value: AdsPeriod; label: string }[] = [
  { value: "30d", label: "30 dias" },
  { value: "90d", label: "90 dias" },
  { value: "12m", label: "12 meses" },
  { value: "all", label: "Tudo" },
];

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Ativa",
  PAUSED: "Pausada",
  CAMPAIGN_PAUSED: "Campanha pausada",
  ADSET_PAUSED: "Conjunto pausado",
  ARCHIVED: "Arquivada",
  DELETED: "Excluída",
  IN_PROCESS: "Em análise",
  WITH_ISSUES: "Com problema",
  DISAPPROVED: "Reprovada",
  PENDING_REVIEW: "Em revisão",
  PREAPPROVED: "Pré-aprovada",
  PENDING_BILLING_INFO: "Falta pagamento",
};

function statusLabel(status: string | null): string {
  if (!status) return "—";
  return STATUS_LABEL[status] ?? status;
}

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

function PeriodPicker({
  value,
  onChange,
}: {
  value: AdsPeriod;
  onChange: (period: AdsPeriod) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {PERIODS.map((period) => (
        <button
          key={period.value}
          type="button"
          onClick={() => onChange(period.value)}
          className={cn(
            "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
            value === period.value
              ? "bg-primary text-primary-foreground"
              : "bg-muted text-muted-foreground hover:text-foreground"
          )}
        >
          {period.label}
        </button>
      ))}
    </div>
  );
}

function AccountPicker({
  accounts,
  selectedId,
  onChange,
}: {
  accounts: AdsAccount[];
  selectedId: string | null;
  onChange: (accountId: string) => void;
}) {
  if (accounts.length <= 1) return null;
  return (
    <select
      aria-label="Conta de anúncios"
      value={selectedId ?? ""}
      onChange={(event) => onChange(event.target.value)}
      className="h-10 max-w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
    >
      {accounts.map((account) => (
        <option key={account.id} value={account.id}>
          {account.name || account.id}
          {account.amountSpent !== null && account.amountSpent > 0
            ? ` · gasto total ${formatMoney(account.amountSpent, account.currency || "BRL")}`
            : " · sem gasto ainda"}
        </option>
      ))}
    </select>
  );
}

function MetricsRow({
  entity,
  currency,
}: {
  entity: AdsEntity;
  currency: string;
}) {
  const items: [string, string][] = [
    ["Gasto", formatMoney(entity.spend, currency)],
    ["Impressões", formatCount(entity.impressions)],
    ["Alcance", formatCount(entity.reach)],
    ["Cliques", formatCount(entity.clicks)],
    [
      "CTR",
      entity.ctr === null
        ? "—"
        : `${entity.ctr.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`,
    ],
    ["CPC", formatMoney(entity.cpc, currency)],
  ];
  return (
    <dl className="grid grid-cols-3 gap-x-3 gap-y-2 sm:grid-cols-6">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-[11px] uppercase tracking-wide text-muted-foreground truncate">
            {label}
          </dt>
          <dd className="text-sm font-medium text-foreground truncate">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function EntityMeta({ entity, currency }: { entity: AdsEntity; currency: string }) {
  const parts: string[] = [statusLabel(entity.status)];
  if (entity.objective) parts.push(entity.objective);
  if (entity.dailyBudget !== null) {
    parts.push(`${formatMoney(entity.dailyBudget, currency)}/dia`);
  } else if (entity.lifetimeBudget !== null) {
    parts.push(`orçamento ${formatMoney(entity.lifetimeBudget, currency)}`);
  }
  if (entity.startTime) {
    parts.push(
      `${formatDateBR(entity.startTime)}${
        entity.stopTime ? ` → ${formatDateBR(entity.stopTime)}` : ""
      }`
    );
  } else if (entity.createdTime) {
    parts.push(`criada em ${formatDateBR(entity.createdTime)}`);
  }
  return (
    <p className="text-xs text-muted-foreground truncate">{parts.join(" · ")}</p>
  );
}

function StatusDot({ status }: { status: string | null }) {
  return (
    <span
      className={cn(
        "mt-1.5 h-2 w-2 shrink-0 rounded-full",
        status === "ACTIVE" ? "bg-emerald-500" : "bg-muted-foreground/40"
      )}
      aria-hidden
    />
  );
}

function AdSetRow({
  adset,
  currency,
}: {
  adset: AdsAdSet;
  currency: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="py-3">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-start gap-2 text-left"
        aria-expanded={open}
      >
        {open ? (
          <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        )}
        <StatusDot status={adset.status} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {adset.name || adset.id}
          </span>
          <EntityMeta entity={adset} currency={currency} />
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {adset.ads.length} anúncio{adset.ads.length === 1 ? "" : "s"}
        </span>
      </button>
      <div className="pl-6 pt-2">
        <MetricsRow entity={adset} currency={currency} />
      </div>
      {open && (
        <ul className="ml-6 mt-2 divide-y divide-border border-l border-border pl-4">
          {adset.ads.length === 0 ? (
            <li className="py-3 text-sm text-muted-foreground">
              Nenhum anúncio neste conjunto.
            </li>
          ) : (
            adset.ads.map((ad) => (
              <li key={ad.id} className="py-3">
                <div className="flex items-start gap-2">
                  <StatusDot status={ad.status} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {ad.name || ad.id}
                    </p>
                    <EntityMeta entity={ad} currency={currency} />
                  </div>
                </div>
                <div className="pt-2">
                  <MetricsRow entity={ad} currency={currency} />
                </div>
              </li>
            ))
          )}
        </ul>
      )}
    </li>
  );
}

function CampaignRow({
  campaign,
  currency,
}: {
  campaign: AdsCampaign;
  currency: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="py-3">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-start gap-2 text-left"
        aria-expanded={open}
      >
        {open ? (
          <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        )}
        <StatusDot status={campaign.status} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">
            {campaign.name || campaign.id}
          </span>
          <EntityMeta entity={campaign} currency={currency} />
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {campaign.adsets.length} conjunto
          {campaign.adsets.length === 1 ? "" : "s"}
        </span>
      </button>
      <div className="pl-6 pt-2">
        <MetricsRow entity={campaign} currency={currency} />
      </div>
      {open && (
        <ul className="ml-3 mt-1 divide-y divide-border border-l border-border pl-3 sm:ml-6 sm:pl-4">
          {campaign.adsets.length === 0 ? (
            <li className="py-3 text-sm text-muted-foreground">
              Nenhum conjunto nesta campanha.
            </li>
          ) : (
            campaign.adsets.map((adset) => (
              <AdSetRow key={adset.id} adset={adset} currency={currency} />
            ))
          )}
        </ul>
      )}
    </li>
  );
}

function ConnectCard({ reason }: { reason: string | null }) {
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Megaphone className="h-5 w-5" />
          Conectar conta de anúncios
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {reason || "O token atual ainda não enxerga a conta de anúncios."}
        </p>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>
            No{" "}
            <span className="font-medium text-foreground">
              Meta Business Suite → Configurações → Usuários do sistema
            </span>
            , abra <span className="font-medium text-foreground">Noxus Luizart</span>{" "}
            e atribua as contas de anúncios a ele.
          </li>
          <li>
            Clique em <span className="font-medium text-foreground">Gerar token</span>,
            selecione o app <span className="font-medium text-foreground">Noxus Luizart</span>{" "}
            e marque a <span className="font-medium text-foreground">@luizzz.art</span>{" "}
            e <span className="font-medium text-foreground">todas as contas de anúncios</span>.
          </li>
          <li>
            Cole o token novo na aba{" "}
            <span className="font-medium text-foreground">Instagram</span>{" "}
            (Desconectar → colar → Conectar). Campanhas, conjuntos, anúncios e
            gráficos aparecem aqui.
          </li>
        </ol>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Link2 className="h-3.5 w-3.5" />
          Token nunca no chat — só colado direto no Noxus.
        </p>
      </CardContent>
    </Card>
  );
}

function TrendCard({
  label,
  value,
  trend,
}: {
  label: string;
  value: string;
  trend: number | null;
}) {
  const up = trend !== null && trend > 0;
  const down = trend !== null && trend < 0;
  return (
    <div className="stat-card">
      <p className="text-xs sm:text-sm text-muted-foreground truncate">{label}</p>
      <p className="text-base sm:text-xl font-bold text-foreground truncate">{value}</p>
      <p
        className={cn(
          "mt-1 flex items-center gap-1 text-xs",
          up && "text-emerald-600 dark:text-emerald-400",
          down && "text-destructive",
          trend === null && "text-muted-foreground"
        )}
      >
        {up && <TrendingUp className="h-3.5 w-3.5" />}
        {down && <TrendingDown className="h-3.5 w-3.5" />}
        {trend === null
          ? "sem comparação"
          : `${formatPct(trend)} vs período anterior`}
      </p>
    </div>
  );
}

function AdsChart({
  title,
  data,
  dataKey,
  format,
  bar = false,
}: {
  title: string;
  data: Record<string, unknown>[];
  dataKey: string;
  format: (value: number) => string;
  bar?: boolean;
}) {
  const hasData = data.some(
    (point) => typeof point[dataKey] === "number" && (point[dataKey] as number) > 0
  );
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {!hasData ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Sem veiculação neste período — nada para graficar ainda.
          </p>
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            {bar ? (
              <BarChart data={data}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 11 }} width={56} tickFormatter={(v: number) => format(v)} />
                <Tooltip formatter={(value: number) => [format(value), title]} />
                <Bar dataKey={dataKey} fill="hsl(var(--primary))" radius={[6, 6, 0, 0]} />
              </BarChart>
            ) : (
              <AreaChart data={data}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 11 }} width={56} tickFormatter={(v: number) => format(v)} />
                <Tooltip formatter={(value: number) => [format(value), title]} />
                <Area
                  type="monotone"
                  dataKey={dataKey}
                  stroke="hsl(var(--primary))"
                  fill="hsl(var(--primary) / 0.15)"
                  connectNulls
                />
              </AreaChart>
            )}
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

type LoadState<T> =
  | { kind: "loading" }
  | { kind: "ready"; data: T }
  | { kind: "error"; message: string };

export default function Ads() {
  const [tab, setTab] = useState<"overview" | "analytics">("overview");
  const [accountId, setAccountId] = useState<string | null>(null);
  const [overviewPeriod, setOverviewPeriod] = useState<AdsPeriod>("all");
  const [analyticsPeriod, setAnalyticsPeriod] = useState<AdsPeriod>("12m");
  const [overview, setOverview] = useState<LoadState<AdsOverview>>({ kind: "loading" });
  const [analytics, setAnalytics] = useState<LoadState<AdsAnalytics>>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");

  const loadOverview = useCallback(async () => {
    try {
      const data = await fetchAdsOverview(accountId, overviewPeriod);
      setOverview({ kind: "ready", data });
      if (data.account && accountId === null) setAccountId(data.account.id);
    } catch (err) {
      setOverview({
        kind: "error",
        message: err instanceof Error ? err.message : "Erro ao carregar os anúncios.",
      });
    }
  }, [accountId, overviewPeriod]);

  const loadAnalytics = useCallback(async () => {
    try {
      const data = await fetchAdsAnalytics(accountId, analyticsPeriod);
      setAnalytics({ kind: "ready", data });
      if (data.account && accountId === null) setAccountId(data.account.id);
    } catch (err) {
      setAnalytics({
        kind: "error",
        message: err instanceof Error ? err.message : "Erro ao carregar os analíticos.",
      });
    }
  }, [accountId, analyticsPeriod]);

  useEffect(() => {
    setOverview({ kind: "loading" });
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (tab !== "analytics") return;
    setAnalytics({ kind: "loading" });
    void loadAnalytics();
  }, [tab, loadAnalytics]);

  const handleRefresh = async () => {
    setBusy(true);
    try {
      if (tab === "analytics") await loadAnalytics();
      else await loadOverview();
      toast.success("Dados de anúncios atualizados.");
    } finally {
      setBusy(false);
    }
  };

  const ads = overview.kind === "ready" ? overview.data : null;
  const ana = analytics.kind === "ready" ? analytics.data : null;
  const accounts = ads?.accounts ?? ana?.accounts ?? [];
  const account = ads?.account ?? ana?.account ?? null;
  const currency = account?.currency || "BRL";
  const connected = ads?.connected ?? ana?.connected ?? false;
  const reason = ads?.reason ?? ana?.reason ?? null;

  const campaigns = useMemo(() => {
    const list = ads?.campaigns ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return list;
    return list.filter((campaign) =>
      (campaign.name || "").toLowerCase().includes(term)
    );
  }, [ads, search]);

  const chartData = useMemo(
    () => (ana?.series ?? []).map((point) => ({ ...point })),
    [ana]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-foreground">Meta Ads</h2>
          <p className="truncate text-sm text-muted-foreground">
            {connected && account
              ? `${account.name || account.id} · campanhas, conjuntos, anúncios e gráficos`
              : "Conta de anúncios, campanhas, gasto e resultados"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AccountPicker
            accounts={accounts}
            selectedId={accountId ?? account?.id ?? null}
            onChange={setAccountId}
          />
          <Button variant="outline" onClick={handleRefresh} disabled={busy} className="gap-2">
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Atualizar
          </Button>
        </div>
      </div>

      <nav className="flex gap-1.5" aria-label="Subabas do Ads">
        <button
          type="button"
          onClick={() => setTab("overview")}
          className={cn(
            "flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors",
            tab === "overview"
              ? "bg-primary text-primary-foreground"
              : "bg-muted text-muted-foreground hover:text-foreground"
          )}
        >
          <Megaphone className="h-4 w-4" />
          Campanhas
        </button>
        <button
          type="button"
          onClick={() => setTab("analytics")}
          className={cn(
            "flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors",
            tab === "analytics"
              ? "bg-primary text-primary-foreground"
              : "bg-muted text-muted-foreground hover:text-foreground"
          )}
        >
          <BarChart3 className="h-4 w-4" />
          Analíticos
        </button>
      </nav>

      {tab === "overview" && overview.kind === "loading" && (
        <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          Carregando conta de anúncios...
        </div>
      )}

      {tab === "overview" && overview.kind === "error" && (
        <Card>
          <CardContent className="space-y-4 py-10 text-center">
            <p className="text-sm text-destructive">{overview.message}</p>
            <Button onClick={() => void loadOverview()} variant="outline">
              Tentar de novo
            </Button>
          </CardContent>
        </Card>
      )}

      {tab === "overview" && ads && !ads.connected && (
        <ConnectCard reason={ads.reason} />
      )}

      {tab === "overview" && ads?.connected && (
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
              campanha nesta conta ainda, então os zeros abaixo são reais.
              {ads.accounts.length > 1
                ? " Troque a conta no seletor acima para ver as campanhas antigas."
                : " Quando a primeira campanha rodar, gasto e resultados aparecem aqui."}
            </p>
          )}

          <PeriodPicker value={overviewPeriod} onChange={setOverviewPeriod} />

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 lg:gap-4">
            <StatCard icon={Wallet} label="Gasto" value={formatMoney(ads.totals.spend, currency)} />
            <StatCard icon={Eye} label="Impressões" value={formatCount(ads.totals.impressions)} />
            <StatCard icon={Users} label="Alcance" value={formatCount(ads.totals.reach)} />
            <StatCard icon={MousePointerClick} label="Cliques" value={formatCount(ads.totals.clicks)} />
            <StatCard
              icon={Percent}
              label="CTR"
              value={
                ads.totals.ctr === null
                  ? "Indisponível"
                  : `${ads.totals.ctr.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`
              }
            />
            <StatCard icon={Wallet} label="CPC" value={formatMoney(ads.totals.cpc, currency)} />
          </div>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <CardTitle className="text-base">
                  Campanhas ({ads.campaigns.length})
                </CardTitle>
                {ads.campaigns.length > 3 && (
                  <div className="relative sm:w-64">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Buscar campanha..."
                      className="pl-8"
                    />
                  </div>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Toque numa campanha para abrir os conjuntos; num conjunto, os
                anúncios — igual ao Gerenciador.
              </p>
            </CardHeader>
            <CardContent>
              {campaigns.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {search
                    ? "Nenhuma campanha com esse nome."
                    : "Nenhuma campanha encontrada nesta conta."}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {campaigns.map((campaign) => (
                    <CampaignRow
                      key={campaign.id}
                      campaign={campaign}
                      currency={currency}
                    />
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {tab === "analytics" && analytics.kind === "loading" && (
        <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          Carregando analíticos...
        </div>
      )}

      {tab === "analytics" && analytics.kind === "error" && (
        <Card>
          <CardContent className="space-y-4 py-10 text-center">
            <p className="text-sm text-destructive">{analytics.message}</p>
            <Button onClick={() => void loadAnalytics()} variant="outline">
              Tentar de novo
            </Button>
          </CardContent>
        </Card>
      )}

      {tab === "analytics" && ana && !ana.connected && (
        <ConnectCard reason={reason} />
      )}

      {tab === "analytics" && ana?.connected && (
        <>
          {ana.notice && (
            <p className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {ana.notice}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PeriodPicker value={analyticsPeriod} onChange={setAnalyticsPeriod} />
            <p className="text-xs text-muted-foreground">
              {ana.granularity === "day"
                ? "Um ponto por dia"
                : ana.granularity === "week"
                  ? "Um ponto por semana"
                  : "Um ponto por mês"}
              {ana.account?.name ? ` · ${ana.account.name}` : ""}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            <TrendCard
              label="Gasto"
              value={formatMoney(ana.totals.spend, currency)}
              trend={ana.trendPct.spend}
            />
            <TrendCard
              label="Impressões"
              value={formatCount(ana.totals.impressions)}
              trend={ana.trendPct.impressions}
            />
            <TrendCard
              label="Alcance"
              value={formatCount(ana.totals.reach)}
              trend={ana.trendPct.reach}
            />
            <TrendCard
              label="Cliques"
              value={formatCount(ana.totals.clicks)}
              trend={ana.trendPct.clicks}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <AdsChart
              title="Gasto"
              data={chartData}
              dataKey="spend"
              format={(value) => formatMoney(value, currency)}
              bar
            />
            <AdsChart
              title="Impressões"
              data={chartData}
              dataKey="impressions"
              format={(value) => formatCount(value)}
            />
            <AdsChart
              title="Alcance"
              data={chartData}
              dataKey="reach"
              format={(value) => formatCount(value)}
            />
            <AdsChart
              title="Cliques"
              data={chartData}
              dataKey="clicks"
              format={(value) => formatCount(value)}
              bar
            />
          </div>
        </>
      )}
    </div>
  );
}
