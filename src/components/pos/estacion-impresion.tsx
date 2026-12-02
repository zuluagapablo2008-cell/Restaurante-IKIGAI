"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { htmlComanda, imprimirHTML } from "@/lib/impresion";
import type { Comanda } from "@/lib/tipos";

const CLAVE = "ikigai-estacion-impresion";

export function useEstacionImpresion() {
  const [activa, setActiva] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setActiva(window.localStorage.getItem(CLAVE) === "1");
  }, []);
  const cambiar = (v: boolean) => {
    window.localStorage.setItem(CLAVE, v ? "1" : "0");
    setActiva(v);
  };
  return { activa, cambiar };
}

// Este componente corre en el computador de caja. Escucha comandas nuevas
// y las imprime en orden, una por una.
export function EstacionImpresion({ supabase, activa }: { supabase: SupabaseClient; activa: boolean }) {
  const cola = useRef<Comanda[]>([]);
  const vistas = useRef<Set<number>>(new Set());
  const imprimiendo = useRef(false);
  const [pendientes, setPendientes] = useState(0);

  const procesar = useCallback(async () => {
    if (imprimiendo.current) return;
    imprimiendo.current = true;
    while (cola.current.length) {
      const c = cola.current.shift()!;
      setPendientes(cola.current.length);
      try {
        await imprimirHTML(htmlComanda(c));
        await supabase.rpc("marcar_comanda_impresa", { p_comanda_id: c.id });
      } catch {
        vistas.current.delete(c.id);
      }
    }
    setPendientes(0);
    imprimiendo.current = false;
  }, [supabase]);

  const buscar = useCallback(async () => {
    const desde = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
    const { data } = await supabase
      .from("comandas")
      .select("*")
      .is("impresa_at", null)
      .gte("created_at", desde)
      .order("id");
    for (const c of (data as Comanda[]) ?? []) {
      if (!vistas.current.has(c.id)) {
        vistas.current.add(c.id);
        cola.current.push(c);
      }
    }
    setPendientes(cola.current.length);
    procesar();
  }, [supabase, procesar]);

  useEffect(() => {
    if (!activa) return;
    buscar();
    const canal = supabase
      .channel("estacion-impresion")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "comandas" }, () => buscar())
      .subscribe();
    const t = setInterval(buscar, 15000);
    return () => {
      clearInterval(t);
      supabase.removeChannel(canal);
    };
  }, [activa, supabase, buscar]);

  if (!activa) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-ok/15 px-2.5 py-1 text-xs font-semibold text-ok" title="Este equipo imprime las comandas">
      <span className="h-2 w-2 rounded-full bg-ok" />
      Impresora {pendientes ? `· ${pendientes} en cola` : "lista"}
    </span>
  );
}
