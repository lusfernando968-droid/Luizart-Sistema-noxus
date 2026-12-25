import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Clock,
  Eye,
  Heart,
  Link2,
  Loader2,
  MessageCircle,
  MousePointerClick,
  PlaySquare,
  RefreshCw,
  Search,
  Share2,
  Unlink,
  UserPlus,
  Users,
  Youtube as YoutubeIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { formatCount, formatDateBR, formatPct } from "@/lib/instagram";
import {
  disconnectYoutube,
  exchangeYoutubeCode,
  fetchYoutubeDashboard,
  fetchYoutubeStatus,
  isYoutubeDashboard,
  saveYoutubeCredentials,
  type YoutubeBreakdownRow,
  type YoutubeDashboard,
  type YoutubePeriod,
  type YoutubeStatus,
  type YoutubeTrend,
} from "@/lib/youtube";

// Aba YouTube do setor Marketing: conexão com o projeto Google Cloud
// "Noxus Luizart" (ID do cliente, segredo e chave de API colados uma
// vez, guardados só no servidor), autorização OAuth do canal e
// dashboard com inscritos, views, vídeos recentes e gráficos do
// YouTube Analytics. Só proprietário (rota e Edge Function bloqueiam
// o assistente).

const PERIODS: { value: YoutubePeriod; label: string }[] = [
  { value: "7d", label: "7 dias" },
  { value: "30d", label: "30 dias" },
  { value: "90d", label: "90 dias" },
  { value: "12m", label: "12 meses" },
];

type YoutubeTab = "overview" | "videos" | "analytics";
type VideoSort = "recent" | "views" | "periodViews" | "likes" | "comments";

const VIDEO_SORTS: { value: VideoSort; label: string }[] = [
  { value: "recent", label: "Mais recentes" },
  { value: "periodViews", label: "Views no período" },
  { value: "views", label: "Mais vistos (total)" },
  { value: "likes", label: "Mais likes" },
  { value: "comments", label: "Mais comentários" },
];

function formatDuration(seconds: number | null): string {
  if (seconds === null) return "—";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const sec = seconds % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

function formatMinutes(minutes: number): string {
  if (minutes >= 60) {
    return `${(minutes / 60).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h`;
  }
  return `${formatCount(minutes)} min`;
}

function TrendCard({ trend, periodDays }: { trend: YoutubeTrend; periodDays: number }) {
  const pct = trend.changePct;
  const up = pct !== null && pct > 0;
  const down = pct !== null && pct < 0;
  return (
    <div className="stat-card">
      <p className="text-xs sm:text-sm text-muted-foreground truncate">
        {trend.label} · {periodDays}d vs {periodDays}d anteriores
      </p>
      <div className="flex items-baseline gap-2 flex-wrap">
        <p className="text-lg sm:text-xl font-bold text-foreground">
          {trend.key === "minutesWatched"
            ? formatMinutes(trend.current)
            : `${trend.key === "subscribersNet" && trend.current >= 0 ? "+" : ""}${formatCount(trend.current)}`}
        </p>
        <span
          className={
            up
              ? "text-sm font-medium text-emerald-600 dark:text-emerald-400"
              : down
                ? "text-sm font-medium text-destructive"
                : "text-sm text-muted-foreground"
          }
        >
          {pct === null ? "sem base anterior" : `${up ? "↑" : down ? "↓" : "→"} ${formatPct(pct)}`}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        anterior:{" "}
        {trend.key === "minutesWatched"
          ? formatMinutes(trend.previous)
          : formatCount(trend.previous)}
      </p>
    </div>
  );
}

function BreakdownCard({ title, rows }: { title: string; rows: YoutubeBreakdownRow[] }) {
  const max = Math.max(1, ...rows.map((row) => row.views));
  const total = rows.reduce((acc, row) => acc + row.views, 0);
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            A API não entregou esse dado no período.
          </p>
        ) : (
          <ul className="space-y-3">
            {rows.map((row) => (
              <li key={row.key}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate">{row.label}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {formatCount(row.views)} views
                    {total > 0 ? ` · ${formatPct((row.views / total) * 100)}` : ""}
                  </span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-muted">
                  <div
                    className="h-2 rounded-full bg-primary"
                    style={{ width: `${Math.max(2, (row.views / max) * 100)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

type ViewState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "setup"; status: YoutubeStatus }
  | { kind: "ready"; dashboard: YoutubeDashboard };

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

export default function YouTube() {
  const [state, setState] = useState<ViewState>({ kind: "loading" });
  const [period, setPeriod] = useState<YoutubePeriod>("30d");
  const [busy, setBusy] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [editingCredentials, setEditingCredentials] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [tab, setTab] = useState<YoutubeTab>("overview");
  const [videoSearch, setVideoSearch] = useState("");
  const [videoSort, setVideoSort] = useState<VideoSort>("recent");
  const callbackHandled = useRef(false);

  const load = useCallback(async (nextPeriod: YoutubePeriod) => {
    setState((prev) => (prev.kind === "ready" ? prev : { kind: "loading" }));
    try {
      const status = await fetchYoutubeStatus();
      if (!status.connected) {
        setState({ kind: "setup", status });
        return;
      }
      const data = await fetchYoutubeDashboard(nextPeriod);
      if (isYoutubeDashboard(data)) {
        setState({ kind: "ready", dashboard: data });
      } else {
        setState({ kind: "setup", status: data });
      }
    } catch (err) {
      setState({
        kind: "error",
        message:
          err instanceof Error
            ? err.message
            : "Erro ao carregar os dados do YouTube.",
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
      exchangeYoutubeCode(code ?? "", oauthState ?? "")
        .then((status) => {
          toast.success(
            status.channelTitle
              ? `YouTube conectado: ${status.channelTitle}`
              : "YouTube conectado."
          );
          return load(period);
        })
        .catch((err: unknown) => {
          const message =
            err instanceof Error ? err.message : "Falha ao autorizar o canal.";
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

  const handlePeriod = (next: YoutubePeriod) => {
    setPeriod(next);
    void load(next);
  };

  const handleSaveCredentials = async () => {
    if (!clientId.trim() || !clientSecret.trim() || !apiKey.trim()) {
      toast.error("Cole os três valores: ID do cliente, segredo e chave de API.");
      return;
    }
    setBusy(true);
    try {
      const status = await saveYoutubeCredentials({
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        apiKey: apiKey.trim(),
      });
      setClientId("");
      setClientSecret("");
      setApiKey("");
      setEditingCredentials(false);
      setAuthError(null);
      if (status.notice) toast.warning(status.notice);
      else toast.success("Credenciais salvas. Agora autoriza o canal.");
      setState({ kind: "setup", status });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao salvar.");
    } finally {
      setBusy(false);
    }
  };

  const handleAuthorize = (status: YoutubeStatus) => {
    if (!status.authUrl) {
      toast.error("URL de autorização indisponível. Recarregue a página.");
      return;
    }
    window.location.href = status.authUrl;
  };

  // Confirmação inline em dois passos (sem window.confirm, que pode ser
  // suprimido pelo navegador e fazer o clique não produzir efeito).
  const handleDisconnect = async () => {
    setBusy(true);
    try {
      const status = await disconnectYoutube();
      if (status.connected) {
        throw new Error(
          "O servidor respondeu que o canal continua conectado. Tente de novo."
        );
      }
      setConfirmingDisconnect(false);
      toast.success("YouTube desconectado.");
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

  const dashboard = state.kind === "ready" ? state.dashboard : null;
  const visibleVideos = useMemo(() => {
    const list = dashboard?.videos ?? [];
    const term = videoSearch.trim().toLowerCase();
    const filtered = term
      ? list.filter((video) => video.title.toLowerCase().includes(term))
      : [...list];
    const by = (get: (v: (typeof list)[number]) => number | null) =>
      filtered.sort((a, b) => (get(b) ?? -1) - (get(a) ?? -1));
    switch (videoSort) {
      case "views": return by((v) => v.views);
      case "periodViews": return by((v) => v.periodViews);
      case "likes": return by((v) => v.likes);
      case "comments": return by((v) => v.comments);
      default: return filtered;
    }
  }, [dashboard, videoSearch, videoSort]);
  const setupStatus = state.kind === "setup" ? state.status : null;
  const showCredentialForm =
    setupStatus !== null && (!setupStatus.configured || editingCredentials);

  return (
    <div className="space-y-6">
      <div className="page-header flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">YouTube</h1>
          <p className="page-subtitle">
            {dashboard
              ? `${dashboard.channel.handle ?? dashboard.channel.title} · ${dashboard.period === "12m" ? "últimos 12 meses" : `últimos ${dashboard.periodDays} dias`}`
              : "Canal Luiz Art Tattoo direto das APIs do YouTube"}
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
                  Apaga a autorização do canal (as credenciais ficam salvas).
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
          Carregando dados do YouTube...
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
          {showCredentialForm ? (
            <Card className="max-w-2xl">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <YoutubeIcon className="h-5 w-5" />
                  Conectar o canal do YouTube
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
                    <span className="font-medium text-foreground">Noxus Luizart</span>,
                    abra o cliente OAuth criado e copie o{" "}
                    <span className="font-medium text-foreground">ID do cliente</span> e
                    a{" "}
                    <span className="font-medium text-foreground">
                      chave secreta do cliente
                    </span>
                    .
                  </li>
                  <li>
                    Em APIs e serviços → Credenciais, copie a{" "}
                    <span className="font-medium text-foreground">chave de API</span>{" "}
                    restrita ao YouTube.
                  </li>
                  <li>
                    Cole os três valores aqui. Ficam guardados só no servidor e nunca
                    aparecem nesta tela. Depois é só clicar em Autorizar canal.
                  </li>
                </ol>
                <div className="space-y-2">
                  <Label htmlFor="yt-client-id">ID do cliente</Label>
                  <Input
                    id="yt-client-id"
                    autoComplete="off"
                    placeholder="Cole o ID do cliente (termina com .apps.googleusercontent.com)"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="yt-client-secret">Segredo do cliente</Label>
                  <Input
                    id="yt-client-secret"
                    type="password"
                    autoComplete="off"
                    placeholder="Cole a chave secreta do cliente (começa com GOCSPX-)"
                    value={clientSecret}
                    onChange={(e) => setClientSecret(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="yt-api-key">Chave de API</Label>
                  <Input
                    id="yt-api-key"
                    type="password"
                    autoComplete="off"
                    placeholder="Cole a chave de API restrita ao YouTube (começa com AIza)"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={handleSaveCredentials}
                    disabled={busy}
                    className="gap-2 w-full sm:w-auto"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Link2 className="h-4 w-4" />
                    )}
                    Salvar e conectar
                  </Button>
                  {editingCredentials && (
                    <Button
                      variant="ghost"
                      onClick={() => setEditingCredentials(false)}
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
                  <YoutubeIcon className="h-5 w-5" />
                  Credenciais salvas — falta autorizar o canal
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Clique em Autorizar canal, entre com a conta do canal{" "}
                  <span className="font-medium text-foreground">@Luizzzart</span> e
                  aceite as permissões de leitura (vídeos e analytics). Você volta
                  para esta tela já conectado.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={() => handleAuthorize(setupStatus)}
                    disabled={busy}
                    className="gap-2 w-full sm:w-auto"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Link2 className="h-4 w-4" />
                    )}
                    Autorizar canal
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => setEditingCredentials(true)}
                    disabled={busy}
                  >
                    Trocar credenciais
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

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["overview", "Visão geral"],
                ["videos", "Vídeos"],
                ["analytics", "Analíticos"],
              ] as [YoutubeTab, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setTab(value)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                  tab === value
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
            <span className="mx-1 hidden h-5 w-px bg-border sm:block" />
            {PERIODS.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => handlePeriod(item.value)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                  period === item.value
                    ? "bg-foreground text-background"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                {item.label}
              </button>
            ))}
            <span className="text-xs text-muted-foreground">
              O Analytics do YouTube atrasa cerca de 2 dias nos últimos dias.
            </span>
          </div>

          {tab === "overview" && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
                <StatCard icon={Users} label="Inscritos" value={formatCount(dashboard.channel.subscribers)} />
                <StatCard icon={Eye} label="Views (total do canal)" value={formatCount(dashboard.channel.totalViews)} />
                <StatCard icon={PlaySquare} label="Vídeos publicados" value={formatCount(dashboard.channel.videoCount)} />
                <StatCard icon={Eye} label={`Views (${dashboard.periodDays} dias)`} value={formatCount(dashboard.totals.views)} />
                <StatCard icon={Clock} label={`Tempo assistido (${dashboard.periodDays} dias)`} value={formatMinutes(dashboard.totals.minutesWatched)} />
                <StatCard icon={UserPlus} label={`Novos inscritos (${dashboard.periodDays} dias)`} value={formatCount(dashboard.totals.subscribersGained)} />
                <StatCard icon={Users} label={`Saldo de inscritos (${dashboard.periodDays} dias)`} value={`${dashboard.totals.subscribersNet >= 0 ? "+" : ""}${formatCount(dashboard.totals.subscribersNet)}`} />
                {dashboard.impressions && (
                  <StatCard
                    icon={MousePointerClick}
                    label={`Impressões · CTR ${dashboard.impressions.ctrPct !== null ? formatPct(dashboard.impressions.ctrPct) : "—"}`}
                    value={formatCount(dashboard.impressions.impressions)}
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
                {dashboard.trends.map((trend) => (
                  <TrendCard key={trend.key} trend={trend} periodDays={dashboard.periodDays} />
                ))}
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">
                      {dashboard.period === "12m" ? "Views por mês" : "Views por dia"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart data={dashboard.series}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                        <XAxis dataKey="date" tick={{ fontSize: 12 }} tickFormatter={(value: string) => (value.length === 7 ? value : formatDateBR(value).slice(0, 5))} minTickGap={24} />
                        <YAxis tick={{ fontSize: 12 }} width={48} allowDecimals={false} />
                        <Tooltip formatter={(value: number) => [formatCount(value), "Views"]} labelFormatter={(value: string) => (value.length === 7 ? value : formatDateBR(value))} />
                        <Bar dataKey="views" fill="hsl(var(--primary))" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Inscritos (saldo acumulado no período)</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ResponsiveContainer width="100%" height={240}>
                      <AreaChart data={dashboard.series}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                        <XAxis dataKey="date" tick={{ fontSize: 12 }} tickFormatter={(value: string) => (value.length === 7 ? value : formatDateBR(value).slice(0, 5))} minTickGap={24} />
                        <YAxis tick={{ fontSize: 12 }} width={48} allowDecimals={false} />
                        <Tooltip formatter={(value: number) => [`${value >= 0 ? "+" : ""}${formatCount(value)}`, "Saldo acumulado"]} labelFormatter={(value: string) => (value.length === 7 ? value : formatDateBR(value))} />
                        <Area type="monotone" dataKey="subscribersCumulative" stroke="hsl(var(--primary))" fill="hsl(var(--primary))" fillOpacity={0.15} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">
                      {dashboard.period === "12m" ? "Tempo assistido por mês (min)" : "Tempo assistido por dia (min)"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart data={dashboard.series}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                        <XAxis dataKey="date" tick={{ fontSize: 12 }} tickFormatter={(value: string) => (value.length === 7 ? value : formatDateBR(value).slice(0, 5))} minTickGap={24} />
                        <YAxis tick={{ fontSize: 12 }} width={48} allowDecimals={false} />
                        <Tooltip formatter={(value: number) => [formatMinutes(value), "Tempo assistido"]} labelFormatter={(value: string) => (value.length === 7 ? value : formatDateBR(value))} />
                        <Bar dataKey="minutesWatched" fill="hsl(var(--primary))" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Interações no período</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-3 text-sm">
                      <li className="flex items-center justify-between"><span className="flex items-center gap-2"><Heart className="h-4 w-4" /> Likes</span><span className="font-medium">{formatCount(dashboard.totals.likes)}</span></li>
                      <li className="flex items-center justify-between"><span className="flex items-center gap-2"><MessageCircle className="h-4 w-4" /> Comentários</span><span className="font-medium">{formatCount(dashboard.totals.comments)}</span></li>
                      <li className="flex items-center justify-between"><span className="flex items-center gap-2"><Share2 className="h-4 w-4" /> Compartilhamentos</span><span className="font-medium">{formatCount(dashboard.totals.shares)}</span></li>
                      <li className="flex items-center justify-between"><span className="flex items-center gap-2"><UserPlus className="h-4 w-4" /> Inscritos ganhos / perdidos</span><span className="font-medium">{formatCount(dashboard.totals.subscribersGained)} / {formatCount(dashboard.totals.subscribersLost)}</span></li>
                    </ul>
                  </CardContent>
                </Card>
              </div>
            </>
          )}

          {tab === "videos" && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  Vídeos ({visibleVideos.length} de {dashboard.videos.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={videoSearch}
                      onChange={(e) => setVideoSearch(e.target.value)}
                      placeholder="Buscar vídeo pelo título"
                      className="pl-9"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {VIDEO_SORTS.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => setVideoSort(item.value)}
                        className={cn(
                          "rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                          videoSort === item.value
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
                {visibleVideos.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhum vídeo encontrado.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {visibleVideos.map((video) => (
                      <li key={video.videoId} className="flex items-center gap-3 py-3">
                        {video.thumbnailUrl ? (
                          <img src={video.thumbnailUrl} alt="" className="h-12 w-20 shrink-0 rounded-lg object-cover" loading="lazy" />
                        ) : (
                          <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded-lg bg-muted">
                            <YoutubeIcon className="h-5 w-5 text-muted-foreground" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm">{video.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {formatDateBR(video.publishedAt)} · {formatDuration(video.durationSeconds)}
                            {" · "}
                            <a href={video.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">ver no YouTube</a>
                          </p>
                          {video.periodViews !== null && (
                            <p className="text-xs text-muted-foreground">
                              No período: {formatCount(video.periodViews)} views · {formatMinutes(video.periodMinutesWatched ?? 0)}
                              {video.periodSubscribersGained ? ` · +${formatCount(video.periodSubscribersGained)} inscritos` : ""}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1"><Eye className="h-3.5 w-3.5" />{formatCount(video.views)}</span>
                          <span className="hidden items-center gap-1 sm:flex"><Heart className="h-3.5 w-3.5" />{formatCount(video.likes)}</span>
                          <span className="hidden items-center gap-1 sm:flex"><MessageCircle className="h-3.5 w-3.5" />{formatCount(video.comments)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}

          {tab === "analytics" && (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <BreakdownCard title="Fontes de tráfego (views no período)" rows={dashboard.trafficSources} />
                <BreakdownCard title="Geografia (views no período)" rows={dashboard.countries} />
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Demografia (idade e gênero)</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {dashboard.demography.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        A API não entregou demografia no período (canais com poucas views costumam ficar sem esse dado).
                      </p>
                    ) : (
                      <ul className="space-y-2 text-sm">
                        {dashboard.demography.slice(0, 12).map((row) => (
                          <li key={`${row.ageGroup}-${row.gender}`} className="flex items-center justify-between gap-2">
                            <span>{row.ageGroup} anos · {row.gender}</span>
                            <span className="font-medium">{formatPct(row.viewerPercentage)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Histórico próprio — inscritos (snapshot diário)</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {dashboard.snapshots.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        Ainda sem snapshots: o primeiro é gravado ao abrir esta aba e o histórico cresce um ponto por dia.
                      </p>
                    ) : (
                      <ResponsiveContainer width="100%" height={240}>
                        <AreaChart data={dashboard.snapshots}>
                          <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                          <XAxis dataKey="date" tick={{ fontSize: 12 }} tickFormatter={(value: string) => formatDateBR(value).slice(0, 5)} minTickGap={24} />
                          <YAxis tick={{ fontSize: 12 }} width={56} allowDecimals={false} domain={["auto", "auto"]} />
                          <Tooltip formatter={(value: number) => [formatCount(value), "Inscritos"]} labelFormatter={(value: string) => formatDateBR(value)} />
                          <Area type="monotone" dataKey="subscribers" stroke="hsl(var(--primary))" fill="hsl(var(--primary))" fillOpacity={0.15} />
                        </AreaChart>
                      </ResponsiveContainer>
                    )}
                  </CardContent>
                </Card>
              </div>
            </>
          )}

          <p className="text-xs text-muted-foreground">
            Atualizado em {formatDateBR(dashboard.fetchedAt)} · canal {dashboard.channel.title}
            {dashboard.channel.handle ? ` (${dashboard.channel.handle})` : ""}
          </p>
        </>
      )}
    </div>
  );
}
