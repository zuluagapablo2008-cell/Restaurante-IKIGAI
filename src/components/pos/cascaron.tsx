"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { AccesoPersonal, usePersonal } from "@/components/acceso-personal";
import { Interruptor, Logo, Modal } from "@/components/ui";
import { NOMBRE_ROL } from "@/lib/formato";
import { ProveedorDatosPOS, useDatosPOS } from "./datos-pos";
import { EstacionImpresion, useEstacionImpresion } from "./estacion-impresion";

export function CascaronPOS({ children }: { children: ReactNode }) {
  return (
    <AccesoPersonal area="pos" roles={["mesero", "cajero", "admin", "dueno"]} titulo="Restaurante">
      <ProveedorDatosPOS>
        <Marco>{children}</Marco>
      </ProveedorDatosPOS>
    </AccesoPersonal>
  );
}

function Marco({ children }: { children: ReactNode }) {
  const { supabase, perfil, salir, puedeCobrar, esAdmin } = usePersonal();
  const { pedidos, solicitudes, caja, noLeidos, devolucionesPendientes } = useDatosPOS();
  const ruta = usePathname();
  const impresion = useEstacionImpresion();
  const [menu, setMenu] = useState(false);

  const pendientesApp = pedidos.filter((p) => p.estado === "pendiente").length;
  const mensajes = pedidos.reduce((a, p) => a + (noLeidos[p.id] ?? 0), 0);

  const enlaces = [
    { href: "/pos", texto: "Mesas", insignia: 0 },
    // El mesero solo atiende mesas y marca su presencia. Lo demás es de caja
    ...(puedeCobrar
      ? [
          { href: "/pos/domicilios", texto: "Domicilios", insignia: pendientesApp + mensajes, alerta: pendientesApp > 0 },
          { href: "/pos/transacciones", texto: caja ? "Transacciones" : "Caja cerrada", insignia: 0, alerta: !caja, extra: ["/pos/caja"] },
          { href: "/pos/informes", texto: "Informes", insignia: 0 },
          { href: "/pos/eventos", texto: "Eventos", insignia: 0 },
          { href: "/pos/carta", texto: "Carta", insignia: 0 },
          { href: "/pos/tablas", texto: "Tablas", insignia: 0 },
        ]
      : []),
    ...(esAdmin ? [{ href: "/pos/parametros", texto: "Parámetros", insignia: 0 }] : []),
    { href: "/pos/presencia", texto: "Presencia", insignia: 0, extra: ["/pos/propinas"] },
    ...(esAdmin
      ? [{ href: "/pos/solicitudes", texto: "Aprobar", insignia: solicitudes.length + devolucionesPendientes, alerta: solicitudes.length + devolucionesPendientes > 0 }]
      : []),
  ];

  return (
    <div className="flex min-h-screen flex-col bg-marmol">
      <header className="sticky top-0 z-30 bg-tinta text-white shadow-md">
        <div className="flex items-center gap-3 px-3 py-2 sm:px-5">
          <Link href="/pos" className="hidden shrink-0 sm:block">
            <Logo claro pequeno />
          </Link>
          <nav className="sin-barra ml-2 flex flex-1 gap-1 overflow-x-auto">
            {enlaces.map((e) => {
              const activo =
                e.href === "/pos"
                  ? ruta === "/pos" || ruta.startsWith("/pos/pedido")
                  : ruta.startsWith(e.href) || ("extra" in e && e.extra?.some((x) => ruta.startsWith(x)));
              return (
                <Link
                  key={e.href}
                  href={e.href}
                  className={`relative whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold transition ${
                    activo ? "bg-white text-tinta" : "text-white/80 hover:bg-white/10"
                  }`}
                >
                  {e.texto}
                  {e.insignia > 0 && (
                    <span
                      className={`ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs ${
                        e.alerta ? "latido bg-alerta text-white" : "bg-oro text-white"
                      }`}
                    >
                      {e.insignia}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
          <div className="hidden sm:block">
            <EstacionImpresion supabase={supabase} activa={impresion.activa} />
          </div>
          <button onClick={() => setMenu(true)} className="shrink-0 rounded-xl px-3 py-2 text-right text-sm hover:bg-white/10">
            <span className="block font-semibold leading-tight">{perfil.nombre}</span>
            <span className="block text-xs text-white/60">{NOMBRE_ROL[perfil.rol]}</span>
          </button>
        </div>
      </header>
      <main className="flex-1">{children}</main>

      <Modal abierto={menu} alCerrar={() => setMenu(false)} titulo="Opciones">
        <div className="space-y-5">
          {puedeCobrar && (
            <div className="rounded-2xl bg-marmol p-4">
              <Interruptor
                activo={impresion.activa}
                alCambiar={impresion.cambiar}
                etiqueta="Este computador imprime las comandas"
              />
              <p className="mt-2 text-xs text-humo">
                Actívalo solo en el computador de caja que tiene la impresora térmica conectada. Las comandas de meseros y
                de la app saldrán automáticamente aquí.
              </p>
              <div className="mt-3 sm:hidden">
                <EstacionImpresion supabase={supabase} activa={impresion.activa} />
              </div>
            </div>
          )}
          <button
            onClick={async () => {
              setMenu(false);
              await salir();
            }}
            className="w-full rounded-xl border border-arena px-4 py-3 font-semibold hover:border-peligro hover:text-peligro"
          >
            Cerrar sesión
          </button>
        </div>
      </Modal>
    </div>
  );
}
