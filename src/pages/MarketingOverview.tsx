import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowRight,
  CalendarCheck,
  Eye,
  Instagram as InstagramIcon,
  Loader2,
  Megaphone,
  MessageCircle,
  Music2,
  RefreshCw,
  Search,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
  Youtube as YoutubeIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  fetchAdsOverview,
  fetchInstagramDashboard,
  formatCount,
  formatDateBR,
  formatMoney,
  formatPct,
  type AdsOverview,
  type AdsPeriod,
  type InstagramDashboard,
} from "@/lib/instagram";
import {
  fetchYoutubeDashboard,
  isYoutubeDashboard,
  type YoutubeDashboard,
} from "@/lib/youtube";
import {
  fetchGoogleAdsDashboard,
  isGoogleAdsDashboard,
  type GoogleAdsDashboard,
} from "@/lib/googleAds";
import {
  fetchMarketingOverview,
  type MarketingOverview,
  type OverviewPeriod,
} from "@/lib/marketingOverview";

// Visão geral do Marketing: junta base própria (Noxus), Instagram,
// YouTube, Meta Ads e Google Ads num lugar só, com totais somando
// plataformas e a quebra ao lado. Cada bloco linka para a aba
// detalhada. O que não está conectado aparece como "não conectado",
// nunca como zero inventado. Só proprietário (rota e funções
// bloqueiam o assistente).

const PERIODS: { value: OverviewPeriod; label: string }[] = [
  { value: "7d", label: "7 dias" },
  { value: "30d", label: "30 dias" },
  { value: "90d", label: "90 dias" },
  { value: "12m", label: "12 meses" },
  { value: "total", label: "Total" },
];

const PERIOD_DAYS: Record<Exclude<OverviewPeriod, "total">, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "12m": 365,
};

interface BlockState<T> {
  data: T | null;
  error: string | null;
}

function trendLabel(current: number, previous: number): { text: string; cls: string } {
  if (!previous) return { text: "sem base anterior", cls: "text-muted-foreground" };
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  return {
    text: `${pct > 0 ? "↑" : pct < 0 ? "↓" : "→"} ${formatPct(pct)} vs anterior`,
    cls:
      pct > 0
        ? "text-emerald-600 dark:text-emerald-400"
        : pct < 0
          ? "text-destructive"
          : "text-muted-foreground",
  };
}

function Stat({
  label,
  value,
  sub,
  trend,
}: {
  label: string;
  value: string;
  sub?: string;
  trend?: { text: string; cls: string };
}) {
  return (
    <div className="stat-card">
      <p className="text-xs sm:text-sm text-muted-foreground truncate">{label}</p>
      <p className="text-lg sm:text-xl font-bold text-foreground">{value}</p>
      {trend && <p className={cn("text-xs font-medium", trend.cls)}>{trend.text}</p>}
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function BlockHeader({
  icon: Icon,
  title,
  to,
  linkLabel,
}: {
  icon: typeof Users;
  title: string;
  to: string;
  linkLabel: string;
}) {
  return (
    <CardHeader className="pb-2">
      <CardTitle className="flex items-center justify-between gap-2 text-base">
        <span className="flex items-center gap-2">
          <Icon className="h-4 w-4" /> {title}
        </span>
        <Link
          to={to}
          className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          {linkLabel} <ArrowRight className="h-3 w-3" />
        </Link>
      </CardTitle>
    </CardHeader>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
      {text}
    </p>
  );
}

function NotConnected({ label, to }: { label: string; to: string }) {
  return (
    <p className="text-sm text-muted-foreground">
      {label} não conectado.{" "}
      <Link to={to} className="font-medium text-primary hover:underline">
        Conectar na aba
      </Link>
    </p>
  );
}

/** Soma um campo da série diária do Instagram numa janela de dias. */
function igWindowSum(
  daily: { date: string; views: number | null; reach: number | null; interactions: number | null; followerDelta: number | null }[],
  field: "views" | "reach" | "interactions" | "followerDelta",
  daysAgoFrom: number,
  daysAgoTo: number
): number | null {
  const sorted = [...daily].sort((a, b) => a.date.localeCompare(b.date));
  const slice = sorted.slice(
    Math.max(0, sorted.length - daysAgoFrom),
    sorted.length - daysAgoTo
  );
  const values = slice.map((p) => p[field]).filter((v): v is number => v !== null);
  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0);
}

export default function MarketingOverviewPage() {
  const [period, setPeriod] = useState<OverviewPeriod>("30d");
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<BlockState<MarketingOverview>>({ data: null, error: null });
  const [instagram, setInstagram] = useState<BlockState<InstagramDashboard>>({ data: null, error: null });
  const [youtube, setYoutube] = useState<BlockState<YoutubeDashboard>>({ data: null, error: null });
  const [metaAds, setMetaAds] = useState<BlockState<AdsOverview>>({ data: null, error: null });
  const [googleAds, setGoogleAds] = useState<BlockState<GoogleAdsDashboard>>({ data: null, error: null });
  const [googleAdsConnected, setGoogleAdsConnected] = useState<boolean | null>(null);

  const load = useCallback(async (nextPeriod: OverviewPeriod) => {
    setLoading(true);
    const adsPeriod: AdsPeriod =
      nextPeriod === "total"
        ? "all"
        : nextPeriod === "7d"
          ? "30d"
          : nextPeriod === "12m"
            ? "12m"
            : nextPeriod;
    const [ov, ig, yt, meta, google] = await Promise.allSettled([
      fetchMarketingOverview(nextPeriod),
      fetchInstagramDashboard(),
      fetchYoutubeDashboard(nextPeriod),
      fetchAdsOverview(null, adsPeriod),
      fetchGoogleAdsDashboard(nextPeriod),
    ]);
    setOverview(
      ov.status === "fulfilled"
        ? { data: ov.value, error: null }
        : { data: null, error: ov.reason instanceof Error ? ov.reason.message : String(ov.reason) }
    );
    if (ig.status === "fulfilled") {
      setInstagram(
        "connected" in ig.value && ig.value.connected
          ? { data: ig.value as InstagramDashboard, error: null }
          : { data: null, error: null }
      );
    } else {
      setInstagram({ data: null, error: ig.reason instanceof Error ? ig.reason.message : String(ig.reason) });
    }
    if (yt.status === "fulfilled") {
      setYoutube(
        isYoutubeDashboard(yt.value)
          ? { data: yt.value, error: yt.value.notice }
          : { data: null, error: yt.value.notice }
      );
    } else {
      setYoutube({ data: null, error: yt.reason instanceof Error ? yt.reason.message : String(yt.reason) });
    }
    setMetaAds(
      meta.status === "fulfilled"
        ? { data: meta.value, error: meta.value.notice ?? null }
        : { data: null, error: meta.reason instanceof Error ? meta.reason.message : String(meta.reason) }
    );
    if (google.status === "fulfilled") {
      const connected = isGoogleAdsDashboard(google.value);
      setGoogleAdsConnected(connected);
      setGoogleAds(
        connected
          ? { data: google.value as GoogleAdsDashboard, error: (google.value as GoogleAdsDashboard).notice }
          : { data: null, error: null }
      );
    } else {
      setGoogleAdsConnected(null);
      setGoogleAds({ data: null, error: google.reason instanceof Error ? google.reason.message : String(google.reason) });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load(period);
  }, [load, period]);

  const isTotal = period === "total";
  const days = isTotal ? null : PERIOD_DAYS[period];
  const periodSuffix = isTotal
    ? "total"
    : days === 365
      ? "12 meses"
      : `${days} dias`;
  const base = overview.data?.base ?? null;
  const projection = overview.data?.projection ?? null;

  const ig = instagram.data;
  const igPeriod = useMemo(() => {
    if (!ig) return null;
    if (period === "total") {
      // Máximo histórico que a função entrega: série mensal (12 meses
      // em blocos) ou, sem ela, toda a série diária de snapshots.
      const monthly = ig.growth?.monthly ?? [];
      if (monthly.length > 0) {
        const sum = (field: "views" | "reach" | "interactions" | "netFollowers") => {
          const values = monthly.map((m) => m[field]).filter((v): v is number => v !== null);
          return values.length ? values.reduce((acc, v) => acc + v, 0) : null;
        };
        return {
          views: sum("views"),
          reach: sum("reach"),
          interactions: sum("interactions"),
          netFollowers: sum("netFollowers"),
          viewsPrevious: null as number | null,
          interactionsPrevious: null as number | null,
          since: monthly[0].since as string | null,
        };
      }
      const daily = ig.growth?.daily ?? [];
      const sumDaily = (field: "views" | "reach" | "interactions" | "followerDelta") => {
        const values = daily.map((d) => d[field]).filter((v): v is number => v !== null);
        return values.length ? values.reduce((acc, v) => acc + v, 0) : null;
      };
      return {
        views: sumDaily("views"),
        reach: sumDaily("reach"),
        interactions: sumDaily("interactions"),
        netFollowers: sumDaily("followerDelta"),
        viewsPrevious: null as number | null,
        interactionsPrevious: null as number | null,
        since: ig.growth?.dailyFrom ?? daily[0]?.date ?? null,
      };
    }
    if (period === "12m") {
      const monthly = ig.growth?.monthly ?? [];
      const sum = (field: "views" | "reach" | "interactions" | "netFollowers") => {
        const values = monthly.map((m) => m[field]).filter((v): v is number => v !== null);
        return values.length ? values.reduce((s, v) => s + v, 0) : null;
      };
      return {
        views: sum("views"),
        reach: sum("reach"),
        interactions: sum("interactions"),
        netFollowers: sum("netFollowers"),
        viewsPrevious: null as number | null,
        interactionsPrevious: null as number | null,
        since: monthly[0]?.since ?? null,
      };
    }
    const daily = ig.growth?.daily ?? [];
    if (daily.length === 0) {
      // Sem série: usa as métricas de 30d da API quando o período é 30d.
      if (period === "30d") {
        return {
          views: ig.metrics.views,
          reach: ig.metrics.reach,
          interactions: ig.metrics.totalInteractions,
          netFollowers: ig.metrics.netFollowers,
          viewsPrevious: null,
          interactionsPrevious: null,
          since: null,
        };
      }
      return { views: null, reach: null, interactions: null, netFollowers: null, viewsPrevious: null, interactionsPrevious: null, since: null };
    }
    const windowDays = days ?? 30;
    return {
      views: igWindowSum(daily, "views", windowDays, 0),
      reach: igWindowSum(daily, "reach", windowDays, 0),
      interactions: igWindowSum(daily, "interactions", windowDays, 0),
      netFollowers: igWindowSum(daily, "followerDelta", windowDays, 0),
      viewsPrevious: igWindowSum(daily, "views", windowDays * 2, windowDays),
      interactionsPrevious: igWindowSum(daily, "interactions", windowDays * 2, windowDays),
      since: daily[Math.max(0, daily.length - windowDays)]?.date ?? null,
    };
  }, [ig, period, days]);

  const yt = youtube.data;
  const meta = metaAds.data?.connected ? metaAds.data : null;
  const google = googleAds.data;

  const totalFollowers =
    ig?.profile.followersCount != null || yt?.channel.subscribers != null
      ? (ig?.profile.followersCount ?? 0) + (yt?.channel.subscribers ?? 0)
      : null;
  const totalViewsPeriod =
    igPeriod?.views != null || yt?.totals.views != null
      ? (igPeriod?.views ?? 0) + (yt?.totals.views ?? 0)
      : null;
  const totalInteractionsPeriod =
    igPeriod?.interactions != null || yt
      ? (igPeriod?.interactions ?? 0) +
        (yt ? yt.totals.likes + yt.totals.comments + yt.totals.shares : 0)
      : null;

  const funnel = [
    { label: "Visualizações (IG + YouTube)", value: totalViewsPeriod },
    { label: "Interações (IG + YouTube)", value: totalInteractionsPeriod },
    { label: "Clientes novos cadastrados", value: base?.newClients ?? null },
    { label: "Sessões concluídas", value: base?.completedSessions ?? null },
  ];
  const funnelMax = Math.max(...funnel.map((f) => f.value ?? 0), 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {PERIODS.map((p) => (
            <button
              key={p.value}
              onClick={() => setPeriod(p.value)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                period === p.value
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <Button variant="outline" size="sm" onClick={() => void load(period)} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Atualizar
        </Button>
      </div>

      {overview.error && <Notice text={`Base do Noxus: ${overview.error}`} />}
      {isTotal && (
        <Notice text="Período total: cada bloco soma desde o início dos dados disponíveis na sua fonte (a data aparece no bloco). Sem comparação com período anterior — não existe um 'antes do total'." />
      )}

      {/* Totais somando plataformas */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Totais somando plataformas
        </h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat
            label="Seguidores no total"
            value={totalFollowers === null ? "—" : formatCount(totalFollowers)}
            sub={`Instagram ${formatCount(ig?.profile.followersCount)} · YouTube ${formatCount(yt?.channel.subscribers)} · TikTok não conectado`}
          />
          <Stat
            label={`Visualizações · ${periodSuffix}`}
            value={totalViewsPeriod === null ? "—" : formatCount(totalViewsPeriod)}
            sub={
              isTotal
                ? `Instagram ${formatCount(igPeriod?.views)} (desde ${formatDateBR(igPeriod?.since)}) · YouTube ${formatCount(yt?.totals.views)} (desde ${formatDateBR(yt?.since)})`
                : `Instagram ${formatCount(igPeriod?.views)} · YouTube ${formatCount(yt?.totals.views)}`
            }
          />
          <Stat
            label="Clientes cadastrados (Noxus)"
            value={base ? formatCount(base.totalClients) : "—"}
            sub={base ? `${formatCount(base.clientsWithPhone)} com telefone · ${formatCount(base.students)} aluno(s)` : undefined}
          />
          <Stat
            label={`Receita recebida · ${periodSuffix}`}
            value={base ? formatMoney(base.revenue) : "—"}
            sub={isTotal && base ? `desde ${formatDateBR(base.financialSince)} (1º lançamento)` : undefined}
            trend={base && !isTotal ? trendLabel(base.revenue, base.revenuePrevious) : undefined}
          />
        </div>
      </section>

      {/* Base própria */}
      <Card>
        <BlockHeader icon={Users} title="Base própria — Noxus" to="/clientes" linkLabel="Ver clientes" />
        <CardContent className="space-y-4">
          {base ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat
                  label={isTotal ? "Clientes novos (total)" : "Clientes novos no período"}
                  value={formatCount(base.newClients)}
                  trend={isTotal ? undefined : trendLabel(base.newClients, base.newClientsPrevious)}
                />
                <Stat
                  label={isTotal ? "Agendamentos (total)" : "Agendamentos no período"}
                  value={formatCount(base.appointments)}
                  trend={isTotal ? undefined : trendLabel(base.appointments, base.appointmentsPrevious)}
                />
                <Stat
                  label="Sessões concluídas"
                  value={formatCount(base.completedSessions)}
                  sub={`${formatCount(base.distinctClientsServed)} pessoa(s) distinta(s)`}
                  trend={isTotal ? undefined : trendLabel(base.completedSessions, base.completedSessionsPrevious)}
                />
                <Stat
                  label="Ticket médio / sessão"
                  value={base.avgTicket === null ? "—" : formatMoney(base.avgTicket)}
                  sub="receita recebida ÷ sessões concluídas"
                />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-lg border p-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Por status do cadastro
                  </p>
                  <ul className="space-y-1 text-sm">
                    {base.byStatus.map((row) => (
                      <li key={row.status} className="flex justify-between">
                        <span>{row.status}</span>
                        <span className="font-medium">{formatCount(row.count)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Inativos (reativar / chamar pro café)
                  </p>
                  <ul className="space-y-1 text-sm">
                    <li className="flex justify-between"><span>30+ dias sem sessão</span><span className="font-medium">{formatCount(base.inactive30)}</span></li>
                    <li className="flex justify-between"><span>60+ dias</span><span className="font-medium">{formatCount(base.inactive60)}</span></li>
                    <li className="flex justify-between"><span>100+ dias</span><span className="font-medium">{formatCount(base.inactive100)}</span></li>
                  </ul>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Base registrada desde {formatDateBR(base.clientsSince)} (cadastros) ·{" "}
                    {formatDateBR(base.appointmentsSince)} (agendamentos) ·{" "}
                    {formatDateBR(base.financialSince)} (financeiro).
                  </p>
                </div>
              </div>
              <div className="h-52">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {isTotal
                    ? "Histórico completo — clientes novos e sessões concluídas por mês"
                    : "Últimos 12 meses — clientes novos e sessões concluídas"}
                </p>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={base.monthly}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="newClients" name="Clientes novos" fill="#a16207" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="completedSessions" name="Sessões concluídas" fill="#525252" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </>
          ) : (
            !overview.error && <p className="text-sm text-muted-foreground">Carregando base do Noxus…</p>
          )}
        </CardContent>
      </Card>

      {/* Projeção de carreira */}
      <Card>
        <BlockHeader icon={TrendingUp} title="Projeção — pessoas já tatuadas na carreira" to="/clientes" linkLabel="Base real" />
        <CardContent className="space-y-3">
          {projection ? (
            <>
              <div className="flex flex-wrap items-baseline gap-x-3">
                <p className="text-2xl font-bold">
                  {projection.estimateLow !== null && projection.estimateHigh !== null
                    ? `${formatCount(projection.estimateLow)} – ${formatCount(projection.estimateHigh)} pessoas`
                    : "Sem base para projetar ainda"}
                </p>
                <p className="text-xs font-medium uppercase tracking-wide text-amber-600 dark:text-amber-400">
                  estimativa, não contagem
                </p>
              </div>
              <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                <li>
                  Medido no Noxus: {formatCount(projection.measuredSessions)} sessões de tatuagem
                  concluídas para {formatCount(projection.measuredPeople)} pessoas distintas, de{" "}
                  {formatDateBR(projection.measuredFrom)} a {formatDateBR(projection.measuredTo)} (
                  {projection.measuredMonths.toLocaleString("pt-BR")} meses).
                </li>
                <li>
                  Ritmo atual: {projection.sessionsPerMonth?.toLocaleString("pt-BR") ?? "—"}{" "}
                  sessões/mês · {projection.sessionsPerClient?.toLocaleString("pt-BR") ?? "—"}{" "}
                  sessões por cliente · {projection.newPeoplePerMonth?.toLocaleString("pt-BR") ?? "—"}{" "}
                  pessoas novas/mês.
                </li>
                <li>
                  Conta: pessoas novas/mês × 12 × anos de carreira. Conservadora:{" "}
                  {projection.yearsConservative} anos a 70% do ritmo atual (começo de carreira rende
                  menos). Otimista: {projection.yearsOptimistic} anos no ritmo atual cheio.
                </li>
                <li>
                  Referência declarada na página de links: {formatCount(projection.declaredReference)}+
                  clientes — é o que está publicado, não um fato medido.
                </li>
                <li>
                  Separado disso, o número real cadastrado hoje é{" "}
                  {base ? formatCount(base.totalClients) : "—"} clientes no Noxus.
                </li>
              </ul>
              {projection.warning && <Notice text={projection.warning} />}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Carregando projeção…</p>
          )}
        </CardContent>
      </Card>

      {/* Plataformas */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <BlockHeader icon={InstagramIcon} title="Instagram" to="/marketing/instagram" linkLabel="Abrir aba" />
          <CardContent className="space-y-3">
            {instagram.error && <Notice text={instagram.error} />}
            {ig ? (
              <div className="grid grid-cols-2 gap-3">
                <Stat label="Seguidores" value={formatCount(ig.profile.followersCount)} sub={`@${ig.username}`} />
                {isTotal && (
                  <p className="col-span-2 text-xs text-muted-foreground">
                    Views/alcance/interações somam o máximo histórico que a API entrega aqui,
                    desde {formatDateBR(igPeriod?.since)} — o Instagram não expõe o acumulado
                    desde a criação da conta.
                  </p>
                )}
                <Stat
                  label={isTotal ? "Saldo de seguidores (total medido)" : "Saldo de seguidores no período"}
                  value={igPeriod?.netFollowers == null ? "—" : `${igPeriod.netFollowers >= 0 ? "+" : ""}${formatCount(igPeriod.netFollowers)}`}
                />
                <Stat label={isTotal ? "Views (total medido)" : "Views no período"} value={formatCount(igPeriod?.views)} trend={igPeriod?.views != null && igPeriod.viewsPrevious != null ? trendLabel(igPeriod.views, igPeriod.viewsPrevious) : undefined} />
                <Stat label={isTotal ? "Alcance (total medido)" : "Alcance no período"} value={formatCount(igPeriod?.reach)} />
                <Stat label={isTotal ? "Interações (total medido)" : "Interações no período"} value={formatCount(igPeriod?.interactions)} trend={igPeriod?.interactions != null && igPeriod.interactionsPrevious != null ? trendLabel(igPeriod.interactions, igPeriod.interactionsPrevious) : undefined} />
              </div>
            ) : (
              !instagram.error && <NotConnected label="Instagram" to="/marketing/instagram" />
            )}
          </CardContent>
        </Card>

        <Card>
          <BlockHeader icon={YoutubeIcon} title="YouTube" to="/marketing/youtube" linkLabel="Abrir aba" />
          <CardContent className="space-y-3">
            {youtube.error && <Notice text={youtube.error} />}
            {yt ? (
              <div className="grid grid-cols-2 gap-3">
                <Stat label="Inscritos" value={formatCount(yt.channel.subscribers)} sub={yt.channel.handle ?? yt.channel.title} />
                <Stat label={isTotal ? "Saldo de inscritos (total)" : "Saldo de inscritos no período"} value={`${yt.totals.subscribersNet >= 0 ? "+" : ""}${formatCount(yt.totals.subscribersNet)}`} />
                <Stat
                  label={isTotal ? "Views (total)" : "Views no período"}
                  value={formatCount(yt.totals.views)}
                  sub={isTotal ? `desde ${formatDateBR(yt.since)} (criação do canal)` : undefined}
                />
                <Stat label="Views totais do canal" value={formatCount(yt.channel.totalViews)} sub={`${formatCount(yt.channel.videoCount)} vídeos`} />
              </div>
            ) : (
              !youtube.error && <NotConnected label="YouTube" to="/marketing/youtube" />
            )}
          </CardContent>
        </Card>

        <Card>
          <BlockHeader icon={Megaphone} title="Meta Ads" to="/marketing/ads" linkLabel="Abrir aba" />
          <CardContent className="space-y-3">
            {metaAds.error && <Notice text={metaAds.error} />}
            {meta ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Stat label={isTotal ? "Gasto (total)" : "Gasto no período"} value={formatMoney(meta.totals.spend, meta.account?.currency ?? "BRL")} sub={meta.account?.name ?? undefined} />
                  <Stat label="Impressões" value={formatCount(meta.totals.impressions)} />
                  <Stat label="Cliques" value={formatCount(meta.totals.clicks)} />
                  <Stat
                    label="CTR / CPC"
                    value={`${meta.totals.ctr === null ? "—" : `${meta.totals.ctr.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`} · ${formatMoney(meta.totals.cpc, meta.account?.currency ?? "BRL")}`}
                  />
                </div>
                {isTotal && (
                  <p className="text-xs text-muted-foreground">
                    Período máximo da Meta (maximum): todo o histórico de anúncios da conta.
                  </p>
                )}
                {period === "7d" && (
                  <p className="text-xs text-muted-foreground">
                    A API de anúncios da Meta não entrega janela de 7 dias aqui — mostrando 30 dias.
                  </p>
                )}
              </>
            ) : (
              !metaAds.error && <NotConnected label="Meta Ads" to="/marketing/ads" />
            )}
          </CardContent>
        </Card>

        <Card>
          <BlockHeader icon={Search} title="Google Ads" to="/marketing/google-ads" linkLabel="Abrir aba" />
          <CardContent className="space-y-3">
            {googleAds.error && <Notice text={googleAds.error} />}
            {google ? (
              <>
              <div className="grid grid-cols-2 gap-3">
                <Stat label={isTotal ? "Gasto (total)" : "Gasto no período"} value={formatMoney(google.totals.cost, google.account.currency ?? "BRL")} sub={google.account.name ?? undefined} />
                <Stat label="Impressões" value={formatCount(google.totals.impressions)} />
                <Stat label="Cliques" value={formatCount(google.totals.clicks)} />
                <Stat
                  label="CTR / CPC"
                  value={`${google.totals.ctr === null ? "—" : `${(google.totals.ctr * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`} · ${formatMoney(google.totals.averageCpc, google.account.currency ?? "BRL")}`}
                />
              </div>
              {isTotal && (
                <p className="text-xs text-muted-foreground">
                  Desde o início da conta
                  {google.series[0]
                    ? ` (primeira entrega em ${formatDateBR(google.series[0].date)})`
                    : ""}
                  .
                </p>
              )}
              </>
            ) : (
              googleAdsConnected === false && <NotConnected label="Google Ads" to="/marketing/google-ads" />
            )}
          </CardContent>
        </Card>

        <Card>
          <BlockHeader icon={MessageCircle} title="WhatsApp" to="/clientes" linkLabel="Ver clientes" />
          <CardContent className="space-y-2">
            {base ? (
              <>
                <p className="text-sm">
                  <span className="font-bold">{formatCount(base.clientsWithPhone)}</span> de{" "}
                  {formatCount(base.totalClients)} clientes com telefone cadastrado — base
                  alcançável no WhatsApp.
                </p>
                <p className="text-xs text-muted-foreground">
                  Conversas e mensagens ainda não são registradas no sistema, então não há métrica
                  de WhatsApp para mostrar sem inventar.
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Carregando base…</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <BlockHeader icon={Music2} title="TikTok" to="/marketing/visao-geral" linkLabel="Em breve" />
          <CardContent>
            <p className="text-sm text-muted-foreground">
              TikTok — não conectado. Espaço reservado: quando o canal existir, seguidores e views
              entram aqui e nos totais somando plataformas.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Funil resumido */}
      <Card>
        <BlockHeader icon={Eye} title={isTotal ? "Funil resumido (total)" : "Funil resumido do período"} to="/marketing/instagram" linkLabel="Detalhes" />
        <CardContent className="space-y-3">
          <div className="space-y-2">
            {funnel.map((step) => (
              <div key={step.label}>
                <div className="flex items-baseline justify-between text-sm">
                  <span>{step.label}</span>
                  <span className="font-bold">{step.value === null ? "—" : formatCount(step.value)}</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${Math.max(1.5, ((step.value ?? 0) / funnelMax) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
            <div className="flex items-baseline justify-between text-sm">
              <span className="flex items-center gap-1.5">
                <Wallet className="h-3.5 w-3.5" /> Receita recebida
              </span>
              <span className="font-bold">{base ? formatMoney(base.revenue) : "—"}</span>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Leitura honesta: cada etapa é medida na sua fonte (plataformas e Noxus), mas ainda não
            há atribuição ligando uma view ou clique a um cliente específico. O funil mostra o
            tamanho de cada etapa no período, não uma conversão rastreada pessoa a pessoa.
          </p>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarCheck className="h-3.5 w-3.5" />
            <UserPlus className="h-3.5 w-3.5" />
            {isTotal ? "Total da base Noxus: " : "Período: "}
            {overview.data ? `${formatDateBR(overview.data.range.since)} a ${formatDateBR(overview.data.range.until)}` : "—"}
            {isTotal ? " (plataformas contam desde a data de cada bloco)" : ""}
            {loading ? " · atualizando…" : ""}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
