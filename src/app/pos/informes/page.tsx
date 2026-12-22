"use client";

import Link from "next/link";
import { useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { Encabezado, Mosaico, SinPermiso } from "@/components/pos/menu-caja";
import { DIARIOS, GRUPOS_INFORMES, INFORMES, type DefInforme } from "@/lib/informes";

export default function PaginaInformes() {
  const { puedeCobrar, esAdmin } = usePersonal();
  const [buscar, setBuscar] = useState("");
  if (!puedeCobrar) return <SinPermiso />;
  const t = buscar.trim().toLowerCase();
  const coincide = (i: DefInforme) => !t || i.titulo.toLowerCase().includes(t) || i.texto.toLowerCase().includes(t);
  const opcion = (i: DefInforme) => ({
    clave: i.clave,
    titulo: i.titulo,
    texto: i.texto,
    icono: i.icono,
    href: `/pos/informes/${i.clave}`,
    activo: !i.soloAdmin || esAdmin,
    motivo: "Solo administración",
  });
  // Primero los de todos los días en su orden. Al buscar se busca en todos
  const diarios = DIARIOS.map((c) => INFORMES.find((i) => i.clave === c)!).filter((i) => i && coincide(i));
  const resto = INFORMES.filter((i) => !DIARIOS.includes(i.clave) && coincide(i));

  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <Encabezado
        titulo="Informes"
        texto="Arriba los de todos los días. Cada informe tiene su rango de fechas, filtros, totales, impresión en el rollo de la caja y descarga a Excel."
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

      {diarios.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-widest text-oro-oscuro">Todos los días</h2>
          <Mosaico opciones={diarios.map(opcion)} />
        </section>
      )}

      {resto.length > 0 && (
        <div className={diarios.length ? "border-t border-arena pt-5" : ""}>
          <h2 className="mb-4 text-sm font-bold uppercase tracking-widest text-humo">Otros informes</h2>
          {GRUPOS_INFORMES.map((g) => {
            const del = resto.filter((i) => i.grupo === g);
            if (!del.length) return null;
            return (
              <section key={g} className="mb-6">
                <h3 className="mb-2 text-xs font-bold uppercase tracking-widest text-humo">
                  {g === "Otros" ? "Control" : g}
                  {g === "Equipo" && !esAdmin ? " · solo administración" : ""}
                </h3>
                <Mosaico opciones={del.map(opcion)} />
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
