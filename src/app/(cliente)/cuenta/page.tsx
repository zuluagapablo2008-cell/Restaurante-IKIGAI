"use client";

import { useEffect, useState } from "react";
import { avisar } from "@/components/avisos";
import { AccesoCliente } from "@/components/cliente/acceso-cliente";
import { useCliente } from "@/components/cliente/proveedor";
import { Boton, Campo, Cargando } from "@/components/ui";
import { mensajeError } from "@/lib/supabase";

export default function Cuenta() {
  const { supabase, session, perfil, cargandoSesion, salir } = useCliente();
  const [telefono, setTelefono] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!perfil) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTelefono(perfil.telefono ?? "");
  }, [perfil]);

  if (cargandoSesion) return <Cargando />;
  if (!session) {
    return (
      <div className="mx-auto max-w-md px-4 py-8">
        <AccesoCliente />
      </div>
    );
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    const { error } = await supabase.from("perfiles").update({ telefono: telefono.trim() }).eq("id", session!.user.id);
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Datos guardados");
  }

  return (
    <div className="mx-auto max-w-md px-4 py-6">
      <h1 className="titulo mb-4 text-4xl">Mi cuenta</h1>
      <form onSubmit={guardar} className="space-y-3 rounded-3xl border border-arena bg-white p-5">
        <div>
          <p className="text-xl font-bold">
            {perfil?.nombre} {perfil?.apellido}
          </p>
          <p className="mt-1 text-xs text-humo">Tu nombre quedó registrado en tu cuenta y no se puede cambiar.</p>
        </div>
        <Campo etiqueta="Celular" type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
        <Boton type="submit" variante="primario" className="w-full" cargando={guardando}>
          Guardar
        </Boton>
      </form>
      <p className="mt-4 text-center text-xs text-humo">Tu cuenta queda guardada en este celular.</p>
      <Boton
        variante="fantasma"
        className="mt-2 w-full"
        onClick={() => {
          if (window.confirm("Si sales, tu cuenta y tus pedidos ya no se verán en este celular. ¿Quieres salir?")) salir();
        }}
      >
        Salir de la cuenta
      </Boton>
    </div>
  );
}
