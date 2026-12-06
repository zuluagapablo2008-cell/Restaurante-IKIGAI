"use client";

import { usePersonal } from "@/components/acceso-personal";
import { ListaSolicitudes } from "@/components/lista-solicitudes";
import { ListaDevoluciones } from "@/components/pos/transacciones/devoluciones";
import { Vacio } from "@/components/ui";

export default function PaginaSolicitudes() {
  const { supabase, perfil, esAdmin, esDueno } = usePersonal();
  if (!esAdmin) {
    return (
      <div className="p-6">
        <Vacio titulo="Solo administración puede aprobar" />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <h1 className="titulo text-3xl">Por aprobar</h1>
      <p className="mb-4 text-sm text-humo">Anulaciones, descuentos y devoluciones que pidieron meseros y caja.</p>
      <ListaSolicitudes supabase={supabase} miId={perfil.id} esDueno={esDueno} />
      <h2 className="mb-2 mt-8 text-sm font-bold uppercase tracking-widest text-humo">Devoluciones por aprobar</h2>
      <ListaDevoluciones supabase={supabase} puedeResolver soloPendientes />
    </div>
  );
}
