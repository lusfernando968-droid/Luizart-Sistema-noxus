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
  Eye,
  Heart,
  Link2,
  Loader2,
  MessageCircle,
  PlaySquare,
  RefreshCw,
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
import { formatCount, formatDateBR } from "@/lib/instagram";
import {
  disconnectYoutube,
  exchangeYoutubeCode,
  fetchYoutubeDashboard,
  fetchYoutubeStatus,
  isYoutubeDashboard,
  saveYoutubeCredentials,
  type YoutubeDashboard,
  type YoutubePeriod,
  type YoutubeStatus,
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
];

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
              ? `${dashboard.channel.handle ?? dashboard.channel.title} · últimos ${dashboard.periodDays} dias`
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

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
            <StatCard
              icon={Users}
              label="Inscritos"
              value={formatCount(dashboard.channel.subscribers)}
            />
            <StatCard
              icon={Eye}
              label="Views (total do canal)"
              value={formatCount(dashboard.channel.totalViews)}
            />
            <StatCard
              icon={PlaySquare}
              label="Vídeos publicados"
              value={formatCount(dashboard.channel.videoCount)}
            />
            <StatCard
              icon={Eye}
              label={`Views (${dashboard.periodDays} dias)`}
              value={formatCount(dashboard.totals.views)}
            />
            <StatCard
              icon={UserPlus}
              label={`Novos inscritos (${dashboard.periodDays} dias)`}
              value={formatCount(dashboard.totals.subscribersGained)}
            />
            <StatCard
              icon={Users}
              label={`Saldo de inscritos (${dashboard.periodDays} dias)`}
              value={`${dashboard.totals.subscribersNet >= 0 ? "+" : ""}${formatCount(dashboard.totals.subscribersNet)}`}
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
            <span className="text-xs text-muted-foreground">
              O Analytics do YouTube atrasa cerca de 2 dias nos últimos dias.
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Views por dia</CardTitle>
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
                    <YAxis tick={{ fontSize: 12 }} width={48} allowDecimals={false} />
                    <Tooltip
                      formatter={(value: number) => [formatCount(value), "Views"]}
                      labelFormatter={(value: string) => formatDateBR(value)}
                    />
                    <Bar dataKey="views" fill="hsl(var(--primary))" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  Inscritos (saldo acumulado no período)
                </CardTitle>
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
                      formatter={(value: number) => [
                        `${value >= 0 ? "+" : ""}${formatCount(value)}`,
                        "Saldo acumulado",
                      ]}
                      labelFormatter={(value: string) => formatDateBR(value)}
                    />
                    <Area
                      type="monotone"
                      dataKey="subscribersCumulative"
                      stroke="hsl(var(--primary))"
                      fill="hsl(var(--primary))"
                      fillOpacity={0.15}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Vídeos recentes</CardTitle>
            </CardHeader>
            <CardContent>
              {dashboard.videos.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhum vídeo encontrado no canal.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {dashboard.videos.map((video) => (
                    <li key={video.videoId} className="flex items-center gap-3 py-3">
                      {video.thumbnailUrl ? (
                        <img
                          src={video.thumbnailUrl}
                          alt=""
                          className="h-12 w-20 shrink-0 rounded-lg object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded-lg bg-muted">
                          <YoutubeIcon className="h-5 w-5 text-muted-foreground" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">{video.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatDateBR(video.publishedAt)}
                          {" · "}
                          <a
                            href={video.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary hover:underline"
                          >
                            ver no YouTube
                          </a>
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Eye className="h-3.5 w-3.5" />
                          {formatCount(video.views)}
                        </span>
                        <span className="hidden items-center gap-1 sm:flex">
                          <Heart className="h-3.5 w-3.5" />
                          {formatCount(video.likes)}
                        </span>
                        <span className="hidden items-center gap-1 sm:flex">
                          <MessageCircle className="h-3.5 w-3.5" />
                          {formatCount(video.comments)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <p className="text-xs text-muted-foreground">
            Atualizado em {formatDateBR(dashboard.fetchedAt)} · canal{" "}
            {dashboard.channel.title}
            {dashboard.channel.handle ? ` (${dashboard.channel.handle})` : ""}
          </p>
        </>
      )}
    </div>
  );
}
