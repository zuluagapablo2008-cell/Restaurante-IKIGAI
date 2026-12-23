"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { useCarta, useSesion } from "@/lib/hooks";
import type { Categoria, Configuracion, Perfil, Producto } from "@/lib/tipos";

export interface LineaCarrito {
  clave: string;
  producto_id: number;
  nombre: string;
  variante: "entero" | "medio";
  precio: number;
  cantidad: number;
  notas: string;
  imagen_url: string | null;
}

interface ContextoCliente {
  supabase: SupabaseClient;
  session: Session | null;
  perfil: Perfil | null;
  cargandoSesion: boolean;
  salir: () => Promise<void>;
  recargarPerfil: () => Promise<void>;
  entrega: TipoEntregaApp | null;
  elegirEntrega: (t: TipoEntregaApp) => void;
  config: Configuracion | null;
  carta: {
    categorias: Categoria[];
    productos: Producto[];
    promos: Record<number, number>;
    populares: number[];
    cargando: boolean;
  };
  carrito: LineaCarrito[];
  agregar: (l: Omit<LineaCarrito, "clave">) => void;
  cambiarCantidad: (clave: string, cantidad: number) => void;
  vaciar: () => void;
  totalCarrito: number;
  unidades: number;
  favoritos: number[];
  alternarFavorito: (productoId: number) => void;
}

export type TipoEntregaApp = "domicilio" | "recoger";

const Contexto = createContext<ContextoCliente | null>(null);
const CLAVE = "ikigai-carrito";
const CLAVE_ENTREGA = "ikigai-entrega";
const CLAVE_FAVORITOS = "ikigai-favoritos";

export function useCliente() {
  const c = useContext(Contexto);
  if (!c) throw new Error("useCliente fuera del proveedor");
  return c;
}

export function ProveedorCliente({ children }: { children: ReactNode }) {
  const { supabase, session, perfil, cargando, salir, recargarPerfil } = useSesion("cliente");
  const [config, setConfig] = useState<Configuracion | null>(null);
  const [entrega, setEntrega] = useState<TipoEntregaApp | null>(null);
  const { categorias, productos, promos, cargando: cargandoCarta } = useCarta(supabase, "app");
  const [populares, setPopulares] = useState<number[]>([]);

  useEffect(() => {
    supabase.rpc("productos_populares", { p_limite: 8 }).then(({ data }) => setPopulares(Array.isArray(data) ? (data as number[]) : []));
  }, [supabase]);
  const [carrito, setCarrito] = useState<LineaCarrito[]>([]);
  const [favoritos, setFavoritos] = useState<number[]>([]);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    try {
      const g = window.localStorage.getItem(CLAVE);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (g) setCarrito(JSON.parse(g));
      const e = window.localStorage.getItem(CLAVE_ENTREGA);
      if (e === "domicilio" || e === "recoger") setEntrega(e);
      const f = JSON.parse(window.localStorage.getItem(CLAVE_FAVORITOS) ?? "[]");
      if (Array.isArray(f)) setFavoritos(f.filter((x) => typeof x === "number"));
    } catch {
      // carrito dañado, se ignora
    }
    setListo(true);
  }, []);

  useEffect(() => {
    if (listo) window.localStorage.setItem(CLAVE, JSON.stringify(carrito));
  }, [carrito, listo]);

  const cargarConfig = useCallback(async () => {
    const { data } = await supabase.from("configuracion").select("*").eq("id", 1).single();
    setConfig(data as Configuracion);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarConfig();
    const canal = supabase
      .channel("config-cliente")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "configuracion" }, cargarConfig)
      .subscribe();
    return () => {
      supabase.removeChannel(canal);
    };
  }, [supabase, cargarConfig]);

  const agregar = useCallback((l: Omit<LineaCarrito, "clave">) => {
    setCarrito((lista) => {
      const igual = lista.find((x) => x.producto_id === l.producto_id && x.variante === l.variante && x.notas === l.notas);
      if (igual) return lista.map((x) => (x === igual ? { ...x, cantidad: x.cantidad + l.cantidad } : x));
      return [...lista, { ...l, clave: `${Date.now()}-${Math.random().toString(36).slice(2)}` }];
    });
  }, []);

  const cambiarCantidad = useCallback((clave: string, cantidad: number) => {
    setCarrito((lista) => (cantidad <= 0 ? lista.filter((x) => x.clave !== clave) : lista.map((x) => (x.clave === clave ? { ...x, cantidad } : x))));
  }, []);

  const elegirEntrega = useCallback((t: TipoEntregaApp) => {
    setEntrega(t);
    window.localStorage.setItem(CLAVE_ENTREGA, t);
  }, []);

  const vaciar = useCallback(() => setCarrito([]), []);

  // Los favoritos quedan en este celular
  const alternarFavorito = useCallback((id: number) => {
    setFavoritos((lista) => {
      const nueva = lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id];
      window.localStorage.setItem(CLAVE_FAVORITOS, JSON.stringify(nueva));
      return nueva;
    });
  }, []);

  const totalCarrito = carrito.reduce((a, l) => a + l.precio * l.cantidad, 0);
  const unidades = carrito.reduce((a, l) => a + l.cantidad, 0);

  return (
    <Contexto.Provider
      value={{
        supabase,
        session,
        perfil,
        cargandoSesion: cargando,
        salir,
        recargarPerfil,
        entrega,
        elegirEntrega,
        config,
        carta: { categorias, productos, promos, populares, cargando: cargandoCarta },
        carrito,
        agregar,
        cambiarCantidad,
        vaciar,
        totalCarrito,
        unidades,
        favoritos,
        alternarFavorito,
      }}
    >
      {children}
    </Contexto.Provider>
  );
}
