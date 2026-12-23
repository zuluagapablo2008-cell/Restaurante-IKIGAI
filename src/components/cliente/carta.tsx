"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, type MouseEvent } from "react";
import { avisar } from "@/components/avisos";
import { Boton, Modal, Rama } from "@/components/ui";
import { cop } from "@/lib/formato";
import { precioConPromo } from "@/lib/hooks";
import type { Categoria, Producto } from "@/lib/tipos";
import { Corazon, volarAlPedido } from "./detalles";
import { useCliente } from "./proveedor";

// Vuelve a la cuadrícula de la carta para agregar otro plato
export function useIrALaCarta() {
  const router = useRouter();
  const ruta = usePathname();
  return () => {
    const bajar = () => document.getElementById("carta")?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (ruta === "/") return bajar();
    router.push("/");
    setTimeout(bajar, 350);
  };
}

export function BotonOtroPlato({ alTocar }: { alTocar: () => void }) {
  return <BotonAgregarMas alTocar={alTocar} texto="Agregar otro plato" />;
}

// Lleva a una sección de la carta, como bebidas o postres
function useIrASeccion(patron: RegExp) {
  const router = useRouter();
  const irALaCarta = useIrALaCarta();
  const { carta } = useCliente();
  return () => {
    const cat = carta.categorias.find((c) => patron.test(c.grupo ?? "")) ?? carta.categorias.find((c) => patron.test(c.nombre));
    if (!cat) return irALaCarta();
    router.push(`/carta/${slugGrupo(cat.grupo || cat.nombre)}`);
  };
}

export const useIrABebidas = () => useIrASeccion(/bebida/i);
export const useIrAPostres = () => useIrASeccion(/postre/i);

function BotonAgregarMas({ alTocar, texto }: { alTocar: () => void; texto: string }) {
  return (
    <button
      type="button"
      onClick={alTocar}
      className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-oro/60 py-3 text-sm font-bold text-oro-oscuro transition hover:bg-oro/5"
    >
      <span className="text-lg leading-none">+</span> {texto}
    </button>
  );
}

export function BotonBebida({ alTocar }: { alTocar: () => void }) {
  return <BotonAgregarMas alTocar={alTocar} texto="Agregar bebida" />;
}

export function BotonPostre({ alTocar }: { alTocar: () => void }) {
  return <BotonAgregarMas alTocar={alTocar} texto="Agregar postre" />;
}

export interface GrupoCarta {
  slug: string;
  nombre: string;
  imagen: string | null;
  categorias: Categoria[];
  cantidad: number;
  promo: number;
}

export function slugGrupo(nombre: string) {
  return nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// Varias categorías de la carta quedan bajo una sola tarjeta de la portada
// Con todos en true incluye lo que no sale en la app y las categorías vacías, para caja
export function armarGrupos(categorias: Categoria[], productos: Producto[], promos: Record<number, number>, todos = false): GrupoCarta[] {
  const visibles = todos ? productos : productos.filter((p) => p.en_app);
  const grupos = new Map<string, GrupoCarta>();
  for (const c of categorias) {
    const prods = visibles.filter((p) => p.categoria_id === c.id);
    if (!prods.length && !todos) continue;
    const nombre = c.grupo || c.nombre;
    const slug = slugGrupo(nombre);
    const g = grupos.get(slug) ?? {
      slug,
      nombre,
      imagen: null,
      categorias: [],
      cantidad: 0,
      promo: 0,
    };
    g.categorias.push(c);
    g.cantidad += prods.length;
    g.imagen ??= c.imagen_url;
    g.promo = Math.max(g.promo, ...prods.map((p) => promos[p.id] ?? 0));
    grupos.set(slug, g);
  }
  return [...grupos.values()];
}

function Picante({ nivel }: { nivel: number }) {
  return (
    <span className="inline-flex items-center gap-0.5 text-salmon" title={`Picante nivel ${nivel}`}>
      {Array.from({ length: nivel }).map((_, i) => (
        <svg key={i} viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
          <path d="M12 2c1 3 4 5 4 9a4 4 0 0 1-8 0c0-2 1-3 2-4-1 3 1 4 2 4 0-3-1-5 0-9Z" />
        </svg>
      ))}
    </span>
  );
}

export function Etiquetas({ p }: { p: Producto }) {
  const picante = p.etiquetas.find((e) => e.startsWith("picante"));
  if (!picante && !p.etiquetas.includes("recomendado") && !p.etiquetas.includes("festival")) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 align-middle">
      {picante && <Picante nivel={Number(picante.replace("picante", "")) || 1} />}
      {p.etiquetas.includes("recomendado") && (
        <span className="rounded-full bg-oro/15 px-1.5 py-0.5 text-[0.6rem] font-bold uppercase tracking-wide text-oro-oscuro">Recomendado</span>
      )}
      {p.etiquetas.includes("festival") && (
        <span className="rounded-full bg-tinta px-1.5 py-0.5 text-[0.6rem] font-bold uppercase tracking-wide text-oro-claro">Festival</span>
      )}
    </span>
  );
}

// Foto del plato o, si no tiene, un fondo de la marca
export function FotoPlato({ src, alt, className = "" }: { src: string | null; alt: string; className?: string }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={alt} loading="lazy" className={`object-cover ${className}`} />;
  }
  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden bg-gradient-to-br from-tinta to-carbon ${className}`}
      aria-hidden="true"
    >
      <Rama className="absolute -right-4 -top-3 w-28 opacity-40" />
      <span className="logo-texto text-lg text-oro-claro/70">IKIGAI</span>
    </div>
  );
}

export function TarjetaProducto({ p, promo, alElegir }: { p: Producto; promo?: number; alElegir: (p: Producto) => void }) {
  const { favoritos, alternarFavorito } = useCliente();
  return (
    <div className="relative">
      <button
        onClick={() => alElegir(p)}
        disabled={p.agotado}
        className="group flex h-full w-full flex-col overflow-hidden rounded-3xl bg-white text-left shadow-sm ring-1 ring-arena transition hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98] disabled:opacity-50"
      >
        <div className="relative">
          <FotoPlato src={p.imagen_url} alt={p.nombre} className="aspect-[4/3] w-full" />
          {promo ? <span className="absolute left-2 top-2 rounded-full bg-ok px-2 py-0.5 text-xs font-bold text-white">-{promo}%</span> : null}
          {p.agotado && <span className="absolute inset-x-0 bottom-0 bg-peligro/90 py-1 text-center text-xs font-bold text-white">Agotado</span>}
        </div>
        <div className="flex flex-1 flex-col p-3">
          <p className="line-clamp-2 text-sm font-bold leading-tight">{p.nombre}</p>
          <div className="mt-1">
            <Etiquetas p={p} />
          </div>
          <div className="mt-auto flex items-end justify-between gap-2 pt-2">
            <span>
              <span className="block font-bold text-oro-oscuro">{cop(precioConPromo(p.precio, promo))}</span>
              {promo ? <span className="text-xs text-humo line-through">{cop(p.precio)}</span> : null}
              {p.precio_medio && !promo ? <span className="block text-[0.7rem] text-humo">½ {cop(p.precio_medio)}</span> : null}
            </span>
            <span className="fondo-dorado flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white shadow transition group-hover:scale-110">
              +
            </span>
          </div>
        </div>
      </button>
      <Corazon activo={favoritos.includes(p.id)} alTocar={() => alternarFavorito(p.id)} className="absolute right-2 top-2" />
    </div>
  );
}

// Plato como en la carta impresa: nombre, descripción y precio a la vista.
// Se agrega con un toque. Tocar el texto abre la ventana para notas.
export function PlatoCarta({
  p,
  promo,
  enPedido,
  alAgregar,
  alAbrir,
}: {
  p: Producto;
  promo?: number;
  enPedido: number;
  alAgregar: (p: Producto, variante: "entero" | "medio") => void;
  alAbrir: (p: Producto) => void;
}) {
  const opciones: { v: "entero" | "medio"; texto: string; precio: number }[] = p.precio_medio
    ? [
        { v: "medio", texto: "Medio", precio: p.precio_medio },
        { v: "entero", texto: "Entero", precio: p.precio },
      ]
    : [{ v: "entero", texto: "", precio: p.precio }];
  const { favoritos, alternarFavorito } = useCliente();

  return (
    <article
      className={`relative flex flex-col rounded-3xl bg-white p-4 shadow-sm ring-1 transition ${enPedido ? "ring-2 ring-oro" : "ring-arena"} ${p.agotado ? "opacity-60" : ""}`}
    >
      <button type="button" onClick={() => alAbrir(p)} disabled={p.agotado} className="flex-1 text-left">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-bold uppercase leading-tight tracking-wide">{p.nombre}</h3>
          {!p.precio_medio && (
            <span className="shrink-0 text-right">
              <span className="block font-bold text-oro-oscuro">{cop(precioConPromo(p.precio, promo))}</span>
              {promo ? <span className="text-xs text-humo line-through">{cop(p.precio)}</span> : null}
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {promo ? <span className="rounded-full bg-ok px-2 py-0.5 text-[0.65rem] font-bold text-white">-{promo}%</span> : null}
          <Etiquetas p={p} />
        </div>
        {p.descripcion && <p className="mt-1.5 text-sm leading-snug text-humo">{p.descripcion}</p>}
      </button>

      <div className="mt-3 flex items-center gap-2">
        <Corazon activo={favoritos.includes(p.id)} alTocar={() => alternarFavorito(p.id)} className="shrink-0 bg-marmol ring-0" />
        {p.agotado ? (
          <span className="w-full rounded-xl bg-peligro/10 py-2 text-center text-sm font-bold text-peligro">Agotado hoy</span>
        ) : (
          opciones.map((o) => (
            <button
              key={o.v}
              type="button"
              onClick={(e) => {
                volarAlPedido(e.currentTarget, p.imagen_url);
                alAgregar(p, o.v);
              }}
              className="flex flex-1 items-center justify-between gap-2 rounded-xl bg-marmol px-3 py-2 text-sm font-semibold transition hover:bg-arena active:scale-[0.98]"
            >
              <span>{o.texto ? `${o.texto} ${cop(precioConPromo(o.precio, promo))}` : "Agregar"}</span>
              <span className="fondo-dorado flex h-6 w-6 items-center justify-center rounded-full text-white">+</span>
            </button>
          ))
        )}
      </div>
      {enPedido > 0 && <p className="mt-2 text-xs font-semibold text-oro-oscuro">{enPedido} en tu pedido</p>}
    </article>
  );
}

// Ventana para elegir rollo entero o medio, cantidad y notas
export function ModalProducto({ producto, alCerrar }: { producto: Producto | null; alCerrar: () => void }) {
  const { agregar, carta } = useCliente();
  const [variante, setVariante] = useState<"entero" | "medio">("entero");
  const [cantidad, setCantidad] = useState(1);
  const [notas, setNotas] = useState("");
  const [abiertoPara, setAbiertoPara] = useState<number | null>(null);

  // Al abrir otro plato se reinicia la ventana
  if (producto && abiertoPara !== producto.id) {
    setAbiertoPara(producto.id);
    setVariante("entero");
    setCantidad(1);
    setNotas("");
  }

  if (!producto) return null;
  const promo = carta.promos[producto.id];
  const base = variante === "medio" && producto.precio_medio ? producto.precio_medio : producto.precio;
  const total = precioConPromo(base, promo) * cantidad;

  function confirmar(e: MouseEvent<HTMLButtonElement>) {
    if (!producto) return;
    volarAlPedido(e.currentTarget, producto.imagen_url);
    agregar({
      producto_id: producto.id,
      nombre: producto.nombre,
      variante,
      precio: precioConPromo(base, promo),
      cantidad,
      notas: notas.trim(),
      imagen_url: producto.imagen_url,
    });
    avisar(`Agregaste ${cantidad} ${producto.nombre}`);
    setAbiertoPara(null);
    alCerrar();
  }

  return (
    <Modal
      abierto
      alCerrar={() => {
        setAbiertoPara(null);
        alCerrar();
      }}
      ancho="max-w-md"
    >
      <FotoPlato src={producto.imagen_url} alt="" className="-mx-5 -mt-5 mb-4 h-56 w-[calc(100%+2.5rem)] max-w-none sm:rounded-t-3xl" />
      <div className="flex items-start justify-between gap-3">
        <h2 className="titulo text-3xl">{producto.nombre}</h2>
        <button onClick={alCerrar} className="text-2xl leading-none text-humo" aria-label="Cerrar">
          ×
        </button>
      </div>
      <Etiquetas p={producto} />
      {producto.descripcion && <p className="mt-2 text-sm text-humo">{producto.descripcion}</p>}

      {producto.precio_medio && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          {(["entero", "medio"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setVariante(v)}
              className={`rounded-2xl border-2 p-3 text-left transition ${variante === v ? "border-tinta bg-tinta text-white" : "border-arena bg-white"}`}
            >
              <span className="block text-sm font-semibold">{v === "entero" ? "Rollo entero" : "Medio rollo"}</span>
              <span className="text-lg font-bold">{cop(precioConPromo(v === "entero" ? producto.precio : producto.precio_medio!, promo))}</span>
            </button>
          ))}
        </div>
      )}

      <input
        value={notas}
        onChange={(e) => setNotas(e.target.value)}
        maxLength={200}
        placeholder="¿Alguna indicación? Ej. sin queso crema"
        className="mt-4 w-full rounded-xl border border-arena px-3 py-2.5 text-base outline-none focus:border-oro"
      />

      <div className="mt-5 flex items-center gap-3">
        <div className="flex items-center rounded-full bg-marmol">
          <button className="h-11 w-11 text-xl" onClick={() => setCantidad((c) => Math.max(1, c - 1))} aria-label="Menos">
            −
          </button>
          <span className="w-7 text-center text-lg font-bold">{cantidad}</span>
          <button className="h-11 w-11 text-xl" onClick={() => setCantidad((c) => Math.min(30, c + 1))} aria-label="Más">
            +
          </button>
        </div>
        <Boton variante="oro" tamano="lg" className="flex-1" onClick={confirmar}>
          Agregar · {cop(total)}
        </Boton>
      </div>
    </Modal>
  );
}
