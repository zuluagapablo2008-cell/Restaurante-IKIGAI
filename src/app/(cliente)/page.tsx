"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { avisar } from "@/components/avisos";
import { armarGrupos, FotoPlato, ModalProducto, TarjetaProducto } from "@/components/cliente/carta";
import { useCliente, type TipoEntregaApp } from "@/components/cliente/proveedor";
import { Cargando, Rama } from "@/components/ui";
import type { Producto } from "@/lib/tipos";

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

export default function Inicio() {
  const { config, perfil, entrega, elegirEntrega, carta } = useCliente();
  const { categorias, productos, promos, populares, cargando } = carta;
  const [elegido, setElegido] = useState<Producto | null>(null);

  const grupos = useMemo(() => armarGrupos(categorias, productos, promos), [categorias, productos, promos]);

  // Lo más pedido del último mes. Si todavía no hay ventas, los recomendados
  const masPedidos = useMemo(() => {
    const disponibles = productos.filter((p) => p.en_app && !p.agotado);
    const porVentas = populares.map((id) => disponibles.find((p) => p.id === id)).filter(Boolean) as Producto[];
    const extra = disponibles.filter((p) => p.etiquetas.includes("recomendado") && !porVentas.includes(p));
    return [...porVentas, ...extra].slice(0, 6);
  }, [productos, populares]);

  function elegir(t: TipoEntregaApp) {
    elegirEntrega(t);
    avisar(t === "domicilio" ? "Pedido a domicilio. Elige tus platos" : "Pedido para recoger. Elige tus platos", "info");
    document.getElementById("carta")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div>
      <section className="relative isolate overflow-hidden bg-tinta text-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/fotos/portada2.webp" alt="" className="absolute inset-0 -z-10 h-full w-full object-cover opacity-30" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-tinta via-tinta/70 to-tinta/20" />
        <Rama className="pointer-events-none absolute -right-6 top-2 w-48 text-oro-claro/40 sm:w-64" />
        <div className="mx-auto max-w-5xl px-5 pb-7 pt-8 sm:pb-10 sm:pt-12">
          <p className="text-lg text-white/90">Hola{perfil?.nombre ? `, ${perfil.nombre.split(" ")[0]}` : ""}</p>
          <h1 className="titulo mt-1 text-5xl sm:text-6xl">
            ¿Qué se te <span className="dorado">antoja hoy?</span>
          </h1>
          <p className="mt-3 flex items-center gap-2 text-sm font-semibold">
            <span className={`h-2.5 w-2.5 rounded-full ${config?.app_abierta === false ? "bg-alerta" : "animate-pulse bg-ok"}`} />
            {config?.app_abierta === false ? "Cerrado ahora" : "Recibiendo pedidos"}
          </p>
          {(config?.domicilio_activo || config?.recoger_activo) && (
            <div className="mt-4 grid max-w-md grid-cols-2 gap-2">
              {config?.domicilio_activo && (
                <BotonEntrega
                  activo={entrega === "domicilio"}
                  onClick={() => elegir("domicilio")}
                  titulo="Domicilio"
                  texto="Te lo llevamos"
                  icono={<path d="M3 7h11v8H3zM14 10h4l3 3v2h-7M6.5 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM17.5 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z" />}
                />
              )}
              {config?.recoger_activo && (
                <BotonEntrega
                  activo={entrega === "recoger"}
                  onClick={() => elegir("recoger")}
                  titulo="Recoger en el local"
                  texto="Pasas por él"
                  icono={<path d="M4 9h16l-1 11H5L4 9ZM8 9V7a4 4 0 0 1 8 0v2" />}
                />
              )}
            </div>
          )}
        </div>
      </section>

      {cargando ? (
        <Cargando texto="Cargando la carta" />
      ) : (
        <div className="mx-auto max-w-5xl px-4">
          <section id="carta" className="scroll-mt-20 pt-7">
            <h2 className="titulo mb-4 text-4xl">Nuestra carta</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {grupos.map((g) => {
                const destacado = g.slug === "combos";
                return (
                  <Link
                    key={g.slug}
                    href={`/carta/${g.slug}`}
                    className={`group relative flex flex-col overflow-hidden rounded-3xl p-2 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98] ${
                      destacado ? "bg-tinta text-white ring-2 ring-oro" : "bg-white ring-1 ring-arena"
                    }`}
                  >
                    <FotoPlato src={g.imagen} alt="" className="aspect-[4/3] w-full rounded-2xl transition duration-500 group-hover:scale-[1.03]" />
                    <div className="flex flex-1 flex-col items-center justify-center px-1 pb-2 pt-3 text-center">
                      <span className="font-bold leading-tight">{g.nombre}</span>
                      <span className={`mt-0.5 text-xs ${destacado ? "text-oro-claro" : "text-humo"}`}>
                        {destacado ? "Para compartir" : `${g.cantidad} ${g.cantidad === 1 ? "opción" : "opciones"}`}
                      </span>
                    </div>
                    {g.promo > 0 && (
                      <span className="absolute left-3 top-3 rounded-full bg-ok px-2 py-0.5 text-xs font-bold text-white shadow">-{g.promo}%</span>
                    )}
                  </Link>
                );
              })}
            </div>
          </section>

          {masPedidos.length > 0 && (
            <section className="pt-10">
              <h2 className="titulo mb-4 text-4xl">Lo más pedido</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {masPedidos.map((p) => (
                  <TarjetaProducto key={p.id} p={p} promo={promos[p.id]} alElegir={setElegido} />
                ))}
              </div>
            </section>
          )}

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

      <ModalProducto producto={elegido} alCerrar={() => setElegido(null)} />
    </div>
  );
}
