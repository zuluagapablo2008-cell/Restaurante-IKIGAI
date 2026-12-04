"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { avisar } from "@/components/avisos";
import { useCliente } from "@/components/cliente/proveedor";
import { Boton, Cargando, Modal, Rama } from "@/components/ui";
import { cop } from "@/lib/formato";
import { precioConPromo, useCarta } from "@/lib/hooks";
import type { Producto } from "@/lib/tipos";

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

function Etiquetas({ p }: { p: Producto }) {
  const picante = p.etiquetas.find((e) => e.startsWith("picante"));
  return (
    <span className="inline-flex items-center gap-1.5 align-middle">
      {picante && <Picante nivel={Number(picante.replace("picante", "")) || 1} />}
      {p.etiquetas.includes("recomendado") && (
        <span className="rounded-full bg-oro/15 px-1.5 py-0.5 text-[0.6rem] font-bold uppercase tracking-wide text-oro-oscuro">
          Recomendado
        </span>
      )}
      {p.etiquetas.includes("festival") && (
        <span className="rounded-full bg-tinta px-1.5 py-0.5 text-[0.6rem] font-bold uppercase tracking-wide text-oro-claro">
          Festival
        </span>
      )}
    </span>
  );
}

function BotonEntrega({
  activo,
  onClick,
  titulo,
  texto,
  icono,
}: {
  activo: boolean;
  onClick: () => void;
  titulo: string;
  texto: string;
  icono: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={activo}
      className={`flex items-center gap-3 rounded-2xl border-2 px-3 py-3 text-left transition active:scale-[0.98] ${
        activo ? "fondo-dorado border-oro-claro text-white shadow-lg" : "border-white/25 bg-white/10 text-white hover:bg-white/20"
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-7 w-7 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {icono}
      </svg>
      <span className="min-w-0">
        <span className="block text-sm font-bold leading-tight">{titulo}</span>
        <span className="block text-xs opacity-80">{activo ? "Elegido" : texto}</span>
      </span>
    </button>
  );
}

export default function Carta() {
  const { supabase, agregar, config, perfil, entrega, elegirEntrega } = useCliente();
  const { categorias, productos, promos, cargando } = useCarta(supabase, "app");
  const [activa, setActiva] = useState<number | null>(null);
  const [elegido, setElegido] = useState<Producto | null>(null);
  const [variante, setVariante] = useState<"entero" | "medio">("entero");
  const [cantidad, setCantidad] = useState(1);
  const [notas, setNotas] = useState("");
  const barra = useRef<HTMLDivElement>(null);

  const visibles = useMemo(() => productos.filter((p) => p.en_app), [productos]);
  const conProductos = useMemo(
    () => categorias.filter((c) => visibles.some((p) => p.categoria_id === c.id)),
    [categorias, visibles],
  );

  // Resalta la categoría que está en pantalla
  useEffect(() => {
    if (!conProductos.length) return;
    const obs = new IntersectionObserver(
      (entradas) => {
        const visible = entradas.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActiva(Number(visible.target.getAttribute("data-cat")));
      },
      { rootMargin: "-130px 0px -60% 0px" },
    );
    document.querySelectorAll("[data-cat]").forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [conProductos]);

  useEffect(() => {
    if (!activa || !barra.current) return;
    const chip = barra.current.querySelector<HTMLElement>(`[data-chip="${activa}"]`);
    chip?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [activa]);

  function elegirYBajar(t: "domicilio" | "recoger") {
    elegirEntrega(t);
    avisar(t === "domicilio" ? "Pedido a domicilio. Elige tus platos" : "Pedido para recoger. Elige tus platos", "info");
    const primera = conProductos[0];
    if (primera) document.getElementById(`cat-${primera.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function abrir(p: Producto) {
    if (p.agotado) return;
    setElegido(p);
    setVariante("entero");
    setCantidad(1);
    setNotas("");
  }

  function confirmar() {
    if (!elegido) return;
    const base = variante === "medio" && elegido.precio_medio ? elegido.precio_medio : elegido.precio;
    agregar({
      producto_id: elegido.id,
      nombre: elegido.nombre,
      variante,
      precio: precioConPromo(base, promos[elegido.id]),
      cantidad,
      notas: notas.trim(),
      imagen_url: elegido.imagen_url,
    });
    avisar(`Agregaste ${cantidad} ${elegido.nombre}`);
    setElegido(null);
  }

  const precioElegido = elegido
    ? precioConPromo(variante === "medio" && elegido.precio_medio ? elegido.precio_medio : elegido.precio, promos[elegido.id]) * cantidad
    : 0;

  return (
    <div>
      <section className="relative isolate overflow-hidden bg-tinta text-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/fotos/portada2.webp" alt="" className="absolute inset-0 -z-10 h-full w-full object-cover opacity-45" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-tinta via-tinta/60 to-tinta/10" />
        <Rama className="pointer-events-none absolute -right-6 top-4 w-56 text-oro-claro/50 sm:w-72" />
        <div className="mx-auto flex max-w-5xl flex-col items-start px-5 pb-10 pt-20 sm:pb-16 sm:pt-28">
          <p className="text-xs font-bold uppercase tracking-[0.35em] text-oro-claro">Ikigai · Fusion food</p>
          {perfil?.nombre && <p className="mt-2 text-lg text-white/90">Hola, {perfil.nombre.split(" ")[0]}</p>}
          <h1 className="titulo mt-3 max-w-md text-6xl sm:text-7xl">
            Sushi de autor, <span className="dorado">directo a tu casa</span>
          </h1>
          <p className="mt-3 max-w-md text-white/80">
            Rollos de autor, ramen, wok y más. Pide en minutos y sigue tu pedido en tiempo real.
          </p>
          <p className="mt-6 flex items-center gap-2 text-sm font-semibold">
            <span className={`h-2.5 w-2.5 rounded-full ${config?.app_abierta === false ? "bg-alerta" : "animate-pulse bg-ok"}`} />
            {config?.app_abierta === false ? "Cerrado ahora" : "Recibiendo pedidos"}
          </p>
          {(config?.domicilio_activo || config?.recoger_activo) && (
            <div className="mt-3 grid w-full max-w-md grid-cols-2 gap-2">
              {config?.domicilio_activo && (
                <BotonEntrega
                  activo={entrega === "domicilio"}
                  onClick={() => elegirYBajar("domicilio")}
                  titulo="Domicilio"
                  texto="Te lo llevamos"
                  icono={<path d="M3 7h11v8H3zM14 10h4l3 3v2h-7M6.5 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM17.5 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z" />}
                />
              )}
              {config?.recoger_activo && (
                <BotonEntrega
                  activo={entrega === "recoger"}
                  onClick={() => elegirYBajar("recoger")}
                  titulo="Recoger en el local"
                  texto="Pasas por él"
                  icono={<path d="M4 9h16l-1 11H5L4 9ZM8 9V7a4 4 0 0 1 8 0v2" />}
                />
              )}
            </div>
          )}
        </div>
      </section>

      <div ref={barra} className="sin-barra sticky top-[61px] z-20 flex gap-2 overflow-x-auto border-b border-arena bg-marmol/95 px-4 py-3 backdrop-blur">
        {conProductos.map((c) => (
          <a
            key={c.id}
            data-chip={c.id}
            href={`#cat-${c.id}`}
            className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition ${
              activa === c.id ? "bg-tinta text-white" : "bg-white text-carbon"
            }`}
          >
            {c.nombre}
          </a>
        ))}
      </div>

      {cargando ? (
        <Cargando texto="Cargando la carta" />
      ) : (
        <div className="mx-auto max-w-5xl px-4">
          {conProductos.map((c) => (
            <section key={c.id} id={`cat-${c.id}`} data-cat={c.id} className="scroll-mt-32 pt-8">
              <div className="relative mb-4 overflow-hidden rounded-3xl bg-tinta">
                {c.imagen_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.imagen_url} alt="" loading="lazy" className="h-32 w-full object-cover opacity-70 sm:h-44" />
                )}
                <div className="absolute inset-0 bg-gradient-to-r from-tinta/90 via-tinta/40 to-transparent" />
                <div className="absolute bottom-0 left-0 p-5 text-white">
                  <h2 className="titulo text-4xl">{c.nombre}</h2>
                  {c.descripcion && <p className="text-sm text-white/80">{c.descripcion}</p>}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {visibles
                  .filter((p) => p.categoria_id === c.id)
                  .map((p) => {
                    const promo = promos[p.id];
                    return (
                      <button
                        key={p.id}
                        onClick={() => abrir(p)}
                        disabled={p.agotado}
                        className="group flex gap-3 rounded-2xl border border-arena bg-white p-3 text-left transition hover:border-oro hover:shadow-md disabled:opacity-50"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-bold leading-tight">
                            {p.nombre} <Etiquetas p={p} />
                          </p>
                          {p.descripcion && <p className="mt-1 line-clamp-2 text-sm text-humo">{p.descripcion}</p>}
                          <p className="mt-2 flex flex-wrap items-baseline gap-x-2 text-sm">
                            {promo ? (
                              <>
                                <span className="font-bold text-ok">{cop(precioConPromo(p.precio, promo))}</span>
                                <span className="text-xs text-humo line-through">{cop(p.precio)}</span>
                                <span className="rounded bg-ok/10 px-1 text-[0.65rem] font-bold text-ok">-{promo}%</span>
                              </>
                            ) : (
                              <span className="font-bold">{cop(p.precio)}</span>
                            )}
                            {p.precio_medio && <span className="text-xs font-semibold text-oro-oscuro">½ rollo {cop(precioConPromo(p.precio_medio, promo))}</span>}
                            {p.agotado && <span className="text-xs font-bold text-peligro">Agotado</span>}
                          </p>
                        </div>
                        <div className="relative shrink-0">
                          {p.imagen_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.imagen_url} alt={p.nombre} loading="lazy" className="h-24 w-24 rounded-xl object-cover" />
                          ) : (
                            <div className="h-24 w-6" />
                          )}
                          <span className="fondo-dorado absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full text-xl font-bold text-white shadow-md transition group-hover:scale-110">
                            +
                          </span>
                        </div>
                      </button>
                    );
                  })}
              </div>
            </section>
          ))}

          <footer className="mt-12 space-y-2 border-t border-arena pt-6 text-center text-xs text-humo">
            <p>
              Si eres alérgico a algún ingrediente como camarón, ajonjolí, maní, huevo u otro alimento, escríbelo en la nota de tu
              pedido.
            </p>
            <p>Los precios incluyen el impuesto al consumo del {config?.impuesto_consumo ?? 8}%.</p>
            <p className="pt-4 font-semibold tracking-widest">IKIGAI FUSION FOOD</p>
          </footer>
        </div>
      )}

      <Modal abierto={!!elegido} alCerrar={() => setElegido(null)} ancho="max-w-md">
        {elegido && (
          <div>
            {elegido.imagen_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={elegido.imagen_url} alt="" className="-mx-5 -mt-5 mb-4 h-56 w-[calc(100%+2.5rem)] max-w-none object-cover sm:rounded-t-3xl" />
            )}
            <div className="flex items-start justify-between gap-3">
              <h2 className="titulo text-3xl">{elegido.nombre}</h2>
              <button onClick={() => setElegido(null)} className="text-2xl leading-none text-humo" aria-label="Cerrar">
                ×
              </button>
            </div>
            <Etiquetas p={elegido} />
            {elegido.descripcion && <p className="mt-2 text-sm text-humo">{elegido.descripcion}</p>}

            {elegido.precio_medio && (
              <div className="mt-4 grid grid-cols-2 gap-2">
                {(["entero", "medio"] as const).map((v) => (
                  <button
                    key={v}
                    onClick={() => setVariante(v)}
                    className={`rounded-2xl border-2 p-3 text-left transition ${variante === v ? "border-tinta bg-tinta text-white" : "border-arena bg-white"}`}
                  >
                    <span className="block text-sm font-semibold">{v === "entero" ? "Rollo entero" : "Medio rollo"}</span>
                    <span className="text-lg font-bold">
                      {cop(precioConPromo(v === "entero" ? elegido.precio : elegido.precio_medio!, promos[elegido.id]))}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <input
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              maxLength={200}
              placeholder="¿Alguna indicación? Ej. sin queso crema"
              className="mt-4 w-full rounded-xl border border-arena px-3 py-2.5 text-sm outline-none focus:border-oro"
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
                Agregar · {cop(precioElegido)}
              </Boton>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
