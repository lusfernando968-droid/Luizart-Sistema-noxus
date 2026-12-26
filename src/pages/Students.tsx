import { NavLink, Outlet } from "react-router-dom";
import { GraduationCap, Target } from "lucide-react";
import { cn } from "@/lib/utils";

// Setor Alunos: agrupa Mentoria (mentorados, encontros, atividades)
// e Curso (aulas individuais, produção de conteúdo, plataforma
// online) numa aba só, como pedido pelo Luiz em 26/12/2026.
// Só proprietário — o assistente não vê o item no menu e a rota
// /alunos é bloqueada para a role ASSISTANT no App.tsx.
export default function Students() {
  const tabs = [
    { to: "/alunos/mentoria", label: "Mentoria", icon: Target },
    { to: "/alunos/curso", label: "Curso", icon: GraduationCap },
  ];
  return (
    <div className="space-y-6">
      <div className="page-header">
        <h1 className="page-title">Alunos</h1>
        <p className="page-subtitle">
          Mentoria e curso num lugar só
        </p>
      </div>
      <nav className="flex flex-wrap gap-1.5 border-b border-border pb-3">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) =>
              cn(
                "flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors",
                isActive
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              )
            }
          >
            <tab.icon className="h-4 w-4" />
            {tab.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
