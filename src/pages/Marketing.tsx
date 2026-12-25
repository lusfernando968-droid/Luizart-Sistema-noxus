import { NavLink, Outlet } from "react-router-dom";
import { Instagram as InstagramIcon, LayoutDashboard, Megaphone, Search, Youtube } from "lucide-react";
import { cn } from "@/lib/utils";

// Setor Marketing: agrupa Instagram (métricas/dashboard), Ads
// (Meta Ads) e YouTube (canal + analytics). Só proprietário — o
// assistente não vê o item no menu e as Edge Functions bloqueiam a
// role ASSISTANT.
export default function Marketing() {
  const tabs = [
    { to: "/marketing/visao-geral", label: "Visão geral", icon: LayoutDashboard },
    { to: "/marketing/instagram", label: "Instagram", icon: InstagramIcon },
    { to: "/marketing/ads", label: "Ads", icon: Megaphone },
    { to: "/marketing/youtube", label: "YouTube", icon: Youtube },
    { to: "/marketing/google-ads", label: "Google Ads", icon: Search },
  ];
  return (
    <div className="space-y-6">
      <div className="page-header">
        <h1 className="page-title">Marketing</h1>
        <p className="page-subtitle">
          Instagram, anúncios e YouTube da @luizzz.art num lugar só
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
