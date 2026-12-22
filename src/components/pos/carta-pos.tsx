"use client";

import { useMemo, useState } from "react";
import { cop } from "@/lib/formato";
import { precioConPromo } from "@/lib/hooks";
import type { Categoria, Producto } from "@/lib/tipos";
import { Boton, Modal } from "@/components/ui";

export interface LineaBorrador {
  clave: string;
  producto_id: number;
  nombre: string;
  variante: "entero" | "medio";
  precio: number;
  cantidad: number;
  notas: string;
  tiempo?: import("@/lib/tipos").Tiempo | null;
  // En Rappi y DiDi el precio lo escribe caja según lo que cobró la plataforma
  precioPlataforma?: boolean;
}

export function CartaPOS({
  categorias,
  productos,
  promos,
  preparaciones = [],
  alAgregar,
  plataforma,
  ofertas = {},
}: {
  categorias: Categoria[];
  productos: Producto[];
  promos: Record<number, number>;
  preparaciones?: string[];
  alAgregar: (l: Omit<LineaBorrador, "clave">) => void;
  // Rappi o DiDi: primero se elige el producto y luego se escribe su precio
  plataforma?: string;
  // Promociones lleva N paga M que aplican a cada producto, ej. 2x1
  ofertas?: Record<number, string>;
}) {
  const [categoria, setCategoria] = useState<number | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [elegir, setElegir] = useState<Producto | null>(null);
  const [notas, setNotas] = useState("");
  const [cantidad, setCantidad] = useState(1);
  const [precioEscrito, setPrecioEscrito] = useState<number | "">("");

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (q) return productos.filter((p) => p.nombre.toLowerCase().includes(q));
    const cat = categoria ?? categorias[0]?.id;
    return productos.filter((p) => p.categoria_id === cat);
  }, [busqueda, categoria, categorias, productos]);

  function abrirOpciones(p: Producto) {
    setNotas("");
    setCantidad(1);
    setPrecioEscrito("");
    setElegir(p);
  }

  function agregar(p: Producto, variante: "entero" | "medio", cant = 1, nota = "") {
    const base = variante === "medio" ? p.precio_medio ?? p.precio : p.precio;
    alAgregar({
      producto_id: p.id,
      nombre: p.nombre,
      variante,
      precio: plataforma ? Number(precioEscrito) : precioConPromo(base, promos[p.id]),
      cantidad: cant,
      notas: nota.trim(),
      ...(plataforma ? { precioPlataforma: true } : {}),
    });
  }
  const faltaPrecio = !!plataforma && (precioEscrito === "" || Number(precioEscrito) < 100);

  const catActual = categoria ?? categorias[0]?.id;

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 border-b border-arena bg-white p-3">
        <input
          type="search"
          placeholder="Buscar producto"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          className="w-full rounded-xl border border-arena bg-marmol px-3 py-2.5 outline-none focus:border-oro"
        />
        {!busqueda && (
          <div className="sin-barra flex gap-1.5 overflow-x-auto pb-1">
            {categorias.map((c) => (
              <button
                key={c.id}
                onClick={() => setCategoria(c.id)}
                className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold transition ${
                  catActual === c.id ? "bg-tinta text-white" : "bg-marmol text-carbon hover:bg-arena"
                }`}
              >
                {c.nombre}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid flex-1 auto-rows-min grid-cols-2 gap-2 overflow-y-auto p-3 md:grid-cols-3 xl:grid-cols-4">
        {visibles.map((p) => (
          <button
            key={p.id}
            disabled={p.agotado}
            onClick={() => (p.precio_medio || plataforma ? abrirOpciones(p) : agregar(p, "entero"))}
            onContextMenu={(e) => {
              e.preventDefault();
              abrirOpciones(p);
            }}
            className="relative flex min-h-24 flex-col justify-between rounded-2xl border border-arena bg-white p-3 text-left shadow-sm transition hover:border-oro active:scale-[0.97] disabled:opacity-40"
          >
            <span className="text-sm font-semibold leading-tight">{p.nombre}</span>
            <span className="mt-2 flex items-end justify-between gap-1">
              <span className="text-sm font-bold">
                {promos[p.id] ? (
                  <>
                    <span className="mr-1 text-xs text-humo line-through">{cop(p.precio)}</span>
                    {cop(precioConPromo(p.precio, promos[p.id]))}
                  </>
                ) : (
                  cop(p.precio)
                )}
              </span>
              {p.precio_medio && <span className="text-[0.65rem] font-semibold text-oro-oscuro">½ {cop(p.precio_medio)}</span>}
            </span>
            {ofertas[p.id] && !plataforma && (
              <span className="absolute left-2 top-2 rounded bg-ok px-1.5 text-[0.6rem] font-bold text-white">{ofertas[p.id]}</span>
            )}
            {p.agotado && <span className="absolute right-2 top-2 rounded bg-peligro px-1.5 text-[0.6rem] font-bold text-white">AGOTADO</span>}
          </button>
        ))}
      </div>
      <p className="hidden px-3 pb-2 text-xs text-humo md:block">
        {plataforma ? `Toca el producto y escribe el precio que cobró ${plataforma}.` : "Clic derecho sobre un producto para agregar con nota."}
      </p>

      <Modal abierto={!!elegir} alCerrar={() => setElegir(null)} titulo={elegir?.nombre}>
        {elegir && (
          <div className="space-y-4">
            <div className="flex items-center justify-center gap-4">
              <button className="h-11 w-11 rounded-full bg-marmol text-2xl" onClick={() => setCantidad((c) => Math.max(1, c - 1))}>
                −
              </button>
              <span className="w-10 text-center text-2xl font-bold">{cantidad}</span>
              <button className="h-11 w-11 rounded-full bg-marmol text-2xl" onClick={() => setCantidad((c) => c + 1)}>
                +
              </button>
            </div>
            {plataforma && (
              <div className="rounded-2xl border-2 border-oro bg-oro/5 p-3">
                <label className="block text-sm font-semibold">
                  Precio por unidad en {plataforma}
                  <input
                    autoFocus
                    type="number"
                    inputMode="numeric"
                    min={100}
                    placeholder="Ej. 52000"
                    value={precioEscrito}
                    onChange={(e) => setPrecioEscrito(e.target.value === "" ? "" : Math.max(0, Math.round(Number(e.target.value))))}
                    className="mt-1 w-full rounded-xl border border-arena bg-white px-3 py-3 text-2xl font-bold outline-none focus:border-oro"
                  />
                </label>
                <p className="mt-1 text-xs text-humo">
                  Escribe lo que cobró {plataforma} por este plato. En salón vale {cop(elegir.precio)}
                  {elegir.precio_medio ? ` y el medio ${cop(elegir.precio_medio)}` : ""}.
                </p>
              </div>
            )}
            <input
              placeholder="Nota para cocina, ej. sin queso crema"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              className="w-full rounded-xl border border-arena px-3 py-2.5"
            />
            {preparaciones.length > 0 && (
              <div className="-mt-2 flex flex-wrap gap-1.5">
                {preparaciones.map((n) => {
                  const partes = notas.split(",").map((x) => x.trim()).filter(Boolean);
                  const puesta = partes.includes(n);
                  return (
                    <button
                      key={n}
                      onClick={() => setNotas((puesta ? partes.filter((x) => x !== n) : [...partes, n]).join(", "))}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${puesta ? "bg-tinta text-white" : "bg-marmol hover:bg-arena"}`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            )}
            <div className={`grid gap-2 ${elegir.precio_medio ? "grid-cols-2" : ""}`}>
              <Boton
                variante="primario"
                tamano="lg"
                disabled={faltaPrecio}
                onClick={() => {
                  agregar(elegir, "entero", cantidad, notas);
                  setElegir(null);
                }}
              >
                {elegir.precio_medio ? "Entero" : "Agregar"} · {plataforma ? (faltaPrecio ? "escribe el precio" : cop(Number(precioEscrito) * cantidad)) : cop(precioConPromo(elegir.precio, promos[elegir.id]))}
              </Boton>
              {elegir.precio_medio && (
                <Boton
                  variante="oro"
                  tamano="lg"
                  disabled={faltaPrecio}
                  onClick={() => {
                    agregar(elegir, "medio", cantidad, notas);
                    setElegir(null);
                  }}
                >
                  ½ Rollo · {plataforma ? (faltaPrecio ? "escribe el precio" : cop(Number(precioEscrito) * cantidad)) : cop(precioConPromo(elegir.precio_medio, promos[elegir.id]))}
                </Boton>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
