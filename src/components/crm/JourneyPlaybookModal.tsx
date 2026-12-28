import React, { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/lib/supabase";
import { sessionBadge, completedSessions } from "@/lib/projectSessions";
import { sendAnamnesisWhatsApp } from "@/lib/anamnese";
import { toast } from "sonner";
import { PlayCircle, MapPin, Ruler, Palette, User, ArrowRight, CheckCircle2, XCircle, Clock, CalendarClock, MessageCircle, Copy, Link as LinkIcon, Send, HeartPulse, Search, Star, Zap, FileText } from "lucide-react";

interface JourneyPlaybookModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: any | null;
  journeyId?: string;
  onSuccess: () => void;
  defaultLean?: boolean;
}

export function JourneyPlaybookModal({ open, onOpenChange, client, journeyId, onSuccess, defaultLean }: JourneyPlaybookModalProps) {
  const [submitting, setSubmitting] = useState(false);

  // Estados da Jornada Enxuta (Bypass)
  const [isLeanMode, setIsLeanMode] = useState(false);
  const [leanStatus, setLeanStatus] = useState<"Projeto em Andamento" | "Pausado" | "Concluído">("Projeto em Andamento");
  const [leanSummary, setLeanSummary] = useState("");

  // Formulário - Etapa 1: Orçamento
  const [tattooLocation, setTattooLocation] = useState("");
  const [tattooSize, setTattooSize] = useState("");
  const [tattooStyle, setTattooStyle] = useState("");
  
  // Decisão com base no Estilo
  const [decision, setDecision] = useState<"executar" | "repassar" | "recusar" | null>(null);
  const [studentName, setStudentName] = useState("");
  const [customStudentName, setCustomStudentName] = useState("");

  const [estimatedHours, setEstimatedHours] = useState("");

  const [sessionDate, setSessionDate] = useState("");
  const [sessionTime, setSessionTime] = useState("");
  const [sessionCount, setSessionCount] = useState("");
  const [sessionsMin, setSessionsMin] = useState("");
  const [sessionsMax, setSessionsMax] = useState("");

  const [clientAppointments, setClientAppointments] = useState<any[]>([]);
  const [loadingAppts, setLoadingAppts] = useState(false);

  const [projectType, setProjectType] = useState<"unica" | "multipla" | "">("");
  const [activeJourney, setActiveJourney] = useState<any>(null);
  const [partners, setPartners] = useState<any[]>([]);

  useEffect(() => {
    if (open && client?.id) {
      const fetchData = async () => {
        setLoadingAppts(true);
        // Fetch appointments
        const { data: appts } = await supabase
          .from("appointments")
          .select("*")
          .eq("client_id", client.id)
          .order("date", { ascending: false });
        setClientAppointments(appts || []);
        
        // Fetch current journey
        let query = supabase
          .from("journeys")
          .select("*")
          .eq("client_id", client.id)
          .order("created_at", { ascending: false })
          .limit(1);
          
        if (journeyId) {
          query = supabase
            .from("journeys")
            .select("*")
            .eq("id", journeyId)
            .limit(1);
        }
        
        const { data: journeys } = await query;
          
        if (journeys && journeys.length > 0) {
          const currentJ = journeys[0];
          setActiveJourney(currentJ);
          if (currentJ.playbook_data?.projectType) {
            setProjectType(currentJ.playbook_data.projectType);
          }
          const pd = currentJ.playbook_data || {};
          if (pd.sessionsMin != null) setSessionsMin(String(pd.sessionsMin));
          if (pd.sessionsMax != null) setSessionsMax(String(pd.sessionsMax));
          if (pd.sessionCount != null) setSessionCount(String(pd.sessionCount));
          if (pd.estimatedHours != null) setEstimatedHours(String(pd.estimatedHours));
          if (pd.tattooLocation) setTattooLocation(pd.tattooLocation);
          if (pd.tattooSize) setTattooSize(pd.tattooSize);
          if (pd.tattooStyle) setTattooStyle(pd.tattooStyle);
          const isLean = currentJ.playbook_data?.isLean || currentJ.playbook_data?.is_lean;
          if (isLean) {
            setIsLeanMode(true);
            setLeanSummary(currentJ.playbook_data?.projectSummary || client?.notes || "");
            setLeanStatus(currentJ.status === "Concluído" ? "Concluído" : (currentJ.status === "Pausado" || pd.status === "Pausado") ? "Pausado" : "Projeto em Andamento");
          } else {
            setIsLeanMode(defaultLean || false);
            setLeanSummary(client?.notes || "");
            setLeanStatus(client?.status === "Concluído" ? "Concluído" : "Projeto em Andamento");
          }
        } else {
          setIsLeanMode(defaultLean || false);
          setLeanSummary(client?.notes || "");
          setLeanStatus("Projeto em Andamento");
        }
        
        const { data: partnersData } = await supabase.from('partners').select('*').order('name');
        if (partnersData) setPartners(partnersData);

        setLoadingAppts(false);
      };
      fetchData();
    }
  }, [open, client?.id, journeyId, defaultLean]);

  if (!client) return null;

  const currentStatus = activeJourney ? activeJourney.status : client.status;
  
  const handleSendWhatsApp = (textToCopy: string) => {
    if (!client.phone) {
      toast.error("Cliente não tem número de WhatsApp cadastrado.");
      return;
    }
    const phone = client.phone.replace(/\D/g, "");
    const prefix = phone.length <= 11 ? "55" : "";
    const url = `https://wa.me/${prefix}${phone}?text=${encodeURIComponent(textToCopy)}`;
    openWhatsApp(url);
  };

  const handleApplyPlaybook = async () => {

    if (currentStatus === "Sessão Agendada") {
      setSubmitting(true);
      const nextStatus = projectType === "unica" ? "Pós-Tatuagem" : "Projeto em Andamento";
      const playbookLog = `[Playbook CRM - Sessão Realizada]\nAvançado para: ${nextStatus === 'Projeto em Andamento' ? 'Múltiplas Sessões' : nextStatus}\nData: ${new Date().toLocaleDateString()}\n------------------------`;
      const updatedNotes = client.notes ? `${playbookLog}\n\n${client.notes}` : playbookLog;

      const { error } = await supabase
        .from("clientes")
        .update({ status: nextStatus, notes: updatedNotes })
        .eq("id", client.id);

      if (error) {
        console.error(error);
        toast.error("Erro ao avançar etapa.");
      } else {
        if (activeJourney) {
          await supabase.from("journeys").update({ status: nextStatus }).eq("id", activeJourney.id);
        }
        toast.success(`Sessão realizada! Avançado para ${nextStatus}.`);
        onSuccess();
        onOpenChange(false);
      }
      setSubmitting(false);
      return;
    }

    if (currentStatus === "Onboarding") {
      if (!projectType) {
        toast.error("Selecione o tipo de projeto (Sessão Única ou Múltiplas Sessões).");
        return;
      }
      const rangeText = sessionsMin || sessionsMax ? `${sessionsMin || sessionsMax} a ${sessionsMax || sessionsMin}` : (sessionCount || "Não definido");
      const playbookLog = `[Playbook CRM - Onboarding]\nTipo: ${projectType === 'unica' ? 'Sessão Única' : 'Múltiplas Sessões'}\nHoras Estimadas: ${estimatedHours || "Não definido"}h\nSessões (estimativa): ${rangeText}\nMétodo de Trabalho Enviado.\nFicha de Anamnese Enviada.\nData: ${new Date().toLocaleDateString()}\n------------------------`;
      
      const updatedNotes = client.notes ? `${playbookLog}\n\n${client.notes}` : playbookLog;
      const { error: clientError } = await supabase
        .from("clientes")
        .update({ status: "Sessão Agendada", notes: updatedNotes })
        .eq("id", client.id);

      if (clientError) {
        console.error(clientError);
        toast.error("Erro ao aplicar playbook.");
        setSubmitting(false);
        return;
      }

      if (activeJourney) {
        const newPlaybookData = { ...(activeJourney.playbook_data || {}), projectType,
          estimatedHours: estimatedHours ? Number(estimatedHours) : null,
          sessionCount: sessionCount ? Number(sessionCount) : (sessionsMax ? Number(sessionsMax) : null),
          sessionsMin: sessionsMin ? Number(sessionsMin) : (sessionsMax ? Number(sessionsMax) : null),
          sessionsMax: sessionsMax ? Number(sessionsMax) : (sessionsMin ? Number(sessionsMin) : null) };
        await supabase
          .from("journeys")
          .update({ status: "Sessão Agendada", playbook_data: newPlaybookData })
          .eq("id", activeJourney.id);
      }

      toast.success("Onboarding concluído!");
      onSuccess();
      onOpenChange(false);
      setSubmitting(false);
      return;
    }

      if (!decision) {
      toast.error("Selecione uma decisão final para o Orçamento.");
      return;
    }
    if (decision === "repassar" && !studentName) {
      toast.error("Informe o nome do aluno/tatuador parceiro.");
      return;
    }
    if (decision === "repassar" && studentName === "Outro Parceiro/Aluno (Digitar)" && !customStudentName) {
      toast.error("Informe o nome do aluno/tatuador parceiro.");
      return;
    }

    try {
      setSubmitting(true);

      let targetStatus = currentStatus;
      let decisionText = "";

      if (decision === "executar") {
        targetStatus = "Onboarding";
        decisionText = "Estúdio vai executar o projeto.";
      } else if (decision === "repassar") {
        targetStatus = "Concluído";
        decisionText = `Repassado para Aluno/Parceiro: ${studentName === "Outro Parceiro/Aluno (Digitar)" ? customStudentName : studentName}`;
      } else if (decision === "recusar") {
        targetStatus = "Concluído";
        decisionText = "Trabalho Recusado.";
      }

      const playbookLog = `[Playbook CRM - Orçamento]\nLocal: ${tattooLocation}\nTamanho: ${tattooSize}\nEstilo: ${tattooStyle}\nDecisão: ${decisionText}\nData: ${new Date().toLocaleDateString()}\n------------------------`;

      const updatedNotes = client.notes ? `${playbookLog}\n\n${client.notes}` : playbookLog;

      // 1. Atualizar o cliente
      const { error: clientError } = await supabase
        .from("clientes")
        .update({
          status: targetStatus,
          notes: updatedNotes,
        })
        .eq("id", client.id);

      if (clientError) throw clientError;

      // 2. Atualizar a jornada do cliente ou criar uma nova se não existir
      const orcamentoData = { ...(activeJourney?.playbook_data || {}), tattooLocation, tattooSize, tattooStyle,
        sessionsMin: sessionsMin ? Number(sessionsMin) : null,
        sessionsMax: sessionsMax ? Number(sessionsMax) : null, updatedAt: new Date().toISOString() };
      if (activeJourney) {
        const { error: journeyError } = await supabase
          .from("journeys")
          .update({ status: targetStatus, playbook_data: orcamentoData })
          .eq("id", activeJourney.id);
        if (journeyError) console.log("Aviso ao atualizar jornada:", journeyError);
      } else {
        const { error: journeyError } = await supabase
          .from("journeys")
          .insert([{ client_id: client.id, status: targetStatus, playbook_data: orcamentoData }]);
        if (journeyError) console.log("Aviso ao criar jornada:", journeyError);
      }

      toast.success(`Etapa concluída! Cliente movido para ${targetStatus}.`);
      onSuccess();
      onOpenChange(false);
      resetState();
    } catch (error) {
      console.error(error);
      toast.error("Erro ao salvar playbook.");
    } finally {
      setSubmitting(false);
    }
  };

  const resetState = () => {
    setTattooLocation("");
    setTattooSize("");
    setTattooStyle("");
    setDecision(null);
    setStudentName("");
    setCustomStudentName("");
  };

  const handleSaveLeanJourney = async () => {
    try {
      setSubmitting(true);
      const updatedPlaybookData = {
        ...(activeJourney?.playbook_data || {}),
        isLean: true,
        projectSummary: leanSummary,
        sessionsMin: sessionsMin ? Number(sessionsMin) : null,
        sessionsMax: sessionsMax ? Number(sessionsMax) : null,
        sessionCount: sessionsMax ? Number(sessionsMax) : null,
        status: leanStatus,
        updatedAt: new Date().toISOString()
      };

      const leanLog = leanSummary ? `[Jornada Enxuta - ${leanStatus}]\n${leanSummary}\nAtualizado em: ${new Date().toLocaleDateString()}\n------------------------` : '';
      const updatedNotes = leanLog ? (client.notes ? `${leanLog}\n\n${client.notes}` : leanLog) : client.notes;

      // 1. Atualizar o cliente
      const { error: clientError } = await supabase
        .from("clientes")
        .update({
          status: leanStatus,
          notes: updatedNotes,
        })
        .eq("id", client.id);

      if (clientError) throw clientError;

      // 2. Atualizar ou criar a jornada
      if (activeJourney) {
        const { error: journeyError } = await supabase
          .from("journeys")
          .update({
            status: leanStatus,
            playbook_data: updatedPlaybookData,
            closed_at: leanStatus === "Concluído" ? new Date().toISOString() : null
          })
          .eq("id", activeJourney.id);
        if (journeyError) console.log("Aviso ao atualizar jornada:", journeyError);
      } else {
        const { error: journeyError } = await supabase
          .from("journeys")
          .insert([{
            client_id: client.id,
            status: leanStatus,
            playbook_data: updatedPlaybookData,
            closed_at: leanStatus === "Concluído" ? new Date().toISOString() : null
          }]);
        if (journeyError) console.log("Aviso ao criar jornada:", journeyError);
      }

      toast.success(`Jornada enxuta salva como ${leanStatus}!`);
      onSuccess();
      onOpenChange(false);
    } catch (error) {
      console.error(error);
      toast.error("Erro ao salvar jornada enxuta.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(val) => {
      onOpenChange(val);
      if (!val) resetState();
    }}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <PlayCircle className="w-5 h-5 text-primary" />
            Playbook CRM — {client.name}
          </DialogTitle>
        </DialogHeader>

        {/* Alternador de Modo: Jornada Enxuta (Bypass) */}
        <div className="p-3 rounded-xl border bg-muted/30 flex items-center justify-between gap-3 my-1">
          <div className="space-y-0.5">
            <Label htmlFor="lean-switch-modal" className="text-xs font-semibold text-foreground cursor-pointer">
              Jornada Enxuta (Bypass)
            </Label>
            <p className="text-xs text-muted-foreground">
              Pula as etapas detalhadas para clientes antigos ou fluxo direto
            </p>
          </div>
          <Switch
            id="lean-switch-modal"
            checked={isLeanMode}
            onCheckedChange={(checked) => setIsLeanMode(checked)}
          />
        </div>

        {isLeanMode ? (
          <div className="space-y-4 py-2 animate-in fade-in duration-200">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">Status do Projeto</Label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setLeanStatus("Projeto em Andamento")}
                  className={`h-11 px-3 rounded-lg border text-xs font-semibold transition-all ${
                    leanStatus === "Projeto em Andamento"
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-card text-muted-foreground hover:bg-muted/40 border-border"
                  }`}
                >
                  Em Andamento
                </button>

                <button
                  type="button"
                  onClick={() => setLeanStatus("Pausado")}
                  className={`h-11 px-3 rounded-lg border text-xs font-semibold transition-all ${
                    leanStatus === "Pausado"
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-card text-muted-foreground hover:bg-muted/40 border-border"
                  }`}
                >
                  Pausado
                </button>

                <button
                  type="button"
                  onClick={() => setLeanStatus("Concluído")}
                  className={`h-11 px-3 rounded-lg border text-xs font-semibold transition-all ${
                    leanStatus === "Concluído"
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-card text-muted-foreground hover:bg-muted/40 border-border"
                  }`}
                >
                  Concluído
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">Estimativa de sessões (de __ a __)</Label>
              <div className="grid grid-cols-2 gap-2">
                <Input type="number" min="0" inputMode="numeric" placeholder="Mín. ex: 5" value={sessionsMin} onChange={(e) => setSessionsMin(e.target.value)} className="h-10 text-sm" />
                <Input type="number" min="0" inputMode="numeric" placeholder="Máx. ex: 6" value={sessionsMax} onChange={(e) => setSessionsMax(e.target.value)} className="h-10 text-sm" />
              </div>
              <p className="text-[11px] text-muted-foreground">Projeto fechado: mesmo número nos dois. Em aberto: faixa, ex. 6 a 15.</p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-foreground">
                  Resumo & Contexto do Projeto
                </Label>
                <span className="text-[11px] text-muted-foreground">Opcional</span>
              </div>
              <Textarea
                rows={5}
                placeholder="Descreva o contexto do projeto (ex: Fechamento de braço oriental, faltam 2 sessões para finalização)..."
                value={leanSummary}
                onChange={(e) => setLeanSummary(e.target.value)}
                className="text-xs leading-relaxed resize-none rounded-lg"
              />
              <p className="text-[11px] text-muted-foreground">
                Esse resumo fica registrado no histórico do cliente e na jornada do CRM.
              </p>
            </div>

            <DialogFooter className="pt-3 gap-2">
              <Button variant="outline" className="h-11" onClick={() => onOpenChange(false)}>Cancelar</Button>
              <Button 
                onClick={handleSaveLeanJourney} 
                disabled={submitting}
                className="h-11 bg-primary text-primary-foreground font-bold shadow-sm"
              >
                {submitting ? "Salvando..." : "Salvar Jornada"}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>

        
          {currentStatus === "Orçamento" && (
<div className="space-y-4 py-2 animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-muted/30 border-transparent p-3 rounded-xl mb-4">
              <p className="text-sm font-semibold text-foreground">Etapa 1: Orçamento (Triagem)</p>
              <p className="text-xs text-muted-foreground mt-1">
                Colete as informações básicas da tatuagem para decidir se o projeto segue no estúdio.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-muted-foreground" /> Local do Corpo
              </Label>
              <Select value={tattooLocation} onValueChange={setTattooLocation}>
                <SelectTrigger className="h-10 text-sm">
                  <SelectValue placeholder="Selecione o local principal..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Antebraço">Antebraço</SelectItem>
                  <SelectItem value="Braço (Inteiro)">Braço (Inteiro)</SelectItem>
                  <SelectItem value="Braço (Parte Externa/Interna)">Braço (Parte Externa/Interna)</SelectItem>
                  <SelectItem value="Ombro">Ombro</SelectItem>
                  <SelectItem value="Costela">Costela</SelectItem>
                  <SelectItem value="Costas (Inteira)">Costas (Inteira)</SelectItem>
                  <SelectItem value="Costas (Superior/Avulsa)">Costas (Superior/Avulsa)</SelectItem>
                  <SelectItem value="Peito">Peito</SelectItem>
                  <SelectItem value="Barriga">Barriga</SelectItem>
                  <SelectItem value="Perna (Inteira)">Perna (Inteira)</SelectItem>
                  <SelectItem value="Panturrilha">Panturrilha</SelectItem>
                  <SelectItem value="Coxa">Coxa</SelectItem>
                  <SelectItem value="Mão">Mão</SelectItem>
                  <SelectItem value="Pescoço">Pescoço</SelectItem>
                  <SelectItem value="Vários Locais">Vários Locais</SelectItem>
                  <SelectItem value="Outro">Outro</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <Ruler className="w-3.5 h-3.5 text-muted-foreground" /> Tamanho (Aproximado)
              </Label>
              <Select value={tattooSize} onValueChange={setTattooSize}>
                <SelectTrigger className="h-10 text-sm">
                  <SelectValue placeholder="Selecione o tamanho..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Micro/Minimalista (Até 5cm)">Micro/Minimalista (Até 5cm)</SelectItem>
                  <SelectItem value="Pequena (5 a 10cm)">Pequena (5 a 10cm)</SelectItem>
                  <SelectItem value="Média (10 a 20cm)">Média (10 a 20cm)</SelectItem>
                  <SelectItem value="Grande (20 a 30cm)">Grande (20 a 30cm)</SelectItem>
                  <SelectItem value="Fechamento Parcial (Ex: Meio Braço)">Fechamento Parcial (Ex: Meio Braço)</SelectItem>
                  <SelectItem value="Fechamento Completo">Fechamento Completo</SelectItem>
                  <SelectItem value="Projeto Especial/Múltiplos">Projeto Especial/Múltiplos</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-muted-foreground" /> Estilo da Tatuagem
              </Label>
              <Select value={tattooStyle} onValueChange={setTattooStyle}>
                <SelectTrigger className="h-10 text-sm">
                  <SelectValue placeholder="Selecione o estilo..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Realismo">Realismo</SelectItem>
                  <SelectItem value="Blackwork">Blackwork</SelectItem>
                  <SelectItem value="Fineline">Fineline</SelectItem>
                  <SelectItem value="Old School / Tradicional">Old School / Tradicional</SelectItem>
                  <SelectItem value="Oriental">Oriental</SelectItem>
                  <SelectItem value="Aquarela">Aquarela</SelectItem>
                  <SelectItem value="Outro (Não é o foco)">Outro Estilo (Especial/Diferente)</SelectItem>
                </SelectContent>
              </Select>
            </div>

<div className="mt-4 pt-4 border-t space-y-4">
          <div className="space-y-4 py-2 animate-in slide-in-from-right-4 duration-200">
             <div className="bg-muted/30 border-transparent p-3 rounded-xl mb-4">
              <p className="text-sm font-semibold text-foreground">Tomada de Decisão do Orçamento</p>
              <p className="text-xs text-muted-foreground mt-1">
                Com base no estilo <strong>({tattooStyle})</strong>, qual é o destino deste projeto?
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <div
                onClick={() => setDecision("executar")}
                className={`p-2.5 rounded-lg border cursor-pointer transition-all flex items-center gap-3 ${
                  decision === "executar" ? "border-primary bg-primary/5 ring-1 ring-primary/20 shadow-sm" : "bg-card hover:bg-accent/40 border-border"
                }`}
              >
                <div className="text-primary/70"><CheckCircle2 className="w-5 h-5" /></div>
                <div>
                  <p className="text-sm font-bold text-foreground">Vou Executar no Estúdio</p>
                  <p className="text-xs text-muted-foreground leading-tight">Estilo dentro do nosso padrão.</p>
                </div>
              </div>

              <div
                onClick={() => setDecision("repassar")}
                className={`p-2.5 rounded-lg border cursor-pointer transition-all flex items-center gap-3 ${
                  decision === "repassar" ? "border-primary bg-primary/5 ring-1 ring-primary/20 shadow-sm" : "bg-card hover:bg-accent/40 border-border"
                }`}
              >
                <div className="text-primary/70"><User className="w-5 h-5" /></div>
                <div>
                  <p className="text-sm font-bold text-foreground">Repassar para Aluno/Parceiro</p>
                  <p className="text-xs text-muted-foreground leading-tight">Não é nosso foco. Transferir lead.</p>
                </div>
              </div>

              <div
                onClick={() => setDecision("recusar")}
                className={`p-2.5 rounded-lg border cursor-pointer transition-all flex items-center gap-3 ${
                  decision === "recusar" ? "border-primary bg-primary/5 ring-1 ring-primary/20 shadow-sm" : "bg-card hover:bg-accent/40 border-border"
                }`}
              >
                <div className="text-primary/70"><XCircle className="w-5 h-5" /></div>
                <div>
                  <p className="text-sm font-bold text-foreground">Recusar Trabalho</p>
                  <p className="text-xs text-muted-foreground leading-tight">Encerrar a jornada deste cliente aqui.</p>
                </div>
              </div>
            </div>

            {decision === "repassar" && (
              <div className="bg-primary/5 border border-primary/20 p-4 rounded-xl space-y-4 mt-3 shadow-sm animate-in slide-in-from-top-2 duration-300">
                <div className="space-y-2">
                  <Label className="text-sm font-bold flex items-center gap-2 text-primary/90">
                    <User className="w-4 h-4" /> 
                    Para qual parceiro enviar?
                  </Label>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Este cliente será finalizado no seu funil e a jornada será transferida para o responsável abaixo.
                  </p>
                  
                  <div className="pt-2">
                    <Select value={studentName} onValueChange={setStudentName}>
                      <SelectTrigger className="h-11 text-sm bg-card border-border shadow-sm rounded-lg">
                        <SelectValue placeholder="Selecione o tatuador parceiro..." />
                      </SelectTrigger>
                      <SelectContent>
                        {partners.map(p => (
                          <SelectItem key={p.id} value={`${p.name} (${p.style})`}>
                            {p.name} ({p.style})
                          </SelectItem>
                        ))}
                        <SelectItem value="Outro Parceiro/Aluno (Digitar)">Outro Parceiro/Aluno (Digitar...)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {studentName === "Outro Parceiro/Aluno (Digitar)" && (
                  <div className="space-y-2 animate-in fade-in pt-2 border-t border-primary/10">
                    <Label className="text-xs font-semibold text-foreground">Nome do Novo Parceiro</Label>
                    <Input
                      placeholder="Ex: Marcos (Aquarela)..."
                      className="h-11 text-sm bg-card border-border shadow-sm rounded-lg"
                      value={customStudentName}
                      onChange={(e) => setCustomStudentName(e.target.value)}
                    />
                  </div>
                )}
              </div>
            )}

            <DialogFooter className="pt-4">
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
              <Button onClick={handleApplyPlaybook} disabled={submitting || !decision} className="bg-primary text-primary-foreground font-bold">
                {submitting ? "Processando..." : "Confirmar e Mover"}
              </Button>
            </DialogFooter>
          </div>
          </div>
          </div>
        )}

      {/* ONBOARDING RENDER */}
      {currentStatus === "Onboarding" && (
        <div className="space-y-4 py-2 animate-in fade-in zoom-in-95 duration-200">
          <div className="bg-muted/30 border-transparent p-3 rounded-xl mb-4">
            <p className="text-sm font-semibold text-foreground">Etapa 2: Onboarding</p>
            <p className="text-xs text-muted-foreground mt-1">
              Apresente o método de trabalho, alinhe as sessões e envie a ficha de anamnese.
            </p>
          </div>

          <div className="space-y-1.5 mb-4">
            <Label className="text-xs font-semibold text-foreground">Tipo de Projeto</Label>
            <Select value={projectType} onValueChange={(val: any) => setProjectType(val)}>
              <SelectTrigger className="h-10 text-sm">
                <SelectValue placeholder="Selecione o tipo de projeto..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unica">Sessão Única (Vai direto para Pós-Tattoo)</SelectItem>
                <SelectItem value="multipla">Múltiplas Sessões (Loop de Sessões)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-muted-foreground" /> Horas Estimadas
              </Label>
              <Input
                type="number"
                min="0"
                placeholder="Ex: 10"
                value={estimatedHours}
                onChange={(e) => {
                  const val = e.target.value;
                  setEstimatedHours(val);
                  if (val && !isNaN(Number(val))) {
                    const hours = Math.max(0, parseFloat(val));
                    const calculatedSessions = Math.ceil(hours / 2.5);
                    setSessionCount(calculatedSessions.toString());
                  } else {
                    setSessionCount("");
                  }
                }}
                className="h-9 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-muted-foreground" /> Qtd. de Sessões
              </Label>
              <Input
                type="number"
                min="0"
                placeholder="Ex: 2"
                value={sessionCount}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "") {
                    setSessionCount("");
                  } else {
                    setSessionCount(Math.max(0, Number(val)).toString());
                  }
                }}
                className="h-9 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-foreground">Estimativa de sessões (de __ a __)</Label>
            <div className="grid grid-cols-2 gap-2">
              <Input type="number" min="0" inputMode="numeric" placeholder="Mín. ex: 5" value={sessionsMin} onChange={(e) => setSessionsMin(e.target.value)} className="h-10 text-sm" />
              <Input type="number" min="0" inputMode="numeric" placeholder="Máx. ex: 6" value={sessionsMax} onChange={(e) => setSessionsMax(e.target.value)} className="h-10 text-sm" />
            </div>
          </div>

          <div className="mt-4 pt-4 border-t space-y-3">
            <p className="text-sm font-semibold text-foreground">Mensagens Prontas (WhatsApp)</p>
            
            <div className="space-y-2">
              <Button
                variant="outline"
                className="w-full justify-between h-auto p-3 bg-card hover:bg-accent/40 border-border text-left"
                onClick={() => handleSendWhatsApp(`Olá! Que legal que vamos fazer esse projeto juntos.\n\nNosso método de trabalho funciona por sessões focadas para garantir o melhor resultado na sua pele e uma boa cicatrização.\nCada sessão tem um tempo de duração e precisamos respeitar os intervalos.`)}
              >
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-bold flex items-center gap-2"><MessageCircle className="w-4 h-4 text-primary" /> 1. Método de Trabalho</span>
                  <span className="text-xs text-muted-foreground font-normal whitespace-normal line-clamp-1">Explicação básica sobre sessões e intervalos...</span>
                </div>
                <Send className="w-4 h-4 text-primary shrink-0" />
              </Button>

              <Button
                variant="outline"
                className="w-full justify-between h-auto p-3 bg-card hover:bg-accent/40 border-border text-left"
                onClick={() => handleSendWhatsApp(estimatedHours && (sessionsMin || sessionCount) ? `Para o seu projeto, estimo aproximadamente ${estimatedHours} horas de trabalho no total.\n\nPodemos dividir isso em ${sessionsMin && sessionsMax && sessionsMin !== sessionsMax ? `${sessionsMin} a ${sessionsMax}` : (sessionCount || sessionsMax)} sessões. O intervalo ideal entre elas é de 15 dias para a pele respirar.\nVamos agendar a primeira?` : `Para o seu projeto, vamos alinhando a quantidade de sessões e horas de trabalho com calma.\n\nO intervalo ideal entre sessões é de 15 dias para a pele respirar.\nVamos agendar a primeira?`)}
              >
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-bold flex items-center gap-2"><Clock className="w-4 h-4 text-primary" /> 2. Tempo e Sessões</span>
                  <span className="text-xs text-muted-foreground font-normal whitespace-normal line-clamp-1">Estimativa de horas e divisão (usa os dados acima)...</span>
                </div>
                <Send className="w-4 h-4 text-primary shrink-0" />
              </Button>

              <Button
                variant="outline"
                className="w-full justify-between h-auto p-3 bg-card hover:bg-accent/40 border-border text-left"
                onClick={async () => {
                  try { await sendAnamnesisWhatsApp({ clientId: client.id, clientName: client.name, phone: client.phone, journeyId: activeJourney?.id, projectLabel: leanSummary || activeJourney?.playbook_data?.projectSummary, projectLocation: tattooLocation }); }
                  catch (e: any) { toast.error(e.message || "Erro ao gerar link de anamnese."); }
                }}
              >
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-bold flex items-center gap-2"><LinkIcon className="w-4 h-4 text-primary" /> 3. Ficha de Anamnese</span>
                  <span className="text-xs text-muted-foreground font-normal whitespace-normal line-clamp-1">Link para cadastro de saúde do cliente...</span>
                </div>
                <Send className="w-4 h-4 text-primary shrink-0" />
              </Button>
            </div>
          </div>

          <DialogFooter className="pt-4 border-t mt-4">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button onClick={handleApplyPlaybook} disabled={submitting} className="bg-primary text-primary-foreground font-bold">
              {submitting ? "Processando..." : "Concluir Onboarding"}
            </Button>
          </DialogFooter>
        </div>
      )}


      {/* SESSÃO AGENDADA RENDER */}
      {currentStatus === "Sessão Agendada" && (
        <div className="space-y-4 py-2 animate-in fade-in zoom-in-95 duration-200">
          <div className="bg-muted/30 border-transparent p-3 rounded-xl mb-4">
            <p className="text-sm font-semibold text-foreground">Etapa 3: Sessão Agendada</p>
            <p className="text-xs text-muted-foreground mt-1">
              Acompanhe os agendamentos do cliente e envie lembretes via WhatsApp.
            </p>
          </div>

          <div className="space-y-1.5 mb-4">
            <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              Tipo de Projeto (Roteamento)
            </Label>
            <Select value={projectType} onValueChange={(val: any) => setProjectType(val)}>
              <SelectTrigger className="h-10 text-sm">
                <SelectValue placeholder="Selecione o tipo de projeto..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unica">Sessão Única (Vai direto para Pós-Tattoo)</SelectItem>
                <SelectItem value="multipla">Múltiplas Sessões (Loop de Sessões)</SelectItem>
              </SelectContent>
            </Select>
            {!projectType && (
              <p className="text-[10px] text-destructive mt-1">* Obrigatório para avançar de etapa.</p>
            )}
          </div>

          {/* Agendamentos existentes */}
          {loadingAppts ? (
            <p className="text-xs text-center text-muted-foreground py-2">Carregando agendamentos...</p>
          ) : clientAppointments.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-primary" /> Sessões Agendadas
              </p>
              {clientAppointments.map((appt) => (
                <div key={appt.id} className="flex items-center justify-between p-2.5 rounded-lg border bg-accent/10 hover:bg-accent/20 transition-colors">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-primary" />
                    <div>
                      <p className="text-sm font-bold text-foreground">
                        {appt.date ? appt.date.split('-').reverse().join('/') : '—'}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {appt.start_time || '—'} — {appt.end_time || '—'}
                      </p>
                    </div>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                    appt.status === 'Confirmado' ? 'bg-primary/10 text-primary border-primary/20' :
                    appt.status === 'Cancelado' ? 'bg-red-500/10 text-red-600 border-red-500/20' :
                    'bg-primary/10 text-primary border-primary/20'
                  }`}>
                    {appt.status || 'Agendado'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-center text-muted-foreground border-2 border-dashed rounded-lg p-3">
              Nenhum agendamento registrado. Agende pela <strong>Agenda</strong>.
            </p>
          )}

          <div className="mt-4 pt-4 border-t space-y-3">
            <p className="text-sm font-semibold text-foreground">Avisos e Lembretes (WhatsApp)</p>
            
            <div className="space-y-2">
              <Button
                variant="outline"
                className="w-full justify-between h-auto p-3 bg-card hover:bg-accent/40 border-border text-left"
                onClick={() => {
                  const nextAppt = clientAppointments.find(a => a.status !== 'Cancelado' && a.status !== 'Concluído');
                  const dateStr = nextAppt?.date ? nextAppt.date.split('-').reverse().join('/') : "[DATA]";
                  const timeStr = nextAppt?.start_time || "[HORÁRIO]";
                  handleSendWhatsApp(`Olá! Passando para te lembrar que nossa sessão de tatuagem será semana que vem, dia ${dateStr} às ${timeStr}!\n\nNão agende nada nesse dia e se prepare com antecedência.`);
                }}
              >
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-bold flex items-center gap-2"><MessageCircle className="w-4 h-4 text-primary" /> Lembrete: 1 Semana Antes</span>
                  <span className="text-xs text-muted-foreground font-normal whitespace-normal line-clamp-1">Mensagem para 7 dias antes da sessão.</span>
                </div>
                <Send className="w-4 h-4 text-primary shrink-0" />
              </Button>

              <Button
                variant="outline"
                className="w-full justify-between h-auto p-3 bg-card hover:bg-accent/40 border-border text-left"
                onClick={() => {
                  const nextAppt = clientAppointments.find(a => a.status !== 'Cancelado' && a.status !== 'Concluído');
                  const dateStr = nextAppt?.date ? nextAppt.date.split('-').reverse().join('/') : "[DATA]";
                  const timeStr = nextAppt?.start_time || "[HORÁRIO]";
                  handleSendWhatsApp(`Olá! Nossa sessão é amanhã, dia ${dateStr} às ${timeStr}!\n\nVenha bem alimentado(a), hidratado(a) e use roupas confortáveis. Até lá!`);
                }}
              >
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-bold flex items-center gap-2"><Clock className="w-4 h-4 text-primary" /> Confirmação: 1 Dia Antes</span>
                  <span className="text-xs text-muted-foreground font-normal whitespace-normal line-clamp-1">Mensagem final de véspera.</span>
                </div>
                <Send className="w-4 h-4 text-primary shrink-0" />
              </Button>
            </div>
          </div>

          <DialogFooter className="pt-4 border-t mt-4">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
            <Button onClick={handleApplyPlaybook} disabled={submitting || !projectType} className="bg-primary text-primary-foreground font-bold">
              {submitting ? "Processando..." : "Sessão Realizada (Avançar Etapa)"}
            </Button>
          </DialogFooter>
        </div>
      )}

      {/* PROJETO EM ANDAMENTO (MÚLTIPLAS SESSÕES) */}
      {currentStatus === "Projeto em Andamento" && (
        <div className="space-y-4 py-2 animate-in fade-in zoom-in-95 duration-200">
          <div className="bg-muted/30 border-transparent p-3 rounded-xl mb-4">
            <p className="text-sm font-semibold text-foreground">Etapa 4: Múltiplas Sessões</p>
            <p className="text-xs text-muted-foreground mt-1">
              Gerencie o andamento do projeto. Acompanhe os agendamentos já registrados.
            </p>
          </div>

          {(() => { const b = sessionBadge(activeJourney?.playbook_data, completedSessions(clientAppointments, activeJourney)); return b ? (
            <p className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-primary/10 text-primary border border-primary/20 inline-block">{b} sessões</p>
          ) : null; })()}

          {/* Agendamentos existentes */}
          {loadingAppts ? (
            <p className="text-xs text-center text-muted-foreground py-2">Carregando sessões...</p>
          ) : clientAppointments.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-primary" /> Sessões do Projeto
              </p>
              {clientAppointments.map((appt, i) => (
                <div key={appt.id} className="flex items-center justify-between p-2.5 rounded-lg border bg-accent/10 hover:bg-accent/20 transition-colors">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-primary" />
                    <div>
                      <p className="text-sm font-bold text-foreground">
                        Sessão {clientAppointments.length - i} • {appt.date ? appt.date.split('-').reverse().join('/') : '—'}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {appt.start_time || '—'} — {appt.end_time || '—'}
                      </p>
                    </div>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                    appt.status === 'Confirmado' ? 'bg-primary/10 text-primary border-primary/20' :
                    appt.status === 'Cancelado' ? 'bg-red-500/10 text-red-600 border-red-500/20' :
                    'bg-primary/10 text-primary border-primary/20'
                  }`}>
                    {appt.status || 'Agendado'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-center text-muted-foreground border-2 border-dashed rounded-lg p-3">
              Nenhum agendamento registrado. Agende as sessões pela <strong>Agenda</strong>.
            </p>
          )}

          <DialogFooter className="pt-4 border-t mt-4 flex justify-between">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
            <Button 
              onClick={async () => {
                setSubmitting(true);
                const nextStatus = "Pós-Tatuagem";
                const playbookLog = `[Playbook CRM - Projeto Concluído]\nTodas as sessões realizadas.\nAvançado para: ${nextStatus}\nData: ${new Date().toLocaleDateString()}\n------------------------`;
                const updatedNotes = client.notes ? `${playbookLog}\n\n${client.notes}` : playbookLog;
                const { error } = await supabase.from("clientes").update({ status: nextStatus, notes: updatedNotes }).eq("id", client.id);
                if (activeJourney) {
                  await supabase.from("journeys").update({ status: nextStatus }).eq("id", activeJourney.id);
                }
                setSubmitting(false);
                if (!error) {
                  toast.success("Projeto finalizado! Movido para Pós-Tatuagem.");
                  onSuccess();
                  onOpenChange(false);
                }
              }} 
              disabled={submitting} 
              className="bg-primary text-primary-foreground font-bold"
            >
              {submitting ? "Processando..." : "Finalizar Projeto (Ir p/ Pós-Tattoo)"}
            </Button>
          </DialogFooter>
        </div>
      )}

      {/* PÓS-TATUAGEM */}
      {currentStatus === "Pós-Tatuagem" && (
        <div className="space-y-4 py-2 animate-in fade-in zoom-in-95 duration-200">
          <div className="bg-muted/30 border-transparent p-3 rounded-xl mb-4">
            <p className="text-sm font-semibold text-foreground">Etapa 5: Pós-Tatuagem</p>
            <p className="text-xs text-muted-foreground mt-1">
              Acompanhe a cicatrização e mantenha o relacionamento com o cliente.
            </p>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-semibold text-foreground">Acompanhamento (WhatsApp)</p>
            
            <div className="space-y-2">
              <Button
                variant="outline"
                className="w-full justify-between h-auto p-3 bg-card hover:bg-accent/40 border-border text-left"
                onClick={() => handleSendWhatsApp(`Olá ${client.name.split(' ')[0]}! Muito obrigado pela confiança no meu trabalho. Passando para te lembrar dos cuidados com a sua tatuagem nos próximos dias: manter sempre limpa, passar a pomada indicada e evitar sol/mar/piscina. Qualquer dúvida, estou por aqui!`)}
              >
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-bold flex items-center gap-2"><HeartPulse className="w-4 h-4 text-primary" /> 1. Cuidados Iniciais</span>
                  <span className="text-xs text-muted-foreground font-normal whitespace-normal line-clamp-1">Lembrete de cuidados logo após a sessão.</span>
                </div>
                <Send className="w-4 h-4 text-primary shrink-0" />
              </Button>

              <Button
                variant="outline"
                className="w-full justify-between h-auto p-3 bg-card hover:bg-accent/40 border-border text-left"
                onClick={() => handleSendWhatsApp(`Oi ${client.name.split(' ')[0]}! Tudo bem? Já se passaram alguns dias desde a nossa sessão. Como está a cicatrização da sua tattoo? Está sentindo alguma coisa? Se puder me mandar uma foto para eu dar uma olhada, agradeço!`)}
              >
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-bold flex items-center gap-2"><Search className="w-4 h-4 text-primary" /> 2. Acompanhamento (7 a 15 dias)</span>
                  <span className="text-xs text-muted-foreground font-normal whitespace-normal line-clamp-1">Pedir foto e perguntar da cicatrização.</span>
                </div>
                <Send className="w-4 h-4 text-primary shrink-0" />
              </Button>
              
              <Button
                variant="outline"
                className="w-full justify-between h-auto p-3 bg-card hover:bg-accent/40 border-border text-left"
                onClick={() => handleSendWhatsApp(`Olá ${client.name.split(' ')[0]}! Fiquei muito feliz com o resultado do nosso projeto. Se você gostou da experiência, poderia deixar uma avaliação pra mim? Isso me ajuda muito! [LINK_DO_GOOGLE_AQUI]`)}
              >
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-bold flex items-center gap-2"><Star className="w-4 h-4 text-yellow-500" /> 3. Pedir Avaliação (Feedback)</span>
                  <span className="text-xs text-muted-foreground font-normal whitespace-normal line-clamp-1">Solicitar review no Google/Instagram.</span>
                </div>
                <Send className="w-4 h-4 text-primary shrink-0" />
              </Button>
            </div>
          </div>

          <DialogFooter className="pt-4 border-t mt-4 flex justify-between">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
            <Button 
              onClick={async () => {
                setSubmitting(true);
                const nextStatus = "Concluído";
                const playbookLog = `[Playbook CRM - Concluído]\nJornada totalmente finalizada.\nData: ${new Date().toLocaleDateString()}\n------------------------`;
                const updatedNotes = client.notes ? `${playbookLog}\n\n${client.notes}` : playbookLog;
                
                const { error } = await supabase.from("clientes").update({ status: nextStatus, notes: updatedNotes }).eq("id", client.id);
                if (activeJourney) {
                  await supabase.from("journeys").update({ status: nextStatus }).eq("id", activeJourney.id);
                }
                setSubmitting(false);
                if (!error) {
                  toast.success("Jornada Concluída com Sucesso!");
                  onSuccess();
                  onOpenChange(false);
                } else {
                  toast.error("Erro ao concluir jornada.");
                }
              }} 
              disabled={submitting} 
              className="bg-primary text-primary-foreground font-bold"
            >
              {submitting ? "Processando..." : "Concluir Jornada (Finalizar)"}
            </Button>
          </DialogFooter>
        </div>
      )}

      {/* CONCLUÍDO */}
      {currentStatus === "Concluído" && (
        <div className="space-y-4 py-2 animate-in fade-in zoom-in-95 duration-200 text-center">
          <div className="bg-primary/10 border-transparent p-6 rounded-xl mb-4 flex flex-col items-center justify-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-primary" />
            <div>
              <p className="text-lg font-bold text-foreground">Jornada Concluída</p>
              <p className="text-xs text-muted-foreground mt-1">
                Tatuagem finalizada, cicatrizada e cliente satisfeito!
              </p>
            </div>
          </div>

          <DialogFooter className="pt-4 mt-4 flex justify-center sm:justify-center">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar Playbook</Button>
          </DialogFooter>
        </div>
      )}
          </>
        )}

      </DialogContent>
    </Dialog>
  );
}










