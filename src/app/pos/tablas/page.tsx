"use client";

import { usePersonal } from "@/components/acceso-personal";
import { Encabezado, Mosaico, SinPermiso } from "@/components/pos/menu-caja";
import { TABLAS, TIPO_TABLA } from "@/lib/tablas";

export default function PaginaTablas() {
  const { puedeCobrar } = usePersonal();
  if (!puedeCobrar) return <SinPermiso />;
  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <Encabezado
        titulo="Tablas principales"
        texto="La información base que usan la caja, las facturas y los informes. Caja las consulta y las cambia. Cada cambio queda en la auditoría."
      />
      <div className="mb-4 flex flex-wrap gap-3 text-xs text-humo">
        {Object.entries(TIPO_TABLA).map(([k, v]) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ${v.color === "oro" ? "bg-oro" : v.color === "alerta" ? "bg-alerta" : "bg-arena"}`} />
            {v.texto}
          </span>
        ))}
      </div>
      <Mosaico
        opciones={TABLAS.map((t) => ({
          clave: t.clave,
          titulo: t.titulo,
          texto: t.texto,
          icono: t.icono,
          href: `/pos/tablas/${t.clave}`,
          marca: TIPO_TABLA[t.restaurante.tipo].color,
        }))}
      />
    </div>
  );
}
