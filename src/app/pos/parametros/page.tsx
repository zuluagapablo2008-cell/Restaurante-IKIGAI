"use client";

import { usePersonal } from "@/components/acceso-personal";
import { Encabezado, Mosaico, SinPermiso } from "@/components/pos/menu-caja";
import { RESOLUCIONES, SECCIONES } from "@/lib/parametros";

export default function PaginaParametros() {
  const { esAdmin } = usePersonal();
  if (!esAdmin) return <SinPermiso texto="Solo administración cambia los parámetros" />;
  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <Encabezado titulo="Parámetros" texto="Cómo se comporta la caja. Cada cambio queda en la auditoría con quién lo hizo." />
      <Mosaico
        opciones={[
          { clave: "resoluciones", titulo: RESOLUCIONES.titulo, texto: RESOLUCIONES.texto, icono: RESOLUCIONES.icono, href: "/pos/parametros/resoluciones" },
          ...SECCIONES.map((s) => ({ clave: s.clave, titulo: s.titulo, texto: s.texto, icono: s.icono, href: `/pos/parametros/${s.clave}` })),
        ]}
      />
    </div>
  );
}
