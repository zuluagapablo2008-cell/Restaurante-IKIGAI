"use client";

import { usePersonal } from "@/components/acceso-personal";
import { ListaSolicitudes } from "@/components/lista-solicitudes";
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
      <p className="mb-4 text-sm text-humo">Anulaciones y descuentos que pidieron meseros y caja.</p>
      <ListaSolicitudes supabase={supabase} miId={perfil.id} esDueno={esDueno} />
    </div>
  );
}
