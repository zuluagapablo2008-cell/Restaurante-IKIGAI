"use client";

import { useState } from "react";

// Gráficas de una sola serie. El color de la marca va en las barras y
// los textos siempre en tinta, nunca en el color de la serie.
const COLOR = "#b08d57";
const COLOR_HOVER = "#8a6a3b";
const GRILLA = "#ebe5dc";

function compacto(v: number) {
  if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString("es-CO", { maximumFractionDigits: 1 })} M`;
  if (v >= 10_000) return `${Math.round(v / 1000)} mil`;
  return v.toLocaleString("es-CO");
}

function marcas(max: number) {
  if (max <= 0) return [0];
  const paso = Math.pow(10, Math.floor(Math.log10(max)));
  const opciones = [1, 2, 2.5, 5, 10].map((m) => m * paso);
  const p = opciones.find((o) => max / o <= 4) ?? paso * 10;
  const res: number[] = [];
  for (let v = 0; v <= max + p * 0.001; v += p) res.push(v);
  if (res[res.length - 1] < max) res.push(res[res.length - 1] + p);
  return res;
}

export function Columnas({
  datos,
  formato,
  alto = 200,
  etiquetaVacia = "Sin datos en este rango",
}: {
  datos: { etiqueta: string; valor: number; detalle?: string }[];
  formato: (v: number) => string;
  alto?: number;
  etiquetaVacia?: string;
}) {
  const [activo, setActivo] = useState<number | null>(null);
  if (!datos.length || datos.every((d) => !d.valor)) {
    return <p className="py-10 text-center text-sm text-humo">{etiquetaVacia}</p>;
  }
  const max = Math.max(...datos.map((d) => d.valor));
  const ticks = marcas(max);
  const tope = ticks[ticks.length - 1] || 1;
  const iMax = datos.findIndex((d) => d.valor === max);
  const ancho = 100 / datos.length;

  return (
    <div className="relative">
      <div className="flex">
        <div className="relative w-12 shrink-0 text-right text-[0.65rem] text-humo" style={{ height: alto }}>
          {ticks.map((t) => (
            <span key={t} className="absolute right-2" style={{ bottom: `${(t / tope) * 100}%`, transform: "translateY(50%)" }}>
              {compacto(t)}
            </span>
          ))}
        </div>
        <div className="relative flex-1" style={{ height: alto }}>
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0" style={{ bottom: `${(t / tope) * 100}%`, borderTop: `1px solid ${GRILLA}` }} />
          ))}
          <div className="absolute inset-0 flex items-end" onMouseLeave={() => setActivo(null)}>
            {datos.map((d, i) => {
              const h = (d.valor / tope) * 100;
              return (
                <div
                  key={d.etiqueta + i}
                  className="relative flex h-full flex-1 cursor-default items-end justify-center"
                  style={{ paddingLeft: 1, paddingRight: 1 }}
                  onMouseEnter={() => setActivo(i)}
                  onClick={() => setActivo(i)}
                >
                  {i === iMax && activo === null && (
                    <span className="absolute whitespace-nowrap text-[0.65rem] font-semibold text-tinta" style={{ bottom: `calc(${h}% + 4px)` }}>
                      {formato(d.valor)}
                    </span>
                  )}
                  <div
                    className="w-full rounded-t"
                    style={{
                      height: `${Math.max(h, d.valor ? 1 : 0)}%`,
                      maxWidth: 24,
                      background: activo === i ? COLOR_HOVER : COLOR,
                    }}
                  />
                </div>
              );
            })}
          </div>
          {activo !== null && (
            <div
              className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-xl bg-tinta px-3 py-2 text-xs text-white shadow-lg"
              style={{ left: `${(activo + 0.5) * ancho}%`, bottom: `calc(${(datos[activo].valor / tope) * 100}% + 8px)` }}
            >
              <p className="font-semibold">{datos[activo].etiqueta}</p>
              <p>{formato(datos[activo].valor)}</p>
              {datos[activo].detalle && <p className="text-white/70">{datos[activo].detalle}</p>}
            </div>
          )}
        </div>
      </div>
      <div className="ml-12 flex">
        {datos.map((d, i) => (
          <span
            key={d.etiqueta + i}
            className="flex-1 overflow-hidden pt-1 text-center text-[0.6rem] text-humo"
            style={{ visibility: datos.length > 16 && i % 2 ? "hidden" : "visible" }}
          >
            {d.etiqueta}
          </span>
        ))}
      </div>
    </div>
  );
}

export function BarrasHorizontales({
  datos,
  formato,
  limite = 10,
}: {
  datos: { etiqueta: string; valor: number; detalle?: string }[];
  formato: (v: number) => string;
  limite?: number;
}) {
  const lista = datos.slice(0, limite);
  if (!lista.length) return <p className="py-6 text-center text-sm text-humo">Sin datos en este rango</p>;
  const max = Math.max(...lista.map((d) => d.valor)) || 1;
  return (
    <ul className="space-y-2.5">
      {lista.map((d, i) => (
        <li key={d.etiqueta + i} title={`${d.etiqueta}: ${formato(d.valor)}${d.detalle ? ` · ${d.detalle}` : ""}`}>
          <div className="mb-1 flex justify-between gap-2 text-sm">
            <span className="truncate">{d.etiqueta}</span>
            <span className="shrink-0 font-semibold">{formato(d.valor)}</span>
          </div>
          <div className="h-2 rounded-full" style={{ background: GRILLA }}>
            <div className="h-2 rounded-full" style={{ width: `${(d.valor / max) * 100}%`, background: COLOR }} />
          </div>
          {d.detalle && <p className="mt-0.5 text-xs text-humo">{d.detalle}</p>}
        </li>
      ))}
    </ul>
  );
}

export function Indicador({ titulo, valor, detalle, alerta }: { titulo: string; valor: string; detalle?: string; alerta?: boolean }) {
  return (
    <div className={`rounded-2xl border bg-white p-4 ${alerta ? "border-peligro/40" : "border-arena"}`}>
      <p className="text-xs font-semibold uppercase tracking-wider text-humo">{titulo}</p>
      <p className={`mt-1 text-2xl font-bold ${alerta ? "text-peligro" : ""}`}>{valor}</p>
      {detalle && <p className="mt-0.5 text-xs text-humo">{detalle}</p>}
    </div>
  );
}
