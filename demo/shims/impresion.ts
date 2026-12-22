"use client";
// En la demostración no hay impresora: cada ticket aparece en la bandeja
// "Impresora de caja" de la pantalla.
export {
  htmlComanda,
  htmlPrecuenta,
  htmlRecibo,
  htmlCierreCaja,
  htmlFactura,
  htmlMovimiento,
  htmlBono,
  htmlCotizacion,
  htmlInformeDiario,
  htmlPropinasPersona,
  htmlLiquidacionPropinas,
  htmlInformeEvento,
  htmlInformeRollo,
  encabezadoDe,
  type Encabezado,
  type DatosImpresion,
  type PartePropina,
  type DatosInformeEvento,
  type InformeRollo,
} from "../../src/lib/impresion";

export interface Ticket {
  id: number;
  html: string;
  hora: Date;
}
const oyentes = new Set<(t: Ticket) => void>();
let contador = 0;

export function alImprimir(fn: (t: Ticket) => void) {
  oyentes.add(fn);
  return () => {
    oyentes.delete(fn);
  };
}

export function imprimirHTML(html: string): Promise<void> {
  const t = { id: ++contador, html, hora: new Date() };
  oyentes.forEach((o) => o(t));
  return new Promise((r) => setTimeout(r, 400));
}
