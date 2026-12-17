"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { avisar } from "@/components/avisos";
import { ChatPedido } from "@/components/chat";
import { AccesoCliente } from "@/components/cliente/acceso-cliente";
import { useCliente } from "@/components/cliente/proveedor";
import { Boton, Cargando, Vacio } from "@/components/ui";
import { cop, hora, NOMBRE_ESTADO, NOMBRE_METODO } from "@/lib/formato";
import { mensajeError } from "@/lib/supabase";
import type { Pedido, PedidoItem } from "@/lib/tipos";

export default function SeguimientoPedido() {
  const { id } = useParams<{ id: string }>();
  const pedidoId = Number(id);
  const { supabase, session, cargandoSesion } = useCliente();
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [items, setItems] = useState<PedidoItem[]>([]);
  const [cargando, setCargando] = useState(true);
  const [cancelando, setCancelando] = useState(false);

  const cargar = useCallback(async () => {
    const [p, i] = await Promise.all([
      supabase.from("pedidos").select("*").eq("id", pedidoId).maybeSingle(),
      supabase.from("pedido_items").select("*").eq("pedido_id", pedidoId).order("id"),
    ]);
    setPedido((p.data as Pedido) ?? null);
    setItems((i.data as PedidoItem[]) ?? []);
    setCargando(false);
  }, [supabase, pedidoId]);

  useEffect(() => {
    if (!session) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
    const canal = supabase
      .channel(`seguimiento-${pedidoId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "pedidos", filter: `id=eq.${pedidoId}` }, cargar)
      .subscribe();
    const t = setInterval(cargar, 30000);
    return () => {
      clearInterval(t);
      supabase.removeChannel(canal);
    };
  }, [session, supabase, pedidoId, cargar]);

  if (cargandoSesion) return <Cargando />;
  if (!session) {
    return (
      <div className="mx-auto max-w-md px-4 py-8">
        <AccesoCliente />
      </div>
    );
  }
  if (cargando) return <Cargando />;
  if (!pedido) {
    return (
      <div className="mx-auto max-w-lg px-4 py-10">
        <Vacio titulo="No encontramos este pedido">
          <Link href="/mis-pedidos" className="font-semibold text-oro-oscuro">
            Ver mis pedidos
          </Link>
        </Vacio>
      </div>
    );
  }

  const pasos =
    pedido.tipo_entrega === "domicilio"
      ? [
          { estado: "pendiente", texto: "Recibido", hora: pedido.created_at },
          { estado: "abierto", texto: "En preparación", hora: pedido.aceptado_at },
          { estado: "en_camino", texto: "En camino", hora: pedido.despachado_at },
          { estado: "cerrado", texto: "Entregado", hora: pedido.cerrado_at },
        ]
      : [
          { estado: "pendiente", texto: "Recibido", hora: pedido.created_at },
          { estado: "abierto", texto: "En preparación", hora: pedido.aceptado_at },
          { estado: "listo", texto: "Listo para recoger", hora: pedido.listo_at },
          { estado: "cerrado", texto: "Entregado", hora: pedido.cerrado_at },
        ];
  const orden = ["pendiente", "abierto", "listo", "en_camino", "cerrado"];
  const posicion = orden.indexOf(pedido.estado);
  const fallido = pedido.estado === "anulado" || pedido.estado === "rechazado";
  const activos = items.filter((i) => i.estado !== "anulado" || fallido);

  async function cancelar() {
    if (!confirm("¿Seguro que quieres cancelar tu pedido?")) return;
    setCancelando(true);
    const { error } = await supabase.rpc("cancelar_mi_pedido", { p_pedido_id: pedidoId });
    setCancelando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Pedido cancelado");
    cargar();
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <section className="overflow-hidden rounded-3xl bg-tinta p-6 text-white">
            <p className="text-sm text-white/60">Pedido #{pedido.id}</p>
            <h1 className="titulo mt-1 text-4xl">
              {fallido ? NOMBRE_ESTADO[pedido.estado] : pedido.estado === "listo" && pedido.tipo_entrega === "domicilio" ? "Saliendo pronto" : NOMBRE_ESTADO[pedido.estado]}
            </h1>
            {pedido.estado === "pendiente" && <p className="mt-1 text-white/80">El restaurante está revisando tu pedido.</p>}
            {fallido && pedido.motivo_anulacion && <p className="mt-1 text-white/80">{pedido.motivo_anulacion}</p>}

            {!fallido && (
              <ol className="mt-6 grid grid-cols-4 gap-2">
                {pasos.map((p) => {
                  const hecho = orden.indexOf(p.estado) <= posicion || (p.estado === "en_camino" && pedido.estado === "cerrado");
                  return (
                    <li key={p.estado}>
                      <div className={`h-1.5 rounded-full ${hecho ? "fondo-dorado" : "bg-white/15"}`} />
                      <p className={`mt-2 text-xs font-semibold ${hecho ? "text-white" : "text-white/40"}`}>{p.texto}</p>
                      {hecho && p.hora && <p className="text-[0.65rem] text-white/50">{hora(p.hora)}</p>}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {!fallido && pedido.estado !== "cerrado" && session && (
            <section className="rounded-3xl border border-arena bg-white p-5">
              <h2 className="mb-3 font-bold">Chat con Ikigai</h2>
              <ChatPedido supabase={supabase} pedidoId={pedido.id} soyCliente miId={session.user.id} alto="h-64" />
            </section>
          )}
        </div>

        <aside className="h-fit rounded-3xl border border-arena bg-white p-5">
          <h2 className="mb-3 font-bold">Detalle</h2>
          <ul className="divide-y divide-arena text-sm">
            {activos.map((i) => (
              <li key={i.id} className="flex justify-between gap-2 py-2">
                <span>
                  {i.cantidad} × {i.nombre}
                  {i.variante && i.variante !== "Entero" ? ` · ${i.variante}` : ""}
                  {i.notas && <span className="block text-xs text-humo">{i.notas}</span>}
                </span>
                <span className="font-semibold">{cop(i.precio_unitario * i.cantidad)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 space-y-1 border-t border-arena pt-3 text-sm">
            {pedido.costo_domicilio > 0 && (
              <div className="flex justify-between">
                <span className="text-humo">Domicilio</span>
                <span>{cop(pedido.costo_domicilio)}</span>
              </div>
            )}
            {pedido.descuento > 0 && (
              <div className="flex justify-between text-ok">
                <span>Descuento</span>
                <span>-{cop(pedido.descuento)}</span>
              </div>
            )}
            <div className="flex justify-between text-lg font-bold">
              <span>Total</span>
              <span>{cop(pedido.total)}</span>
            </div>
          </div>
          <div className="mt-4 space-y-1 rounded-2xl bg-marmol p-3 text-sm">
            <p>
              <b>{pedido.tipo_entrega === "domicilio" ? "Entrega en" : "Recoges en el restaurante"}</b>
              {pedido.tipo_entrega === "domicilio" &&
                `: ${pedido.direccion}${pedido.detalle_direccion ? `, ${pedido.detalle_direccion}` : ""}${pedido.barrio ? `. Barrio ${pedido.barrio}` : ""}`}
            </p>
            {pedido.metodo_pago_previsto && (
              <p>
                Pago: {NOMBRE_METODO[pedido.metodo_pago_previsto]}
                {pedido.paga_con ? ` · con ${cop(pedido.paga_con)}` : ""}
              </p>
            )}
          </div>
          {pedido.estado === "pendiente" && (
            <Boton variante="secundario" className="mt-4 w-full" cargando={cancelando} onClick={cancelar}>
              Cancelar pedido
            </Boton>
          )}
          <Link href="/" className="mt-3 block text-center text-sm font-semibold text-oro-oscuro">
            Volver a la carta
          </Link>
        </aside>
      </div>
    </div>
  );
}
