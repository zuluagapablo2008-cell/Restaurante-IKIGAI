"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { ChatPedido } from "@/components/chat";
import { ModalCobrar } from "@/components/pos/cobrar";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { AreaTexto, Boton, Cargando, Insignia, Modal, Vacio } from "@/components/ui";
import { cop, duracion, hora, minutosDesde, NOMBRE_METODO } from "@/lib/formato";
import { useAhora } from "@/lib/hooks";
import { mensajeError } from "@/lib/supabase";
import type { Pedido, PedidoItem } from "@/lib/tipos";

const COLUMNAS: { estado: Pedido["estado"]; titulo: string }[] = [
  { estado: "pendiente", titulo: "Nuevos" },
  { estado: "abierto", titulo: "En preparación" },
  { estado: "listo", titulo: "Listos" },
  { estado: "en_camino", titulo: "En camino" },
];

export default function PaginaDomicilios() {
  const { supabase, perfil, puedeCobrar } = usePersonal();
  const { pedidos, config, noLeidos, cargado, recargar } = useDatosPOS();
  const ahora = useAhora();
  const [items, setItems] = useState<Record<number, PedidoItem[]>>({});
  const [chat, setChat] = useState<Pedido | null>(null);
  const [rechazar, setRechazar] = useState<Pedido | null>(null);
  const [cobrar, setCobrar] = useState<Pedido | null>(null);
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState<number | null>(null);

  const app = pedidos.filter((p) => p.canal === "app");
  const ids = app.map((p) => p.id).join(",");

  useEffect(() => {
    let vigente = true;
    async function cargarItems() {
      if (!ids) return setItems({});
      const { data } = await supabase.from("pedido_items").select("*").in("pedido_id", ids.split(",").map(Number)).order("id");
      const mapa: Record<number, PedidoItem[]> = {};
      for (const i of (data as PedidoItem[]) ?? []) (mapa[i.pedido_id] ??= []).push(i);
      if (vigente) setItems(mapa);
    }
    cargarItems();
    return () => {
      vigente = false;
    };
  }, [supabase, ids, pedidos]);

  if (!cargado || !config) return <Cargando />;

  async function accion(p: Pedido, fn: string, args: Record<string, unknown>, ok: string) {
    setOcupado(p.id);
    const { error } = await supabase.rpc(fn, args);
    setOcupado(null);
    if (error) return avisar(mensajeError(error), "error");
    avisar(ok);
    recargar();
  }

  return (
    <div className="mx-auto max-w-7xl p-3 sm:p-5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="titulo text-3xl">Domicilios de la app</h1>
          <p className="text-sm text-humo">
            {config.app_abierta ? "La app está recibiendo pedidos" : "La app está cerrada para pedidos"}
          </p>
        </div>
      </div>

      {app.length === 0 ? (
        <Vacio titulo="No hay pedidos de la app en curso" texto="Cuando un cliente pida, sonará una alerta y aparecerá aquí." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNAS.map((col) => {
            const lista = app.filter((p) => p.estado === col.estado);
            return (
              <section key={col.estado}>
                <h2 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-humo">
                  {col.titulo}
                  <span className="rounded-full bg-arena px-2 text-carbon">{lista.length}</span>
                </h2>
                <div className="space-y-3">
                  {lista.map((p) => (
                    <article
                      key={p.id}
                      className={`rounded-2xl border bg-white p-3 shadow-sm ${p.estado === "pendiente" ? "latido border-alerta" : "border-arena"}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold">
                            #{p.id} · {p.cliente_nombre}
                          </p>
                          <p className="text-xs text-humo">
                            {hora(p.created_at)} · hace {duracion(minutosDesde(p.created_at, ahora))}
                          </p>
                        </div>
                        <Insignia color={p.tipo_entrega === "domicilio" ? "oro" : "gris"}>
                          {p.tipo_entrega === "domicilio" ? "Domicilio" : "Recoge"}
                        </Insignia>
                      </div>
                      <div className="mt-2 text-sm">
                        <a href={`tel:${p.cliente_telefono}`} className="font-semibold text-oro-oscuro">
                          {p.cliente_telefono}
                        </a>
                        {p.tipo_entrega === "domicilio" && (
                          <p className="text-xs">
                            {p.direccion}
                            {p.referencia_direccion ? ` · ${p.referencia_direccion}` : ""}
                          </p>
                        )}
                      </div>
                      <ul className="mt-2 space-y-0.5 border-t border-arena pt-2 text-sm">
                        {(items[p.id] ?? [])
                          .filter((i) => i.estado !== "anulado")
                          .map((i) => (
                            <li key={i.id}>
                              <b>{i.cantidad}</b> {i.nombre}
                              {i.variante && i.variante !== "Entero" ? ` · ${i.variante}` : ""}
                              {i.notas && <span className="block pl-4 text-xs text-humo">» {i.notas}</span>}
                            </li>
                          ))}
                      </ul>
                      {p.notas && <p className="mt-2 rounded-lg bg-oro/10 p-2 text-xs">Nota: {p.notas}</p>}
                      <div className="mt-2 flex items-center justify-between border-t border-arena pt-2 text-sm">
                        <span className="text-humo">
                          {p.metodo_pago_previsto ? NOMBRE_METODO[p.metodo_pago_previsto] : ""}
                          {p.paga_con ? ` · paga con ${cop(p.paga_con)}` : ""}
                        </span>
                        <span className="font-bold">{cop(p.total)}</span>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        {p.estado === "pendiente" && (
                          <>
                            <Boton
                              variante="ok"
                              className="col-span-2"
                              cargando={ocupado === p.id}
                              onClick={() => accion(p, "aceptar_pedido_app", { p_pedido_id: p.id }, "Pedido aceptado, se envió a cocina")}
                            >
                              Aceptar y enviar a cocina
                            </Boton>
                            {puedeCobrar && (
                              <Boton variante="secundario" onClick={() => setRechazar(p)}>
                                Rechazar
                              </Boton>
                            )}
                          </>
                        )}
                        {p.estado === "abierto" && (
                          <Boton
                            variante="primario"
                            cargando={ocupado === p.id}
                            onClick={() => accion(p, "actualizar_estado_pedido", { p_pedido_id: p.id, p_estado: "listo" }, "Marcado como listo")}
                          >
                            Marcar listo
                          </Boton>
                        )}
                        {p.estado === "listo" && p.tipo_entrega === "domicilio" && (
                          <Boton
                            variante="primario"
                            cargando={ocupado === p.id}
                            onClick={() =>
                              accion(p, "actualizar_estado_pedido", { p_pedido_id: p.id, p_estado: "en_camino" }, "El pedido salió a domicilio")
                            }
                          >
                            Salió
                          </Boton>
                        )}
                        {puedeCobrar && ["listo", "en_camino"].includes(p.estado) && (
                          <Boton variante="ok" onClick={() => setCobrar(p)}>
                            Entregado y cobrar
                          </Boton>
                        )}
                        <Boton variante="secundario" onClick={() => setChat(p)}>
                          Chat{noLeidos[p.id] ? ` · ${noLeidos[p.id]} nuevo` : ""}
                        </Boton>
                        <Link
                          href={`/pos/pedido/${p.id}`}
                          className="rounded-xl border border-arena px-3 py-2.5 text-center text-sm font-semibold hover:border-oro"
                        >
                          Ver detalle
                        </Link>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Modal abierto={!!chat} alCerrar={() => setChat(null)} titulo={`Chat · ${chat?.cliente_nombre ?? ""}`}>
        {chat && <ChatPedido supabase={supabase} pedidoId={chat.id} soyCliente={false} miId={perfil.id} />}
      </Modal>

      <Modal abierto={!!rechazar} alCerrar={() => setRechazar(null)} titulo="Rechazar pedido">
        <p className="mb-3 text-sm text-humo">El cliente verá este motivo en su app.</p>
        <div className="mb-3 flex flex-wrap gap-2">
          {["No tenemos cobertura en tu zona", "Estamos por cerrar", "Producto agotado", "Alta demanda en este momento"].map((m) => (
            <button key={m} onClick={() => setMotivo(m)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${motivo === m ? "bg-tinta text-white" : "bg-marmol"}`}>
              {m}
            </button>
          ))}
        </div>
        <AreaTexto etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <Boton
          variante="peligro"
          tamano="lg"
          className="mt-4 w-full"
          disabled={motivo.trim().length < 3}
          onClick={async () => {
            await accion(rechazar!, "rechazar_pedido_app", { p_pedido_id: rechazar!.id, p_motivo: motivo }, "Pedido rechazado");
            setRechazar(null);
            setMotivo("");
          }}
        >
          Rechazar pedido
        </Boton>
      </Modal>

      {cobrar && (
        <ModalCobrar
          abierto
          alCerrar={() => setCobrar(null)}
          pedido={cobrar}
          items={items[cobrar.id] ?? []}
          destino={`App · ${cobrar.cliente_nombre ?? ""}`}
          propinaSugerida={config.propina_sugerida}
          supabase={supabase}
          alCobrar={() => {
            setCobrar(null);
            recargar();
          }}
        />
      )}
    </div>
  );
}
