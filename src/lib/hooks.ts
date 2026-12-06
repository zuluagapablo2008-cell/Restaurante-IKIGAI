"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { getSupabase, type Area } from "./supabase";
import type { Categoria, Perfil, Producto } from "./tipos";

// Sesión y perfil del usuario de un área
export function useSesion(area: Area) {
  const supabase = getSupabase(area);
  const [session, setSession] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [cargando, setCargando] = useState(true);

  const cargarPerfil = useCallback(
    async (s: Session | null) => {
      if (!s) {
        setPerfil(null);
        setCargando(false);
        return;
      }
      const { data } = await supabase.from("perfiles").select("*").eq("id", s.user.id).maybeSingle();
      setPerfil((data as Perfil) ?? null);
      setCargando(false);
    },
    [supabase],
  );

  useEffect(() => {
    let activo = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!activo) return;
      setSession(data.session);
      cargarPerfil(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((evento, s) => {
      if (evento === "TOKEN_REFRESHED") return;
      setSession(s);
      cargarPerfil(s);
    });
    return () => {
      activo = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase, cargarPerfil]);

  const salir = useCallback(async () => {
    await supabase.auth.signOut();
  }, [supabase]);

  return { supabase, session, perfil, cargando, salir, recargarPerfil: () => cargarPerfil(session) };
}

// Escucha cambios en tablas y vuelve a cargar los datos
export function useTiempoReal(
  supabase: SupabaseClient,
  tablas: string[],
  alCambiar: () => void,
  activo = true,
) {
  const ref = useRef(alCambiar);
  useEffect(() => {
    ref.current = alCambiar;
  }, [alCambiar]);

  const clave = tablas.join(",");
  useEffect(() => {
    if (!activo) return;
    let temporizador: ReturnType<typeof setTimeout> | null = null;
    const disparar = () => {
      if (temporizador) clearTimeout(temporizador);
      temporizador = setTimeout(() => ref.current(), 250);
    };
    const canal = supabase.channel(`rt-${clave}-${Math.random().toString(36).slice(2)}`);
    for (const tabla of clave.split(",")) {
      canal.on("postgres_changes", { event: "*", schema: "public", table: tabla }, disparar);
    }
    canal.subscribe();
    // Respaldo por si se pierde la conexión en tiempo real
    const intervalo = setInterval(() => ref.current(), 30000);
    const alVolver = () => document.visibilityState === "visible" && ref.current();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      if (temporizador) clearTimeout(temporizador);
      clearInterval(intervalo);
      document.removeEventListener("visibilitychange", alVolver);
      supabase.removeChannel(canal);
    };
  }, [supabase, clave, activo]);
}

// Carta completa con promociones vigentes
export function useCarta(supabase: SupabaseClient, canal: "app" | "mesa" = "app", incluirInactivos = false) {
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [promos, setPromos] = useState<Record<number, number>>({});
  const [cargando, setCargando] = useState(true);

  const cargar = useCallback(async () => {
    let qc = supabase.from("categorias").select("*").order("orden");
    let qp = supabase.from("productos").select("*").order("orden");
    if (!incluirInactivos) {
      qc = qc.eq("activo", true);
      qp = qp.eq("activo", true);
    }
    const [c, p, pr] = await Promise.all([qc, qp, supabase.rpc("promociones_vigentes", { p_canal: canal })]);
    // Las categorías de eventos solo se ven en caja y mientras el evento está activo
    const cats = ((c.data as Categoria[]) ?? []).filter((x) => !x.evento_id || (canal !== "app" && x.activo));
    const ids = new Set(cats.map((x) => x.id));
    setCategorias(cats);
    setProductos(((p.data as Producto[]) ?? []).filter((x) => ids.has(x.categoria_id)));
    const mapa: Record<number, number> = {};
    for (const fila of (pr.data as { producto_id: number; porcentaje: number }[]) ?? []) {
      mapa[fila.producto_id] = fila.porcentaje;
    }
    setPromos(mapa);
    setCargando(false);
  }, [supabase, canal, incluirInactivos]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  return { categorias, productos, promos, cargando, recargar: cargar };
}

export function precioConPromo(base: number, porcentaje?: number) {
  if (!porcentaje) return base;
  return Math.round((base * (100 - porcentaje)) / 100);
}

// Reloj que se actualiza cada cierto tiempo para mostrar minutos transcurridos
export function useAhora(intervaloMs = 30000) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), intervaloMs);
    return () => clearInterval(t);
  }, [intervaloMs]);
  return ahora;
}

// Sonido corto para avisar pedidos nuevos
export function sonarAlerta() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const notas = [880, 1175, 1568];
    notas.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = f;
      osc.type = "sine";
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + i * 0.18 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.18);
      osc.stop(ctx.currentTime + i * 0.18 + 0.18);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {
    // El navegador puede bloquear el sonido hasta que el usuario toque la pantalla
  }
}
