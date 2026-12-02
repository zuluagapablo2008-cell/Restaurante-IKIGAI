"use client";

import { useEffect, useState } from "react";

type TipoAviso = "ok" | "error" | "info";
interface Aviso {
  id: number;
  texto: string;
  tipo: TipoAviso;
}

const oyentes = new Set<(a: Aviso) => void>();
let contador = 0;

export function avisar(texto: string, tipo: TipoAviso = "ok") {
  const aviso = { id: ++contador, texto, tipo };
  oyentes.forEach((o) => o(aviso));
}

export function Avisos() {
  const [avisos, setAvisos] = useState<Aviso[]>([]);

  useEffect(() => {
    const oyente = (a: Aviso) => {
      setAvisos((lista) => [...lista.slice(-3), a]);
      setTimeout(() => setAvisos((lista) => lista.filter((x) => x.id !== a.id)), a.tipo === "error" ? 6000 : 3500);
    };
    oyentes.add(oyente);
    return () => {
      oyentes.delete(oyente);
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4">
      {avisos.map((a) => (
        <div
          key={a.id}
          role="status"
          className={`animar-entrada pointer-events-auto max-w-md rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg ${
            a.tipo === "error" ? "bg-peligro" : a.tipo === "info" ? "bg-carbon" : "bg-ok"
          }`}
        >
          {a.texto}
        </div>
      ))}
    </div>
  );
}
