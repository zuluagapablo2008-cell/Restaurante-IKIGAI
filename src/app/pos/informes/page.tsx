"use client";

import Link from "next/link";
import { useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { Encabezado, Mosaico, SinPermiso } from "@/components/pos/menu-caja";
import { ESENCIALES, GRUPOS_INFORMES, INFORMES, type DefInforme } from "@/lib/informes";

export default function PaginaInformes() {
  const { puedeCobrar, esAdmin } = usePersonal();
  const [buscar, setBuscar] = useState("");
  const [todos, setTodos] = useState(false);
  if (!puedeCobrar) return <SinPermiso />;
  const t = buscar.trim().toLowerCase();
  // Al buscar se busca en todos
  const coincide = (i: DefInforme) => !t || i.titulo.toLowerCase().includes(t) || i.texto.toLowerCase().includes(t);
  const lista = INFORMES.filter((i) => coincide(i) && (t || ESENCIALES.has(i.clave)));
  const otros = t ? [] : INFORMES.filter((i) => !ESENCIALES.has(i.clave));
  const grupos = (l: DefInforme[]) =>
    GRUPOS_INFORMES.map((g) => {
      const del = l.filter((i) => i.grupo === g);
      if (!del.length) return null;
      return (
        <section key={g} className="mb-6">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-widest text-humo">{g === "Otros" ? "Control" : g}</h2>
          <Mosaico
            opciones={del.map((i) => ({
              clave: i.clave,
              titulo: i.titulo,
              texto: i.texto,
              icono: i.icono,
              href: `/pos/informes/${i.clave}`,
              activo: !i.soloAdmin || esAdmin,
              motivo: "Solo administración",
            }))}
          />
        </section>
      );
    });
  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <Encabezado
        titulo="Informes"
        texto="Cada informe tiene su rango de fechas, filtros, totales y descarga a Excel. El Excel trae además cancelaciones, venta acumulada y formas de pago conectadas en un resumen."
      >
        <input
          className="w-64 rounded-xl border border-arena bg-white px-3 py-2.5"
          placeholder="Buscar informe"
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
        />
        <Link href="/pos/dian" className="inline-flex items-center rounded-xl border border-arena bg-white px-4 py-2.5 text-sm font-semibold hover:border-oro">
          🏛️ Documentos DIAN
        </Link>
      </Encabezado>
      {grupos(lista)}
      {otros.length > 0 && (
        <div className="mt-8 border-t border-arena pt-5">
          <button onClick={() => setTodos((v) => !v)} className="mb-4 text-sm font-semibold text-oro-oscuro hover:underline">
            {todos ? "Ocultar los demás informes" : `Más informes · ${otros.length} para casos especiales`}
          </button>
          {todos && grupos(otros)}
        </div>
      )}
    </div>
  );
}
