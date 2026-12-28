import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, Outlet } from "react-router-dom";
import { SidebarProvider } from "@/components/ui/sidebar";
import Index from "./pages/Index";
import Agenda from "./pages/Agenda";
import Clients from "./pages/Clients";
import Financial from "./pages/Financial";
import Auth from "./pages/Auth";
import Profile from "./pages/Profile";
import Team from "./pages/Team";
import AnamnesisForm from "./pages/AnamnesisForm";
import MentorshipOnboardingForm from "./pages/MentorshipOnboardingForm";
import NotFound from "./pages/NotFound";
import Courses from "./pages/Courses";
import Mentorship from "./pages/Mentorship";
import Students from "./pages/Students";
import Strategy from "./pages/Strategy";
import Settings from "./pages/Settings";
import Inventory from "./pages/Inventory";
import Instagram from "./pages/Instagram";
import Marketing from "./pages/Marketing";
import Ads from "./pages/Ads";
import YouTube from "./pages/YouTube";
import GoogleAds from "./pages/GoogleAds";
import MarketingOverview from "./pages/MarketingOverview";
import Decalque from "./pages/Decalque";
import { Layout } from "@/components/Layout";

// Authenticated layout wrapper
const AuthLayout = () => {
  const userStr = localStorage.getItem("noxus_user");
  const user = userStr ? JSON.parse(userStr) : null;
  const isAssistant = user?.role === 'ASSISTANT' || user?.name?.includes('Gabriel');
  const path = window.location.pathname;

  if (isAssistant && (path === '/dashboard' || path === '/cursos' || path === '/mentorias' || path.startsWith('/alunos') || path === '/equipe' || path === '/estrategia' || path === '/estoque' || path === '/instagram' || path.startsWith('/marketing'))) {
    return <Navigate to="/agenda" replace />;
  }

  return (
    <Layout>
      <Outlet />
    </Layout>
  );
};

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <SidebarProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Navigate to="/auth" replace />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/anamnese" element={<AnamnesisForm />} />
            <Route path="/anamnese/:token" element={<AnamnesisForm />} />
            <Route path="/mentoria-ficha/:clientId" element={<MentorshipOnboardingForm />} />

            {/* Rotas Autenticadas do Estúdio Noxus Luizart */}
            <Route element={<AuthLayout />}>
              <Route path="/dashboard" element={<Index />} />
              <Route path="/agenda" element={<Agenda />} />
              <Route path="/clientes" element={<Clients />} />
              <Route path="/financeiro" element={<Financial />} />
              <Route path="/estoque" element={<Inventory />} />
              <Route path="/decalque" element={<Decalque />} />
              <Route path="/equipe" element={<Team />} />
              <Route path="/perfil" element={<Profile />} />
              <Route path="/alunos" element={<Students />}>
                <Route index element={<Navigate to="/alunos/mentoria" replace />} />
                <Route path="mentoria" element={<Mentorship />} />
                <Route path="curso" element={<Courses />} />
              </Route>
              <Route path="/cursos" element={<Navigate to="/alunos/curso" replace />} />
              <Route path="/mentorias" element={<Navigate to="/alunos/mentoria" replace />} />
              <Route path="/estrategia" element={<Strategy />} />
              <Route path="/marketing" element={<Marketing />}>
                <Route index element={<Navigate to="/marketing/visao-geral" replace />} />
                <Route path="visao-geral" element={<MarketingOverview />} />
                <Route path="instagram" element={<Instagram />} />
                <Route path="ads" element={<Ads />} />
                <Route path="youtube" element={<YouTube />} />
                <Route path="google-ads" element={<GoogleAds />} />
              </Route>
              <Route path="/instagram" element={<Navigate to="/marketing/instagram" replace />} />
              <Route path="/configuracoes" element={<Settings />} />
            </Route>

            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </SidebarProvider>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
