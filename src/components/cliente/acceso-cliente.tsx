"use client";

import { useState } from "react";
import { avisar } from "@/components/avisos";
import { Boton, Campo, Modal } from "@/components/ui";
import { mensajeError } from "@/lib/supabase";
import { TextoPrivacidad, TextoTerminos } from "./legal";
import { useCliente } from "./proveedor";

// Casillas de autorización: la de términos es obligatoria y la de
// promociones es aparte y opcional, como pide la Ley 1581
export function CasillasConsentimiento({
  acepta,
  setAcepta,
  promociones,
  setPromociones,
}: {
  acepta: boolean;
  setAcepta: (v: boolean) => void;
  promociones: boolean;
  setPromociones: (v: boolean) => void;
}) {
  const { config } = useCliente();
  const [leer, setLeer] = useState<"terminos" | "privacidad" | null>(null);
  const enlace = "font-semibold text-oro-oscuro underline underline-offset-2";
  return (
    <div className="space-y-2.5 text-sm">
      <label className="flex items-start gap-3">
        <input type="checkbox" required checked={acepta} onChange={(e) => setAcepta(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#b08d57]" />
        <span>
          Acepto los{" "}
          <button type="button" className={enlace} onClick={() => setLeer("terminos")}>
            términos y condiciones
          </button>{" "}
          y autorizo el tratamiento de mis datos según la{" "}
          <button type="button" className={enlace} onClick={() => setLeer("privacidad")}>
            política de privacidad
          </button>
          .
        </span>
      </label>
      <label className="flex items-start gap-3 text-humo">
        <input type="checkbox" checked={promociones} onChange={(e) => setPromociones(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#b08d57]" />
        <span>Quiero recibir promociones de Ikigai. Opcional, lo puedes cambiar en Mi cuenta.</span>
      </label>
      <Modal abierto={leer !== null} alCerrar={() => setLeer(null)} titulo={leer === "privacidad" ? "Política de privacidad" : "Términos y condiciones"} ancho="max-w-2xl">
        <div className="app-cliente max-h-[65vh] overflow-y-auto pr-1">
          {leer === "privacidad" ? <TextoPrivacidad config={config} /> : <TextoTerminos config={config} />}
        </div>
        <Boton
          variante="oro"
          className="mt-4 w-full"
          onClick={() => {
            setAcepta(true);
            setLeer(null);
          }}
        >
          Entendido, acepto
        </Boton>
      </Modal>
    </div>
  );
}

// Entrar solo con nombre y apellido. La cuenta queda guardada en este
// celular y el nombre no se puede cambiar después.
export function AccesoCliente({ titulo = "¿Cómo te llamas?" }: { titulo?: string }) {
  const { supabase } = useCliente();
  const [nombre, setNombre] = useState("");
  const [apellido, setApellido] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [acepta, setAcepta] = useState(false);
  const [promociones, setPromociones] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!acepta) return setError("Para entrar acepta los términos y la política de privacidad");
    setEnviando(true);
    const { error } = await supabase.auth.signInAnonymously({
      options: {
        data: { nombre: nombre.trim(), apellido: apellido.trim(), acepta_terminos: acepta ? "true" : "false", acepta_promociones: promociones ? "true" : "false" },
      },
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
      <CasillasConsentimiento acepta={acepta} setAcepta={setAcepta} promociones={promociones} setPromociones={setPromociones} />
      {error && <p className="text-sm text-peligro">{error}</p>}
      <Boton type="submit" variante="oro" tamano="lg" className="w-full" cargando={enviando}>
        Entrar
      </Boton>
    </form>
  );
}
