import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useNavigate, useSearchParams } from "react-router-dom";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  ContextMenuSeparator
} from "@/components/ui/context-menu";
import { Search, Plus, Phone, Instagram, ChevronRight, ChevronDown, ChevronUp, Camera, User, CheckCircle2, AlertCircle, Pencil, Trash2, MessageCircle, Clock, ExternalLink, Filter, Calendar, MessageSquare, ClipboardList, HeartPulse, CheckCircle, List, LayoutDashboard, FileText, Users, History, Target, Ghost, BookOpen, Play, MoreVertical, BrainCircuit, RefreshCw, FileSpreadsheet, Zap, Table as TableIcon, Droplet, Settings } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { CurrencyInput } from "@/components/ui/currency-input";
import { toast } from "sonner";
import { JourneyPlaybookModal } from "@/components/crm/JourneyPlaybookModal";
import { JourneyDetailsModal } from "@/components/crm/JourneyDetailsModal";
import { ClientCreditCard } from "@/components/crm/ClientCreditCard";
import PlaybookAccordion from "@/components/PlaybookAccordion";
import { AgendaIntelligence } from "@/components/agenda/AgendaIntelligence";
import { AgendaReschedule } from "@/components/agenda/AgendaReschedule";
import { AgendaRegistry } from "@/components/agenda/AgendaRegistry";
import { supabase } from "@/lib/supabase";
import { openWhatsApp } from "@/lib/whatsapp";
import { formatCancellationSummary } from "@/lib/cancellations";
import { formatCheckoutProductsWithTotal } from "@/lib/checkoutProducts";
import { sessionBadge, completedSessions, projectsToContinue, inactiveClients } from "@/lib/projectSessions";
import html2pdf from "html2pdf.js";

interface Client {
  id: string;
  name: string;
  phone: string;
  instagram: string;
  birthDate?: string;
  status: string;
  avatar_url?: string;
  referrer_name?: string;
  referred_by_id?: string;
  notes?: string;
  sessions?: number;  totalInvoiced?: number;
  is_student?: boolean;
  is_barter?: boolean;
  barter_description?: string;
  barter_balance?: number;
  barter_history?: any[];
  is_waitlist?: boolean;
  waitlist_notes?: string;
  waitlist_added_at?: string;
  uses_anesthetic_cream?: boolean;
  fixed_session_value?: number | null;

  lastVisit?: string;
}

const JOURNEY_STAGES = [
  { id: "Orçamento", title: "Orçamento", icon: <MessageSquare className="w-4 h-4 text-blue-500/80" />, badgeBg: "bg-muted text-foreground", headerBg: "bg-card", description: "Primeiro contato, troca de ideias e orçamentos." },
  { id: "Onboarding", title: "Onboarding", icon: <ClipboardList className="w-4 h-4 text-blue-500/80" />, badgeBg: "bg-muted text-foreground", headerBg: "bg-card", description: "Ficha de anamnese e orientações." },
  { id: "Sessão Agendada", title: "Sessão Agendada", icon: <Calendar className="w-4 h-4 text-blue-500/80" />, badgeBg: "bg-muted text-foreground", headerBg: "bg-card", description: "Aguardando o dia da sessão. Lembretes e dicas pré-tattoo." },
  { id: "Projeto em Andamento", title: "Múltiplas Sessões", icon: <List className="w-4 h-4 text-blue-500/80" />, badgeBg: "bg-muted text-foreground", headerBg: "bg-card", description: "Projeto de múltiplas sessões em execução." },
  { id: "Pausado", title: "Pausado", icon: <Clock className="w-4 h-4 text-blue-500/80" />, badgeBg: "bg-muted text-foreground", headerBg: "bg-card", description: "Projeto pausado, aguardando retomada." },
  { id: "Pós-Tatuagem", title: "Pós-Tatuagem", icon: <HeartPulse className="w-4 h-4 text-blue-500/80" />, badgeBg: "bg-muted text-foreground", headerBg: "bg-card", description: "Acompanhamento da cicatrização (7-15 dias)." },
  { id: "Concluído", title: "Concluído", icon: <CheckCircle className="w-4 h-4 text-blue-500/80" />, badgeBg: "bg-muted text-foreground", headerBg: "bg-card", description: "Processo finalizado com sucesso." }
];

export const formatInstagramUrl = (value?: string | null): string => {
  if (!value) return "";
  const trimmed = value.trim();
  if (!trimmed || trimmed === "@") return "";

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }

  if (trimmed.startsWith("instagram.com/") || trimmed.startsWith("www.instagram.com/")) {
    return `https://${trimmed}`;
  }

  const cleanUsername = trimmed.replace(/^@+/, "").replace(/\/+$/, "").trim();
  if (!cleanUsername) return "";
  return `https://instagram.com/${cleanUsername}`;
};

export const getInstagramHandle = (value?: string | null): string => {
  if (!value) return "";
  const trimmed = value.trim();
  if (!trimmed || trimmed === "@") return "";

  const match = trimmed.match(/(?:https?:\/\/)?(?:www\.)?instagram\.com\/([a-zA-Z0-9_.]+)/i);
  if (match && match[1]) {
    return `@${match[1]}`;
  }

  const clean = trimmed.replace(/^@+/, "").replace(/\/+$/, "").trim();
  return clean ? `@${clean}` : "";
};

export const formatPhoneDisplay = (raw?: string | null): string => {
  if (!raw || raw === "Não informado") return "Sem telefone";
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) {
    digits = digits.slice(2);
  }
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return raw;
};

const Clients = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const targetId = searchParams.get('id');
  const [activeTab, setActiveTab] = useState<string>("lista");
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterType, setFilterType] = useState<string>("all");
  const [filterSessions, setFilterSessions] = useState<string>("all");
  const [filterRevenue, setFilterRevenue] = useState<string>("all");
  const [showFilters, setShowFilters] = useState(false);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [journeys, setJourneys] = useState<any[]>([]);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [draggedOverStage, setDraggedOverStage] = useState<string | null>(null);

  // States de Visualização e Filtros da Jornada CRM (Kanban / Tabela)
  const [journeyView, setJourneyView] = useState<"kanban" | "tabela">("kanban");
  const [journeySearch, setJourneySearch] = useState("");
  const [journeyStageFilter, setJourneyStageFilter] = useState("all");
  const [journeyTypeFilter, setJourneyTypeFilter] = useState("all");
  const [inactiveDays, setInactiveDays] = useState(100);

  // States do Modal de Decisão do Cliente
  const [decisionModalOpen, setDecisionModalOpen] = useState(false);
  const [decisionClient, setDecisionClient] = useState<any | null>(null);

  // States for sessions, referrals & anamnesis
  const [clientSessions, setClientSessions] = useState<any[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [referredClients, setReferredClients] = useState<any[]>([]);
  const [loadingReferrals, setLoadingReferrals] = useState(false);
  const [clientAnamnesis, setClientAnamnesis] = useState<any>(null);
  const [loadingAnamnesis, setLoadingAnamnesis] = useState(false);
  const [playbookModalOpen, setPlaybookModalOpen] = useState(false);
  const [playbookJourneyId, setPlaybookJourneyId] = useState<string | undefined>(undefined);
  const [playbookClient, setPlaybookClient] = useState<any | null>(null);
  const [playbookDefaultLean, setPlaybookDefaultLean] = useState(false);

  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [selectedJourneyDetails, setSelectedJourneyDetails] = useState<any | null>(null);

  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [tempNotes, setTempNotes] = useState("");
  const [notesExpanded, setNotesExpanded] = useState(true);
  const [sessionsExpanded, setSessionsExpanded] = useState(false);
  const [clientActionsModalOpen, setClientActionsModalOpen] = useState(false);
  const [fixedValueModalOpen, setFixedValueModalOpen] = useState(false);
  const [fixedValueInput, setFixedValueInput] = useState(0);
  const [savingFixedValue, setSavingFixedValue] = useState(false);

  // Permuta States
  const [barterExpanded, setBarterExpanded] = useState(true);
  const [barterDescInput, setBarterDescInput] = useState("");
  const [barterMoveType, setBarterMoveType] = useState<"credito" | "pendente">("credito");
  const [barterMoveAmount, setBarterMoveAmount] = useState(0);
  const [barterMoveNote, setBarterMoveNote] = useState("");
  const [savingBarter, setSavingBarter] = useState(false);

  // Lista de Espera States
  const [waitlistSearch, setWaitlistSearch] = useState("");
  const [addWaitlistModalOpen, setAddWaitlistModalOpen] = useState(false);
  const [waitlistCandidateSearch, setWaitlistCandidateSearch] = useState("");
  const [selectedWaitlistClientId, setSelectedWaitlistClientId] = useState("");
  const [waitlistNoteInput, setWaitlistNoteInput] = useState("");
  const [quickSlotClient, setQuickSlotClient] = useState<Client | null>(null);
  const [quickSlotData, setQuickSlotData] = useState({
    date: new Date().toISOString().split("T")[0],
    startTime: "14:00",
    endTime: "17:00",
    value: 0
  });

  useEffect(() => {
    if (selectedClient) {
      setTempNotes(selectedClient.notes || "");
      setIsEditingNotes(false);
      setNotesExpanded(true);
      setBarterDescInput(selectedClient.barter_description || "");
      setBarterMoveAmount(0);
      setBarterMoveNote("");
      setBarterExpanded(true);
      setSessionsExpanded(false);
      setClientActionsModalOpen(false);
    }
  }, [selectedClient?.id]);

  // New Client & Edit States
  const [isAddingClient, setIsAddingClient] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [isUpdatingAvatar, setIsUpdatingAvatar] = useState(false);
  const [newClientData, setNewClientData] = useState({
    name: "",
    phone: "",
    instagram: "",
    birthDate: "",
    status: "Orçamento",
    notes: "",
    avatar_url: "",
    referred_by_id: "",
    isLeanJourney: false,
    leanSummary: "",
    leanStatus: "Projeto em Andamento" as "Projeto em Andamento" | "Concluído"
  });

  const [isEditingClient, setIsEditingClient] = useState(false);
  const [editClientData, setEditClientData] = useState({
    id: "",
    name: "",
    phone: "",
    instagram: "",
    birthDate: "",
    status: "Orçamento",
    avatar_url: "",
    referred_by_id: ""
  });

  const fetchClients = async () => {
    try {
      setLoading(true);
      const { data: clientsData, error: clientsError } = await supabase.from('clientes').select('*, appointments(id, date, value), referrer:clientes!referred_by_id(name)');
      if (clientsError) throw clientsError;

      const { data: journeysData, error: journeysError } = await supabase.from('journeys').select('*, client:clientes(name, avatar_url, phone, is_student, appointments(date))');
      if (journeysError) console.log("Aviso journeys:", journeysError);

      const formatted = (clientsData || []).map((c: any) => ({
        id: c.id,
        name: c.name,
        phone: c.phone || "Não informado",
        instagram: c.instagram || "",
        birthDate: c.birth_date || "",
        sessions: c.appointments ? c.appointments.length : 0,
        totalInvoiced: c.appointments ? c.appointments.reduce((sum: number, app: any) => sum + (Number(app.value) || 0), 0) : 0,
        lastVisit: c.appointments && c.appointments.length > 0
          ? new Date(c.appointments[c.appointments.length - 1].date).toLocaleDateString("pt-BR")
          : "Sem visitas",
        status: c.status || "Orçamento",
        notes: c.notes || "",
        avatar_url: c.avatar_url,
        referred_by_id: c.referred_by_id,
        referrer_name: c.referrer?.name,
        is_student: c.is_student || false,
        is_barter: Boolean(c.is_barter),
        barter_description: c.barter_description || "",
        barter_balance: Number(c.barter_balance || 0),
        barter_history: Array.isArray(c.barter_history) ? c.barter_history : [],
        is_waitlist: Boolean(c.is_waitlist),
        waitlist_notes: c.waitlist_notes || "",
        waitlist_added_at: c.waitlist_added_at || "",
        uses_anesthetic_cream: Boolean(c.uses_anesthetic_cream),
        fixed_session_value: c.fixed_session_value != null ? Number(c.fixed_session_value) : null
      }));

      setClients(formatted);
      setJourneys(journeysData || []);

      if (selectedClient) {
        const updated = formatted.find((c: any) => c.id === selectedClient.id);
        if (updated) setSelectedClient(updated);
      }

      const { data: apptData } = await supabase.from('appointments').select('*, client:clientes(name, phone, avatar_url, is_student)');
      const formattedAppts = (apptData || []).map((a: any) => {
        const matchedClient = formatted.find((c: any) => c.id === a.client_id);
        const relClient = Array.isArray(a.client) ? a.client[0] : a.client;
        return {
          ...a,
          client_name: relClient?.name || matchedClient?.name || a.client_name || "Cliente",
          startTime: a.start_time || a.startTime || "09:00",
          endTime: a.end_time || a.endTime || "10:00"
        };
      });
      setAppointments(formattedAppts);
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error("Erro ao carregar dados do CRM");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClients();
  }, []);

  useEffect(() => {
    if (targetId && clients.length > 0 && !selectedClient) {
      const target = clients.find(c => c.id === targetId);
      if (target) setSelectedClient(target);
    }
  }, [targetId, clients, selectedClient]);

  useEffect(() => {
    if (selectedClient) {
      fetchClientSessions(selectedClient.id);
      fetchReferredClients(selectedClient.id);
      fetchClientAnamnesis(selectedClient.id);
    }
  }, [selectedClient]);

  const fetchClientAnamnesis = async (clientId: string) => {
    try {
      setLoadingAnamnesis(true);
      const { data, error } = await supabase.from('anamnesis').select('*').eq('client_id', clientId).single();
      
      if (data && !error) {
        const answers = data.answers || {};
        setClientAnamnesis({
          medical_history: {
            diabetes: answers.diabetes,
            hepatitis: answers.hepatitis,
            pregnancy: answers.pregnancy,
            bleeding_disorders: answers.bleeding_disorders,
            keloids: answers.keloids,
          },
          birth_date: answers.birth_date,
          discovery_source: data.discovery_source,
          allergies: answers.allergies,
          medications: answers.medications,
          emergency_contact: answers.emergency_contact,
          has_contract_signed: true,
          signed_at: data.created_at,
          client_ip: answers.client_ip
        });
      } else {
        setClientAnamnesis(null);
      }
    } catch (error) {
      console.error('Error fetching anamnesis:', error);
    } finally {
      setLoadingAnamnesis(false);
    }
  };

  const fetchClientSessions = async (clientId: string) => {
    try {
      setLoadingSessions(true);
      const { data, error } = await supabase.from('appointments').select('*').eq('client_id', clientId);
      if (error) throw error;
      setClientSessions(data || []);
    } catch (error) {
      console.error('Error fetching client sessions:', error);
    } finally {
      setLoadingSessions(false);
    }
  };

  const fetchReferredClients = async (clientId: string) => {
    try {
      setLoadingReferrals(true);
      const { data, error } = await supabase.from('clientes').select('*').eq('referred_by_id', clientId);
      if (error) throw error;
      setReferredClients(data || []);
    } catch (error) {
      console.error('Error fetching referred clients:', error);
    } finally {
      setLoadingReferrals(false);
    }
  };

  const handleUpdateJourneyStatus = async (journeyId: string, newStatus: string) => {
    try {
      const { error: journeyError } = await supabase.from('journeys').update({ status: newStatus }).eq('id', journeyId);
      if (journeyError) throw journeyError;

      const journey = journeys.find(j => j.id === journeyId);
      if (journey && journey.client_id) {
        await supabase.from('clientes').update({ status: newStatus }).eq('id', journey.client_id);
      }

      toast.success(`Estágio atualizado para "${newStatus}"!`);
      await fetchClients();
    } catch (error) {
      console.error(error);
      toast.error("Erro ao atualizar estágio da jornada.");
    }
  };

  const handleCreateClient = async () => {
    try {
      if (!newClientData.name) {
        toast.error("O nome é obrigatório.");
        return;
      }
      
      const userStr = localStorage.getItem("noxus_user");
      const loggedUser = userStr ? JSON.parse(userStr) : null;

      const finalStatus = newClientData.isLeanJourney ? newClientData.leanStatus : "Orçamento";
      const leanLog = newClientData.isLeanJourney && newClientData.leanSummary 
        ? `[Jornada Enxuta - ${newClientData.leanStatus}]\n${newClientData.leanSummary}\n------------------------`
        : "";
      const finalNotes = leanLog 
        ? (newClientData.notes ? `${leanLog}\n\n${newClientData.notes}` : leanLog)
        : (newClientData.notes || "");

      const formattedInstagram = newClientData.instagram ? formatInstagramUrl(newClientData.instagram) : null;

      const { data: newClient, error } = await supabase.from('clientes').insert([{
        name: newClientData.name,
        phone: newClientData.phone,
        instagram: formattedInstagram,
        birth_date: newClientData.birthDate || null,
        status: finalStatus,
        notes: finalNotes,
        avatar_url: newClientData.avatar_url,
        referred_by_id: newClientData.referred_by_id === "none" ? null : (newClientData.referred_by_id || null),
        user_id: loggedUser?.id || null
      }]).select().single();

      if (error) throw error;

      // Se marcou Jornada Enxuta, cria imediatamente a jornada enxuta correspondente
      if (newClientData.isLeanJourney && newClient?.id) {
        const playbookData = {
          isLean: true,
          projectSummary: newClientData.leanSummary || "",
          status: newClientData.leanStatus,
          updatedAt: new Date().toISOString()
        };

        await supabase.from('journeys').insert([{
          client_id: newClient.id,
          status: newClientData.leanStatus,
          playbook_data: playbookData,
          closed_at: newClientData.leanStatus === "Concluído" ? new Date().toISOString() : null
        }]);
      }

      toast.success(newClientData.isLeanJourney ? "Cliente cadastrado na Jornada Enxuta com sucesso!" : "Cliente criado com sucesso!");
      await fetchClients();
      setIsAddingClient(false);
      setNewClientData({ 
        name: "", 
        phone: "", 
        instagram: "", 
        birthDate: "", 
        status: "Orçamento", 
        notes: "", 
        avatar_url: "", 
        referred_by_id: "",
        isLeanJourney: false,
        leanSummary: "",
        leanStatus: "Projeto em Andamento"
      });
    } catch (error) {
      console.error('Error creating client:', error);
      toast.error('Erro ao criar cliente.');
    }
  };

  const handleSaveNotes = async () => {
    if (!selectedClient) return;
    try {
      const { error } = await supabase.from('clientes').update({ notes: tempNotes }).eq('id', selectedClient.id);
      if (error) throw error;
      
      setSelectedClient(prev => prev ? { ...prev, notes: tempNotes } : null);
      setClients(prev => prev.map(c => c.id === selectedClient.id ? { ...c, notes: tempNotes } : c));
      setIsEditingNotes(false);
      toast.success("Anotações salvas com sucesso!");
    } catch (error) {
      toast.error("Erro ao salvar anotações.");
    }
  };

  const openEditModal = (targetClient?: any) => {
    const clientToEdit = (targetClient && typeof targetClient === 'object' && targetClient.id)
      ? targetClient
      : selectedClient;

    if (!clientToEdit) return;
    setEditClientData({
      id: clientToEdit.id,
      name: clientToEdit.name || "",
      phone: clientToEdit.phone === "Não informado" ? "" : (clientToEdit.phone || ""),
      instagram: clientToEdit.instagram === "@" ? "" : (clientToEdit.instagram || ""),
      birthDate: clientToEdit.birthDate || "",
      status: clientToEdit.status || "Orçamento",
      avatar_url: clientToEdit.avatar_url || "",
      referred_by_id: clientToEdit.referred_by_id || "none"
    });
    setIsEditingClient(true);
  };

  const handleUpdateClient = async () => {
    try {
      if (!editClientData.name) {
        toast.error("O nome é obrigatório.");
        return;
      }
      setUploading(true);
      
      const formattedInstagram = editClientData.instagram ? formatInstagramUrl(editClientData.instagram) : null;

      const updatePayload: any = {
        name: editClientData.name.trim(),
        phone: editClientData.phone.trim(),
        instagram: formattedInstagram,
      };

      if (editClientData.birthDate) {
        updatePayload.birth_date = editClientData.birthDate;
      }
      if (editClientData.status) {
        updatePayload.status = editClientData.status;
      }
      if (editClientData.referred_by_id && editClientData.referred_by_id !== "none") {
        updatePayload.referred_by_id = editClientData.referred_by_id;
      }

      const { error } = await supabase.from('clientes').update(updatePayload).eq('id', editClientData.id);

      if (error) throw error;

      if (selectedClient && selectedClient.id === editClientData.id) {
        setSelectedClient(prev => prev ? {
          ...prev,
          name: editClientData.name.trim(),
          phone: editClientData.phone.trim(),
          instagram: formattedInstagram || "",
        } : null);
      }

      toast.success("Cliente atualizado com sucesso!");
      await fetchClients();
      setIsEditingClient(false);
    } catch (error) {
      console.error('Error updating client:', error);
      toast.error('Erro ao atualizar cliente.');
    } finally {
      setUploading(false);
    }
  };

  const handleOpenFixedValueConfig = () => {
    if (!selectedClient) return;
    setFixedValueInput(Number(selectedClient.fixed_session_value || 0));
    setFixedValueModalOpen(true);
  };

  const handleSaveFixedValue = async (value: number | null) => {
    if (!selectedClient) return;
    if (value != null && (Number.isNaN(value) || value < 0)) {
      toast.error("Informe um valor válido, maior ou igual a zero.");
      return;
    }
    setSavingFixedValue(true);
    try {
      const { error } = await supabase
        .from('clientes')
        .update({ fixed_session_value: value })
        .eq('id', selectedClient.id);
      if (error) throw error;
      setClients(prev => prev.map(c => c.id === selectedClient.id ? { ...c, fixed_session_value: value } : c));
      setSelectedClient(prev => prev ? { ...prev, fixed_session_value: value } : prev);
      setFixedValueModalOpen(false);
      toast.success(value != null ? "Valor fixo de sessão salvo!" : "Valor fixo de sessão removido.");
    } catch (error) {
      console.error('Erro ao salvar valor fixo:', error);
      toast.error("Erro ao salvar o valor fixo de sessão.");
    } finally {
      setSavingFixedValue(false);
    }
  };

  const handleDeleteClient = async () => {
    if (!selectedClient) return;
    if (!window.confirm(`Tem certeza que deseja excluir o cliente ${selectedClient.name}? Esta ação não pode ser desfeita.`)) return;

    try {
      setLoading(true);
      const { error } = await supabase.from('clientes').delete().eq('id', selectedClient.id);
      if (error) throw error;

      toast.success("Cliente excluído com sucesso!");
      setSelectedClient(null);
      await fetchClients();
    } catch (error) {
      console.error('Error deleting client:', error);
      toast.error('Erro ao excluir cliente.');
    } finally {
      setLoading(false);
    }
  };

  const deleteClientContextMenu = async (client: Client) => {
    if (!window.confirm(`Tem certeza que deseja excluir o cliente ${client.name}? Esta ação não pode ser desfeita.`)) return;
    try {
      setLoading(true);
      const { error } = await supabase.from('clientes').delete().eq('id', client.id);
      if (error) throw error;
      toast.success("Cliente excluído com sucesso!");
      if (selectedClient?.id === client.id) setSelectedClient(null);
      await fetchClients();
    } catch (error) {
      console.error('Error deleting client:', error);
      toast.error('Erro ao excluir cliente.');
    } finally {
      setLoading(false);
    }
  };

  const handleJourneyAction = async (client: Client) => {
    const clientJourneys = journeys.filter(j => j.client_id === client.id);
    const latestJourney = clientJourneys.sort((a,b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
    
    if (clientJourneys.length === 0 || (latestJourney && latestJourney.status === 'Concluído')) {
      try {
        const { data, error } = await supabase.from('journeys').insert([{ client_id: client.id, status: 'Orçamento' }]).select().single();
        if (error) throw error;
        await supabase.from('clientes').update({ status: 'Orçamento' }).eq('id', client.id);
        toast.success("Nova jornada criada! Ela já está disponível no histórico.");
        await fetchClients();
      } catch (e) {
        console.error(e);
        toast.error("Erro ao criar jornada.");
      }
    } else {
      setPlaybookJourneyId(latestJourney.id);
      setPlaybookClient(client);
      setPlaybookModalOpen(true);
    }
  };

  const handleToggleStudent = async (client: Client) => {
    try {
      const newStatus = !client.is_student;
      const { error } = await supabase.from('clientes').update({ is_student: newStatus }).eq('id', client.id);
      if (error) throw error;
      toast.success(newStatus ? "Registrado como aluno!" : "Removido dos alunos.");
      if (selectedClient?.id === client.id) {
        setSelectedClient({ ...client, is_student: newStatus });
      }
      await fetchClients();
    } catch (e) {
      console.error(e);
      toast.error("Erro ao atualizar status de aluno.");
    }
  };

  const handleToggleBarter = async (client: Client) => {
    try {
      const newStatus = !client.is_barter;
      const { error } = await supabase.from('clientes').update({ is_barter: newStatus }).eq('id', client.id);
      if (error) throw error;
      toast.success(newStatus ? "Permuta ativada no cliente!" : "Permuta desativada.");
      if (selectedClient?.id === client.id) {
        setSelectedClient({ ...client, is_barter: newStatus });
      }
      await fetchClients();
    } catch (e) {
      console.error(e);
      toast.error("Erro ao atualizar status de permuta.");
    }
  };

  const handleToggleAnestheticCream = async (client: Client) => {
    try {
      const newStatus = !client.uses_anesthetic_cream;
      const { error } = await supabase
        .from('clientes')
        .update({ uses_anesthetic_cream: newStatus })
        .eq('id', client.id);
      if (error) throw error;
      toast.success(
        newStatus
          ? "Pomada anestésica ativada (+1h automática na agenda)!"
          : "Pomada anestésica removida do cliente."
      );
      if (selectedClient?.id === client.id) {
        setSelectedClient({ ...client, uses_anesthetic_cream: newStatus });
      }
      await fetchClients();
    } catch (e) {
      console.error(e);
      toast.error("Erro ao atualizar pomada anestésica.");
    }
  };

  const handleToggleWaitlist = async (client: Client, customNote?: string) => {
    try {
      const newStatus = !client.is_waitlist;
      const payload: any = {
        is_waitlist: newStatus,
        waitlist_added_at: newStatus ? new Date().toISOString() : null
      };
      if (typeof customNote === "string") {
        payload.waitlist_notes = customNote.trim();
      }
      const { error } = await supabase.from('clientes').update(payload).eq('id', client.id);
      if (error) throw error;
      toast.success(newStatus ? `${client.name} adicionado à Lista de Espera!` : `${client.name} removido da Lista de Espera.`);
      if (selectedClient?.id === client.id) {
        setSelectedClient({
          ...client,
          is_waitlist: newStatus,
          waitlist_added_at: payload.waitlist_added_at,
          waitlist_notes: typeof customNote === "string" ? customNote.trim() : client.waitlist_notes
        });
      }
      await fetchClients();
    } catch (e) {
      console.error(e);
      toast.error("Erro ao atualizar Lista de Espera.");
    }
  };

  const handleConfirmAddWaitlist = async () => {
    if (!selectedWaitlistClientId) {
      toast.error("Selecione um cliente.");
      return;
    }
    try {
      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from('clientes')
        .update({
          is_waitlist: true,
          waitlist_notes: waitlistNoteInput.trim() || null,
          waitlist_added_at: nowIso
        })
        .eq('id', selectedWaitlistClientId);
      if (error) throw error;

      toast.success("Cliente adicionado à Lista de Espera!");
      setAddWaitlistModalOpen(false);
      setSelectedWaitlistClientId("");
      setWaitlistNoteInput("");
      setWaitlistCandidateSearch("");
      await fetchClients();
    } catch (e) {
      console.error(e);
      toast.error("Erro ao adicionar à Lista de Espera.");
    }
  };

  const handleConfirmQuickSlot = async () => {
    if (!quickSlotClient) return;
    try {
      const userStr = localStorage.getItem("noxus_user");
      const loggedUser = userStr ? JSON.parse(userStr) : null;

      const { error } = await supabase.from('appointments').insert([{
        client_id: quickSlotClient.id,
        date: quickSlotData.date,
        start_time: quickSlotData.startTime,
        end_time: quickSlotData.endTime,
        status: "Agendado",
        type: "Tatuagem",
        value: quickSlotData.value || 0,
        deposit: 0,
        notes: quickSlotClient.waitlist_notes ? `Encaixe Lista de Espera: ${quickSlotClient.waitlist_notes}` : "Encaixe da Lista de Espera",
        user_id: loggedUser?.id || null
      }]);
      if (error) throw error;

      await supabase.from('clientes').update({ is_waitlist: false }).eq('id', quickSlotClient.id);
      toast.success(`Horário agendado para ${quickSlotClient.name}!`);
      setQuickSlotClient(null);
      await fetchClients();
    } catch (e) {
      console.error(e);
      toast.error("Erro ao agendar encaixe.");
    }
  };

  const handleSaveBarterDescription = async () => {
    if (!selectedClient) return;
    try {
      setSavingBarter(true);
      const cleanDesc = barterDescInput.trim();
      const { error } = await supabase
        .from('clientes')
        .update({
          is_barter: true,
          barter_description: cleanDesc
        })
        .eq('id', selectedClient.id);
      if (error) throw error;

      setSelectedClient(prev => prev ? { ...prev, is_barter: true, barter_description: cleanDesc } : null);
      toast.success("Serviço da permuta salvo!");
      await fetchClients();
    } catch (e) {
      console.error(e);
      toast.error("Erro ao salvar serviço da permuta.");
    } finally {
      setSavingBarter(false);
    }
  };

  const handleAddBarterMovement = async () => {
    if (!selectedClient) return;
    if (!barterMoveAmount || barterMoveAmount <= 0) {
      toast.error("Informe um valor maior que zero.");
      return;
    }
    try {
      setSavingBarter(true);
      const currentBalance = Number(selectedClient.barter_balance || 0);
      const signedDelta = barterMoveType === "credito" ? Number(barterMoveAmount) : -Number(barterMoveAmount);
      const newBalance = currentBalance + signedDelta;
      const cleanDesc = barterDescInput.trim() || selectedClient.barter_description || "Permuta";

      const historyEntry = {
        id: String(Date.now()),
        date: new Date().toISOString().split("T")[0],
        type: barterMoveType,
        amount: signedDelta,
        balance_after: newBalance,
        note:
          barterMoveNote.trim() ||
          (barterMoveType === "credito" ? "Crédito recebido em permuta" : "Valor pendente / abatido")
      };

      const currentHistory = Array.isArray(selectedClient.barter_history) ? selectedClient.barter_history : [];
      const updatedHistory = [historyEntry, ...currentHistory];

      const { error } = await supabase
        .from('clientes')
        .update({
          is_barter: true,
          barter_description: cleanDesc,
          barter_balance: newBalance,
          barter_history: updatedHistory
        })
        .eq('id', selectedClient.id);

      if (error) throw error;

      setSelectedClient(prev =>
        prev
          ? {
              ...prev,
              is_barter: true,
              barter_description: cleanDesc,
              barter_balance: newBalance,
              barter_history: updatedHistory
            }
          : null
      );
      setBarterMoveAmount(0);
      setBarterMoveNote("");
      toast.success("Saldo de permuta atualizado!");
      await fetchClients();
    } catch (e) {
      console.error(e);
      toast.error("Erro ao atualizar saldo de permuta.");
    } finally {
      setSavingBarter(false);
    }
  };

  const handleClearBarterBalance = async () => {
    if (!selectedClient) return;
    try {
      setSavingBarter(true);
      const currentHistory = Array.isArray(selectedClient.barter_history) ? selectedClient.barter_history : [];
      const historyEntry = {
        id: String(Date.now()),
        date: new Date().toISOString().split("T")[0],
        type: "quitacao",
        amount: -Number(selectedClient.barter_balance || 0),
        balance_after: 0,
        note: "Saldo zerado / quitado"
      };
      const updatedHistory = [historyEntry, ...currentHistory];

      const { error } = await supabase
        .from('clientes')
        .update({
          barter_balance: 0,
          barter_history: updatedHistory
        })
        .eq('id', selectedClient.id);

      if (error) throw error;

      setSelectedClient(prev => prev ? { ...prev, barter_balance: 0, barter_history: updatedHistory } : null);
      toast.success("Saldo de permuta zerado!");
      await fetchClients();
    } catch (e) {
      console.error(e);
      toast.error("Erro ao zerar saldo.");
    } finally {
      setSavingBarter(false);
    }
  };

  const filtered = clients.filter((c) => {
    const matchSearch = c.name.toLowerCase().includes(search.toLowerCase()) || c.phone.includes(search);
    const matchStatus = filterStatus === "all" || c.status === filterStatus;
    const matchType =
      filterType === "all" ||
      (filterType === "student"
        ? c.is_student
        : filterType === "barter"
        ? c.is_barter
        : !c.is_student);
    const matchSessions = filterSessions === "all" || (filterSessions === "zero" ? !c.sessions || c.sessions === 0 : (c.sessions || 0) > 0);
    
    const invoiced = c.totalInvoiced || 0;
    const matchRevenue = filterRevenue === "all" || 
      (filterRevenue === "zero" && invoiced === 0) ||
      (filterRevenue === "low" && invoiced > 0 && invoiced <= 500) ||
      (filterRevenue === "medium" && invoiced > 500 && invoiced <= 2000) ||
      (filterRevenue === "high" && invoiced > 2000);

    return matchSearch && matchStatus && matchType && matchSessions && matchRevenue;
  });

  return (
    <>
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full space-y-6">
        {/* Header do CRM */}
        <div className="page-header flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="page-title">Clientes & Funil CRM</h1>
            <p className="page-subtitle">Gerencie sua carteira de clientes, funil de vendas e jornada de garimpo</p>
          </div>
          <Button onClick={() => setIsAddingClient(true)} className="hidden sm:flex gap-2 bg-primary text-primary-foreground font-bold shadow-md">
            <Plus className="h-4 w-4" />
            Novo Cliente
          </Button>
        </div>

        {/* Abas Superiores (Compactas no Mobile, Completas no Desktop) */}
        <div className="flex w-full overflow-x-auto no-scrollbar items-center gap-2">
          <TabsList className="bg-muted p-1 inline-flex w-max mb-1">
            <TabsTrigger value="lista" className="rounded-sm flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold px-2.5 sm:px-4 whitespace-nowrap">
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Clientes</span>
              <span className="hidden sm:inline">Lista de Clientes</span>
            </TabsTrigger>
            <TabsTrigger value="jornada" className="rounded-sm flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold px-2.5 sm:px-4 whitespace-nowrap">
              <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Jornada</span>
              <span className="hidden sm:inline">Jornada CRM</span>
            </TabsTrigger>
            <TabsTrigger value="inteligencia" className="rounded-sm flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold px-2.5 sm:px-4 whitespace-nowrap">
              <BrainCircuit className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Assistente</span>
              <span className="hidden sm:inline">Assistente CRM</span>
            </TabsTrigger>
            <TabsTrigger value="remarcar" className="rounded-sm flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold px-2.5 sm:px-4 whitespace-nowrap">
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Remarcar</span>
              <span className="hidden sm:inline">Para Remarcar</span>
            </TabsTrigger>
            <TabsTrigger value="espera" className="rounded-sm flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold px-2.5 sm:px-4 whitespace-nowrap">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Espera</span>
              <span className="hidden sm:inline">Lista de Espera</span>
              {clients.filter(c => c.is_waitlist).length > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-primary/15 text-primary">
                  {clients.filter(c => c.is_waitlist).length}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ABA 1: LISTA DE CLIENTES */}
        <TabsContent value="lista" className="m-0 space-y-4">
          <div className="bg-card rounded-xl border shadow-sm text-foreground overflow-hidden">
            {/* Barra de Busca + Botão Filtros na Mesma Linha */}
            <div className="p-3 sm:p-4 border-b flex items-center justify-between gap-2">
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Buscar por nome ou telefone..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 bg-muted/30 border-border/80 h-10 sm:h-11 rounded-xl text-xs sm:text-sm"
                />
              </div>
              <Button
                variant={showFilters ? "default" : "outline"}
                size="sm"
                className="h-10 sm:h-11 px-3 rounded-xl gap-1.5 text-xs font-semibold shrink-0"
                onClick={() => setShowFilters(!showFilters)}
              >
                <Filter className="w-3.5 h-3.5" />
                <span>Filtros</span>
              </Button>
            </div>

            {showFilters && (
              <div className="p-3 sm:p-4 border-b bg-muted/20 grid grid-cols-2 lg:grid-cols-4 gap-2.5 animate-in slide-in-from-top-2">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground font-semibold">Estágio</Label>
                  <Select value={filterStatus} onValueChange={setFilterStatus}>
                    <SelectTrigger className="w-full h-9 bg-card text-xs rounded-lg">
                      <SelectValue placeholder="Todos os Estágios" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos os Estágios</SelectItem>
                      {JOURNEY_STAGES.map(stage => (
                        <SelectItem key={stage.id} value={stage.id}>{stage.title}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground font-semibold">Tipo</Label>
                  <Select value={filterType} onValueChange={setFilterType}>
                    <SelectTrigger className="w-full h-9 bg-card text-xs rounded-lg">
                      <SelectValue placeholder="Todos" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos</SelectItem>
                      <SelectItem value="tattoo">Apenas Tatuagem</SelectItem>
                      <SelectItem value="student">Apenas Alunos</SelectItem>
                      <SelectItem value="barter">Apenas Permuta</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground font-semibold">Sessões</Label>
                  <Select value={filterSessions} onValueChange={setFilterSessions}>
                    <SelectTrigger className="w-full h-9 bg-card text-xs rounded-lg">
                      <SelectValue placeholder="Todas" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todas</SelectItem>
                      <SelectItem value="zero">Sem Sessões</SelectItem>
                      <SelectItem value="plus">1+ Sessões</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground font-semibold">Faturamento</Label>
                  <Select value={filterRevenue} onValueChange={setFilterRevenue}>
                    <SelectTrigger className="w-full h-9 bg-card text-xs rounded-lg">
                      <SelectValue placeholder="Qualquer Valor" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Qualquer Valor</SelectItem>
                      <SelectItem value="zero">R$ 0,00</SelectItem>
                      <SelectItem value="low">Até R$ 500,00</SelectItem>
                      <SelectItem value="medium">R$ 500 a R$ 2.000</SelectItem>
                      <SelectItem value="high">Acima de R$ 2.000</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            {/* VISÃO MOBILE: Lista Compacta de 2 Andares (Zero Rolagem Lateral) */}
            <div className="sm:hidden divide-y divide-border/60">
              {loading ? (
                <div className="p-10 text-center text-xs text-muted-foreground">Carregando clientes...</div>
              ) : filtered.length > 0 ? (
                filtered.map((client) => {
                  const hasActiveJourney = journeys
                    .filter(j => j.client_id === client.id)
                    .some(j => j.status !== "Concluído");
                  const cleanDigits = (client.phone || "").replace(/\D/g, "");
                  const hasValidPhone = cleanDigits.length >= 10;

                  return (
                    <div
                      key={client.id}
                      onClick={() => setSelectedClient(client)}
                      className="px-3.5 py-3 hover:bg-muted/30 active:bg-muted/50 transition-colors cursor-pointer flex flex-col gap-1.5"
                    >
                      {/* Andar 1: Avatar + Nome + Selos à esquerda | Estágio + Menu ⋮ à direita */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-9 w-9 rounded-full bg-primary/10 text-primary text-xs font-bold flex items-center justify-center shrink-0">
                            {client.avatar_url ? (
                              <img src={client.avatar_url} alt={client.name} className="h-full w-full rounded-full object-cover" />
                            ) : (
                              client.name.charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="font-bold text-sm text-foreground truncate">{client.name}</span>
                            {client.is_student && (
                              <BookOpen className="w-3.5 h-3.5 text-primary shrink-0" title="Aluno" />
                            )}
                            {client.is_barter && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-primary/10 text-primary border border-primary/20 shrink-0">
                                <RefreshCw className="w-2.5 h-2.5" />
                                {client.barter_description || "Permuta"}
                              </span>
                            )}
                            {client.is_waitlist && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-muted text-foreground border border-border shrink-0">
                                <Clock className="w-2.5 h-2.5 text-primary" />
                                Espera
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-accent border border-border/80 text-foreground">
                            {client.status}
                          </span>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52">
                              <DropdownMenuItem onClick={() => setSelectedClient(client)}>
                                <User className="mr-2 h-4 w-4" /> Visualizar Perfil
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleJourneyAction(client)}>
                                <Play className="mr-2 h-4 w-4 text-primary" />
                                <span className="text-primary font-medium">
                                  {hasActiveJourney ? "Continuar Jornada" : "Iniciar Nova Jornada"}
                                </span>
                              </DropdownMenuItem>
                              {hasValidPhone && (
                                <DropdownMenuItem
                                  onClick={() => {
                                    const phoneUrl = cleanDigits.startsWith("55")
                                      ? `https://wa.me/${cleanDigits}`
                                      : `https://wa.me/55${cleanDigits}`;
                                    openWhatsApp(phoneUrl);
                                  }}
                                >
                                  <MessageCircle className="mr-2 h-4 w-4 text-primary" /> Chamar no WhatsApp
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem onClick={() => handleToggleStudent(client)}>
                                <BookOpen className="mr-2 h-4 w-4" />
                                {client.is_student ? "Remover Aluno" : "Tornar Aluno"}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleToggleBarter(client)}>
                                <RefreshCw className="mr-2 h-4 w-4" />
                                {client.is_barter ? "Desativar Permuta" : "Ativar Permuta"}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleToggleAnestheticCream(client)}>
                                <Droplet className="mr-2 h-4 w-4" />
                                {client.uses_anesthetic_cream ? "Remover Pomada Anestésica" : "Usa Pomada Anestésica (+1h)"}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleToggleWaitlist(client)}>
                                <Clock className="mr-2 h-4 w-4" />
                                {client.is_waitlist ? "Remover da Espera" : "Colocar na Espera"}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => openEditModal(client)}>
                                <Pencil className="mr-2 h-4 w-4" /> Editar Cliente
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => deleteClientContextMenu(client)}
                              >
                                <Trash2 className="mr-2 h-4 w-4" /> Excluir Cliente
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>

                      {/* Andar 2: Telefone Formatado à esquerda | Sessões + Faturamento à direita */}
                      <div className="pl-11 flex items-center justify-between gap-2 text-xs">
                        <span className="text-muted-foreground truncate">
                          {formatPhoneDisplay(client.phone)}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-muted-foreground">
                            {client.sessions || 0} {client.sessions === 1 ? "sessão" : "sessões"}
                          </span>
                          <span className="text-muted-foreground/50">•</span>
                          <span className="font-semibold text-foreground">
                            {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
                              client.totalInvoiced || 0
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="p-10 text-center text-xs text-muted-foreground">Nenhum cliente encontrado.</div>
              )}
            </div>

            {/* VISÃO DESKTOP: Tabela Completa */}
            <div className="hidden sm:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Contato</TableHead>
                    <TableHead>Estágio CRM</TableHead>
                    <TableHead className="text-right">Faturamento</TableHead>
                    <TableHead className="text-center">Sessões</TableHead>
                    <TableHead>Última Visita</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">Carregando clientes...</TableCell>
                    </TableRow>
                  ) : filtered.length > 0 ? (
                    filtered.map((client) => (
                      <ContextMenu key={client.id}>
                        <ContextMenuTrigger asChild>
                          <TableRow 
                            onClick={() => setSelectedClient(client)}
                            className="cursor-pointer hover:bg-accent/40"
                          >
                            <TableCell>
                              <div className="flex items-center gap-3">
                                <div className="h-10 w-10 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center shrink-0">
                                  {client.avatar_url ? (
                                    <img src={client.avatar_url} alt={client.name} className="h-full w-full rounded-full object-cover" />
                                  ) : (
                                    client.name.charAt(0).toUpperCase()
                                  )}
                                </div>
                                <span className="font-bold">{client.name}</span>
                                {client.is_student && <BookOpen className="w-3.5 h-3.5 text-primary" title="Aluno" />}
                                {client.is_barter && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary/10 text-primary border border-primary/20">
                                    <RefreshCw className="w-2.5 h-2.5" />
                                    {client.barter_description ? client.barter_description : "Permuta"}
                                    {Number(client.barter_balance || 0) !== 0 && (
                                      <span className={Number(client.barter_balance) > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>
                                        ({Number(client.barter_balance) > 0 ? "Disp." : "Pend."} R$ {Math.abs(Number(client.barter_balance)).toLocaleString("pt-BR")})
                                      </span>
                                    )}
                                  </span>
                                )}
                                {client.is_waitlist && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted text-foreground border border-border">
                                    <Clock className="w-2.5 h-2.5 text-primary" />
                                    Espera
                                  </span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-muted-foreground">{formatPhoneDisplay(client.phone)}</TableCell>
                            <TableCell>
                               <div className="flex items-center gap-1.5 flex-wrap">
                                 <span className="text-[11px] font-bold px-2.5 py-1 rounded-md bg-accent border text-foreground">
                                   {client.status}
                                 </span>
                                 {journeys.some(j => j.client_id === client.id && (j.playbook_data?.isLean || j.playbook_data?.is_lean)) && (
                                   <span className="inline-flex items-center text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border" title="Jornada Enxuta Ativa">
                                     Enxuta
                                   </span>
                                 )}
                               </div>
                            </TableCell>
                            <TableCell className="text-right font-medium">
                              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(client.totalInvoiced)}
                            </TableCell>
                            <TableCell className="font-medium text-center">{client.sessions}</TableCell>
                            <TableCell className="text-muted-foreground">{client.lastVisit}</TableCell>
                          </TableRow>
                        </ContextMenuTrigger>
                        <ContextMenuContent>
                          <ContextMenuItem onClick={() => setSelectedClient(client)}>
                            <User className="mr-2 h-4 w-4" /> Visualizar Perfil
                          </ContextMenuItem>
                          <ContextMenuItem onClick={() => handleJourneyAction(client)}>
                            <Play className="mr-2 h-4 w-4 text-primary" /> 
                            <span className="text-primary font-medium">
                              {journeys.filter(j => j.client_id === client.id).some(j => j.status !== 'Concluído') ? "Continuar Jornada" : "Iniciar Nova Jornada"}
                            </span>
                          </ContextMenuItem>
                          <ContextMenuItem onClick={() => handleToggleStudent(client)}>
                            <BookOpen className="mr-2 h-4 w-4" />
                            {client.is_student ? "Remover Aluno" : "Tornar Aluno"}
                          </ContextMenuItem>
                          <ContextMenuItem onClick={() => handleToggleBarter(client)}>
                            <RefreshCw className="mr-2 h-4 w-4" />
                            {client.is_barter ? "Desativar Permuta" : "Ativar Permuta"}
                          </ContextMenuItem>
                          <ContextMenuItem onClick={() => handleToggleAnestheticCream(client)}>
                            <Droplet className="mr-2 h-4 w-4" />
                            {client.uses_anesthetic_cream ? "Remover Pomada Anestésica" : "Usa Pomada Anestésica (+1h)"}
                          </ContextMenuItem>
                          <ContextMenuItem onClick={() => handleToggleWaitlist(client)}>
                            <Clock className="mr-2 h-4 w-4" />
                            {client.is_waitlist ? "Remover da Lista de Espera" : "Colocar na Lista de Espera"}
                          </ContextMenuItem>
                          <ContextMenuItem onClick={() => {
                            const number = client.phone.replace(/\D/g, '');
                            if (number && number.length >= 10) {
                              const phoneUrl = number.startsWith("55") ? `https://wa.me/${number}` : `https://wa.me/55${number}`;
                              openWhatsApp(phoneUrl);
                            } else toast.error("Cliente sem número de telefone válido.");
                          }}>
                            <MessageCircle className="mr-2 h-4 w-4" /> Chamar no WhatsApp
                          </ContextMenuItem>
                          <ContextMenuItem onClick={() => openEditModal(client)}>
                            <Pencil className="mr-2 h-4 w-4" /> Editar Cliente
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem className="text-red-500 focus:text-red-500" onClick={() => deleteClientContextMenu(client)}>
                            <Trash2 className="mr-2 h-4 w-4" /> Excluir Cliente
                          </ContextMenuItem>
                        </ContextMenuContent>
                      </ContextMenu>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">Nenhum cliente encontrado.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        <Dialog open={!!selectedClient} onOpenChange={(open) => !open && setSelectedClient(null)}>
          <DialogContent className="w-[96vw] sm:w-[95vw] sm:max-w-[780px] max-h-[92vh] overflow-y-auto p-0 border-0 gap-0 bg-transparent shadow-none">
            <div className="bg-background rounded-xl overflow-x-hidden w-full">
              {selectedClient && (
                <div className="space-y-3.5 sm:space-y-5 p-3 sm:p-5">
                  <div className="bg-card rounded-xl border shadow-sm p-4 sm:p-6 text-foreground space-y-4">
                    <div className="flex items-start justify-between gap-3 pr-7 sm:pr-8">
                      <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                        <div className="h-12 w-12 sm:h-16 sm:w-16 rounded-full bg-primary/10 text-primary font-bold text-lg sm:text-xl flex items-center justify-center shrink-0">
                          {selectedClient.avatar_url ? (
                            <img src={selectedClient.avatar_url} alt={selectedClient.name} className="h-full w-full rounded-full object-cover" />
                          ) : (
                            selectedClient.name.charAt(0)
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                            <h2 className="text-lg sm:text-2xl font-bold leading-tight truncate">{selectedClient.name}</h2>
                            {selectedClient.is_student && (
                              <span className="bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                                <BookOpen className="w-3 h-3" />
                                Aluno
                              </span>
                            )}
                            {selectedClient.is_barter && (
                              <span className="bg-primary/10 text-primary border border-primary/20 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                                <RefreshCw className="w-3 h-3" />
                                Permuta{selectedClient.barter_description ? `: ${selectedClient.barter_description}` : ""}
                              </span>
                            )}
                            {selectedClient.is_waitlist && (
                              <span className="bg-muted text-foreground border border-border px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                                <Clock className="w-3 h-3 text-primary" />
                                Lista de Espera
                              </span>
                            )}
                            {selectedClient.uses_anesthetic_cream && (
                              <span className="bg-primary/10 text-primary border border-primary/20 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                                <Droplet className="w-3 h-3" />
                                Pomada Anestésica (+1h)
                              </span>
                            )}
                            {selectedClient.fixed_session_value != null && (
                              <span className="bg-muted text-foreground border border-border px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                                <Zap className="w-3 h-3" />
                                Sessão fixa: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(selectedClient.fixed_session_value))}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs sm:text-sm text-muted-foreground font-medium mt-1 flex-wrap">
                            {selectedClient.phone && selectedClient.phone !== "Não informado" ? (
                              <a
                                href={`https://wa.me/55${selectedClient.phone.replace(/\D/g, '')}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="hover:text-foreground inline-flex items-center gap-1 transition-colors hover:underline"
                                title="Conversar no WhatsApp"
                              >
                                <Phone className="w-3.5 h-3.5 text-muted-foreground" />
                                <span>{selectedClient.phone}</span>
                              </a>
                            ) : (
                              <span>{selectedClient.phone}</span>
                            )}
                            {formatInstagramUrl(selectedClient.instagram) && (
                              <>
                                <span>•</span>
                                <a
                                  href={formatInstagramUrl(selectedClient.instagram)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-foreground hover:text-primary transition-colors hover:underline font-semibold"
                                  title="Abrir perfil no Instagram"
                                >
                                  <Instagram className="w-3.5 h-3.5 text-muted-foreground" />
                                  <span>{getInstagramHandle(selectedClient.instagram)}</span>
                                  <ExternalLink className="w-3 h-3 text-muted-foreground" />
                                </a>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => setClientActionsModalOpen(true)}
                        className="h-9 w-9 rounded-lg shrink-0 text-muted-foreground hover:text-foreground"
                        title="Ações do cliente"
                      >
                        <Settings className="h-4 w-4" />
                      </Button>
                    </div>

                    <div className="pt-3.5 border-t border-border/60">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs sm:text-sm">
                        <div className="space-y-0.5">
                          <span className="text-[11px] font-medium text-muted-foreground block">CRM</span>
                          <span className="inline-block bg-primary/10 text-primary px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider">{selectedClient.status}</span>
                        </div>

                        <div className="space-y-0.5">
                          <span className="text-[11px] font-medium text-muted-foreground block">Sessões</span>
                          <span className="font-semibold text-foreground">{selectedClient.sessions}</span>
                        </div>

                        <div className="space-y-0.5">
                          <span className="text-[11px] font-medium text-muted-foreground block">Última Visita</span>
                          <span className="font-semibold text-foreground">{selectedClient.lastVisit || 'N/A'}</span>
                        </div>

                        <div className="space-y-0.5">
                          <span className="text-[11px] font-medium text-muted-foreground block">Faturamento</span>
                          <span className="font-bold text-foreground">{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(selectedClient.totalInvoiced || 0)}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 pt-3.5 border-t border-border/60">
                      <div className="space-y-0.5 min-w-0">
                        <span className="text-[11px] font-medium text-muted-foreground block">Valor fixo de sessão</span>
                        <span className="font-bold text-foreground">
                          {selectedClient.fixed_session_value != null
                            ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(selectedClient.fixed_session_value))
                            : "Não definido"}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleOpenFixedValueConfig}
                        className="shrink-0"
                      >
                        <Settings className="h-3.5 w-3.5 mr-1.5" />
                        Configurar
                      </Button>
                    </div>
                  </div>

                  {/* Card de Crédito do Cliente (pagamento antecipado) */}
                  <ClientCreditCard
                    key={selectedClient.id}
                    clientId={selectedClient.id}
                    clientName={selectedClient.name}
                  />

                  {/* Card de Permuta (Troca de Serviços) */}
                  <div className="bg-card rounded-xl border shadow-sm p-4 sm:p-6 text-foreground space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                        <RefreshCw className="h-4 w-4 text-primary shrink-0" />
                        <h3 className="font-bold text-base text-foreground shrink-0">Permuta</h3>
                        {selectedClient.is_barter && (
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${
                              Number(selectedClient.barter_balance || 0) > 0
                                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                                : Number(selectedClient.barter_balance || 0) < 0
                                ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                                : "bg-muted text-muted-foreground border-border"
                            }`}
                          >
                            {Number(selectedClient.barter_balance || 0) > 0
                              ? `Disponível c/ você: R$ ${Number(selectedClient.barter_balance).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`
                              : Number(selectedClient.barter_balance || 0) < 0
                              ? `Pendente do cliente: R$ ${Math.abs(Number(selectedClient.barter_balance)).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`
                              : "Saldo: R$ 0,00 (Quitado)"}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!selectedClient.is_barter ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs gap-1.5"
                            onClick={() => handleToggleBarter(selectedClient)}
                          >
                            <Plus className="w-3.5 h-3.5" /> Ativar Permuta
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                            onClick={() => setBarterExpanded(!barterExpanded)}
                          >
                            {barterExpanded ? (
                              <>
                                <span className="hidden sm:inline">Minimizar</span>
                                <ChevronUp className="w-4 h-4" />
                              </>
                            ) : (
                              <>
                                <span className="hidden sm:inline">Expandir</span>
                                <ChevronDown className="w-4 h-4" />
                              </>
                            )}
                          </Button>
                        )}
                      </div>
                    </div>

                    {selectedClient.is_barter && barterExpanded && (
                      <div className="pt-3 border-t space-y-4 animate-in fade-in duration-150">
                        {/* Tipo / Serviço da Permuta */}
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Sobre o que é a permuta</Label>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <Input
                              placeholder="Ex: Barbeiro, Personal, Academia..."
                              value={barterDescInput}
                              onChange={(e) => setBarterDescInput(e.target.value)}
                              className="h-11 flex-1"
                            />
                            <Button
                              variant="outline"
                              className="h-11 px-4 text-xs font-semibold shrink-0"
                              disabled={savingBarter || barterDescInput.trim() === (selectedClient.barter_description || "")}
                              onClick={handleSaveBarterDescription}
                            >
                              Salvar Tipo
                            </Button>
                          </div>
                        </div>

                        {/* Lançamento de Crédito ou Pendência */}
                        <div className="p-3.5 rounded-xl border bg-muted/20 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <Label className="text-xs font-semibold">Movimentar Saldo</Label>
                            {Number(selectedClient.barter_balance || 0) !== 0 && (
                              <button
                                type="button"
                                onClick={handleClearBarterBalance}
                                disabled={savingBarter}
                                className="text-[11px] font-semibold text-muted-foreground hover:text-foreground underline"
                              >
                                Quitar / Zerar Saldo
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setBarterMoveType("credito")}
                              className={`h-10 px-3 rounded-lg border text-xs font-semibold transition-all ${
                                barterMoveType === "credito"
                                  ? "bg-card border-foreground text-foreground shadow-sm"
                                  : "bg-muted/30 border-border text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              + Crédito do Cliente (Tem comigo)
                            </button>
                            <button
                              type="button"
                              onClick={() => setBarterMoveType("pendente")}
                              className={`h-10 px-3 rounded-lg border text-xs font-semibold transition-all ${
                                barterMoveType === "pendente"
                                  ? "bg-card border-foreground text-foreground shadow-sm"
                                  : "bg-muted/30 border-border text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              - Pendente / Abater (Deve serviço)
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <div className="sm:col-span-4">
                              <CurrencyInput
                                value={barterMoveAmount}
                                onChange={(val) => setBarterMoveAmount(val)}
                              />
                            </div>
                            <div className="sm:col-span-5">
                              <Input
                                placeholder="Detalhe (Ex: Mensalidade, Sessão...)"
                                value={barterMoveNote}
                                onChange={(e) => setBarterMoveNote(e.target.value)}
                                className="h-10 text-xs bg-background"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <Button
                                className="w-full h-10 text-xs font-semibold"
                                disabled={savingBarter || !barterMoveAmount || barterMoveAmount <= 0}
                                onClick={handleAddBarterMovement}
                              >
                                Registrar
                              </Button>
                            </div>
                          </div>
                        </div>

                        {/* Histórico Recente da Permuta */}
                        {Array.isArray(selectedClient.barter_history) && selectedClient.barter_history.length > 0 && (
                          <div className="space-y-1.5">
                            <Label className="text-xs font-semibold text-muted-foreground">Últimos Registros</Label>
                            <div className="divide-y border rounded-lg bg-background/50 max-h-40 overflow-y-auto">
                              {selectedClient.barter_history.slice(0, 6).map((item: any, idx: number) => (
                                <div key={item.id || idx} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                                  <div className="min-w-0">
                                    <span className="font-medium text-foreground block truncate">{item.note || "Movimentação"}</span>
                                    <span className="text-[10px] text-muted-foreground">
                                      {item.date ? item.date.split("-").reverse().join("/") : ""}
                                    </span>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <span
                                      className={`font-bold block ${
                                        Number(item.amount) > 0
                                          ? "text-emerald-600 dark:text-emerald-400"
                                          : "text-amber-600 dark:text-amber-400"
                                      }`}
                                    >
                                      {Number(item.amount) > 0 ? "+" : "-"}R${" "}
                                      {Math.abs(Number(item.amount || 0)).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                                    </span>
                                    <span className="text-[10px] text-muted-foreground">
                                      Saldo: R$ {Math.abs(Number(item.balance_after || 0)).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                                      {Number(item.balance_after) > 0 ? " (Disp.)" : Number(item.balance_after) < 0 ? " (Pend.)" : ""}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card de Anotações & Observações do Cliente (Aberto por padrão, minimizável) */}
                  <div className="bg-card rounded-xl border shadow-sm p-4 sm:p-6 text-foreground space-y-3">
                    <div className="flex items-center justify-between border-b pb-3 gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="h-4 w-4 text-primary shrink-0" />
                        <h3 className="font-bold text-base text-foreground shrink-0">Anotações & Observações</h3>
                        {selectedClient.notes && !notesExpanded && (
                          <span className="text-xs text-muted-foreground truncate hidden sm:inline-block">
                            — {selectedClient.notes}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {!isEditingNotes && notesExpanded && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5"
                            onClick={() => {
                              setTempNotes(selectedClient.notes || "");
                              setIsEditingNotes(true);
                            }}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Editar</span>
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                          onClick={() => setNotesExpanded(!notesExpanded)}
                          title={notesExpanded ? "Minimizar anotações" : "Expandir anotações"}
                        >
                          {notesExpanded ? (
                            <>
                              <span className="hidden sm:inline">Minimizar</span>
                              <ChevronUp className="w-4 h-4" />
                            </>
                          ) : (
                            <>
                              <span className="hidden sm:inline">Expandir</span>
                              <ChevronDown className="w-4 h-4" />
                            </>
                          )}
                        </Button>
                      </div>
                    </div>

                    {notesExpanded && (
                      <div className="pt-1 animate-in fade-in duration-150 space-y-3">
                        {isEditingNotes ? (
                          <div className="space-y-3">
                            <Textarea
                              value={tempNotes}
                              onChange={(e) => setTempNotes(e.target.value)}
                              placeholder="Escreva observações importantes sobre o cliente (preferências, estilo favorito, restrições, histórico pessoal...)"
                              rows={4}
                              className="w-full text-sm resize-y min-h-[100px] bg-background"
                              autoFocus
                            />
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-9 px-3 text-xs"
                                onClick={() => {
                                  setTempNotes(selectedClient.notes || "");
                                  setIsEditingNotes(false);
                                }}
                              >
                                Cancelar
                              </Button>
                              <Button
                                size="sm"
                                className="h-9 px-3.5 text-xs font-semibold"
                                onClick={handleSaveNotes}
                              >
                                Salvar Anotações
                              </Button>
                            </div>
                          </div>
                        ) : selectedClient.notes ? (
                          <div
                            onClick={() => {
                              setTempNotes(selectedClient.notes || "");
                              setIsEditingNotes(true);
                            }}
                            className="bg-muted/20 hover:bg-muted/30 transition-colors p-3.5 rounded-lg border text-sm text-foreground whitespace-pre-wrap leading-relaxed cursor-pointer group relative"
                            title="Clique para editar as anotações"
                          >
                            <p>{selectedClient.notes}</p>
                            <span className="text-[10px] text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity absolute right-2.5 bottom-2 flex items-center gap-1">
                              <Pencil className="w-3 h-3" /> Clique para editar
                            </span>
                          </div>
                        ) : (
                          <div
                            onClick={() => {
                              setTempNotes("");
                              setIsEditingNotes(true);
                            }}
                            className="border-2 border-dashed border-border/60 hover:border-border hover:bg-muted/10 transition-colors p-6 rounded-lg text-center cursor-pointer space-y-1"
                          >
                            <p className="text-xs font-medium text-muted-foreground">Nenhuma observação registrada para este cliente.</p>
                            <p className="text-[11px] text-muted-foreground/80">Clique aqui para adicionar anotações rápidas.</p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Aba de Jornadas / Projetos do Cliente */}
                    <div className="bg-card rounded-xl border shadow-sm p-4 sm:p-6 text-foreground space-y-4">
                      <div className="flex items-center justify-between border-b pb-3">
                        <div className="flex items-center gap-3">
                          <h3 className="font-bold text-base flex items-center gap-2 text-foreground">
                            <List className="h-4 w-4 text-primary" />
                            Jornadas & Projetos
                          </h3>
                          <span className="text-xs text-muted-foreground font-medium hidden sm:inline-block">
                            {journeys.filter(j => j.client_id === selectedClient.id).length} registros
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button 
                            variant="outline" 
                            size="sm" 
                            className="h-7 text-[11px] gap-1 px-2"
                            onClick={async () => {
                              try {
                                const { data, error } = await supabase.from('journeys').insert([{ client_id: selectedClient.id, status: 'Orçamento' }]).select().single();
                                if (error) throw error;
                                
                                await supabase.from('clientes').update({ status: 'Orçamento' }).eq('id', selectedClient.id);
                                
                                toast.success("Nova jornada criada! Ela já está disponível no histórico.");
                                await fetchClients();
                              } catch (e) {
                                console.error(e);
                                toast.error("Erro ao criar jornada.");
                              }
                            }}
                          >
                            <Plus className="w-3 h-3" /> Nova Jornada
                          </Button>
                        </div>
                      </div>

                      <div className="space-y-3">
                        {journeys.filter(j => j.client_id === selectedClient.id).length > 0 ? (
                          journeys.filter(j => j.client_id === selectedClient.id).sort((a,b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).map(journey => {
                            const isLean = journey.playbook_data?.isLean || journey.playbook_data?.is_lean;
                            return (
                            <div 
                              key={journey.id} 
                              className="p-3.5 border rounded-xl bg-accent/10 hover:bg-accent/30 transition-colors flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 cursor-pointer group"
                              onClick={() => {
                                if (journey.status !== 'Concluído') {
                                  setPlaybookJourneyId(journey.id);
                                  setPlaybookClient(selectedClient);
                                  setPlaybookDefaultLean(!!isLean);
                                  setPlaybookModalOpen(true);
                                } else {
                                  setSelectedJourneyDetails(journey);
                                  setDetailsModalOpen(true);
                                }
                              }}
                            >
                              <div className="min-w-0 flex-1">
                                <p className="font-bold text-sm text-foreground flex items-center gap-2 group-hover:text-primary transition-colors">
                                  {isLean ? (
                                    <FileText className="w-3.5 h-3.5 text-muted-foreground" />
                                  ) : journey.status === 'Concluído' ? (
                                    <CheckCircle className="w-3.5 h-3.5 text-primary" />
                                  ) : (
                                    <List className="w-3.5 h-3.5 text-primary" />
                                  )}
                                  {isLean
                                    ? `Jornada Enxuta (${journey.status})`
                                    : journey.status === 'Concluído' ? 'Projeto Concluído (Antigo)' : 'Projeto em Andamento (Atual)'}
                                </p>
                                {isLean && journey.playbook_data?.projectSummary ? (
                                  <p className="text-xs text-muted-foreground mt-1 line-clamp-2 italic bg-background/50 p-1.5 rounded border">
                                    "{journey.playbook_data.projectSummary}"
                                  </p>
                                ) : (
                                  <p className="text-xs text-muted-foreground mt-1">
                                    Iniciado em: {new Date(journey.created_at).toLocaleDateString()}
                                  </p>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 mt-2 sm:mt-0 shrink-0">
                                <span className={`text-[11px] font-bold px-2.5 py-1 rounded-md border ${
                                  isLean
                                    ? "bg-muted text-muted-foreground border-border"
                                    : "bg-primary/10 text-primary border-primary/20"
                                }`}>
                                  {journey.status}
                                </span>
                                <Button size="sm" variant="ghost" className="h-7 text-[10px] bg-background/50 hover:bg-background border" onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedJourneyDetails(journey);
                                  setDetailsModalOpen(true);
                                }}>
                                  Ver Detalhes
                                </Button>
                                {journey.status !== 'Concluído' && (
                                  <Button size="sm" variant="outline" className="h-7 text-[10px]" onClick={(e) => {
                                    e.stopPropagation();
                                    setPlaybookJourneyId(journey.id);
                                    setPlaybookClient(selectedClient);
                                    setPlaybookDefaultLean(!!isLean);
                                    setPlaybookModalOpen(true);
                                  }}>
                                    {isLean ? "Editar Enxuta" : "Abrir Playbook"}
                                  </Button>
                                )}
                              </div>
                            </div>
                            );
                          })
                        ) : (
                          <p className="text-xs text-center p-6 text-muted-foreground border-2 border-dashed rounded-xl">
                            Nenhuma jornada registrada para este cliente.
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Aba de Histórico e Comprovantes do Cliente (Expansível) */}
                  <div className="bg-card rounded-xl border shadow-sm p-4 sm:p-6 text-foreground space-y-3">
                    <button
                      type="button"
                      onClick={() => setSessionsExpanded(!sessionsExpanded)}
                      className={`w-full flex items-center justify-between gap-2 text-left ${sessionsExpanded ? "border-b pb-3" : ""}`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <History className="h-4 w-4 text-primary shrink-0" />
                        <h3 className="font-bold text-sm sm:text-base text-foreground truncate">
                          Histórico de Agendamentos & Comprovantes
                        </h3>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-semibold bg-muted text-muted-foreground px-2 py-0.5 rounded-full">
                          {clientSessions.length}
                        </span>
                        {sessionsExpanded ? (
                          <ChevronUp className="w-4 h-4 text-muted-foreground" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-muted-foreground" />
                        )}
                      </div>
                    </button>

                    {sessionsExpanded && (
                      <div className="pt-1 animate-in fade-in duration-150">
                    {loadingSessions ? (
                      <p className="text-xs text-center p-4 text-muted-foreground">Carregando histórico financeiro...</p>
                    ) : clientSessions.length > 0 ? (
                      <div className="space-y-3">
                        {clientSessions.map((session) => {
                          const depositVal = Number(session.deposit || 0);
                          const totalVal = Number(session.value || 0);
                          const restanteVal = Math.max(0, totalVal - depositVal - Number(session.credit_applied || 0));
                          const depositLink = session.deposit_link || session.deposit_drive_link;
                          const sessionLink = session.drive_link || session.final_drive_link;
                          const isMentoria =
                            session.type === "Mentoria" || session.type === "Mentoria 1 a 1";

                          return (
                            <div key={session.id} className="p-3.5 border rounded-xl bg-accent/10 hover:bg-accent/30 transition-colors space-y-2.5">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div>
                                  <p className="text-sm font-bold flex items-center gap-2 text-foreground flex-wrap">
                                    {isMentoria ? (
                                      <BookOpen className="h-3.5 w-3.5 text-indigo-500" />
                                    ) : (
                                      <Calendar className="h-3.5 w-3.5 text-primary" />
                                    )}
                                    <span>
                                      {session.date ? session.date.split("-").reverse().join("/") : "Sem data"} às {session.start_time || session.startTime || "09:00"}
                                    </span>
                                    {isMentoria && (
                                      <span className="inline-flex items-center gap-1 bg-indigo-500/10 text-indigo-500 border border-indigo-500/20 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider">
                                        <BookOpen className="w-2.5 h-2.5" /> Mentoria
                                      </span>
                                    )}
                                  </p>
                                </div>

                                <div className="flex items-center gap-2">
                                  {!isMentoria && (
                                    <span className="text-xs font-bold bg-card border px-2.5 py-1 rounded-md text-foreground">
                                      Total: R$ {totalVal.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                                    </span>
                                  )}
                                  <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold ${
                                    session.status === 'Concluído' ? 'bg-primary/10 text-primary border border-primary/20' :
                                    session.status === 'Confirmado' ? 'bg-purple-500/10 text-purple-500 border border-purple-500/20' :
                                    session.status === 'Cancelado' ? 'bg-rose-500/10 text-rose-500 border border-rose-500/20' :
                                    'bg-primary/10 text-primary border border-primary/20'
                                  }`}>
                                    {session.status}
                                  </span>
                                </div>
                              </div>

                              {session.status === 'Cancelado' && (session.cancelled_by || session.cancellation_reason) && (
                                <div className="px-2.5 py-1.5 rounded-lg bg-muted/40 border border-border/60 text-[11px] text-muted-foreground">
                                  <span className="font-semibold text-foreground">Motivo:</span>{" "}
                                  {formatCancellationSummary(session).summary}
                                </div>
                              )}

                              {Array.isArray(session.additional_products) && session.additional_products.length > 0 && (
                                <div className="px-2.5 py-1.5 rounded-lg bg-muted/40 border border-border/60 text-[11px] text-muted-foreground">
                                  <span className="font-semibold text-foreground">Produtos adicionais:</span>{" "}
                                  {formatCheckoutProductsWithTotal(session.additional_products)}
                                </div>
                              )}

                              {/* Detalhamento do Sinal e Saldo com Links do Drive (ou Pauta da Mentoria) */}
                              {isMentoria ? (
                                <div className="pt-1 border-t border-border/40 text-xs text-muted-foreground flex items-center justify-between">
                                  <span>{session.notes || "Sessão de Mentoria Individual"}</span>
                                  <span className="text-[11px] font-semibold text-indigo-500">
                                    Vinculado à Mentoria
                                  </span>
                                </div>
                              ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-1 border-t border-border/40">
                                  <div className="bg-card/70 p-2 rounded-lg border flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                      <span className="text-muted-foreground text-[10px] uppercase block font-semibold">Sinal de Agendamento</span>
                                      <span className="font-bold text-primary">
                                        R$ {depositVal.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                                      </span>
                                    </div>

                                    {depositLink ? (
                                      <a
                                        href={depositLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-[11px] text-primary font-semibold hover:underline bg-primary/10 px-2 py-1 rounded"
                                      >
                                        <span>Drive Sinal</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    ) : (
                                      <span className="text-[10px] text-muted-foreground">Sem comprovante</span>
                                    )}
                                  </div>

                                  <div className="bg-card/70 p-2 rounded-lg border flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                      <span className="text-muted-foreground text-[10px] uppercase block font-semibold">Saldo Restante</span>
                                      <span className="font-bold text-foreground">
                                        R$ {restanteVal.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                                      </span>
                                    </div>

                                    {sessionLink ? (
                                      <a
                                        href={sessionLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-[11px] text-primary font-semibold hover:underline bg-primary/10 px-2 py-1 rounded"
                                      >
                                        <span>Drive Sessão</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    ) : (
                                      <span className="text-[10px] text-muted-foreground">Sem comprovante</span>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-center p-6 text-muted-foreground border-2 border-dashed rounded-xl">
                        Nenhum agendamento ou recebimento registrado para este cliente.
                      </p>
                    )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* Mini Janela (Pop-up) de Ações do Cliente */}
        <Dialog open={clientActionsModalOpen} onOpenChange={setClientActionsModalOpen}>
          <DialogContent className="w-[92vw] sm:max-w-[380px] rounded-xl p-5">
            <DialogHeader className="pb-2">
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <Settings className="h-4 w-4 text-primary" />
                {selectedClient?.name || "Ações do Cliente"}
              </DialogTitle>
            </DialogHeader>
            {selectedClient && (
              <div className="flex flex-col gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  className="justify-start h-10 px-3 text-sm font-medium text-primary hover:text-primary hover:bg-primary/10"
                  onClick={async () => {
                    setClientActionsModalOpen(false);
                    const clientJourneys = journeys.filter(j => j.client_id === selectedClient.id);
                    const latestJourney = clientJourneys.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];

                    if (clientJourneys.length === 0 || (latestJourney && latestJourney.status === 'Concluído')) {
                      try {
                        const { error } = await supabase.from('journeys').insert([{ client_id: selectedClient.id, status: 'Orçamento' }]).select().single();
                        if (error) throw error;
                        await supabase.from('clientes').update({ status: 'Orçamento' }).eq('id', selectedClient.id);
                        toast.success("Nova jornada criada! Ela já está disponível no histórico.");
                        await fetchClients();
                      } catch (e) {
                        console.error(e);
                        toast.error("Erro ao criar jornada.");
                      }
                    } else {
                      setPlaybookJourneyId(latestJourney.id);
                      setPlaybookClient(selectedClient);
                      setPlaybookModalOpen(true);
                    }
                  }}
                >
                  <Play className="h-4 w-4 mr-2.5 shrink-0" />
                  {journeys.filter(j => j.client_id === selectedClient.id).some(j => j.status !== 'Concluído') ? "Continuar Jornada" : "Iniciar Nova Jornada"}
                </Button>

                <div className="h-px bg-border my-1" />

                <Button
                  type="button"
                  variant="ghost"
                  className="justify-start h-10 px-3 text-sm font-normal"
                  onClick={async () => {
                    setClientActionsModalOpen(false);
                    try {
                      const newStatus = !selectedClient.is_student;
                      const { error } = await supabase.from('clientes').update({ is_student: newStatus }).eq('id', selectedClient.id);
                      if (error) throw error;
                      toast.success(newStatus ? "Registrado como aluno!" : "Removido dos alunos.");
                      setSelectedClient({ ...selectedClient, is_student: newStatus });
                      await fetchClients();
                    } catch (e) {
                      console.error(e);
                      toast.error("Erro ao atualizar status de aluno.");
                    }
                  }}
                >
                  <BookOpen className="h-4 w-4 mr-2.5 shrink-0 text-muted-foreground" />
                  {selectedClient.is_student ? 'Remover Aluno' : 'Registrar como Aluno'}
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  className="justify-start h-10 px-3 text-sm font-normal"
                  onClick={() => {
                    setClientActionsModalOpen(false);
                    handleToggleBarter(selectedClient);
                  }}
                >
                  <RefreshCw className="h-4 w-4 mr-2.5 shrink-0 text-muted-foreground" />
                  {selectedClient.is_barter ? 'Desativar Permuta' : 'Ativar Permuta'}
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  className="justify-start h-10 px-3 text-sm font-normal"
                  onClick={() => {
                    setClientActionsModalOpen(false);
                    handleToggleAnestheticCream(selectedClient);
                  }}
                >
                  <Droplet className="h-4 w-4 mr-2.5 shrink-0 text-muted-foreground" />
                  {selectedClient.uses_anesthetic_cream ? 'Remover Pomada Anestésica' : 'Este cliente é Pomada Anestésica'}
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  className="justify-start h-10 px-3 text-sm font-normal"
                  onClick={() => {
                    setClientActionsModalOpen(false);
                    handleToggleWaitlist(selectedClient);
                  }}
                >
                  <Clock className="h-4 w-4 mr-2.5 shrink-0 text-muted-foreground" />
                  {selectedClient.is_waitlist ? 'Remover da Lista de Espera' : 'Colocar na Lista de Espera'}
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  className="justify-start h-10 px-3 text-sm font-normal"
                  onClick={() => {
                    setClientActionsModalOpen(false);
                    openEditModal(selectedClient);
                  }}
                >
                  <Pencil className="h-4 w-4 mr-2.5 shrink-0 text-muted-foreground" />
                  Editar Cliente
                </Button>

                <div className="h-px bg-border my-1" />

                <Button
                  type="button"
                  variant="ghost"
                  className="justify-start h-10 px-3 text-sm font-medium text-destructive hover:text-destructive hover:bg-destructive/10"
                  onClick={() => {
                    setClientActionsModalOpen(false);
                    handleDeleteClient();
                  }}
                >
                  <Trash2 className="h-4 w-4 mr-2.5 shrink-0" />
                  Excluir Cliente
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>

        <TabsContent value="jornada" className="m-0 space-y-4">
          {/* Barra de Controles e Alternância de Visualização (Kanban vs Tabela) */}
          <div className="bg-card rounded-xl border shadow-sm p-3.5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Buscar por cliente, telefone ou resumo..."
                  value={journeySearch}
                  onChange={(e) => setJourneySearch(e.target.value)}
                  className="pl-9 bg-accent/20 h-11 text-sm"
                />
              </div>

              <div className="w-full sm:w-[180px]">
                <Select value={journeyStageFilter} onValueChange={setJourneyStageFilter}>
                  <SelectTrigger className="w-full h-11 bg-card text-sm">
                    <SelectValue placeholder="Todos os Estágios" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os Estágios</SelectItem>
                    {JOURNEY_STAGES.map((stage) => (
                      <SelectItem key={stage.id} value={stage.id}>{stage.title}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="w-full sm:w-[180px]">
                <Select value={journeyTypeFilter} onValueChange={setJourneyTypeFilter}>
                  <SelectTrigger className="w-full h-11 bg-card text-sm">
                    <SelectValue placeholder="Todos os Modelos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os Modelos</SelectItem>
                    <SelectItem value="lean">Jornada Enxuta</SelectItem>
                    <SelectItem value="standard">Playbook Padrão</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center self-end sm:self-auto rounded-lg border bg-muted p-1 h-11 shrink-0">
              <button
                type="button"
                onClick={() => setJourneyView("kanban")}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-semibold transition-all h-full ${
                  journeyView === "kanban"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                Kanban
              </button>
              <button
                type="button"
                onClick={() => setJourneyView("tabela")}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-semibold transition-all h-full ${
                  journeyView === "tabela"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <TableIcon className="w-3.5 h-3.5" />
                Tabela
              </button>
            </div>
          </div>

          {/* VISUALIZAÇÃO 1: KANBAN */}
          {(() => { const cont = projectsToContinue(journeys, appointments); return cont.length > 0 ? (
            <div className="bg-card border rounded-2xl p-3 mb-4">
              <h3 className="font-bold text-sm text-foreground mb-1">Continuar projeto ({cont.length})</h3>
              <p className="text-[11px] text-muted-foreground mb-2">Projeto ativo sem próxima sessão marcada — lista pra trabalhar a venda da continuação.</p>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {cont.map(({ journey, badge, daysSinceLast }) => (
                  <div key={journey.id} className="flex flex-wrap items-center gap-2 border rounded-xl px-3 py-2 bg-muted/20">
                    <span className="font-bold text-xs text-foreground min-w-0 truncate">{journey.client?.name || "Cliente"}</span>
                    {badge && <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20">{badge} sessões</span>}
                    <span className="text-[11px] text-muted-foreground">{daysSinceLast == null ? "sem sessão concluída" : `última há ${daysSinceLast}d`}</span>
                    {journey.client?.phone && journey.client.phone !== "Não informado" && (
                      <a href={`https://wa.me/55${journey.client.phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer"
                        className="ml-auto flex items-center gap-1 px-2 py-1 rounded font-medium text-[10px] text-muted-foreground hover:text-foreground border bg-background/50">
                        <MessageCircle className="w-3 h-3" /> WhatsApp
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null; })()}

          {(() => {
            const counts = [30, 60, 100].map(d => ({ d, n: inactiveClients(clients, appointments, d).length }));
            const inativos = inactiveClients(clients, appointments, inactiveDays);
            return (
            <div className="bg-card border rounded-2xl p-3 mb-4">
              <h3 className="font-bold text-sm text-foreground mb-1">Clientes inativos — reativar ({inativos.length})</h3>
              <p className="text-[11px] text-muted-foreground mb-2">Sem sessão concluída há X dias e sem próxima marcada — lista pra chamar de volta (ex.: um café no estúdio).</p>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {counts.map(({ d, n }) => (
                  <button key={d} type="button" onClick={() => setInactiveDays(d)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-all ${inactiveDays === d ? "bg-primary text-primary-foreground border-primary" : "bg-muted/30 text-muted-foreground hover:text-foreground"}`}>
                    {d} dias ({n})
                  </button>
                ))}
              </div>
              {inativos.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">Nenhum cliente inativo há {inactiveDays}+ dias.</p>
              ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {inativos.map(({ client, completed, lastDate, daysSinceLast }) => (
                  <div key={client.id} className="flex flex-wrap items-center gap-2 border rounded-xl px-3 py-2 bg-muted/20">
                    <span className="font-bold text-xs text-foreground min-w-0 truncate">{client.name}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20">{daysSinceLast}d sem vir</span>
                    <span className="text-[11px] text-muted-foreground">última {new Date(`${lastDate}T12:00:00`).toLocaleDateString("pt-BR")} · {completed} {completed === 1 ? "sessão" : "sessões"}</span>
                    {client.phone && client.phone !== "Não informado" && (
                      <a href={`https://wa.me/55${client.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Oi ${(client.name || "").split(" ")[0]}! Faz um tempo que a gente não se vê por aqui. Passa no estúdio tomar um café comigo qualquer dia desses? Quero saber como tá tua tattoo e o que tu tá pensando pra próxima.`)}`} target="_blank" rel="noreferrer"
                        className="ml-auto flex items-center gap-1 px-2 py-1 rounded font-medium text-[10px] text-muted-foreground hover:text-foreground border bg-background/50">
                        <MessageCircle className="w-3 h-3" /> Chamar pro café
                      </a>
                    )}
                  </div>
                ))}
              </div>
              )}
            </div>
            );
          })()}

          {journeyView === "kanban" && (
            <div>
              {/* Indicador de Swipe para Mobile */}
              <div className="md:hidden flex items-center justify-center gap-2 text-xs text-muted-foreground mb-3 animate-pulse">
                <span className="font-medium">Deslize para os lados para ver as etapas</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </div>
              
              <div className="flex md:grid md:grid-cols-3 lg:grid-cols-6 gap-4 md:gap-3 overflow-x-auto pb-6 snap-x snap-mandatory [&::-webkit-scrollbar]:hidden [-ms-overflow-style:'none'] [scrollbar-width:none] -mx-4 px-4 md:mx-0 md:px-0">
                {(journeyStageFilter === "all" ? JOURNEY_STAGES : JOURNEY_STAGES.filter(s => s.id === journeyStageFilter)).map((stage) => {
                  const stageJourneys = journeys.filter(j => {
                    if (j.status !== stage.id) return false;
                    
                    const clientName = (j.client?.name || "").toLowerCase();
                    const clientPhone = (j.client?.phone || "");
                    const summary = (j.playbook_data?.projectSummary || "").toLowerCase();
                    const query = journeySearch.toLowerCase();
                    if (query && !clientName.includes(query) && !clientPhone.includes(query) && !summary.includes(query)) {
                      return false;
                    }

                    const isLean = !!(j.playbook_data?.isLean || j.playbook_data?.is_lean);
                    if (journeyTypeFilter === "lean" && !isLean) return false;
                    if (journeyTypeFilter === "standard" && isLean) return false;

                    return true;
                  });

                  return (
                    <div 
                      key={stage.id} 
                      className={`w-[85vw] sm:w-[320px] md:w-auto shrink-0 snap-start rounded-2xl p-3 flex flex-col h-[calc(100dvh-18rem)] min-h-[500px] transition-all border-2 ${draggedOverStage === stage.id ? 'bg-primary/5 border-primary/50 border-dashed scale-[1.02]' : 'bg-muted/20 border-transparent'}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (draggedOverStage !== stage.id) setDraggedOverStage(stage.id);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDraggedOverStage(null);
                        const journeyId = e.dataTransfer.getData("journeyId");
                        if (journeyId && journeyId !== "") {
                          handleUpdateJourneyStatus(journeyId, stage.id);
                        }
                      }}
                    >
                      {/* Cabeçalho da Coluna do Kanban */}
                      <div className={`flex items-center justify-between mb-3 p-2 rounded-xl border ${stage.headerBg}`}>
                        <div className="flex items-center gap-1.5 overflow-hidden">
                          <div className="bg-card p-1.5 rounded-md shadow-sm shrink-0">
                            {stage.icon}
                          </div>
                          <h3 className="font-bold text-xs text-foreground truncate">{stage.title}</h3>
                        </div>
                        <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold shrink-0 ${stage.badgeBg}`}>
                          {stageJourneys.length}
                        </span>
                      </div>

                      {/* Lista de Cards da Coluna */}
                      <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 [&::-webkit-scrollbar]:hidden">
                        {stageJourneys.length > 0 ? (
                          stageJourneys.map((journey) => {
                            const isLean = !!(journey.playbook_data?.isLean || journey.playbook_data?.is_lean);
                            const foundClient = clients.find(c => c.id === journey.client_id) || { id: journey.client_id, name: journey.client?.name || "Cliente", phone: journey.client?.phone || "" };

                            return (
                              <div
                                key={journey.id}
                                draggable
                                onDragStart={(e) => {
                                  e.dataTransfer.setData("journeyId", journey.id);
                                }}
                                onDragEnd={() => setDraggedOverStage(null)}
                                onClick={() => {
                                  setPlaybookJourneyId(journey.id);
                                  setPlaybookClient(foundClient);
                                  setPlaybookDefaultLean(isLean);
                                  setPlaybookModalOpen(true);
                                }}
                                className="bg-card border shadow-sm hover:shadow-md transition-all rounded-xl p-3 cursor-grab active:cursor-grabbing group hover:border-primary/50 space-y-2.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <div className="h-8 w-8 rounded-full bg-primary/10 text-primary font-bold text-xs flex items-center justify-center shrink-0">
                                      {journey.client?.avatar_url ? (
                                        <img src={journey.client.avatar_url} alt={journey.client.name} className="h-full w-full rounded-full object-cover" />
                                      ) : (
                                        journey.client?.name?.charAt(0) || '?'
                                      )}
                                    </div>
                                    <div className="overflow-hidden min-w-0">
                                      <div className="flex items-center gap-1">
                                        <h4 className="font-bold text-xs text-foreground group-hover:text-primary transition-colors truncate">
                                          {journey.client?.name || "Cliente"}
                                        </h4>
                                        {journey.client?.is_student && <BookOpen className="w-3.5 h-3.5 text-muted-foreground shrink-0" title="Aluno" />}
                                      </div>
                                      <p className="text-[10px] text-muted-foreground">{journey.client?.phone || ""}</p>
                                    </div>
                                  </div>

                                  {isLean && (
                                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-muted border text-muted-foreground shrink-0">
                                      Enxuta
                                    </span>
                                  )}
                                </div>

                                {(() => { const b = sessionBadge(journey.playbook_data, completedSessions(appointments, journey)); return b ? (
                                  <p className="text-[10px] font-bold px-2 py-1 rounded-md bg-primary/10 text-primary border border-primary/20 inline-block">{b} sessões</p>
                                ) : null; })()}

                                {journey.playbook_data?.projectSummary && (
                                  <p className="text-[11px] text-muted-foreground line-clamp-2 bg-muted/30 p-2 rounded-lg border border-border/40 text-left">
                                    "{journey.playbook_data.projectSummary}"
                                  </p>
                                )}

                                {/* Ações Rápidas no Card */}
                                <div className="flex items-center justify-between pt-2 border-t text-[11px] gap-1">
                                  {journey.client?.phone && journey.client.phone !== "Não informado" ? (
                                    <a
                                      href={`https://wa.me/55${journey.client.phone.replace(/\D/g, '')}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="flex items-center gap-1 px-2 py-1 rounded font-medium transition-colors text-[10px] text-muted-foreground hover:text-foreground border bg-background/50 hover:bg-background"
                                    >
                                      <MessageCircle className="w-3 h-3 text-muted-foreground" />
                                      WhatsApp
                                    </a>
                                  ) : (
                                    <span className="text-[10px] text-muted-foreground">Sem telefone</span>
                                  )}

                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 text-[10px] px-2 text-muted-foreground hover:text-foreground"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedJourneyDetails(journey);
                                      setDetailsModalOpen(true);
                                    }}
                                  >
                                    Detalhes
                                  </Button>
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <div className="flex flex-col items-center justify-center h-24 border-2 border-dashed border-border/50 rounded-xl bg-muted/10">
                            <p className="text-[11px] text-muted-foreground font-medium">Vazio</p>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* VISUALIZAÇÃO 2: TABELA */}
          {journeyView === "tabela" && (
            <div className="bg-card rounded-xl border shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="font-semibold text-xs text-foreground">Cliente</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground">Contato</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground">Estágio CRM</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground">Modelo</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground">Resumo do Projeto</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground">Início</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(() => {
                      const tableJourneys = journeys.filter(j => {
                        const clientName = (j.client?.name || "").toLowerCase();
                        const clientPhone = (j.client?.phone || "");
                        const summary = (j.playbook_data?.projectSummary || "").toLowerCase();
                        const query = journeySearch.toLowerCase();
                        if (query && !clientName.includes(query) && !clientPhone.includes(query) && !summary.includes(query)) {
                          return false;
                        }

                        if (journeyStageFilter !== "all" && j.status !== journeyStageFilter) {
                          return false;
                        }

                        const isLean = !!(j.playbook_data?.isLean || j.playbook_data?.is_lean);
                        if (journeyTypeFilter === "lean" && !isLean) return false;
                        if (journeyTypeFilter === "standard" && isLean) return false;

                        return true;
                      });

                      if (tableJourneys.length === 0) {
                        return (
                          <TableRow>
                            <TableCell colSpan={7} className="h-28 text-center text-muted-foreground text-xs">
                              Nenhuma jornada encontrada com os filtros selecionados.
                            </TableCell>
                          </TableRow>
                        );
                      }

                      return tableJourneys.map(journey => {
                        const isLean = !!(journey.playbook_data?.isLean || journey.playbook_data?.is_lean);
                        const foundClient = clients.find(c => c.id === journey.client_id) || {
                          id: journey.client_id,
                          name: journey.client?.name || "Cliente",
                          phone: journey.client?.phone || "",
                          avatar_url: journey.client?.avatar_url
                        };

                        return (
                          <TableRow
                            key={journey.id}
                            className="hover:bg-muted/20 cursor-pointer transition-colors"
                            onClick={() => {
                              setPlaybookJourneyId(journey.id);
                              setPlaybookClient(foundClient);
                              setPlaybookDefaultLean(isLean);
                              setPlaybookModalOpen(true);
                            }}
                          >
                            <TableCell className="font-medium text-xs">
                              <div className="flex items-center gap-2">
                                <div className="h-7 w-7 rounded-full bg-primary/10 text-primary font-bold text-xs flex items-center justify-center shrink-0">
                                  {foundClient.avatar_url ? (
                                    <img src={foundClient.avatar_url} alt={foundClient.name} className="h-full w-full rounded-full object-cover" />
                                  ) : (
                                    foundClient.name.charAt(0)
                                  )}
                                </div>
                                <div className="flex flex-col">
                                  <span className="font-bold text-foreground">{foundClient.name}</span>
                                  {journey.client?.is_student && (
                                    <span className="text-[10px] text-muted-foreground">Aluno</span>
                                  )}
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                              {foundClient.phone || "Não informado"}
                            </TableCell>
                            <TableCell className="text-xs whitespace-nowrap">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-muted border text-foreground">
                                {journey.status}
                              </span>
                            </TableCell>
                            <TableCell className="text-xs whitespace-nowrap">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border ${
                                isLean ? "bg-muted text-muted-foreground border-border" : "bg-primary/5 text-primary border-primary/20"
                              }`}>
                                {isLean ? "Jornada Enxuta" : "Playbook Padrão"}
                              </span>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground max-w-[280px]">
                              <p className="truncate">
                                {journey.playbook_data?.projectSummary || foundClient.notes || "Sem resumo informado"}
                              </p>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                              {journey.created_at ? new Date(journey.created_at).toLocaleDateString("pt-BR") : "—"}
                            </TableCell>
                            <TableCell className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-end gap-1.5">
                                {foundClient.phone && foundClient.phone !== "Não informado" && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
                                    asChild
                                  >
                                    <a
                                      href={`https://wa.me/55${foundClient.phone.replace(/\D/g, '')}`}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      <MessageCircle className="w-3.5 h-3.5 mr-1" />
                                      WhatsApp
                                    </a>
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 px-2 text-xs"
                                  onClick={() => {
                                    setSelectedJourneyDetails(journey);
                                    setDetailsModalOpen(true);
                                  }}
                                >
                                  Detalhes
                                </Button>
                                <Button
                                  size="sm"
                                  className="h-8 px-2.5 text-xs font-semibold"
                                  onClick={() => {
                                    setPlaybookJourneyId(journey.id);
                                    setPlaybookClient(foundClient);
                                    setPlaybookDefaultLean(isLean);
                                    setPlaybookModalOpen(true);
                                  }}
                                >
                                  {isLean ? "Abrir" : "Playbook"}
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      });
                    })()}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </TabsContent>


        <TabsContent value="inteligencia" className="m-0">
          <AgendaIntelligence appointments={appointments} clients={clients} />
        </TabsContent>

        <TabsContent value="remarcar" className="m-0">
          <AgendaReschedule 
            appointments={appointments} 
            clients={clients} 
            onEdit={(appt, formDataObj) => {
              toast.info("Edição de agendamento transferida para o calendário.");
            }} 
            onRefresh={fetchClients}
          />
        </TabsContent>

        {/* ABA 5: LISTA DE ESPERA */}
        <TabsContent value="espera" className="m-0 space-y-4">
          <div className="bg-card rounded-xl border border-border shadow-2xs text-foreground overflow-hidden">
            {/* Barra Superior: Busca + Botão Adicionar */}
            <div className="p-3 sm:p-4 border-b border-border/60 flex items-center justify-between gap-2">
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Buscar na lista de espera..."
                  value={waitlistSearch}
                  onChange={(e) => setWaitlistSearch(e.target.value)}
                  className="pl-9 bg-muted/30 border-border/80 h-10 sm:h-11 rounded-xl text-xs sm:text-sm"
                />
              </div>
              <Button
                size="sm"
                onClick={() => {
                  setSelectedWaitlistClientId("");
                  setWaitlistNoteInput("");
                  setWaitlistCandidateSearch("");
                  setAddWaitlistModalOpen(true);
                }}
                className="h-10 sm:h-11 px-3 sm:px-4 rounded-xl gap-1.5 text-xs font-semibold shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="sm:hidden">Adicionar</span>
                <span className="hidden sm:inline">Adicionar à Lista de Espera</span>
              </Button>
            </div>

            {(() => {
              const waitlistList = clients
                .filter((c) => c.is_waitlist)
                .filter((c) => {
                  if (!waitlistSearch.trim()) return true;
                  const q = waitlistSearch.toLowerCase();
                  return (
                    c.name.toLowerCase().includes(q) ||
                    c.phone.includes(q) ||
                    (c.waitlist_notes || "").toLowerCase().includes(q)
                  );
                });

              if (waitlistList.length === 0) {
                return (
                  <div className="p-10 text-center text-muted-foreground text-xs">
                    Nenhum cliente na Lista de Espera no momento.
                  </div>
                );
              }

              return (
                <div className="p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {waitlistList.map((client) => {
                    const cleanDigits = (client.phone || "").replace(/\D/g, "");
                    const hasValidPhone = cleanDigits.length >= 10;

                    return (
                      <div
                        key={client.id}
                        className="rounded-xl border border-border/80 bg-background overflow-hidden flex flex-col justify-between shadow-2xs hover:border-border transition-colors"
                      >
                        {/* Topo do Card: Avatar + Nome + Contato/Observação */}
                        <div
                          onClick={() => setSelectedClient(client)}
                          className="p-3.5 flex items-start justify-between gap-3 cursor-pointer hover:bg-muted/15 transition-colors"
                        >
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary text-xs font-bold flex items-center justify-center shrink-0 border border-primary/15">
                              {client.avatar_url ? (
                                <img
                                  src={client.avatar_url}
                                  alt={client.name}
                                  className="h-full w-full rounded-xl object-cover"
                                />
                              ) : (
                                client.name.charAt(0).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <span className="font-bold text-sm text-foreground block truncate">
                                {client.name}
                              </span>
                              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground flex-wrap">
                                <span className="inline-flex items-center gap-1 bg-muted/60 px-1.5 py-0.5 rounded-md border border-border/60 font-medium text-foreground/80">
                                  <Phone className="w-3 h-3 text-muted-foreground" />
                                  {formatPhoneDisplay(client.phone)}
                                </span>
                                {client.waitlist_added_at && (
                                  <span className="inline-flex items-center gap-1 bg-muted/60 px-1.5 py-0.5 rounded-md border border-border/60 font-medium text-foreground/80">
                                    <Clock className="w-3 h-3 text-muted-foreground" />
                                    Desde {new Date(client.waitlist_added_at).toLocaleDateString("pt-BR")}
                                  </span>
                                )}
                              </div>
                              {client.waitlist_notes && (
                                <p className="text-xs text-muted-foreground bg-muted/40 px-2.5 py-1.5 rounded-lg border border-border/60 mt-1.5 line-clamp-2">
                                  {client.waitlist_notes}
                                </p>
                              )}
                            </div>
                          </div>

                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-accent border border-border/80 text-foreground shrink-0">
                            {client.status}
                          </span>
                        </div>

                        {/* Recorte Inferior: Grade de 3 Colunas no Mobile, Botões Compactos à Direita no Web */}
                        <div className="px-2.5 sm:px-3.5 py-2 bg-muted/30 border-t border-border/70 grid grid-cols-3 sm:flex sm:items-center sm:justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={!hasValidPhone}
                            className="h-8 px-2 sm:px-3 text-[11px] sm:text-xs font-semibold gap-1.5 rounded-lg bg-card border-border/80 hover:bg-accent w-full sm:w-auto"
                            onClick={() => {
                              if (!hasValidPhone) {
                                toast.error("Cliente sem WhatsApp válido.");
                                return;
                              }
                              const phone = cleanDigits.startsWith("55") ? cleanDigits : `55${cleanDigits}`;
                              const msg = `Fala ${client.name}, tudo bem? Surgiu uma vaga aqui na agenda! Você consegue vir tatuar?`;
                              openWhatsApp(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`);
                            }}
                          >
                            <MessageCircle className="w-3.5 h-3.5 text-primary shrink-0" />
                            <span className="truncate">WhatsApp</span>
                          </Button>

                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 px-2 sm:px-3 text-[11px] sm:text-xs font-semibold gap-1.5 rounded-lg bg-card border-border/80 hover:bg-destructive/10 hover:text-destructive w-full sm:w-auto"
                            title="Remover da Lista de Espera"
                            onClick={() => handleToggleWaitlist(client)}
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">Remover</span>
                          </Button>

                          <Button
                            variant="default"
                            size="sm"
                            className="h-8 px-2 sm:px-3.5 text-[11px] sm:text-xs font-semibold gap-1.5 rounded-lg w-full sm:w-auto shadow-2xs"
                            onClick={() => {
                              setQuickSlotClient(client);
                              setQuickSlotData({
                                date: new Date().toISOString().split("T")[0],
                                startTime: "14:00",
                                endTime: "17:00",
                                value: 0,
                              });
                            }}
                          >
                            <Calendar className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">Encaixar</span>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </TabsContent>
      </Tabs>

      {/* Modal Adicionar Cliente à Lista de Espera */}
      <Dialog open={addWaitlistModalOpen} onOpenChange={setAddWaitlistModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Adicionar à Lista de Espera</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Selecionar Cliente</Label>
              <Input
                placeholder="Buscar cliente por nome ou telefone..."
                value={waitlistCandidateSearch}
                onChange={(e) => setWaitlistCandidateSearch(e.target.value)}
                className="h-10 text-xs"
              />
              <div className="border rounded-lg max-h-44 overflow-y-auto divide-y bg-card mt-1.5">
                {clients
                  .filter((c) => !c.is_waitlist)
                  .filter((c) => {
                    if (!waitlistCandidateSearch.trim()) return true;
                    const q = waitlistCandidateSearch.toLowerCase();
                    return c.name.toLowerCase().includes(q) || c.phone.includes(q);
                  })
                  .slice(0, 20)
                  .map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedWaitlistClientId(c.id)}
                      className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between transition-colors ${
                        selectedWaitlistClientId === c.id
                          ? "bg-primary/10 text-primary font-bold"
                          : "hover:bg-accent/50 text-foreground"
                      }`}
                    >
                      <span className="truncate">{c.name}</span>
                      <span className="text-[11px] text-muted-foreground shrink-0 ml-2">{c.phone}</span>
                    </button>
                  ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Observação / Disponibilidade</Label>
              <Input
                placeholder="Ex: Disponível à tarde, dinheiro na mão, fechamento..."
                value={waitlistNoteInput}
                onChange={(e) => setWaitlistNoteInput(e.target.value)}
                className="h-11"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddWaitlistModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleConfirmAddWaitlist} disabled={!selectedWaitlistClientId}>
              Salvar na Lista
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Agendar Encaixe Rápido da Lista de Espera */}
      <Dialog open={!!quickSlotClient} onOpenChange={(open) => !open && setQuickSlotClient(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Encaixar Cliente na Agenda</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="bg-muted p-3 rounded-lg text-xs">
              <span className="font-bold text-sm text-foreground block">{quickSlotClient?.name}</span>
              {quickSlotClient?.waitlist_notes && (
                <span className="text-muted-foreground block mt-0.5">{quickSlotClient.waitlist_notes}</span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Data da Sessão</Label>
                <Input
                  type="date"
                  value={quickSlotData.date}
                  onChange={(e) => setQuickSlotData((prev) => ({ ...prev, date: e.target.value }))}
                  className="h-11"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Valor da Sessão</Label>
                <CurrencyInput
                  value={quickSlotData.value}
                  onChange={(val) => setQuickSlotData((prev) => ({ ...prev, value: val }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Início</Label>
                <Input
                  type="time"
                  value={quickSlotData.startTime}
                  onChange={(e) => setQuickSlotData((prev) => ({ ...prev, startTime: e.target.value }))}
                  className="h-11"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Término</Label>
                <Input
                  type="time"
                  value={quickSlotData.endTime}
                  onChange={(e) => setQuickSlotData((prev) => ({ ...prev, endTime: e.target.value }))}
                  className="h-11"
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setQuickSlotClient(null)}>
              Cancelar
            </Button>
            <Button onClick={handleConfirmQuickSlot}>Confirmar Encaixe</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Add Client */}
      <Dialog open={isAddingClient} onOpenChange={setIsAddingClient}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Novo Cliente (Cadastro Rápido)</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Nome Completo *</Label>
              <Input
                placeholder="Ex: Lucas Silva"
                value={newClientData.name}
                onChange={(e) => setNewClientData({ ...newClientData, name: e.target.value })}
                className="h-11"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">WhatsApp</Label>
                <Input
                  placeholder="(11) 99999-9999"
                  value={newClientData.phone}
                  onChange={(e) => setNewClientData({ ...newClientData, phone: e.target.value })}
                  className="h-11"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Instagram (URL ou @)</Label>
                <div className="relative">
                  <Input
                    placeholder="Ex: @usuario ou link"
                    value={newClientData.instagram}
                    onChange={(e) => setNewClientData({ ...newClientData, instagram: e.target.value })}
                    onBlur={(e) => {
                      const formatted = formatInstagramUrl(e.target.value);
                      if (formatted) {
                        setNewClientData(prev => ({ ...prev, instagram: formatted }));
                      }
                    }}
                    className="h-11 pl-9"
                  />
                  <Instagram className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* Seletor de Jornada Enxuta (Bypass) */}
            <div className="p-3.5 rounded-xl border bg-muted/30 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-muted-foreground" />
                  <div>
                    <p className="text-xs font-bold text-foreground">Iniciar na Jornada Enxuta (Bypass)</p>
                    <p className="text-[10px] text-muted-foreground">Pula o playbook para clientes antigos ou projetos diretos</p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  id="leanCheck"
                  checked={newClientData.isLeanJourney}
                  onChange={(e) => setNewClientData({ ...newClientData, isLeanJourney: e.target.checked })}
                  className="h-4 w-4 rounded border-border text-primary focus:ring-primary accent-primary cursor-pointer"
                />
              </div>

              {newClientData.isLeanJourney && (
                <div className="space-y-3 pt-2 border-t border-border animate-in fade-in">
                  <div className="space-y-1.5">
                    <Label className="text-[11px] font-semibold text-foreground">Status Inicial</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setNewClientData({ ...newClientData, leanStatus: "Projeto em Andamento" })}
                        className={`h-11 px-3 rounded-lg border text-xs font-semibold transition-all ${
                          newClientData.leanStatus === "Projeto em Andamento"
                            ? "bg-card border-foreground text-foreground shadow-sm"
                            : "bg-muted/30 border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Em Andamento
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewClientData({ ...newClientData, leanStatus: "Concluído" })}
                        className={`h-11 px-3 rounded-lg border text-xs font-semibold transition-all ${
                          newClientData.leanStatus === "Concluído"
                            ? "bg-card border-foreground text-foreground shadow-sm"
                            : "bg-muted/30 border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Concluído
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-[11px] font-semibold text-foreground">História & Resumo do Projeto (Opcional)</Label>
                    <Textarea
                      rows={3}
                      placeholder="Ex: Fechamento de braço oriental. Já foram feitas 2 sessões..."
                      value={newClientData.leanSummary}
                      onChange={(e) => setNewClientData({ ...newClientData, leanSummary: e.target.value })}
                      className="text-xs resize-none"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddingClient(false)}>Cancelar</Button>
            <Button onClick={handleCreateClient}>Salvar Cliente</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Edit Client */}
      <Dialog open={isEditingClient} onOpenChange={setIsEditingClient}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Editar Cliente</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Nome Completo *</Label>
              <Input
                value={editClientData.name}
                onChange={(e) => setEditClientData({ ...editClientData, name: e.target.value })}
                className="h-11"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">WhatsApp</Label>
                <Input
                  value={editClientData.phone}
                  onChange={(e) => setEditClientData({ ...editClientData, phone: e.target.value })}
                  placeholder="(11) 99999-9999"
                  className="h-11"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Instagram (URL ou @)</Label>
                <div className="relative">
                  <Input
                    value={editClientData.instagram}
                    onChange={(e) => setEditClientData({ ...editClientData, instagram: e.target.value })}
                    onBlur={(e) => {
                      const formatted = formatInstagramUrl(e.target.value);
                      if (formatted) {
                        setEditClientData(prev => ({ ...prev, instagram: formatted }));
                      }
                    }}
                    placeholder="Ex: @usuario ou https://..."
                    className="h-11 pl-9"
                  />
                  <Instagram className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>

            {formatInstagramUrl(editClientData.instagram) && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground px-1 -mt-1">
                <span>Link direto:</span>
                <a
                  href={formatInstagramUrl(editClientData.instagram)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-foreground hover:text-primary transition-colors underline-offset-4 hover:underline inline-flex items-center gap-1 font-medium truncate max-w-[320px]"
                >
                  {formatInstagramUrl(editClientData.instagram)}
                  <ExternalLink className="w-3 h-3 text-muted-foreground shrink-0" />
                </a>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditingClient(false)}>Cancelar</Button>
            <Button onClick={handleUpdateClient}>Salvar Alterações</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Valor Fixo de Sessão */}
      <Dialog open={fixedValueModalOpen} onOpenChange={setFixedValueModalOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Valor fixo de sessão</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Valor aplicado automaticamente nos novos agendamentos
              {selectedClient ? <> de <span className="font-semibold text-foreground">{selectedClient.name}</span></> : null}.
            </p>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Valor por sessão</Label>
              <CurrencyInput
                value={fixedValueInput}
                onChange={setFixedValueInput}
              />
            </div>
          </div>
          <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-between gap-2">
            {selectedClient?.fixed_session_value != null ? (
              <Button
                type="button"
                variant="outline"
                disabled={savingFixedValue}
                onClick={() => handleSaveFixedValue(null)}
                className="text-destructive hover:text-destructive"
              >
                Remover
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2 justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={savingFixedValue}
                onClick={() => setFixedValueModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={savingFixedValue}
                onClick={() => handleSaveFixedValue(fixedValueInput)}
              >
                {savingFixedValue ? "Salvando..." : "Salvar"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Playbook CRM */}
      <JourneyPlaybookModal
        open={playbookModalOpen}
        onOpenChange={(open) => {
          setPlaybookModalOpen(open);
          if (!open) setPlaybookDefaultLean(false);
        }}
        client={playbookClient}
        journeyId={playbookJourneyId}
        onSuccess={fetchClients}
        defaultLean={playbookDefaultLean}
      />

      {/* Modal Detalhes da Jornada */}
      <JourneyDetailsModal
        open={detailsModalOpen}
        onOpenChange={setDetailsModalOpen}
        journey={selectedJourneyDetails}
        client={selectedClient}
        anamnesis={clientAnamnesis}
      />
    </>
  );
};

export default Clients;
