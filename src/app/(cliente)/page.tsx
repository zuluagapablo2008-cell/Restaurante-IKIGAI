"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { avisar } from "@/components/avisos";
import { FranjasAvisos, useAvisosApp, VentanaAvisos } from "@/components/cliente/avisos-app";
import { armarGrupos, FotoPlato, ModalProducto, TarjetaProducto } from "@/components/cliente/carta";
import { ContarHasta, EsqueletoCarta, Revelar } from "@/components/cliente/detalles";
import { MapaRestaurante } from "@/components/cliente/entrega";
import { EnlacesLegales } from "@/components/cliente/legal";
import { useCliente, type TipoEntregaApp } from "@/components/cliente/proveedor";
import { Rama } from "@/components/ui";
import type { Producto } from "@/lib/tipos";

// Fotos reales de la sede. Se usan mientras el dueño no suba las suyas y se
// muestran en un orden distinto en cada visita para que se vea variado
const FOTOS_SEDE = Array.from({ length: 6 }, (_, i) => `/fotos/sede-${i + 1}.webp`);

function barajar<T>(lista: T[]): T[] {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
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
      className={`flex min-h-16 items-center gap-3 rounded-2xl border-2 px-3 py-3 text-left transition ${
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

// La frase va en blanco y solo la última palabra en dorado
// El tamaño se ajusta a la palabra más larga para que nunca se salga en el celular
function tamanoFrase(frase: string) {
  const larga = Math.max(...frase.trim().split(/\s+/).map((p) => p.length), 6);
  return `min(3.75rem, calc((100cqw - 2.5rem) / ${(larga * 0.74).toFixed(2)}))`;
}

// Carrusel de fotos: se pasa deslizando, con las flechas o con los puntos
function GaleriaSede({ fotos }: { fotos: string[] }) {
  const pista = useRef<HTMLDivElement>(null);
  const [actual, setActual] = useState(0);

  const ir = (i: number) => {
    const el = pista.current;
    if (!el) return;
    const destino = Math.max(0, Math.min(fotos.length - 1, i));
    el.scrollTo({ left: destino * el.clientWidth, behavior: "smooth" });
  };

  const alDeslizar = () => {
    const el = pista.current;
    if (el) setActual(Math.round(el.scrollLeft / el.clientWidth));
  };

  // En el celular no hay flechas: se desliza con el dedo y la flecha no le roba el toque a la foto
  const flecha = "absolute top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 place-items-center sm:grid rounded-full bg-white/90 text-xl text-tinta shadow-md transition disabled:opacity-0";

  return (
    <div>
      <div className="relative overflow-hidden rounded-3xl bg-tinta shadow-sm">
        <div
          ref={pista}
          onScroll={alDeslizar}
          className="sin-barra flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [touch-action:pan-x_pan-y]"
          aria-roledescription="carrusel"
        >
          {fotos.map((f, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={f + i}
              src={f}
              alt={`Sede de Ikigai, foto ${i + 1} de ${fotos.length}`}
              loading={i < 2 ? "eager" : "lazy"}
              draggable={false}
              className="aspect-[4/3] w-full shrink-0 snap-center object-cover sm:aspect-[16/8]"
            />
          ))}
        </div>
        {fotos.length > 1 && (
          <>
            <button type="button" aria-label="Foto anterior" onClick={() => ir(actual - 1)} disabled={actual === 0} className={`${flecha} left-3`}>
              ‹
            </button>
            <button type="button" aria-label="Foto siguiente" onClick={() => ir(actual + 1)} disabled={actual >= fotos.length - 1} className={`${flecha} right-3`}>
              ›
            </button>
            <span className="pointer-events-none absolute bottom-3 right-3 rounded-full bg-tinta/70 px-2.5 py-1 text-xs font-semibold text-white">
              {actual + 1} de {fotos.length}
              <span className="sm:hidden"> · Desliza ›</span>
            </span>
          </>
        )}
      </div>
      {fotos.length > 1 && (
        <div className="mt-3 flex justify-center gap-2">
          {fotos.map((f, i) => (
            <button
              key={f + i}
              type="button"
              aria-label={`Ver foto ${i + 1}`}
              aria-current={i === actual}
              onClick={() => ir(i)}
              className={`h-2 rounded-full transition-all ${i === actual ? "w-6 bg-oro" : "w-2 bg-arena"}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function FrasePortada({ frase }: { frase: string }) {
  const limpia = frase.trim();
  const corte = limpia.lastIndexOf(" ");
  if (corte < 0) return <span className="dorado frase-dorada">{limpia}</span>;
  return (
    <>
      <span className="text-white">{limpia.slice(0, corte)} </span>
      <span className="dorado frase-dorada">{limpia.slice(corte + 1)}</span>
    </>
  );
}

function Titulo({ children, claro = false }: { children: React.ReactNode; claro?: boolean }) {
  return <h2 className={`titulo mb-4 text-3xl sm:text-4xl ${claro ? "text-white" : ""}`}>{children}</h2>;
}

export default function Inicio() {
  const { config, perfil, entrega, elegirEntrega, carta, favoritos, unidades } = useCliente();
  const frase = config?.frase_portada || "Lo extraordinario está en el detalle";
  const { categorias, productos, promos, populares, cargando } = carta;
  const [elegido, setElegido] = useState<Producto | null>(null);
  const avisos = useAvisosApp();
  const [verBarra, setVerBarra] = useState(false);
  const portada = useRef<HTMLElement>(null);

  const grupos = useMemo(() => armarGrupos(categorias, productos, promos), [categorias, productos, promos]);
  const enApp = useMemo(() => productos.filter((p) => p.en_app), [productos]);

  // Lo más pedido del último mes. Si todavía no hay ventas, los recomendados
  const masPedidos = useMemo(() => {
    const disponibles = enApp.filter((p) => !p.agotado);
    const porVentas = populares.map((id) => disponibles.find((p) => p.id === id)).filter(Boolean) as Producto[];
    const extra = disponibles.filter((p) => p.etiquetas.includes("recomendado") && !porVentas.includes(p));
    return [...porVentas, ...extra].slice(0, 6);
  }, [enApp, populares]);

  const misFavoritos = useMemo(() => favoritos.map((id) => enApp.find((p) => p.id === id)).filter(Boolean) as Producto[], [favoritos, enApp]);

  // Barra fija para pedir que aparece al bajar, mientras la carta no está a la vista
  useEffect(() => {
    const hero = portada.current;
    const cartaEl = document.getElementById("carta");
    if (!hero || !("IntersectionObserver" in window)) return;
    let heroVisible = true;
    let cartaVisible = false;
    const actualizar = () => setVerBarra(!heroVisible && !cartaVisible);
    const obs = new IntersectionObserver((entradas) => {
      for (const e of entradas) {
        if (e.target === hero) heroVisible = e.isIntersecting;
        else cartaVisible = e.isIntersecting;
      }
      actualizar();
    });
    obs.observe(hero);
    if (cartaEl) obs.observe(cartaEl);
    return () => obs.disconnect();
  }, [cargando]);

  function irALaCarta() {
    document.getElementById("carta")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function elegir(t: TipoEntregaApp) {
    elegirEntrega(t);
    avisar(t === "domicilio" ? "Pedido a domicilio. Elige tus platos" : "Pedido para recoger. Elige tus platos", "info");
    irALaCarta();
  }

  // El orden se baraja después de cargar, así el servidor y el navegador muestran lo mismo al inicio
  const [fotosSede, setFotosSede] = useState(FOTOS_SEDE);
  useEffect(() => {
    const t = setTimeout(() => setFotosSede(barajar(FOTOS_SEDE)), 0);
    return () => clearTimeout(t);
  }, []);
  const fotos = config?.fotos_lugar?.length ? config.fotos_lugar : fotosSede;
  const direccion = config?.direccion ?? "";
  const ciudad = config?.ciudad ?? "";
  const comoLlegar = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    config?.ubicacion_lat != null && config?.ubicacion_lng != null ? `${config.ubicacion_lat},${config.ubicacion_lng}` : `Ikigai Fusion Food, ${direccion}, ${ciudad}`,
  )}`;
  const whatsapp = (config?.whatsapp ?? "").replace(/\D/g, "");
  const instagram = (config?.instagram ?? "").replace(/^@/, "").trim();

  return (
    <div>
      <FranjasAvisos avisos={avisos.filter((a) => a.estilo === "franja" || a.promo)} />

      <section ref={portada} className="relative isolate overflow-hidden bg-tinta text-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/fotos/portada2.webp" alt="" className="absolute inset-0 -z-10 h-full w-full object-cover opacity-25" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-tinta via-tinta/75 to-tinta/30" />
        <Rama className="pointer-events-none absolute -bottom-10 -right-24 -z-10 w-[17rem] opacity-25 sm:-right-10 sm:bottom-auto sm:-top-6 sm:w-[30rem] sm:opacity-45" />
        <div className="mx-auto max-w-5xl px-5 pb-8 pt-9 sm:pb-12 sm:pt-14">
          <p className="text-base text-white/85">Hola{perfil?.nombre ? `, ${perfil.nombre.split(" ")[0]}` : ""}</p>
          <h1 className="titulo mt-2 max-w-[16ch] sm:max-w-[22ch] leading-[1.1] [overflow-wrap:anywhere]" style={{ fontSize: tamanoFrase(frase) }}>
            <FrasePortada frase={frase} />
          </h1>
          <p className="mt-4 flex items-center gap-2 text-sm font-semibold">
            <span className={`h-2.5 w-2.5 rounded-full ${config?.app_abierta === false ? "bg-alerta" : "animate-pulse bg-ok"}`} />
            {config?.app_abierta === false ? "Cerrado ahora" : "Recibiendo pedidos"}
            {config?.horario && <span className="font-normal text-white/60">· {config.horario.split("\n")[0]}</span>}
          </p>
          {(config?.domicilio_activo || config?.recoger_activo) && (
            <div className="mt-5 grid max-w-md grid-cols-2 gap-2">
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
        <EsqueletoCarta />
      ) : (
        <>
          <div className="mx-auto max-w-5xl px-4">
            {misFavoritos.length > 0 && (
              <section className="pt-7">
                <Titulo>Tus favoritos</Titulo>
                <div className="sin-barra -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
                  {misFavoritos.map((p) => (
                    <div key={p.id} className="w-40 shrink-0 snap-start sm:w-48">
                      <TarjetaProducto p={p} promo={promos[p.id]} alElegir={setElegido} />
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section id="carta" className="scroll-mt-16 pt-7">
              <Titulo>Nuestra carta</Titulo>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {grupos.map((g, i) => {
                  const destacado = g.slug === "combos";
                  return (
                    <Revelar key={g.slug} retraso={Math.min(i, 5) * 50}>
                      <Link
                        href={`/carta/${g.slug}`}
                        className={`group relative flex h-full flex-col overflow-hidden rounded-3xl p-2 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${
                          destacado ? "bg-tinta text-white ring-2 ring-oro" : "bg-white ring-1 ring-arena"
                        }`}
                      >
                        <FotoPlato src={g.imagen} alt="" className="aspect-[4/3] w-full rounded-2xl transition duration-500 group-hover:scale-[1.03]" />
                        <div className="flex flex-1 flex-col items-center justify-center px-1 pb-2 pt-3 text-center">
                          <span className="font-semibold leading-tight">{g.nombre}</span>
                          <span className={`mt-0.5 text-xs ${destacado ? "text-oro-claro" : "text-humo"}`}>
                            {destacado ? "Para compartir" : `${g.cantidad} ${g.cantidad === 1 ? "opción" : "opciones"}`}
                          </span>
                        </div>
                        {g.promo > 0 && (
                          <span className="absolute left-3 top-3 rounded-full bg-ok px-2 py-0.5 text-xs font-bold text-white shadow">-{g.promo}%</span>
                        )}
                      </Link>
                    </Revelar>
                  );
                })}
              </div>
            </section>

            {masPedidos.length > 0 && (
              <Revelar>
                <section className="pt-10">
                  <Titulo>Lo más pedido</Titulo>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {masPedidos.map((p) => (
                      <TarjetaProducto key={p.id} p={p} promo={promos[p.id]} alElegir={setElegido} />
                    ))}
                  </div>
                </section>
              </Revelar>
            )}
          </div>

          {/* Quiénes somos y lo que hacemos */}
          <section className="relative isolate mt-14 overflow-hidden bg-tinta py-12 text-white">
            <Rama className="pointer-events-none absolute -left-24 bottom-0 -z-10 w-[26rem] -scale-x-100 opacity-20" />
            <div className="mx-auto max-w-5xl px-5">
              <Revelar>
                <p className="text-xs font-bold uppercase tracking-[0.35em] text-oro-claro">Ikigai Fusion Food</p>
                <Titulo claro>{config?.historia_titulo || "Quiénes somos"}</Titulo>
                {config?.historia_texto && <p className="max-w-2xl whitespace-pre-line text-base leading-relaxed text-white/80">{config.historia_texto}</p>}
              </Revelar>
              <Revelar retraso={120}>
                <dl className="mt-8 grid grid-cols-3 gap-2 text-center">
                  {[
                    { valor: enApp.length, texto: "platos en la carta" },
                    { valor: grupos.length, texto: "secciones" },
                    { valor: config?.domicilio_km_max ?? 0, texto: "km de domicilio" },
                  ].map((d) => (
                    <div key={d.texto} className="rounded-2xl border border-white/10 bg-white/5 px-2 py-4">
                      <dt className="sr-only">{d.texto}</dt>
                      <dd className="titulo dorado text-4xl sm:text-5xl">
                        <ContarHasta valor={d.valor} />
                      </dd>
                      <p className="mt-1 text-xs text-white/70 sm:text-sm">{d.texto}</p>
                    </div>
                  ))}
                </dl>
              </Revelar>
              <Revelar retraso={180}>
                <ul className="mt-8 grid gap-3 sm:grid-cols-3">
                  {[
                    { t: "Cocina fusión", d: "La técnica japonesa con sabores de nuestra tierra." },
                    { t: "Hecho al momento", d: "Cada rollo se arma cuando lo pides." },
                    { t: "En casa o en el local", d: "Te lo llevamos o pasas por él." },
                  ].map((x) => (
                    <li key={x.t} className="rounded-2xl border border-oro/25 p-4">
                      <p className="font-semibold text-oro-claro">{x.t}</p>
                      <p className="mt-1 text-sm text-white/70">{x.d}</p>
                    </li>
                  ))}
                </ul>
              </Revelar>
            </div>
          </section>

          {/* Fotos de la sede */}
          <section className="mx-auto max-w-5xl px-4 pt-12">
            <Revelar>
              <Titulo>Nuestra sede</Titulo>
            </Revelar>
            <GaleriaSede fotos={fotos} />
          </section>

          {/* Ubicación y contacto */}
          <section className="mx-auto max-w-5xl px-4 pt-12">
            <Revelar>
              <Titulo>Visítanos</Titulo>
              <div className="grid gap-4 sm:grid-cols-[1fr_1.2fr]">
                <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-arena">
                  <p className="text-xs font-bold uppercase tracking-widest text-humo">Dirección</p>
                  <p className="mt-1 font-semibold">{direccion}</p>
                  <p className="text-sm text-humo">{ciudad}</p>
                  {config?.horario && (
                    <>
                      <p className="mt-4 text-xs font-bold uppercase tracking-widest text-humo">Horario</p>
                      <p className="mt-1 whitespace-pre-line text-sm">{config.horario}</p>
                    </>
                  )}
                  <div className="mt-5 grid grid-cols-2 gap-2">
                    <a href={comoLlegar} target="_blank" rel="noreferrer" className="fondo-dorado col-span-2 rounded-xl px-4 py-3 text-center text-sm font-bold text-white">
                      Cómo llegar
                    </a>
                    {whatsapp && (
                      <a
                        href={`https://wa.me/${whatsapp.startsWith("57") ? whatsapp : `57${whatsapp}`}`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-xl bg-marmol px-3 py-2.5 text-center text-sm font-semibold"
                      >
                        WhatsApp
                      </a>
                    )}
                    {config?.telefono && (
                      <a href={`tel:${config.telefono.replace(/\s/g, "")}`} className="rounded-xl bg-marmol px-3 py-2.5 text-center text-sm font-semibold">
                        Llamar
                      </a>
                    )}
                    {instagram && (
                      <a
                        href={`https://instagram.com/${instagram}`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-xl bg-marmol px-3 py-2.5 text-center text-sm font-semibold"
                      >
                        Instagram
                      </a>
                    )}
                  </div>
                </div>
                <MapaRestaurante direccion={direccion} ciudad={ciudad} lat={config?.ubicacion_lat} lng={config?.ubicacion_lng} />
              </div>
            </Revelar>
          </section>

          <footer className="mx-auto mt-12 max-w-5xl space-y-2 border-t border-arena px-4 pb-4 pt-6 text-center text-xs text-humo">
            <p>
              Si eres alérgico a algún ingrediente como camarón, ajonjolí, maní, huevo u otro alimento, escríbelo en la nota de tu pedido.
            </p>
            <p>Los precios incluyen el impuesto al consumo del {config?.impuesto_consumo ?? 8}%.</p>
            <EnlacesLegales className="pt-3 text-sm" />
            <p className="pt-4 font-semibold tracking-widest">IKIGAI FUSION FOOD</p>
          </footer>
        </>
      )}

      {/* Barra fija para pedir en el celular */}
      {verBarra && unidades === 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
          <button
            type="button"
            onClick={irALaCarta}
            className="animar-entrada mx-auto flex w-full max-w-lg items-center justify-between rounded-2xl bg-tinta px-5 py-4 text-white shadow-2xl"
          >
            <span className="font-semibold">{entrega === "recoger" ? "Pedir para recoger" : "Pedir a domicilio"}</span>
            <span className="text-sm font-bold text-oro-claro">Ver la carta ›</span>
          </button>
        </div>
      )}

      <VentanaAvisos avisos={avisos} />
      <ModalProducto producto={elegido} alCerrar={() => setElegido(null)} />
    </div>
  );
}
