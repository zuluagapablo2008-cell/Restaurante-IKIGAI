"use client";

import { EnlacesLegales, TextoPrivacidad } from "@/components/cliente/legal";
import { useCliente } from "@/components/cliente/proveedor";

export default function Privacidad() {
  const { config } = useCliente();
  return (
    <article className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="titulo mb-6 text-3xl sm:text-4xl">Política de privacidad</h1>
      <TextoPrivacidad config={config} />
      <EnlacesLegales className="mt-10 border-t border-arena pt-6 text-sm text-humo" />
    </article>
  );
}
