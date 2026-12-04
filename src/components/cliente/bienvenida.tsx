"use client";

import { useState, type ReactNode } from "react";
import { avisar } from "@/components/avisos";
import { Boton, Campo, Logo, Rama } from "@/components/ui";
import { mensajeError } from "@/lib/supabase";
import { AccesoCliente } from "./acceso-cliente";
import { useCliente } from "./proveedor";

function Fondo({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden bg-tinta px-4 py-10 text-white">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/fotos/portada2.webp" alt="" className="absolute inset-0 -z-10 h-full w-full object-cover opacity-35" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-tinta/40 via-tinta/80 to-tinta" />
      <Rama className="pointer-events-none absolute -right-8 top-6 -z-10 w-64 text-oro-claro/40" />
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo claro />
          <h1 className="titulo mt-5 text-5xl">
            Bienvenido a <span className="dorado">Ikigai</span>
          </h1>
        </div>
        <div className="text-carbon">{children}</div>
      </div>
    </div>
  );
}

// Primera pantalla de la app: sin cuenta no se ve la carta
export function Bienvenida() {
  return (
    <Fondo>
      <p className="mb-4 text-center text-sm text-white/80">Crea tu cuenta para pedir a domicilio o recoger en el local.</p>
      <AccesoCliente titulo="Empecemos" />
    </Fondo>
  );
}

// Para cuentas que quedaron sin nombre o sin apellido. Se llena una sola vez
export function CompletarPerfil() {
  const { supabase, perfil, recargarPerfil, salir } = useCliente();
  const [nombre, setNombre] = useState(perfil?.nombre ?? "");
  const [apellido, setApellido] = useState(perfil?.apellido ?? "");
  const [telefono, setTelefono] = useState(perfil?.telefono ?? "");
  const [enviando, setEnviando] = useState(false);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    const { error } = await supabase.rpc("completar_mi_perfil", {
      p_nombre: nombre.trim(),
      p_apellido: apellido.trim(),
      p_telefono: telefono.trim() || null,
    });
    if (error) {
      setEnviando(false);
      return avisar(mensajeError(error), "error");
    }
    await recargarPerfil();
    setEnviando(false);
    avisar(`¡Bienvenido, ${nombre.trim().split(" ")[0]}!`);
  }

  return (
    <Fondo>
      <form onSubmit={guardar} className="space-y-3 rounded-3xl border border-arena bg-white p-5">
        <p className="text-lg font-bold">Completa tu cuenta</p>
        <div className="grid grid-cols-2 gap-3">
          <Campo etiqueta="Nombre" autoComplete="given-name" value={nombre} onChange={(e) => setNombre(e.target.value)} required minLength={2} maxLength={60} disabled={!!perfil?.nombre} />
          <Campo etiqueta="Apellido" autoComplete="family-name" value={apellido} onChange={(e) => setApellido(e.target.value)} required minLength={2} maxLength={60} disabled={!!perfil?.apellido} />
        </div>
        {!perfil?.telefono && (
          <Campo etiqueta="Celular" type="tel" inputMode="tel" autoComplete="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} required minLength={7} />
        )}
        <p className="text-xs text-humo">Tu nombre queda registrado en tu cuenta y no se puede cambiar después.</p>
        <Boton type="submit" variante="oro" tamano="lg" className="w-full" cargando={enviando}>
          Continuar
        </Boton>
        <button type="button" onClick={salir} className="w-full text-center text-sm text-humo underline">
          Salir
        </button>
      </form>
    </Fondo>
  );
}
