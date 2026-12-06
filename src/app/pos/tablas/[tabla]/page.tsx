"use client";

import { useParams } from "next/navigation";
import { usePersonal } from "@/components/acceso-personal";
import { EditorTabla } from "@/components/pos/editor-tabla";
import { Encabezado, SinPermiso } from "@/components/pos/menu-caja";
import { PreciosPorProducto } from "@/components/pos/precios-lista";
import { Insignia } from "@/components/ui";
import { TABLAS, TIPO_TABLA } from "@/lib/tablas";

export default function PaginaTabla() {
  const { tabla } = useParams<{ tabla: string }>();
  const { puedeCobrar } = usePersonal();
  if (!puedeCobrar) return <SinPermiso />;
  const def = TABLAS.find((t) => t.clave === tabla);
  if (!def) return <SinPermiso texto="Esta tabla no existe" />;
  const tipo = TIPO_TABLA[def.restaurante.tipo];
  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <Encabezado titulo={def.titulo} texto={def.texto} volver={{ href: "/pos/tablas", texto: "Tablas principales" }} />
      <div className={`mb-4 rounded-2xl border p-3 text-sm ${def.restaurante.tipo === "general" ? "border-arena bg-white" : def.restaurante.tipo === "fiscal" ? "border-alerta/40 bg-alerta/5" : "border-oro/40 bg-oro/5"}`}>
        <Insignia color={tipo.color === "gris" ? "gris" : tipo.color}>{tipo.texto}</Insignia>
        <p className="mt-1.5">{def.restaurante.nota}</p>
      </div>
      <EditorTabla key={def.clave} def={def} />
      {def.clave === "precios" && <PreciosPorProducto />}
    </div>
  );
}
