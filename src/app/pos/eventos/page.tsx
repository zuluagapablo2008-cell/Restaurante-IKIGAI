"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { Encabezado, SinPermiso } from "@/components/pos/menu-caja";
import {
  ESTADO_EVENTO,
  fechasEvento,
  FormularioEvento,
} from "@/components/pos/evento-form";
import {
  Cotizar,
  PedidosComerciales,
} from "@/components/pos/transacciones/cotizaciones";
import { Boton, Cargando, Insignia, Tarjeta, Vacio } from "@/components/ui";
import { cop } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";
import type { Evento } from "@/lib/tipos";

type Cifras = {
  id: number;
  pedidos: number;
  unidades: number;
  ventas: number;
  propinas: number;
};

export default function PaginaEventos() {
  const { supabase, puedeCobrar } = usePersonal();
  const router = useRouter();
  const [eventos, setEventos] = useState<Evento[] | null>(null);
  const [cifras, setCifras] = useState<Record<number, Cifras>>({});
  const [nuevo, setNuevo] = useState(false);
  const [vista, setVista] = useState<"eventos" | "cotizar" | "confirmados">(
    "eventos",
  );

  const cargar = useCallback(async () => {
    const [e, c] = await Promise.all([
      supabase.from("eventos").select("*").order("desde", { ascending: false }),
      supabase.rpc("informe", {
        p_tipo: "ventas_evento",
        p_desde: "2000-01-01T00:00:00Z",
        p_hasta: "2100-01-01T00:00:00Z",
        p_filtros: {},
      }),
    ]);
    setEventos((e.data as Evento[]) ?? []);
    setCifras(
      Object.fromEntries(((c.data as Cifras[]) ?? []).map((x) => [x.id, x])),
    );
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["eventos", "pedidos"], cargar);

  // Desde la carta o el inicio se llega con ?nuevo=1 para abrir el formulario de una
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("nuevo") === "1") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNuevo(true);
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname,
      );
    }
  }, []);

  if (!puedeCobrar) return <SinPermiso />;
  if (!eventos) return <Cargando />;

  const grupos: [string, Evento[]][] = [
    ["Activos", eventos.filter((e) => e.estado === "activo")],
    ["En preparación", eventos.filter((e) => e.estado === "preparacion")],
    ["Cerrados", eventos.filter((e) => e.estado === "cerrado")],
  ];

  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <Encabezado
        titulo="Eventos"
        texto="Ferias como Sushi Master con sus propios productos. Mientras un evento está activo sus productos salen primero en la carta de caja, y cada venta queda marcada para ver sus informes aparte."
      >
        <Boton variante="oro" onClick={() => setNuevo(true)}>
          + Crear nuevo evento
        </Boton>
      </Encabezado>

      <div className="mb-5 inline-flex flex-wrap rounded-xl bg-white p-1 text-sm font-semibold shadow-sm ring-1 ring-arena">
        {(
          [
            ["eventos", "Eventos y ferias"],
            ["cotizar", "Cotizaciones"],
            ["confirmados", "Cotizaciones confirmadas"],
          ] as const
        ).map(([v, t]) => (
          <button
            key={v}
            onClick={() => setVista(v)}
            className={`rounded-lg px-4 py-2 ${vista === v ? "bg-tinta text-white" : ""}`}
          >
            {t}
          </button>
        ))}
      </div>

      {vista === "cotizar" && (
        <div>
          <p className="mb-4 max-w-2xl text-sm text-humo">
            Arma la cotización de un evento o encargo, imprímela y conviértela
            en pedido cuando el cliente confirme. El anticipo se descuenta solo
            al cobrar la orden.
          </p>
          <Cotizar />
        </div>
      )}
      {vista === "confirmados" && (
        <div>
          <p className="mb-4 max-w-2xl text-sm text-humo">
            Cotizaciones confirmadas con fecha de entrega y anticipo. El día de
            la entrega se abre la orden y se envía a cocina.
          </p>
          <PedidosComerciales />
        </div>
      )}

      {vista === "eventos" && (
        <>
          <button
            onClick={() => setNuevo(true)}
            className="mb-6 flex w-full flex-col items-center justify-center gap-1 rounded-3xl border-2 border-dashed border-oro/60 bg-oro/5 p-6 text-center transition hover:border-oro hover:bg-oro/10"
          >
            <span className="titulo text-3xl text-oro-oscuro">
              + Crear nuevo evento
            </span>
            <span className="max-w-xl text-sm text-humo">
              Ponle el nombre, en qué consiste, las fechas y los productos que
              van a vender. Por ejemplo el sushi solo, con Coca-Cola y con
              cerveza.
            </span>
          </button>

          {eventos.length === 0 ? (
            <Vacio
              titulo="Todavía no hay eventos"
              texto="Cuando crees uno aparece aquí con sus ventas, órdenes y propinas."
            />
          ) : (
            grupos.map(([titulo, lista]) =>
              lista.length ? (
                <section key={titulo} className="mb-7">
                  <h2 className="mb-2 text-sm font-bold uppercase tracking-widest text-humo">
                    {titulo}
                  </h2>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {lista.map((e) => {
                      const c = cifras[e.id];
                      const avance =
                        e.meta_ventas && c
                          ? Math.min(
                              100,
                              Math.round((100 * c.ventas) / e.meta_ventas),
                            )
                          : null;
                      return (
                        <Link
                          key={e.id}
                          href={`/pos/eventos/${e.id}`}
                          className="block transition hover:-translate-y-0.5"
                        >
                          <Tarjeta
                            className={`h-full p-4 ${e.estado === "activo" ? "border-2 border-oro" : ""}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="titulo text-2xl leading-none">
                                {e.nombre}
                              </p>
                              <Insignia
                                color={
                                  e.estado === "activo"
                                    ? "ok"
                                    : e.estado === "cerrado"
                                      ? "gris"
                                      : "oro"
                                }
                              >
                                {ESTADO_EVENTO[e.estado]}
                              </Insignia>
                            </div>
                            <p className="mt-1 text-sm text-humo">
                              {fechasEvento(e)}
                              {e.lugar ? ` · ${e.lugar}` : ""}
                            </p>
                            {e.descripcion && (
                              <p className="mt-2 line-clamp-2 text-sm">
                                {e.descripcion}
                              </p>
                            )}
                            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                              <div className="rounded-xl bg-marmol p-2">
                                <p className="text-[0.7rem] text-humo">
                                  Ventas
                                </p>
                                <p className="font-bold">
                                  {cop(c?.ventas ?? 0)}
                                </p>
                              </div>
                              <div className="rounded-xl bg-marmol p-2">
                                <p className="text-[0.7rem] text-humo">
                                  Órdenes
                                </p>
                                <p className="font-bold">{c?.pedidos ?? 0}</p>
                              </div>
                              <div className="rounded-xl bg-marmol p-2">
                                <p className="text-[0.7rem] text-humo">
                                  Unidades
                                </p>
                                <p className="font-bold">{c?.unidades ?? 0}</p>
                              </div>
                            </div>
                            {avance !== null && (
                              <div className="mt-3">
                                <div className="h-2 overflow-hidden rounded-full bg-arena">
                                  <div
                                    className="h-full rounded-full bg-oro"
                                    style={{ width: `${avance}%` }}
                                  />
                                </div>
                                <p className="mt-1 text-xs text-humo">
                                  {avance}% de la meta de {cop(e.meta_ventas)}
                                </p>
                              </div>
                            )}
                          </Tarjeta>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              ) : null,
            )
          )}
        </>
      )}

      {nuevo && (
        <FormularioEvento
          evento={null}
          productos={[]}
          alCerrar={() => setNuevo(false)}
          alGuardar={(id) => {
            setNuevo(false);
            router.push(`/pos/eventos/${id}`);
          }}
        />
      )}
    </div>
  );
}
