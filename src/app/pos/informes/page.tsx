"use client";

import Link from "next/link";
import { useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { Encabezado, Mosaico, SinPermiso } from "@/components/pos/menu-caja";
import { GRUPOS_INFORMES, INFORMES } from "@/lib/informes";

export default function PaginaInformes() {
  const { puedeCobrar, esAdmin } = usePersonal();
  const [buscar, setBuscar] = useState("");
  if (!puedeCobrar) return <SinPermiso />;
  const t = buscar.trim().toLowerCase();
  const lista = INFORMES.filter((i) => !t || i.titulo.toLowerCase().includes(t) || i.texto.toLowerCase().includes(t));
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
      {GRUPOS_INFORMES.map((g) => {
        const del = lista.filter((i) => i.grupo === g);
        if (!del.length) return null;
        return (
          <section key={g} className="mb-6">
            <h2 className="mb-2 text-sm font-bold uppercase tracking-widest text-humo">{g === "Otros" ? "Otros informes" : g}</h2>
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
      })}
    </div>
  );
}
