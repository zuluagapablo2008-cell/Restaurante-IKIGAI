"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { sonarAlerta, useTiempoReal } from "@/lib/hooks";
import type { Caja, Configuracion, FormaPago, Mesa, Mensaje, Parametros, Pedido, Perfil, Solicitud } from "@/lib/tipos";

interface DatosPOS {
  mesas: Mesa[];
  pedidos: Pedido[];
  solicitudes: Solicitud[];
  caja: Caja | null;
  config: Configuracion | null;
  personal: Record<string, Perfil>;
  noLeidos: Record<number, number>;
  formasPago: FormaPago[];
  parametros: Parametros;
  devolucionesPendientes: number;
  recargar: () => Promise<void>;
  cargado: boolean;
}

const Contexto = createContext<DatosPOS | null>(null);

export function useDatosPOS() {
  const c = useContext(Contexto);
  if (!c) throw new Error("useDatosPOS fuera del proveedor");
  return c;
}

export function ProveedorDatosPOS({ children }: { children: ReactNode }) {
  const { supabase, puedeCobrar } = usePersonal();
  const [mesas, setMesas] = useState<Mesa[]>([]);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [solicitudes, setSolicitudes] = useState<Solicitud[]>([]);
  const [caja, setCaja] = useState<Caja | null>(null);
  const [config, setConfig] = useState<Configuracion | null>(null);
  const [personal, setPersonal] = useState<Record<string, Perfil>>({});
  const [noLeidos, setNoLeidos] = useState<Record<number, number>>({});
  const [formasPago, setFormasPago] = useState<FormaPago[]>([]);
  const [parametros, setParametros] = useState<Parametros>({});
  const [devolucionesPendientes, setDevolucionesPendientes] = useState(0);
  const [cargado, setCargado] = useState(false);
  const pendientesVistos = useRef<Set<number> | null>(null);

  const recargar = useCallback(async () => {
    const [m, p, s, c, cfg, per, msj, fp, par, dev] = await Promise.all([
      supabase.from("mesas").select("*").eq("activo", true).order("orden"),
      supabase.from("pedidos").select("*").in("estado", ["pendiente", "abierto", "listo", "en_camino"]).order("created_at"),
      supabase.from("solicitudes").select("*").eq("estado", "pendiente").order("created_at"),
      puedeCobrar ? supabase.from("cajas").select("*").eq("estado", "abierta").maybeSingle() : Promise.resolve({ data: null }),
      supabase.from("configuracion").select("*").eq("id", 1).single(),
      supabase.from("perfiles").select("*").neq("rol", "cliente"),
      supabase
        .from("mensajes")
        .select("pedido_id")
        .eq("de_cliente", true)
        .is("leido_at", null)
        .gte("created_at", new Date(Date.now() - 2 * 86400000).toISOString()),
      supabase.from("formas_pago").select("*").order("orden"),
      supabase.from("parametros").select("*"),
      puedeCobrar
        ? supabase.from("devoluciones").select("id", { count: "exact", head: true }).eq("estado", "pendiente")
        : Promise.resolve({ count: 0 }),
    ]);
    const lista = (p.data as Pedido[]) ?? [];
    setMesas((m.data as Mesa[]) ?? []);
    setPedidos(lista);
    setSolicitudes((s.data as Solicitud[]) ?? []);
    setCaja((c.data as Caja) ?? null);
    setConfig((cfg.data as Configuracion) ?? null);
    const mapa: Record<string, Perfil> = {};
    for (const x of (per.data as Perfil[]) ?? []) mapa[x.id] = x;
    setPersonal(mapa);
    const nl: Record<number, number> = {};
    for (const x of (msj.data as Pick<Mensaje, "pedido_id">[]) ?? []) nl[x.pedido_id] = (nl[x.pedido_id] ?? 0) + 1;
    setNoLeidos(nl);
    setFormasPago((fp.data as FormaPago[]) ?? []);
    const pm: Parametros = {};
    for (const x of (par.data as { seccion: string; valores: Record<string, unknown> }[]) ?? []) pm[x.seccion] = x.valores;
    setParametros(pm);
    setDevolucionesPendientes((dev as { count: number | null }).count ?? 0);

    // Sonido cuando entra un pedido nuevo de la app. Solo en caja
    const pendientes = lista.filter((x) => x.estado === "pendiente").map((x) => x.id);
    if (pendientesVistos.current) {
      if (puedeCobrar && pendientes.some((id) => !pendientesVistos.current!.has(id))) sonarAlerta();
    }
    pendientesVistos.current = new Set(pendientes);
    setCargado(true);
  }, [supabase, puedeCobrar]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    recargar();
  }, [recargar]);

  useTiempoReal(supabase, ["pedidos", "pedido_items", "solicitudes", "cajas", "mensajes", "configuracion", "devoluciones"], recargar);

  return (
    <Contexto.Provider value={{ mesas, pedidos, solicitudes, caja, config, personal, noLeidos, formasPago, parametros, devolucionesPendientes, recargar, cargado }}>
      {children}
    </Contexto.Provider>
  );
}
