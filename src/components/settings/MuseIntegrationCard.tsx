import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Activity,
  Play,
} from "lucide-react";

interface AuditLogEntry {
  id: string;
  key_prefix: string;
  transport: string;
  action: string;
  status_code: number;
  duration_ms: number;
  created_at: string;
}

interface StatusResponse {
  ok: boolean;
  key: {
    id: string;
    name: string;
    key_prefix: string;
    scopes: string[];
    rate_limit_per_min: number;
    last_used_at: string | null;
    created_at: string;
  };
  recent_audit_logs: AuditLogEntry[];
}

const SUPABASE_BASE_URL = (import.meta.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const API_BASE_URL = `${SUPABASE_BASE_URL}/functions/v1/luizart-muse-api`;
const MCP_ENDPOINT_URL = `${API_BASE_URL}/mcp`;
const BRIEFING_ENDPOINT_URL = `${API_BASE_URL}/briefing`;

export function MuseIntegrationCard() {
  const [apiToken, setApiToken] = useState("");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [loadingAction, setLoadingAction] = useState<"test" | "status" | "rotate" | null>(null);
  const [previewSummary, setPreviewSummary] = useState<string | null>(null);
  const [statusData, setStatusData] = useState<StatusResponse | null>(null);
  const [rotatedToken, setRotatedToken] = useState<string | null>(null);

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      toast.success(`${label} copiado!`);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      toast.error("Não foi possível copiar.");
    }
  };

  const requireToken = () => {
    const trimmed = apiToken.trim();
    if (!trimmed) {
      toast.error("Informe o token Bearer da API.");
      return null;
    }
    return trimmed;
  };

  const handleTestBriefing = async () => {
    const token = requireToken();
    if (!token) return;

    try {
      setLoadingAction("test");
      const res = await fetch(BRIEFING_ENDPOINT_URL, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      setPreviewSummary(data.human_summary_ptbr || JSON.stringify(data, null, 2));
      toast.success("Conexão validada!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao testar API.");
    } finally {
      setLoadingAction(null);
    }
  };

  const handleFetchStatus = async () => {
    const token = requireToken();
    if (!token) return;

    try {
      setLoadingAction("status");
      const res = await fetch(`${API_BASE_URL}/status`, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      setStatusData(data as StatusResponse);
      toast.success("Auditoria atualizada.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao consultar auditoria.");
    } finally {
      setLoadingAction(null);
    }
  };

  const handleRotateKey = async () => {
    const token = requireToken();
    if (!token) return;
    if (!window.confirm("Gerar nova chave e revogar a atual imediatamente?")) return;

    try {
      setLoadingAction("rotate");
      const res = await fetch(`${API_BASE_URL}/rotate-key`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      setRotatedToken(data.token);
      setApiToken(data.token);
      toast.success("Chave rotacionada!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao rotacionar chave.");
    } finally {
      setLoadingAction(null);
    }
  };

  return (
    <div className="bg-card rounded-xl border shadow-sm text-foreground overflow-hidden">
      <div className="p-4 sm:p-6 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-semibold text-foreground">
          <ShieldCheck className="w-5 h-5 text-primary shrink-0" />
          <span>API de Relatórios (Muse IA)</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">
            {statusData?.key?.scopes?.includes("write:agenda_checkout")
              ? "Leitura + Baixa/Agenda"
              : "Escopo Controlado"}
          </Badge>
          <Badge variant="outline">Zero PII</Badge>
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="muse-mcp-url">Endpoint MCP (Streamable HTTP)</Label>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                id="muse-mcp-url"
                value={MCP_ENDPOINT_URL}
                readOnly
                className="font-mono text-xs bg-muted/40"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => handleCopy("Endpoint MCP", MCP_ENDPOINT_URL)}
                className="w-full sm:w-auto shrink-0 gap-1.5"
              >
                {copiedField === "Endpoint MCP" ? (
                  <Check className="w-4 h-4 text-primary" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                Copiar
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="muse-rest-url">Endpoint REST (Resumo Diário)</Label>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                id="muse-rest-url"
                value={BRIEFING_ENDPOINT_URL}
                readOnly
                className="font-mono text-xs bg-muted/40"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => handleCopy("Endpoint REST", BRIEFING_ENDPOINT_URL)}
                className="w-full sm:w-auto shrink-0 gap-1.5"
              >
                {copiedField === "Endpoint REST" ? (
                  <Check className="w-4 h-4 text-primary" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                Copiar
              </Button>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="muse-token-input">Token Bearer</Label>
          <div className="flex flex-col lg:flex-row gap-2">
            <Input
              id="muse-token-input"
              type="password"
              autoComplete="off"
              placeholder="nlz_live_..."
              value={apiToken}
              onChange={(e) => setApiToken(e.target.value)}
              className="font-mono text-xs"
            />
            <div className="flex flex-col sm:flex-row gap-2 shrink-0">
              <Button
                type="button"
                onClick={handleTestBriefing}
                disabled={loadingAction !== null}
                className="w-full sm:w-auto gap-1.5"
              >
                <Play className="w-4 h-4" />
                {loadingAction === "test" ? "Testando..." : "Testar"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleFetchStatus}
                disabled={loadingAction !== null}
                className="w-full sm:w-auto gap-1.5"
              >
                <Activity className="w-4 h-4" />
                {loadingAction === "status" ? "Carregando..." : "Auditoria"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleRotateKey}
                disabled={loadingAction !== null}
                className="w-full sm:w-auto gap-1.5"
              >
                <RefreshCw className="w-4 h-4" />
                {loadingAction === "rotate" ? "Gerando..." : "Rotacionar Chave"}
              </Button>
            </div>
          </div>
        </div>

        {rotatedToken && (
          <div className="p-4 rounded-lg border border-primary/30 bg-primary/5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold flex items-center gap-1.5 text-primary">
                <KeyRound className="w-4 h-4" />
                Novo Token Gerado (Exibição Única)
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleCopy("Novo Token", rotatedToken)}
                className="gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                Copiar Token
              </Button>
            </div>
            <p className="font-mono text-xs break-all text-foreground">{rotatedToken}</p>
          </div>
        )}

        {previewSummary && (
          <div className="p-4 rounded-lg border bg-muted/30">
            <pre className="whitespace-pre-wrap font-sans text-xs sm:text-sm text-foreground leading-relaxed">
              {previewSummary}
            </pre>
          </div>
        )}

        {statusData && (
          <div className="space-y-3 pt-2 border-t">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">
                Chave ativa: <span className="font-mono">{statusData.key.key_prefix}</span> ({statusData.key.name})
              </span>
              <span className="text-muted-foreground">
                Limite: {statusData.key.rate_limit_per_min}/min
              </span>
            </div>

            {statusData.recent_audit_logs.length > 0 && (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {statusData.recent_audit_logs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 px-3 py-2 rounded-lg border bg-background text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge variant="outline" className="uppercase text-[10px]">
                        {log.transport}
                      </Badge>
                      <span className="font-mono truncate">{log.action}</span>
                    </div>
                    <div className="flex items-center gap-3 text-muted-foreground shrink-0">
                      <span className={log.status_code >= 400 ? "text-destructive font-semibold" : "text-foreground font-medium"}>
                        HTTP {log.status_code}
                      </span>
                      <span>{log.duration_ms}ms</span>
                      <span>
                        {new Date(log.created_at).toLocaleString("pt-BR")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
