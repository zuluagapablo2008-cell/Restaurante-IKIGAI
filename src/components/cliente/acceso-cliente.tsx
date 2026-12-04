"use client";

import { useState } from "react";
import { avisar } from "@/components/avisos";
import { Boton, Campo } from "@/components/ui";
import { mensajeError } from "@/lib/supabase";
import { useCliente } from "./proveedor";

// Entrar solo con nombre y apellido. La cuenta queda guardada en este
// celular y el nombre no se puede cambiar después.
export function AccesoCliente({ titulo = "¿Cómo te llamas?" }: { titulo?: string }) {
  const { supabase } = useCliente();
  const [nombre, setNombre] = useState("");
  const [apellido, setApellido] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setEnviando(true);
    const { error } = await supabase.auth.signInAnonymously({
      options: { data: { nombre: nombre.trim(), apellido: apellido.trim() } },
    });
    setEnviando(false);
    if (error) return setError(mensajeError(error));
    avisar(`¡Bienvenido, ${nombre.trim().split(" ")[0]}!`);
  }

  return (
    <form onSubmit={enviar} className="space-y-3 rounded-3xl border border-arena bg-white p-5">
      <p className="text-lg font-bold">{titulo}</p>
      <Campo etiqueta="Nombre" autoComplete="given-name" value={nombre} onChange={(e) => setNombre(e.target.value)} required minLength={2} maxLength={60} />
      <Campo etiqueta="Apellido" autoComplete="family-name" value={apellido} onChange={(e) => setApellido(e.target.value)} required minLength={2} maxLength={60} />
      <p className="text-xs text-humo">Tu nombre queda registrado y no se puede cambiar después.</p>
      {error && <p className="text-sm text-peligro">{error}</p>}
      <Boton type="submit" variante="oro" tamano="lg" className="w-full" cargando={enviando}>
        Entrar
      </Boton>
    </form>
  );
}
