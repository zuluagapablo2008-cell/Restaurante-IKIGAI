"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Boton, Cargando, Logo, Modal } from "@/components/ui";
import { cop } from "@/lib/formato";
import { Bienvenida, CompletarPerfil } from "./bienvenida";
import { useCliente } from "./proveedor";

export function MarcoCliente({ children }: { children: ReactNode }) {
  const { session, perfil, cargandoSesion, unidades, totalCarrito, carrito, cambiarCantidad, config, entrega } = useCliente();
  const ruta = usePathname();
  const router = useRouter();
  const [verCarrito, setVerCarrito] = useState(false);
  const enCheckout = ruta.startsWith("/pedir");
  const enInicio = ruta === "/";

  // Sin cuenta con nombre y apellido no se entra a la app
  if (cargandoSesion || (session && !perfil)) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-marmol">
        <Cargando />
      </div>
    );
  }
  if (!session) return <Bienvenida />;
  if (perfil && perfil.rol === "cliente" && (!perfil.nombre || !perfil.apellido)) return <CompletarPerfil />;

  return (
    <div className="min-h-screen bg-marmol">
      <header
        className={`sticky top-0 z-30 transition ${enInicio ? "bg-tinta/95 text-white backdrop-blur" : "border-b border-arena bg-white/95 backdrop-blur"}`}
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-2.5">
          <Link href="/" aria-label="Inicio">
            <Logo pequeno claro={enInicio} />
          </Link>
          <nav className="flex items-center gap-1 text-sm font-semibold">
            <Link href="/mis-pedidos" className={`rounded-xl px-3 py-2 ${enInicio ? "hover:bg-white/10" : "hover:bg-black/5"}`}>
              Mis pedidos
            </Link>
            <Link href="/cuenta" className={`rounded-xl px-3 py-2 ${enInicio ? "hover:bg-white/10" : "hover:bg-black/5"}`}>
              {session ? "Mi cuenta" : "Entrar"}
            </Link>
          </nav>
        </div>
      </header>

      {config && !config.app_abierta && (
        <div className="bg-alerta px-4 py-2 text-center text-sm font-semibold text-white">{config.mensaje_cerrado}</div>
      )}

      <main className="pb-28">{children}</main>

      {unidades > 0 && !enCheckout && (
        <div className="fixed inset-x-0 bottom-0 z-30 p-3">
          <button
            onClick={() => setVerCarrito(true)}
            className="animar-entrada mx-auto flex w-full max-w-lg items-center justify-between rounded-2xl bg-tinta px-5 py-4 text-white shadow-2xl"
          >
            <span className="flex items-center gap-3">
              <span className="fondo-dorado flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-sm font-bold">{unidades}</span>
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
              {l.imagen_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={l.imagen_url} alt="" className="h-12 w-12 rounded-xl object-cover" />
              ) : (
                <div className="h-12 w-12 rounded-xl bg-arena" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">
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
