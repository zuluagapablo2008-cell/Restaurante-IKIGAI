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
  const [clave, setClave] = useState("");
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
        <AccesoCliente titulo="Entra o crea tu cuenta" />
      </div>
    );
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    const { error } = await supabase.from("perfiles").update({ telefono: telefono.trim() }).eq("id", session!.user.id);
    if (!error && clave) {
      const r = await supabase.auth.updateUser({ password: clave });
      if (r.error) {
        setGuardando(false);
        return avisar(mensajeError(r.error), "error");
      }
      setClave("");
    }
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
          <p className="text-sm text-humo">{session.user.email}</p>
          <p className="mt-1 text-xs text-humo">Tu nombre quedó registrado en tu cuenta y no se puede cambiar.</p>
        </div>
        <Campo etiqueta="Celular" type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
        <Campo etiqueta="Nueva clave" type="password" minLength={6} value={clave} onChange={(e) => setClave(e.target.value)} ayuda="Déjala vacía si no la quieres cambiar" />
        <Boton type="submit" variante="primario" className="w-full" cargando={guardando}>
          Guardar
        </Boton>
      </form>
      <Boton variante="fantasma" className="mt-4 w-full" onClick={salir}>
        Cerrar sesión
      </Boton>
    </div>
  );
}
