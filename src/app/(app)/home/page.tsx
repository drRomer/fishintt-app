"use client";

import Link from "next/link";
import { Logo } from "@/components/Logo";
import {
  Shield,
  Flag,
  Link as LinkIcon,
  AlertTriangle,
  BookOpen,
  LifeBuoy,
  Menu,
  TrendingUp,
  Moon,
  Sun,
  Users,
  GraduationCap,
} from "lucide-react";
import { GLOBAL_STATS } from "@/lib/data/scams";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "@/components/ThemeProvider";
import { getStoredUser, isLoggedIn } from "@/lib/session";
import { getSupabase } from "@/lib/supabase";

export default function HomePage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Invitado");
  const [logged, setLogged] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const { isDark, toggleTheme } = useTheme();

  useEffect(() => {
    const u = getStoredUser();
    if (u?.name) setUserName(u.name);
    setLogged(isLoggedIn());
  }, []);

  function handleLogout() {
    sessionStorage.removeItem("fishintt_user");
    const supabase = getSupabase();
    if (supabase) supabase.auth.signOut().catch(() => {});
    router.push("/");
  }

  const initials = userName
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="fade-in">
      {/* Header navy con perfil */}
      <div className="bg-navy-700 text-white pt-6 pb-12 px-5 rounded-b-3xl">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <Logo size={40} />
            <span className="text-xl font-bold">Fishin&apos;t</span>
          </div>
          <div className="flex items-center gap-1 -mr-2">
            <button
              onClick={toggleTheme}
              className="w-10 h-10 flex items-center justify-center text-white/90 hover:text-white"
              aria-label={isDark ? "Modo claro" : "Modo oscuro"}
            >
              {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            <button
              onClick={() => setShowMenu(!showMenu)}
              className="w-10 h-10 flex items-center justify-center text-white/90 hover:text-white"
              aria-label="Menú"
            >
              <Menu className="w-6 h-6" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-white/20 backdrop-blur rounded-full flex items-center justify-center font-bold text-lg">
            {initials}
          </div>
          <div>
            <div className="font-semibold text-lg leading-tight">{userName}</div>
            <div className="text-xs text-white/70 flex items-center gap-1 mt-0.5">
              <Shield className="w-3 h-3" /> {logged ? "Con cuenta" : "Sin cuenta"}
            </div>
          </div>
        </div>
      </div>

      {/* Menu dropdown (overlay) */}
      {showMenu && (
        <div className="absolute top-20 right-4 bg-white rounded-2xl shadow-card-hover w-64 py-2 z-50 border border-navy-100 max-h-[80vh] overflow-y-auto">
          <Link href="/perfil" className="flex items-center gap-3 px-4 py-3 hover:bg-surface-alt text-navy-700">
            <Shield className="w-4 h-4" /> Mi Perfil
          </Link>
          <Link href="/reportar" className="flex items-center gap-3 px-4 py-3 hover:bg-surface-alt text-navy-700">
            <Flag className="w-4 h-4" /> Historial de Reportes
          </Link>
          <Link href="/red" className="flex items-center gap-3 px-4 py-3 hover:bg-surface-alt text-navy-700">
            <Users className="w-4 h-4" /> Red Protegida
          </Link>
          <Link href="/ayuda" className="flex items-center gap-3 px-4 py-3 hover:bg-surface-alt text-navy-700">
            <LifeBuoy className="w-4 h-4" /> Ayuda y emergencias
          </Link>
          <hr className="my-1 border-navy-100" />
          {logged ? (
            <button onClick={handleLogout} className="w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-brand-50 text-brand-600">
              Cerrar Sesión
            </button>
          ) : (
            <Link href="/login" className="flex items-center gap-3 px-4 py-3 hover:bg-surface-alt text-navy-700">
              Iniciar Sesión
            </Link>
          )}
        </div>
      )}

      {/* Acciones Rápidas */}
      <div className="px-5 mt-6">
        <h2 className="text-sm font-semibold text-navy-700 mb-3 uppercase tracking-wide">
          Acciones Rápidas
        </h2>

        <div className="space-y-3">
          <ActionCard
            href="/analizar"
            icon={LinkIcon}
            iconColor="text-white"
            iconBg="bg-brand-500"
            title="Analizar Enlace"
            description="Revisa si un enlace tiene señales de estafa"
            highlight
          />
          <ActionCard
            href="/reportar"
            icon={AlertTriangle}
            iconColor="text-brand-500"
            iconBg="bg-brand-50"
            title="Reportar Enlace Sospechoso"
            description="Analiza y reporta URLs peligrosas"
          />
          <ActionCard
            href="/academia"
            icon={GraduationCap}
            iconColor="text-navy-500"
            iconBg="bg-navy-50"
            title="Cyber-Academy"
            description="Tres niveles para aprender a leer un enlace antes de tocarlo"
          />
          <ActionCard
            href="/ejemplos"
            icon={BookOpen}
            iconColor="text-warn-500"
            iconBg="bg-warn-50"
            title="Estafas Más Comunes en Chile"
            description="BancoEstado, Correos de Chile, AFP y más"
          />
          <ActionCard
            href="/red"
            icon={Users}
            iconColor="text-navy-500"
            iconBg="bg-navy-50"
            title="Red Protegida"
            description="Protege a tu equipo o familia y recibe alertas"
          />
          <ActionCard
            href="/ayuda"
            icon={LifeBuoy}
            iconColor="text-safe-500"
            iconBg="bg-safe-50"
            title="¿Caíste en una estafa?"
            description="Qué hacer en las primeras 24 horas"
          />
        </div>
      </div>
    </div>
  );
}

interface ActionCardProps {
  href: string;
  icon: typeof Shield;
  iconColor: string;
  iconBg: string;
  title: string;
  description: string;
  highlight?: boolean;
}

function ActionCard({ href, icon: Icon, iconColor, iconBg, title, description, highlight }: ActionCardProps) {
  return (
    <Link
      href={href}
      className={`flex items-center gap-4 rounded-2xl p-4 shadow-card hover:shadow-card-hover transition-shadow ${
        highlight 
          ? "bg-gradient-to-br from-brand-500 to-brand-600 text-white" 
          : "bg-white"
      }`}
    >
      <div className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 ${iconBg}`}>
        <Icon className={`w-5 h-5 ${iconColor}`} />
      </div>
      <div className="flex-1 min-w-0">
        <div className={`font-bold text-[15px] leading-tight ${highlight ? "text-white" : "text-navy-700"}`}>
          {title}
        </div>
        <div className={`text-xs mt-1 ${highlight ? "text-white/80" : "text-navy-400"}`}>
          {description}
        </div>
      </div>
      <svg className={`w-4 h-4 flex-shrink-0 ${highlight ? "text-white/60" : "text-navy-300"}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </Link>
  );
}
