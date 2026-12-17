"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { ChatPedido } from "@/components/chat";
import { ModalCobrar } from "@/components/pos/cobrar";
import { imprimirPrefacturaDomicilio, ModalFactura } from "@/components/pos/factura";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { AreaTexto, Boton, Cargando, Insignia, Interruptor, Modal, Vacio } from "@/components/ui";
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
  const [factura, setFactura] = useState<number | null>(null);
  const [barrios, setBarrios] = useState<Record<number, string>>({});

  useEffect(() => {
    supabase
      .from("zonas_domicilio")
      .select("id, nombre")
      .then(({ data }) => setBarrios(Object.fromEntries(((data as { id: number; nombre: string }[]) ?? []).map((z) => [z.id, z.nombre]))));
  }, [supabase]);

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

  if (!puedeCobrar) {
    return (
      <div className="p-6">
        <Vacio titulo="Los domicilios los atiende caja" texto="Desde aquí solo se manejan las mesas." />
      </div>
    );
  }
  if (!cargado || !config) return <Cargando />;

  async function accion(p: Pedido, fn: string, args: Record<string, unknown>, ok: string) {
    setOcupado(p.id);
    const { error } = await supabase.rpc(fn, args);
    setOcupado(null);
    if (error) {
      avisar(mensajeError(error), "error");
      return false;
    }
    avisar(ok);
    recargar();
    return true;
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
        {puedeCobrar && config.recargo_lluvia > 0 && (
          <div className={`rounded-2xl border px-3 py-2 ${config.lluvia_activa ? "border-oro bg-oro/10" : "border-arena bg-white"}`}>
            <Interruptor
              activo={config.lluvia_activa}
              etiqueta={`Está lloviendo · bono de ${cop(config.recargo_lluvia)}`}
              alCambiar={async (v) => {
                const { error } = await supabase.rpc("cambiar_lluvia", { p_activa: v });
                if (error) return avisar(mensajeError(error), "error");
                avisar(v ? "Los clientes verán el bono por lluvia" : "Se quitó el bono por lluvia");
                recargar();
              }}
            />
          </div>
        )}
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
                        <div className="flex flex-col items-end gap-1">
                          <Insignia color={p.tipo_entrega === "domicilio" ? "oro" : "gris"}>
                            {p.tipo_entrega === "domicilio" ? "Domicilio" : "Recoge"}
                          </Insignia>
                          {p.pagado && <Insignia color="ok">Pagado</Insignia>}
                          {p.revisar_direccion && <Insignia color="alerta">Revisar dirección</Insignia>}
                        </div>
                      </div>
                      <div className="mt-2 text-sm">
                        <a href={`tel:${p.cliente_telefono}`} className="font-semibold text-oro-oscuro">
                          {p.cliente_telefono}
                        </a>
                        {p.tipo_entrega === "domicilio" && (
                          <div className="mt-1 rounded-lg bg-marmol p-2 text-xs">
                            {p.revisar_direccion && (
                              <div className="mb-2 rounded-lg border border-alerta/40 bg-alerta/10 p-2 text-carbon">
                                <p className="font-bold text-alerta">⚠ Revisar bien la dirección</p>
                                {p.revisar_motivo && <p className="mt-0.5">{p.revisar_motivo}</p>}
                                {puedeCobrar && (
                                  <button
                                    disabled={ocupado === p.id}
                                    onClick={() => accion(p, "confirmar_direccion", { p_pedido_id: p.id }, "Dirección confirmada")}
                                    className="mt-1 font-semibold text-oro-oscuro underline disabled:opacity-40"
                                  >
                                    Ya la confirmé con el cliente
                                  </button>
                                )}
                              </div>
                            )}
                            {(p.barrio || (p.zona_id && barrios[p.zona_id])) && (
                              <p className="font-semibold">Barrio {p.barrio || barrios[p.zona_id!]}</p>
                            )}
                            <p>{p.direccion}</p>
                            {p.detalle_direccion && <p>{p.detalle_direccion}</p>}
                            {p.referencia_direccion && <p className="text-humo">{p.referencia_direccion}</p>}
                            <p className="mt-1 flex flex-wrap items-center gap-x-2">
                              {p.distancia_km !== null && <span className="font-semibold">{String(p.distancia_km).replace(".", ",")} km</span>}
                              <span>Domicilio {cop(p.costo_domicilio)}</span>
                              {p.recargo_lluvia > 0 && <span>incluye lluvia</span>}
                              <a
                                href={
                                  p.ubicacion_lat !== null
                                    ? `https://www.google.com/maps/search/?api=1&query=${p.ubicacion_lat},${p.ubicacion_lng}`
                                    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.direccion ?? ""}, ${config.ciudad}`)}`
                                }
                                target="_blank"
                                rel="noreferrer"
                                className="font-semibold text-oro-oscuro underline"
                              >
                                Ver en el mapa
                              </a>
                            </p>
                          </div>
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
                            <Boton variante="ok" className="col-span-2" onClick={() => setCobrar(p)}>
                              Cobrar y enviar a cocina
                            </Boton>
                            <Boton
                              variante="secundario"
                              className="col-span-2"
                              cargando={ocupado === p.id}
                              onClick={async () => {
                                if (await accion(p, "aceptar_pedido_app", { p_pedido_id: p.id }, "Enviado a cocina. Salen la comanda y la prefactura")) {
                                  await imprimirPrefacturaDomicilio(supabase, p.id, config);
                                  recargar();
                                }
                              }}
                            >
                              Enviar a cocina, paga al recibir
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
                            onClick={async () => {
                              await accion(p, "actualizar_estado_pedido", { p_pedido_id: p.id, p_estado: "listo" }, "Pedido listo");
                            }}
                          >
                            Marcar listo
                          </Boton>
                        )}
                        {["listo", "en_camino"].includes(p.estado) && (
                          <Boton variante="secundario" onClick={() => setFactura(p.id)}>
                            Prefactura{p.facturas_impresas ? " ✓" : ""}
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
                        {puedeCobrar && !p.pagado && ["listo", "en_camino"].includes(p.estado) && (
                          <Boton variante="ok" onClick={() => setCobrar(p)}>
                            Entregado y cobrar
                          </Boton>
                        )}
                        {puedeCobrar && p.pagado && ["listo", "en_camino"].includes(p.estado) && (
                          <Boton
                            variante="ok"
                            cargando={ocupado === p.id}
                            onClick={() => accion(p, "entregar_pedido", { p_pedido_id: p.id }, "Pedido entregado")}
                          >
                            Entregado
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

      <ModalFactura supabase={supabase} pedidoId={factura} config={config} esAdmin={puedeCobrar} alCerrar={() => setFactura(null)} alCambiar={recargar} />

      {cobrar && (
        <ModalCobrar
          abierto
          alCerrar={() => setCobrar(null)}
          pedido={cobrar}
          items={items[cobrar.id] ?? []}
          destino={`App · ${cobrar.cliente_nombre ?? ""}`}
          propinaSugerida={config.propina_sugerida}
          supabase={supabase}
          imprimir="ninguno"
          alPagar={() => {
            // Cobrado antes de cocinar: el cobro lo manda a cocina, la estación
            // imprime la comanda y aquí sale la prefactura
            if (cobrar.estado === "pendiente") {
              avisar("Pagado y enviado a cocina. Salen la comanda y la prefactura");
              void imprimirPrefacturaDomicilio(supabase, cobrar.id, config);
            }
            recargar();
          }}
          alCobrar={() => {
            setCobrar(null);
            recargar();
          }}
        />
      )}
    </div>
  );
}
