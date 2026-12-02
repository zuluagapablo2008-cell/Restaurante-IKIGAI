"use client";

import { usePersonal } from "@/components/acceso-personal";
import { ListaSolicitudes } from "@/components/lista-solicitudes";

export default function Aprobaciones() {
  const { supabase, perfil, esDueno } = usePersonal();
  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <h1 className="titulo text-4xl">Aprobaciones</h1>
      <p className="mb-5 text-sm text-humo">
        Ningún mesero ni cajero puede anular un producto, una cuenta o hacer un descuento sin que lo apruebe un administrador o tú.
      </p>
      <ListaSolicitudes supabase={supabase} miId={perfil.id} esDueno={esDueno} />
    </div>
  );
}
