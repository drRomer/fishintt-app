"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { Mail, Lock, ArrowLeft, Eye, EyeOff, TrendingUp } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { GLOBAL_STATS } from "@/lib/data/scams";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  // Modo demo = sin Supabase configurado. Se lee después de montar: en el
  // servidor getSupabase() siempre es null y el HTML no coincidiría.
  const [modoDemo, setModoDemo] = useState(false);
  useEffect(() => setModoDemo(getSupabase() === null), []);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const supabase = getSupabase();

    // Modo demo (sin Supabase configurado): admin@admin.cl / admin
    if (!supabase) {
      if (email === "admin@admin.cl" && password === "admin") {
        // Cargar datos previos si existen, sino crear defaults
        const stored = sessionStorage.getItem("fishintt_user");
        let userData: any = { email, name: "Nombre", birthDate: "", phone: "" };
        
        if (stored) {
          try {
            userData = JSON.parse(stored);
          } catch {}
        }

        sessionStorage.setItem("fishintt_user", JSON.stringify({ ...userData, email }));
        router.push("/home");
        return;
      }
      setError("Configura Supabase para auth real, o usa admin@admin.cl / admin para demo");
      setLoading(false);
      return;
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message);
      setLoading(false);
    } else {
      // Cargar datos previos si existen
      const stored = sessionStorage.getItem("fishintt_user");
      let userData: any = { email, name: "Nombre", birthDate: "", phone: "" };
      
      if (stored) {
        try {
          userData = JSON.parse(stored);
        } catch {}
      }

      // El perfil que vive en la base es el que manda. Sin esto, quien entra
      // desde otro navegador o dispositivo ve su nombre y su teléfono en
      // blanco aunque los tenga guardados, porque el sessionStorage de ese
      // navegador está vacío. La RLS de profiles solo deja leer la fila propia.
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: perfil } = await supabase
            .from("profiles")
            .select("name, phone")
            .eq("id", user.id)
            .maybeSingle();
          if (perfil?.name) userData.name = perfil.name;
          if (perfil?.phone) userData.phone = perfil.phone;
        }
      } catch {
        /* si no se puede leer, se sigue con lo local: no bloquea el ingreso */
      }

      sessionStorage.setItem("fishintt_user", JSON.stringify({ ...userData, email }));
      router.push("/home");
    }
  }

  return (
    <div className="app-shell flex flex-col">
      {/* Header con back */}
      <div className="px-5 pt-6 pb-2">
        <Link href="/" className="inline-flex items-center justify-center w-10 h-10 -ml-2 text-navy-700">
          <ArrowLeft className="w-5 h-5" />
        </Link>
      </div>

      {/* Logo small */}
      <div className="flex justify-center mb-6">
        <Logo size={64} />
      </div>

      {/* Alerta nacional */}
      <div className="px-5 mb-6">
        <div className="bg-gradient-to-br from-brand-50 to-brand-100/50 border border-brand-100 rounded-2xl p-4 flex items-center gap-3">
          <div className="w-10 h-10 bg-brand-500 rounded-xl flex items-center justify-center flex-shrink-0">
            <TrendingUp className="w-5 h-5 text-white" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-xs text-brand-700 font-medium uppercase tracking-wide">
              Alerta nacional
            </div>
            <div className="text-sm font-semibold text-navy-700 leading-tight mt-0.5">
              {GLOBAL_STATS.yearlyAttemptsChile} de intentos de phishing detectados en Chile en un año
            </div>
            <div className="text-[11px] text-navy-500 mt-0.5">
              {GLOBAL_STATS.fuenteIntentosChile}
            </div>
          </div>
        </div>
      </div>

      {/* Welcome card */}
      <div className="flex-1 px-6">
        <div className="bg-white rounded-3xl p-7 shadow-card">
          <h1 className="text-3xl font-bold text-navy-700 mb-2 text-center">
            Bienvenido
          </h1>
          <p className="text-navy-400 text-sm text-center mb-7">
            Ingresa tus credenciales para continuar
          </p>

          <form onSubmit={handleLogin} className="space-y-4">
            {/* Email */}
            <div>
              <label className="text-sm font-medium text-navy-600 mb-1.5 block">
                Correo Electrónico
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-navy-300" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@correo.cl"
                  required
                  className="w-full pl-11 pr-3 py-3 bg-surface-alt border border-navy-100 rounded-xl text-navy-700 placeholder-navy-300 focus:outline-none focus:ring-2 focus:ring-navy-300 focus:border-transparent"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="text-sm font-medium text-navy-600 mb-1.5 block">
                Contraseña
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-navy-300" />
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Tu contraseña"
                  required
                  className="w-full pl-11 pr-11 py-3 bg-surface-alt border border-navy-100 rounded-xl text-navy-700 placeholder-navy-300 focus:outline-none focus:ring-2 focus:ring-navy-300 focus:border-transparent"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-navy-300 hover:text-navy-500"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="text-sm text-brand-700 bg-brand-50 border border-brand-100 rounded-lg px-3 py-2">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-navy-700 hover:bg-navy-800 disabled:opacity-50 text-white font-semibold py-3.5 rounded-xl transition-colors"
            >
              {loading ? "Iniciando sesión..." : "Iniciar Sesión"}
            </button>

            {/* Forgot Password Link */}
            <div className="text-center mt-3">
              <Link
                href="/reset-password"
                className="text-sm text-brand-500 hover:text-brand-600 font-medium"
              >
                ¿Olvidaste tu contraseña?
              </Link>
            </div>
          </form>

          <p className="text-center text-sm text-navy-500 mt-6">
            ¿No tienes cuenta?{" "}
            <Link href="/register" className="text-brand-500 font-semibold hover:underline">
              Regístrate aquí
            </Link>
          </p>
        </div>

        {/* Credenciales demo: solo en modo demo (sin Supabase). En la app real
            no existen, y mostrarlas sugería una cuenta por defecto. */}
        {modoDemo && (
          <div className="mt-4 mb-6 text-center text-xs text-navy-400">
            Demo: <code className="bg-white px-2 py-0.5 rounded">admin@admin.cl</code> / <code className="bg-white px-2 py-0.5 rounded">admin</code>
          </div>
        )}
      </div>
    </div>
  );
}
