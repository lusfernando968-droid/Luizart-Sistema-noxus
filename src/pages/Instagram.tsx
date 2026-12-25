import { useCallback, useEffect, useState } from "react";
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
  Bookmark,
  Eye,
  Heart,
  Instagram as InstagramIcon,
  Link2,
  Loader2,
  MessageCircle,
  MousePointerClick,
  RefreshCw,
  Share2,
  Unlink,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  connectInstagram,
  disconnectInstagram,
  fetchInstagramDashboard,
  fetchInstagramStatus,
  formatCount,
  formatDateBR,
  type BreakdownRow,
  type InstagramDashboard,
  type InstagramStatus,
} from "@/lib/instagram";

type ViewState =
  | { kind: "loading" }
  | { kind: "not-connected"; status: InstagramStatus }
  | { kind: "ready"; dashboard: InstagramDashboard }
  | { kind: "error"; message: string };

function StatCard({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Eye;
  label: string;
  value: number | null | undefined;
}) {
  return (
    <div className="stat-card">
      <div className="flex items-center gap-3">
        <div className="rounded-lg bg-muted p-2.5">
          <Icon className="h-5 w-5 text-foreground" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm text-muted-foreground truncate">{label}</p>
          <p className="text-lg sm:text-xl font-bold text-foreground truncate">
            {formatCount(value)}
          </p>
        </div>
      </div>
    </div>
  );
}

function BreakdownList({ title, rows }: { title: string; rows: BreakdownRow[] }) {
  const max = rows.reduce((acc, row) => Math.max(acc, row.value), 0);
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2.5">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Indisponível</p>
        ) : (
          rows.map((row) => (
            <div key={row.label} className="space-y-1">
              <div className="flex items-center justify-between text-sm">
                <span className="truncate pr-2">{row.label}</span>
                <span className="font-medium">{formatCount(row.value)}</span>
              </div>
              <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: max > 0 ? `${(row.value / max) * 100}%` : "0%" }}
                />
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

export default function Instagram() {
  const [state, setState] = useState<ViewState>({ kind: "loading" });
  const [tokenInput, setTokenInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);

  const load = useCallback(async (forceRefresh = false) => {
    setState((prev) => (prev.kind === "ready" ? prev : { kind: "loading" }));
    try {
      const status = await fetchInstagramStatus();
      if (!status.connected) {
        setState({ kind: "not-connected", status });
        return;
      }
      const dashboard = await fetchInstagramDashboard(forceRefresh);
      if (!("connected" in dashboard) || dashboard.connected !== true) {
        setState({ kind: "not-connected", status });
        return;
      }
      setState({ kind: "ready", dashboard });
    } catch (err) {
      setState({
        kind: "error",
        message:
          err instanceof Error
            ? err.message
            : "Erro ao carregar os dados do Instagram.",
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleConnect = async () => {
    if (!tokenInput.trim()) {
      toast.error("Cole o token gerado no painel da Meta.");
      return;
    }
    setBusy(true);
    try {
      const status = await connectInstagram(tokenInput.trim());
      setTokenInput("");
      toast.success(`Instagram conectado: @${status.username}`);
      await load(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao conectar.");
    } finally {
      setBusy(false);
    }
  };

  // Confirmação inline em dois passos (sem window.confirm, que pode ser
  // suprimido pelo navegador e fazer o clique não produzir efeito).
  const handleDisconnect = async () => {
    setBusy(true);
    try {
      const status = await disconnectInstagram();
      if (status.connected) {
        throw new Error(
          "O servidor respondeu que a conta continua conectada. Tente de novo."
        );
      }
      setConfirmingDisconnect(false);
      toast.success("Instagram desconectado.");
      setState({ kind: "not-connected", status });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao desconectar.");
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    setBusy(true);
    try {
      await load(true);
      toast.success("Dados atualizados.");
    } finally {
      setBusy(false);
    }
  };

  const dashboard = state.kind === "ready" ? state.dashboard : null;

  return (
    <div className="space-y-6">
      <div className="page-header flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Instagram</h1>
          <p className="page-subtitle">
            {dashboard
              ? `@${dashboard.username} · últimos ${dashboard.period.days} dias (${formatDateBR(dashboard.period.since)} a ${formatDateBR(dashboard.period.until)})`
              : "Dados da @luizzz.art direto da API do Instagram"}
          </p>
        </div>
        {dashboard && (
          <div className="flex gap-2">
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
                  Apaga a conexão e o histórico salvo.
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
          Carregando dados do Instagram...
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

      {state.kind === "not-connected" && (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <InstagramIcon className="h-5 w-5" />
              Conectar a @luizzz.art
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
              <li>
                Em <span className="font-medium text-foreground">developers.facebook.com</span>,
                abra o app <span className="font-medium text-foreground">Noxus Luizart</span> →
                Casos de uso → Personalizar →{" "}
                <span className="font-medium text-foreground">Configuração da API com login unificado</span>.
              </li>
              <li>
                No passo <span className="font-medium text-foreground">Gerar tokens de acesso</span>,
                clique em <span className="font-medium text-foreground">Gerar token</span> na linha da
                conta luizzz.art e copie o token.
              </li>
              <li>
                Cole o token aqui. É um token de usuário do sistema, sem expiração: fica guardado
                só no servidor e nunca aparece nesta tela.
              </li>
            </ol>
            <div className="space-y-2">
              <Label htmlFor="ig-token">Token do Instagram</Label>
              <Input
                id="ig-token"
                type="password"
                autoComplete="off"
                placeholder="Cole o token gerado na Meta"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
              />
            </div>
            <Button onClick={handleConnect} disabled={busy} className="gap-2 w-full sm:w-auto">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
              Conectar
            </Button>
          </CardContent>
        </Card>
      )}

      {dashboard && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
            <StatCard icon={Users} label="Seguidores" value={dashboard.profile.followersCount} />
            <StatCard icon={Eye} label="Views (30 dias)" value={dashboard.metrics.views} />
            <StatCard
              icon={Heart}
              label="Interações (30 dias)"
              value={dashboard.metrics.totalInteractions}
            />
            <StatCard
              icon={MousePointerClick}
              label="Toques no link"
              value={dashboard.metrics.profileLinksTaps}
            />
            <StatCard icon={Users} label="Contas alcançadas" value={dashboard.metrics.reach} />
            <StatCard
              icon={UserPlus}
              label="Novos seguidores"
              value={dashboard.metrics.follows}
            />
            <StatCard icon={Share2} label="Compartilhamentos" value={dashboard.metrics.shares} />
            <StatCard icon={Bookmark} label="Salvamentos" value={dashboard.metrics.saves} />
          </div>

          <p className="text-xs text-muted-foreground">
            Atualizado em {formatDateBR(dashboard.fetchedAt)}
            {dashboard.fromCache ? " (cache do dia)" : ""}
            {dashboard.tokenExpiresAt
              ? ` · token válido até ${formatDateBR(dashboard.tokenExpiresAt)}`
              : " · token sem expiração"}
            {dashboard.metrics.netFollowers !== null
              ? ` · saldo de seguidores no período: ${dashboard.metrics.netFollowers >= 0 ? "+" : ""}${formatCount(dashboard.metrics.netFollowers)}`
              : ""}
          </p>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Evolução (snapshots diários)</CardTitle>
              </CardHeader>
              <CardContent>
                {dashboard.history.length < 2 ? (
                  <p className="text-sm text-muted-foreground py-8 text-center">
                    O gráfico aparece conforme os dias forem sendo registrados.
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height={240}>
                    <AreaChart data={dashboard.history}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                      <XAxis
                        dataKey="date"
                        tickFormatter={(value: string) => formatDateBR(value).slice(0, 5)}
                        tick={{ fontSize: 12 }}
                      />
                      <YAxis tick={{ fontSize: 12 }} width={48} />
                      <Tooltip
                        labelFormatter={(value: string) => formatDateBR(value)}
                        formatter={(value: number, name: string) => [
                          formatCount(value),
                          name === "followers" ? "Seguidores" : "Views",
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="followers"
                        stroke="hsl(var(--primary))"
                        fill="hsl(var(--primary) / 0.15)"
                        connectNulls
                      />
                      <Area
                        type="monotone"
                        dataKey="views"
                        stroke="hsl(var(--muted-foreground))"
                        fill="hsl(var(--muted-foreground) / 0.1)"
                        connectNulls
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Views por formato</CardTitle>
              </CardHeader>
              <CardContent>
                {dashboard.viewsByFormat.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-8 text-center">Indisponível</p>
                ) : (
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={dashboard.viewsByFormat}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} width={48} />
                      <Tooltip formatter={(value: number) => [formatCount(value), "Views"]} />
                      <Bar dataKey="value" fill="hsl(var(--primary))" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <BreakdownList title="Público por cidade" rows={dashboard.demographics.city} />
            <BreakdownList title="Público por idade" rows={dashboard.demographics.age} />
            <BreakdownList title="Público por gênero" rows={dashboard.demographics.gender} />
          </div>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Top posts recentes</CardTitle>
            </CardHeader>
            <CardContent>
              {dashboard.topMedia.length === 0 ? (
                <p className="text-sm text-muted-foreground">Indisponível</p>
              ) : (
                <ul className="divide-y divide-border">
                  {dashboard.topMedia.map((media) => (
                    <li key={media.id} className="flex items-center gap-3 py-3">
                      {media.thumbnailUrl ? (
                        <img
                          src={media.thumbnailUrl}
                          alt=""
                          className="h-12 w-12 shrink-0 rounded-lg object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-muted">
                          <InstagramIcon className="h-5 w-5 text-muted-foreground" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">
                          {media.caption || media.productType || media.mediaType || "Publicação"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatDateBR(media.timestamp)}
                          {media.permalink ? (
                            <>
                              {" · "}
                              <a
                                href={media.permalink}
                                target="_blank"
                                rel="noreferrer"
                                className="text-primary hover:underline"
                              >
                                ver no Instagram
                              </a>
                            </>
                          ) : null}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Eye className="h-3.5 w-3.5" />
                          {formatCount(media.views)}
                        </span>
                        <span className="flex items-center gap-1">
                          <Heart className="h-3.5 w-3.5" />
                          {formatCount(media.likes)}
                        </span>
                        <span className="hidden items-center gap-1 sm:flex">
                          <MessageCircle className="h-3.5 w-3.5" />
                          {formatCount(media.comments)}
                        </span>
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
