"use client";
// Enrutador en memoria para la demostración. Reemplaza el de Next.js.
import { createContext, useContext } from "react";

export interface EstadoRuta {
  ruta: string;
  params: Record<string, string>;
  ir: (ruta: string, reemplazar?: boolean) => void;
  atras: () => void;
}

export const ContextoRuta = createContext<EstadoRuta>({ ruta: "/", params: {}, ir: () => {}, atras: () => {} });
export const useRuta = () => useContext(ContextoRuta);
