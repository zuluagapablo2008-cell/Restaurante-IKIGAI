"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useSesion } from "@/lib/hooks";
import { mensajeError, usuarioAEmail, type Area } from "@/lib/supabase";
import type { Perfil, Rol } from "@/lib/tipos";
import { Boton, Campo, Cargando, Logo, Rama } from "./ui";

interface ContextoPersonal {
  supabase: SupabaseClient;
  perfil: Perfil;
  salir: () => Promise<void>;
  puedeCobrar: boolean;
  esAdmin: boolean;
  esDueno: boolean;
}

const Contexto = createContext<ContextoPersonal | null>(null);

export function usePersonal() {
  const c = useContext(Contexto);
  if (!c) throw new Error("usePersonal fuera de AccesoPersonal");
  return c;
}

export function AccesoPersonal({
  area,
  roles,
  titulo,
  children,
}: {
  area: Area;
  roles: Rol[];
  titulo: string;
  children: ReactNode;
}) {
  const { supabase, session, perfil, cargando, salir } = useSesion(area);

  if (cargando) return <Cargando />;

  if (!session || !perfil) {
    return <FormularioEntrada supabase={supabase} titulo={titulo} />;
  }

  if (!perfil.activo || !roles.includes(perfil.rol)) {
    return (
      <Pantalla titulo={titulo}>
        <p className="text-center text-sm text-white/80">
          {perfil.activo
            ? "Tu usuario no tiene permiso para entrar aquí."
            : "Tu usuario está desactivado. Habla con el administrador."}
        </p>
        <Boton variante="secundario" className="mt-4 w-full" onClick={salir}>
          Salir
        </Boton>
      </Pantalla>
    );
  }

  const valor: ContextoPersonal = {
    supabase,
    perfil,
    salir,
    puedeCobrar: ["cajero", "admin", "dueno"].includes(perfil.rol),
    esAdmin: ["admin", "dueno"].includes(perfil.rol),
    esDueno: perfil.rol === "dueno",
  };
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

function Pantalla({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-tinta px-4">
      <Rama className="pointer-events-none absolute -left-10 top-10 w-80 text-oro/25" />
      <Rama className="pointer-events-none absolute -right-16 bottom-0 w-96 rotate-180 text-oro/15" />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3">
          <Logo claro />
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-white/60">{titulo}</p>
        </div>
        {children}
      </div>
    </main>
  );
}

function FormularioEntrada({ supabase, titulo }: { supabase: SupabaseClient; titulo: string }) {
  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  // Recuerda el último usuario que entró en este equipo
  useEffect(() => {
    try {
      const u = window.localStorage.getItem("ikigai-ultimo-usuario");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (u) setUsuario(u);
    } catch {
      // sin almacenamiento
    }
  }, []);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setEnviando(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: usuarioAEmail(usuario),
      password: clave,
    });
    setEnviando(false);
    if (error) return setError(mensajeError(error));
    try {
      window.localStorage.setItem("ikigai-ultimo-usuario", usuario.trim().toLowerCase());
    } catch {
      // sin almacenamiento
    }
  }

  return (
    <Pantalla titulo={titulo}>
      <form onSubmit={entrar} className="space-y-3 rounded-3xl bg-white p-6 shadow-2xl">
        <Campo
          etiqueta="Usuario"
          autoComplete="username"
          autoCapitalize="none"
          value={usuario}
          onChange={(e) => setUsuario(e.target.value)}
          required
        />
        <Campo
          etiqueta="Clave"
          type="password"
          autoComplete="current-password"
          inputMode="numeric"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
          required
        />
        {error && <p className="text-sm text-peligro">{error}</p>}
        <Boton type="submit" variante="oro" tamano="lg" className="w-full" cargando={enviando}>
          Entrar
        </Boton>
      </form>
    </Pantalla>
  );
}
