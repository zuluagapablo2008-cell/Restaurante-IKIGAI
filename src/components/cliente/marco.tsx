"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Boton, Cargando, LogoIkigai, Modal } from "@/components/ui";
import { cop } from "@/lib/formato";
import { AceptarTerminos, Bienvenida, CompletarPerfil } from "./bienvenida";
import { BotonBebida, BotonOtroPlato, BotonPostre, FotoPlato, useIrABebidas, useIrALaCarta, useIrAPostres } from "./carta";
import { useCliente } from "./proveedor";

export function MarcoCliente({ children }: { children: ReactNode }) {
  const { session, perfil, cargandoSesion, unidades, totalCarrito, carrito, cambiarCantidad, config, entrega } = useCliente();
  const ruta = usePathname();
  const router = useRouter();
  const [verCarrito, setVerCarrito] = useState(false);
  const irALaCarta = useIrALaCarta();
  const irABebidas = useIrABebidas();
  const irAPostres = useIrAPostres();
  const enCheckout = ruta.startsWith("/pedir");
  const enInicio = ruta === "/";
  // En computador el panel del pedido solo sale cuando ya hay algo pedido
  const conPanel = (ruta === "/" || ruta.startsWith("/carta")) && carrito.length > 0;

  // Los textos legales se pueden leer siempre, con cuenta o sin ella
  const enLegal = ruta === "/terminos" || ruta === "/privacidad";
  if (enLegal && !session && !cargandoSesion) {
    return (
      <div className="app-cliente min-h-screen bg-marmol">
        <header className="border-b border-arena bg-white/95 px-4 py-1.5">
          <Link href="/" aria-label="Inicio" className="inline-block">
            <LogoIkigai className="h-12 w-auto" />
          </Link>
        </header>
        {children}
      </div>
    );
  }

  // Sin cuenta con nombre y apellido no se entra a la app
  if (cargandoSesion || (session && !perfil)) {
    return (
      <div className="app-cliente flex min-h-[100dvh] items-center justify-center bg-marmol">
        <Cargando />
      </div>
    );
  }
  if (!session) return <Bienvenida />;
  if (perfil && perfil.rol === "cliente" && (!perfil.nombre || !perfil.apellido)) return <CompletarPerfil />;
  // Sin aceptar los términos vigentes no se sigue, salvo para leerlos
  const terminosAlDia = !!perfil?.acepto_terminos_at && (!config?.version_terminos || perfil?.version_terminos === config.version_terminos);
  if (perfil && perfil.rol === "cliente" && !terminosAlDia && !enLegal) return <AceptarTerminos />;

  return (
    <div className="app-cliente min-h-screen bg-marmol">
      <header
        className={`sticky top-0 z-30 transition ${enInicio ? "bg-tinta/95 text-white backdrop-blur" : "border-b border-arena bg-white/95 backdrop-blur"}`}
      >
        <div
          className={`mx-auto flex items-center justify-between gap-2 px-3 py-1.5 sm:px-4 ${conPanel ? "max-w-5xl lg:max-w-none lg:px-6" : "max-w-5xl"}`}
        >
          <Link href="/" aria-label="Inicio" className="shrink-0">
            <LogoIkigai className="h-12 w-auto" />
          </Link>
          <nav className="flex items-center gap-0.5 text-sm font-semibold sm:gap-1">
            <Link href="/mis-pedidos" className={`rounded-xl px-2.5 py-2 sm:px-3 ${enInicio ? "hover:bg-white/10" : "hover:bg-black/5"}`}>
              Mis pedidos
            </Link>
            <Link href="/cuenta" className={`rounded-xl px-2.5 py-2 sm:px-3 ${enInicio ? "hover:bg-white/10" : "hover:bg-black/5"}`}>
              {session ? "Mi cuenta" : "Entrar"}
            </Link>
            <button
              type="button"
              onClick={() => (enCheckout ? undefined : setVerCarrito(true))}
              aria-label={`Tu pedido, ${unidades} ${unidades === 1 ? "plato" : "platos"}`}
              className={`relative ml-1 flex h-10 w-10 items-center justify-center rounded-full ${enInicio ? "bg-white/10" : "bg-marmol"}`}
            >
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 8h14l-1.2 11.2a1 1 0 0 1-1 .8H7.2a1 1 0 0 1-1-.8L5 8ZM9 8V6.5a3 3 0 0 1 6 0V8" />
              </svg>
              <span
                data-destino-pedido
                className={`fondo-dorado absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[0.7rem] font-bold text-white ${unidades ? "" : "opacity-0"}`}
              >
                {unidades}
              </span>
            </button>
          </nav>
        </div>
      </header>

      {config && !config.app_abierta && (
        <div className="bg-alerta px-4 py-2 text-center text-sm font-semibold text-white">{config.mensaje_cerrado}</div>
      )}

      <div className={conPanel ? "lg:grid lg:grid-cols-[minmax(0,1fr)_340px]" : ""}>
        <main className="min-w-0 pb-28">{children}</main>
        {conPanel && (
          <aside className="sticky top-[61px] hidden h-[calc(100dvh-61px)] flex-col border-l border-arena bg-white lg:flex">
            <div className="border-b border-arena p-5">
              <h2 className="titulo text-3xl">Mi pedido</h2>
              <p className="text-sm text-humo">
                {entrega === "recoger" ? "Para recoger en el local" : entrega === "domicilio" ? "A domicilio" : "Elige domicilio o recoger"}
              </p>
            </div>
            <ul className="flex-1 divide-y divide-arena overflow-y-auto px-5">
              {carrito.map((l) => (
                <li key={l.clave} className="flex items-center gap-3 py-3">
                  <FotoPlato src={l.imagen_url} alt="" className="h-12 w-12 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <p className="nombre-plato truncate text-base">
                      {l.nombre}
                      {l.variante === "medio" ? " · ½" : ""}
                    </p>
                    <p className="text-sm font-bold text-oro-oscuro">{cop(l.precio * l.cantidad)}</p>
                    <div className="mt-1 inline-flex items-center rounded-full bg-marmol">
                      <button className="h-7 w-7" onClick={() => cambiarCantidad(l.clave, l.cantidad - 1)} aria-label="Quitar uno">
                        −
                      </button>
                      <span className="w-5 text-center text-sm font-bold">{l.cantidad}</span>
                      <button className="h-7 w-7" onClick={() => cambiarCantidad(l.clave, l.cantidad + 1)} aria-label="Agregar uno">
                        +
                      </button>
                    </div>
                  </div>
                </li>
              ))}
              <li className="space-y-2 py-3">
                <BotonOtroPlato alTocar={irALaCarta} />
                <BotonBebida alTocar={irABebidas} />
                <BotonPostre alTocar={irAPostres} />
              </li>
            </ul>
            <div className="border-t border-arena p-5">
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-humo">Subtotal</span>
                <span className="text-2xl font-bold">{cop(totalCarrito)}</span>
              </div>
              <Boton variante="oro" tamano="lg" className="mt-3 w-full" disabled={!unidades} onClick={() => router.push("/pedir")}>
                Continuar
              </Boton>
            </div>
          </aside>
        )}
      </div>

      {unidades > 0 && !enCheckout && (
        <div className={`fixed inset-x-0 bottom-0 z-30 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${conPanel ? "lg:hidden" : ""}`}>
          <button
            onClick={() => setVerCarrito(true)}
            className="animar-entrada mx-auto flex w-full max-w-lg items-center justify-between rounded-2xl bg-tinta px-5 py-4 text-white shadow-2xl"
          >
            <span className="flex items-center gap-3">
              <span data-destino-pedido className="fondo-dorado flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-sm font-bold">
                {unidades}
              </span>
              <span className="font-semibold">Ver mi pedido</span>
            </span>
            <span className="text-lg font-bold">{cop(totalCarrito)}</span>
          </button>
        </div>
      )}

      <Modal abierto={verCarrito} alCerrar={() => setVerCarrito(false)} titulo="Tu pedido">
        <ul className="divide-y divide-arena">
          {carrito.map((l) => (
            <li key={l.clave} className="flex items-center gap-3 py-3">
              <FotoPlato src={l.imagen_url} alt="" className="h-12 w-12 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="nombre-plato text-base">
                  {l.nombre}
                  {l.variante === "medio" ? " · ½ rollo" : ""}
                </p>
                {l.notas && <p className="text-xs text-humo">{l.notas}</p>}
                <p className="text-sm font-bold">{cop(l.precio * l.cantidad)}</p>
              </div>
              <div className="flex items-center rounded-full bg-marmol">
                <button className="h-9 w-9 text-lg" onClick={() => cambiarCantidad(l.clave, l.cantidad - 1)} aria-label="Quitar uno">
                  −
                </button>
                <span className="w-6 text-center font-bold">{l.cantidad}</span>
                <button className="h-9 w-9 text-lg" onClick={() => cambiarCantidad(l.clave, l.cantidad + 1)} aria-label="Agregar uno">
                  +
                </button>
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-2 space-y-2">
          <BotonOtroPlato
            alTocar={() => {
              setVerCarrito(false);
              irALaCarta();
            }}
          />
          <BotonBebida
            alTocar={() => {
              setVerCarrito(false);
              irABebidas();
            }}
          />
          <BotonPostre
            alTocar={() => {
              setVerCarrito(false);
              irAPostres();
            }}
          />
        </div>
        {entrega && (
          <p className="mt-3 rounded-xl bg-marmol px-3 py-2 text-sm">
            {entrega === "domicilio" ? "Pedido a domicilio. La dirección te la pedimos al final" : "Pedido para recoger en el local"}
          </p>
        )}
        <div className="mt-3 flex justify-between border-t border-arena pt-3 text-lg font-bold">
          <span>Subtotal</span>
          <span>{cop(totalCarrito)}</span>
        </div>
        <Boton
          variante="oro"
          tamano="lg"
          className="mt-4 w-full"
          disabled={!unidades}
          onClick={() => {
            setVerCarrito(false);
            router.push("/pedir");
          }}
        >
          Continuar
        </Boton>
      </Modal>
    </div>
  );
}
