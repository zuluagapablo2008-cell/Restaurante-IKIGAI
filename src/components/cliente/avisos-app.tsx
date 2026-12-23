"use client";

// Avisos que administración pone en la app y la promoción del día, como el
// 2x1 de los martes. Las franjas van arriba de la portada y la ventana sale
// una sola vez al día al entrar

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Boton, Modal, Rama } from "@/components/ui";
import type { AvisoApp } from "@/lib/tipos";
import { slugGrupo } from "./carta";
import { useCliente } from "./proveedor";

interface PromoNxM {
  id: number;
  nombre: string;
  lleva: number;
  paga: number;
  cobra: string;
  producto_id: number | null;
  categoria_id: number | null;
}

export interface AvisoVisible {
  clave: string;
  titulo: string;
  texto: string | null;
  estilo: "franja" | "ventana";
  enlace: string | null;
  enlaceTexto: string | null;
  promo?: boolean;
}

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

function hoyLocal() {
  const d = new Date();
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { iso, dia: d.getDay() };
}

// Quiere decir que el aviso aplica hoy según sus fechas y días
export function avisoVigente(a: Pick<AvisoApp, "activo" | "dias" | "desde" | "hasta">, hoy = hoyLocal()) {
  if (!a.activo) return false;
  if (a.desde && a.desde > hoy.iso) return false;
  if (a.hasta && a.hasta < hoy.iso) return false;
  if (a.dias && a.dias.length && !a.dias.includes(hoy.dia)) return false;
  return true;
}

export function textoPromo(p: Pick<PromoNxM, "lleva" | "paga" | "cobra">) {
  const gratis = p.lleva - p.paga;
  const cual = p.cobra === "mas_barato" ? (p.paga === 1 ? "el de menor valor" : `los ${p.paga} de menor valor`) : p.paga === 1 ? "el de mayor valor" : `los ${p.paga} de mayor valor`;
  return `Pide ${p.lleva} y paga ${p.paga}. Se cobra ${cual} y ${gratis === 1 ? "el otro va por cuenta de la casa" : `${gratis} van por cuenta de la casa`}.`;
}

export function useAvisosApp() {
  const { supabase, carta } = useCliente();
  const [avisos, setAvisos] = useState<AvisoApp[]>([]);
  const [promos, setPromos] = useState<PromoNxM[]>([]);

  useEffect(() => {
    let vivo = true;
    Promise.all([
      supabase.from("avisos_app").select("*").eq("activo", true).order("orden").order("id", { ascending: false }),
      supabase.rpc("promociones_nxm_vigentes", { p_canal: "app" }),
    ]).then(([a, p]) => {
      if (!vivo) return;
      setAvisos(((a.data as AvisoApp[]) ?? []).filter((x) => avisoVigente(x)));
      setPromos((p.data as PromoNxM[]) ?? []);
    });
    return () => {
      vivo = false;
    };
  }, [supabase]);

  return useMemo<AvisoVisible[]>(() => {
    const { dia } = hoyLocal();
    const deHoy = promos.map((p) => {
      const cat = carta.categorias.find((c) => c.id === p.categoria_id);
      const prod = carta.productos.find((x) => x.id === p.producto_id);
      const catProd = prod ? carta.categorias.find((c) => c.id === prod.categoria_id) : undefined;
      const seccion = cat ?? catProd;
      return {
        clave: `promo-${p.id}`,
        titulo: p.nombre,
        texto: `Hoy ${DIAS[dia]}. ${textoPromo(p)}`,
        estilo: "ventana" as const,
        enlace: seccion ? `/carta/${slugGrupo(seccion.grupo || seccion.nombre)}` : null,
        enlaceTexto: seccion ? `Ver ${(seccion.grupo || seccion.nombre).toLowerCase()}` : null,
        promo: true,
      };
    });
    const propios = avisos.map((a) => ({
      clave: `aviso-${a.id}`,
      titulo: a.titulo,
      texto: a.texto,
      estilo: a.estilo,
      enlace: a.enlace,
      enlaceTexto: a.enlace_texto,
    }));
    return [...deHoy, ...propios];
  }, [avisos, promos, carta.categorias, carta.productos]);
}

// Franjas arriba de la portada. La promoción del día también queda aquí
export function FranjasAvisos({ avisos }: { avisos: AvisoVisible[] }) {
  if (!avisos.length) return null;
  return (
    <div className="space-y-px">
      {avisos.map((a) => (
        <div key={a.clave} className="fondo-dorado px-4 py-2.5 text-white">
          <div className="mx-auto flex max-w-5xl items-center gap-3">
            <span className="min-w-0 flex-1 text-sm leading-snug">
              <span className="font-bold">{a.titulo}</span>
              {a.texto && !a.promo && <span className="opacity-90"> · {a.texto}</span>}
            </span>
            {a.enlace && (
              <Link href={a.enlace} className="shrink-0 rounded-full bg-tinta px-3 py-1.5 text-xs font-bold text-oro-claro">
                {a.enlaceTexto || "Ver"}
              </Link>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// Ventana al entrar. Cada aviso sale una vez por día en este celular
export function VentanaAvisos({ avisos }: { avisos: AvisoVisible[] }) {
  const [vistos, setVistos] = useState<string[] | null>(null);
  const { iso } = hoyLocal();
  const clave = `ikigai-avisos-${iso}`;

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setVistos(JSON.parse(window.localStorage.getItem(clave) ?? "[]"));
    } catch {
      setVistos([]);
    }
  }, [clave]);

  const actual = vistos ? avisos.find((a) => a.estilo === "ventana" && !vistos.includes(a.clave)) : undefined;
  if (!actual) return null;

  const cerrar = () => {
    const nuevos = [...(vistos ?? []), actual.clave];
    window.localStorage.setItem(clave, JSON.stringify(nuevos));
    setVistos(nuevos);
  };

  return (
    <Modal abierto alCerrar={cerrar} ancho="max-w-sm">
      <div className="relative -m-5 overflow-hidden rounded-t-3xl bg-tinta px-6 pb-7 pt-9 text-center text-white sm:rounded-3xl">
        <Rama className="pointer-events-none absolute -right-10 -top-6 w-56 opacity-30" />
        {actual.promo && <p className="text-xs font-bold uppercase tracking-[0.3em] text-oro-claro">Promoción de hoy</p>}
        <h2 className="titulo mt-2 text-4xl text-white">{actual.titulo}</h2>
        {actual.texto && <p className="mx-auto mt-3 max-w-xs text-sm leading-relaxed text-white/85">{actual.texto}</p>}
        <div className="mt-6 space-y-2">
          {actual.enlace && (
            <Link href={actual.enlace} onClick={cerrar} className="fondo-dorado block rounded-xl px-4 py-3 text-sm font-bold text-white">
              {actual.enlaceTexto || "Ver"}
            </Link>
          )}
          <Boton variante="fantasma" className="w-full text-white/80 hover:bg-white/10" onClick={cerrar}>
            {actual.enlace ? "Ahora no" : "Entendido"}
          </Boton>
        </div>
      </div>
    </Modal>
  );
}
