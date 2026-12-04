"use client";

import { useEffect, useState } from "react";
import { avisar } from "@/components/avisos";
import { Boton, Campo } from "@/components/ui";
import { mensajeError } from "@/lib/supabase";
import { useCliente } from "./proveedor";

const CLAVE_CORREO = "ikigai-ultimo-correo";

export function AccesoCliente({ titulo = "Entra para hacer tu pedido" }: { titulo?: string }) {
  const { supabase } = useCliente();
  const [modo, setModo] = useState<"registro" | "entrar">("registro");
  const [nombre, setNombre] = useState("");
  const [apellido, setApellido] = useState("");
  const [telefono, setTelefono] = useState("");
  const [email, setEmail] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [revisarCorreo, setRevisarCorreo] = useState(false);

  // Si ya entró antes en este celular, se recuerda su correo
  useEffect(() => {
    try {
      const c = window.localStorage.getItem(CLAVE_CORREO);
      if (c) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setEmail(c);
        setModo("entrar");
      }
    } catch {
      // sin almacenamiento
    }
  }, []);

  function recordar() {
    try {
      window.localStorage.setItem(CLAVE_CORREO, email.trim().toLowerCase());
    } catch {
      // sin almacenamiento
    }
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setEnviando(true);
    if (modo === "registro") {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password: clave,
        options: { data: { nombre: nombre.trim(), apellido: apellido.trim(), telefono: telefono.trim() } },
      });
      setEnviando(false);
      if (error) return setError(mensajeError(error));
      recordar();
      if (!data.session) setRevisarCorreo(true);
      else avisar(`¡Bienvenido, ${nombre.split(" ")[0]}!`);
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: clave });
      setEnviando(false);
      if (error) return setError(mensajeError(error).replace("Usuario o clave", "Correo o clave"));
      recordar();
    }
  }

  async function recuperar() {
    if (!email.trim()) return setError("Escribe tu correo para enviarte el enlace");
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/cuenta` });
    if (error) return setError(mensajeError(error));
    avisar("Te enviamos un correo para cambiar tu clave", "info");
  }

  if (revisarCorreo) {
    return (
      <div className="rounded-3xl border border-arena bg-white p-6 text-center">
        <p className="text-lg font-bold">Revisa tu correo</p>
        <p className="mt-1 text-sm text-humo">Te enviamos un enlace a {email} para confirmar tu cuenta.</p>
      </div>
    );
  }

  return (
    <form onSubmit={enviar} className="space-y-3 rounded-3xl border border-arena bg-white p-5">
      <p className="text-lg font-bold">{titulo}</p>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-marmol p-1 text-sm font-semibold">
        <button type="button" onClick={() => setModo("registro")} className={`rounded-lg py-2 ${modo === "registro" ? "bg-white shadow-sm" : "text-humo"}`}>
          Soy nuevo
        </button>
        <button type="button" onClick={() => setModo("entrar")} className={`rounded-lg py-2 ${modo === "entrar" ? "bg-white shadow-sm" : "text-humo"}`}>
          Ya tengo cuenta
        </button>
      </div>
      {modo === "registro" && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Nombre" autoComplete="given-name" value={nombre} onChange={(e) => setNombre(e.target.value)} required minLength={2} maxLength={60} />
            <Campo etiqueta="Apellido" autoComplete="family-name" value={apellido} onChange={(e) => setApellido(e.target.value)} required minLength={2} maxLength={60} />
          </div>
          <p className="-mt-1 text-xs text-humo">Tu nombre queda registrado en tu cuenta y no se puede cambiar después.</p>
          <Campo
            etiqueta="Celular"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            value={telefono}
            onChange={(e) => setTelefono(e.target.value)}
            required
            minLength={7}
          />
        </>
      )}
      <Campo etiqueta="Correo" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <Campo
        etiqueta="Clave"
        type="password"
        autoComplete={modo === "registro" ? "new-password" : "current-password"}
        value={clave}
        onChange={(e) => setClave(e.target.value)}
        required
        minLength={6}
        ayuda={modo === "registro" ? "Mínimo 6 caracteres" : undefined}
      />
      {error && <p className="text-sm text-peligro">{error}</p>}
      <Boton type="submit" variante="oro" tamano="lg" className="w-full" cargando={enviando}>
        {modo === "registro" ? "Crear cuenta" : "Entrar"}
      </Boton>
      {modo === "entrar" && (
        <button type="button" onClick={recuperar} className="w-full text-center text-sm text-humo underline">
          Olvidé mi clave
        </button>
      )}
    </form>
  );
}
