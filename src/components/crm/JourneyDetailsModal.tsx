import React from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { List, ClipboardList, Activity, Info, Phone, AlertCircle, CheckCircle, Zap, FileText } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { sessionRange, rangeLabel } from "@/lib/projectSessions";
import { anamnesisDocument, kindLabel, sendAnamnesisWhatsApp } from "@/lib/anamnese";
import { toast } from "sonner";

interface JourneyDetailsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  journey: any;
  client: any;
  anamnesis: any;
}

export function JourneyDetailsModal({ open, onOpenChange, journey, client, anamnesis }: JourneyDetailsModalProps) {
  if (!journey || !client) return null;

  const playbookData = journey.playbook_data || {};

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px] bg-background border-border max-h-[85vh] p-0 flex flex-col">
        <DialogHeader className="p-6 pb-4 border-b">
          <DialogTitle className="flex items-center justify-between text-xl">
            <div className="flex items-center gap-2">
              <List className="w-5 h-5 text-primary" />
              Detalhes do Projeto
            </div>
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>Voltar</Button>
          </DialogTitle>
          <div className="flex items-center gap-2 mt-2">
            <span className={`text-xs font-bold px-2.5 py-1 rounded-md border ${journey.status === 'Concluído' ? 'bg-primary/10 text-primary border-primary/20' : 'bg-primary/10 text-primary border-primary/20'}`}>
              {journey.status}
            </span>
            <span className="text-xs text-muted-foreground">
              Iniciado em {new Date(journey.created_at).toLocaleDateString()}
            </span>
          </div>
        </DialogHeader>

        <ScrollArea className="flex-1 p-6">
          <div className="space-y-6">
            
            {/* Informações da Jornada */}
            <div className="space-y-3">
              <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Info className="w-4 h-4 text-primary" />
                Dados do Projeto
              </h4>
              {playbookData.isLean || playbookData.is_lean ? (
                <div className="bg-muted/30 border p-4 rounded-xl space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold px-2 py-0.5 rounded bg-muted border text-muted-foreground">Jornada Enxuta (Bypass)</span>
                  </div>
                  {rangeLabel(sessionRange(playbookData)) && (
                    <p className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-primary/10 text-primary border border-primary/20 inline-block">
                      Estimativa: {rangeLabel(sessionRange(playbookData))} sessões{playbookData.status === 'Pausado' ? ' · Pausado' : ''}
                    </p>
                  )}
                  <div className="pt-1">
                    <p className="text-[10px] text-muted-foreground uppercase font-semibold mb-1 flex items-center gap-1">
                      <FileText className="w-3 h-3 text-muted-foreground" /> Resumo do Projeto
                    </p>
                    <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed p-3 rounded-lg bg-card border">
                      {playbookData.projectSummary || client?.notes || "Nenhuma descrição informada."}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-muted/30 p-4 rounded-xl border border-border/50">
                  <div>
                    <p className="text-[10px] text-muted-foreground font-semibold uppercase">Tipo de Projeto</p>
                    <p className="text-sm font-medium text-foreground">
                      {playbookData.projectType === 'unica' ? 'Sessão Única' : playbookData.projectType === 'multipla' ? 'Múltiplas Sessões' : 'Não definido'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-muted-foreground font-semibold uppercase">Horas Estimadas</p>
                    <p className="text-sm font-medium text-foreground">
                      {playbookData.estimatedHours ? `${playbookData.estimatedHours}h` : 'Não definido'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-muted-foreground font-semibold uppercase">Sessões (estimativa)</p>
                    <p className="text-sm font-medium text-foreground">
                      {rangeLabel(sessionRange(playbookData)) || 'Não definido'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Ficha de Anamnese */}
            <div className="space-y-3 pb-6">
              <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-primary" /> Ficha de Anamnese
              </h4>
              {!anamnesis?.status?.filled && !anamnesis?.current ? (
                <div className="bg-muted/10 border-2 border-dashed rounded-xl p-6 text-center text-muted-foreground space-y-3">
                  <AlertCircle className="w-6 h-6 mx-auto opacity-50" />
                  <p className="text-sm font-medium">Pendente: {kindLabel(anamnesis?.status?.required_kind)}</p>
                  <p className="text-xs">{anamnesis?.status?.reason || "Cliente ainda nao enviou a ficha."}</p>
                  <Button size="sm" variant="outline" onClick={async () => {
                    try { await sendAnamnesisWhatsApp({ clientId: client.id, clientName: client.name, phone: client.phone, journeyId: journey.id, projectLabel: playbookData.projectSummary, projectLocation: playbookData.tattooLocation }); }
                    catch (e: any) { toast.error(e.message || "Erro ao gerar link."); }
                  }}>Enviar link unico</Button>
                </div>
              ) : anamnesis.restricted ? (
                <div className="bg-card border rounded-xl p-4 space-y-2">
                  <p className="text-sm font-bold">{anamnesis.status?.due ? `Pendente: ${kindLabel(anamnesis.status.required_kind)}` : "Anamnese em dia"}</p>
                  <p className="text-xs text-muted-foreground">{anamnesis.status?.reason}. Detalhes de saude restritos ao Luiz; Gabriel ve apenas status/contato.</p>
                  <Button size="sm" variant="outline" onClick={async () => {
                    try { await sendAnamnesisWhatsApp({ clientId: client.id, clientName: client.name, phone: client.phone, journeyId: journey.id, projectLabel: playbookData.projectSummary, projectLocation: playbookData.tattooLocation }); }
                    catch (e: any) { toast.error(e.message || "Erro ao gerar link."); }
                  }}>Enviar link unico</Button>
                </div>
              ) : (() => {
                const a = anamnesis.current?.answers || {};
                const conditions = Array.isArray(a.conditions) ? a.conditions : [];
                return (
                <div className="bg-card border rounded-xl overflow-hidden shadow-sm">
                  <div className="p-4 bg-primary/5 border-b flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-xs text-primary font-bold flex items-center gap-1.5"><Activity className="w-4 h-4" />Saude (restrito ao Luiz)</p>
                    <span className="text-[11px] font-bold">{anamnesis.status?.due ? `Pendente: ${kindLabel(anamnesis.status.required_kind)}` : "Em dia"}</span>
                  </div>
                  <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div><p className="text-[10px] text-muted-foreground font-semibold uppercase">Nascimento / CPF</p><p>{a.birth_date || "-"} · {a.cpf ? `***.${String(a.cpf).slice(3,6)}.${String(a.cpf).slice(6,9)}-**` : "-"}</p></div>
                    <div><p className="text-[10px] text-muted-foreground font-semibold uppercase">Emergencia</p><p className="flex items-center gap-1"><Phone className="w-3 h-3" />{a.emergency_name || "-"} {a.emergency_phone || ""}</p></div>
                    <div className="sm:col-span-2"><p className="text-[10px] text-muted-foreground font-semibold uppercase">Condicoes</p><p>{conditions.length ? conditions.join(", ") : "Nenhuma marcada"}</p></div>
                    <div className="sm:col-span-2"><p className="text-[10px] text-muted-foreground font-semibold uppercase">Alergias</p><p className="p-2 bg-muted/30 rounded-lg">{a.has_allergies ? a.allergies : "Nao"}</p></div>
                    <div className="sm:col-span-2"><p className="text-[10px] text-muted-foreground font-semibold uppercase">Medicamentos</p><p className="p-2 bg-muted/30 rounded-lg">{a.uses_medication ? a.medications : "Nao"}</p></div>
                    {(a.other_health || a.changes_detail) && <div className="sm:col-span-2"><p className="text-[10px] text-muted-foreground font-semibold uppercase">Observacoes/mudancas</p><p className="p-2 bg-muted/30 rounded-lg whitespace-pre-wrap">{a.changes_detail || a.other_health}</p></div>}
                    <div className="sm:col-span-2 rounded-xl border border-primary/20 bg-primary/10 p-3">
                      <p className="text-xs font-bold text-primary flex items-center gap-1.5"><CheckCircle className="w-3.5 h-3.5" />Termo assinado · {a.terms_version || "versao antiga"}</p>
                      <p className="text-[11px] mt-1">{a.signed_at ? new Date(a.signed_at).toLocaleString("pt-BR") : ""}</p>
                      {a.content_hash && <p className="text-[10px] break-all mt-1">Hash SHA-256: {a.content_hash}</p>}
                    </div>
                    <div className="sm:col-span-2 space-y-2">
                      <p className="text-[10px] text-muted-foreground font-semibold uppercase">Historico imutavel de versoes</p>
                      {(anamnesis.versions || []).map((v: any) => (
                        <div key={v.id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-xs">
                          <span>v{v.version_number} · {kindLabel(v.kind)} · {new Date(v.created_at).toLocaleString("pt-BR")}</span>
                          {v.pdf_path && <Button size="sm" variant="outline" onClick={async () => {
                            try { const doc = await anamnesisDocument(v.id); window.open(doc.url, "_blank", "noopener,noreferrer"); }
                            catch (e: any) { toast.error(e.message || "Erro ao abrir PDF."); }
                          }}>PDF</Button>}
                        </div>
                      ))}
                      <Button size="sm" variant="outline" onClick={async () => {
                        try { await sendAnamnesisWhatsApp({ clientId: client.id, clientName: client.name, phone: client.phone, journeyId: journey.id, projectLabel: playbookData.projectSummary, projectLocation: playbookData.tattooLocation }); }
                        catch (e: any) { toast.error(e.message || "Erro ao gerar link."); }
                      }}>Enviar novo link (adendo/atualizacao)</Button>
                    </div>
                  </div>
                </div>);
              })()}
            </div>
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
