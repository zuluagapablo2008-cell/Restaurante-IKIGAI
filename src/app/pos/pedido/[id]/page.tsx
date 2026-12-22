"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { CartaPOS, type LineaBorrador } from "@/components/pos/carta-pos";
import { ChatPedido } from "@/components/chat";
import { ModalCobrar } from "@/components/pos/cobrar";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { AreaTexto, Boton, Campo, Cargando, Insignia, Modal, Vacio } from "@/components/ui";
import { cop, duracion, hora, minutosDesde, NOMBRE_CANAL, NOMBRE_ESTADO } from "@/lib/formato";
import { useAhora, useCarta, useTiempoReal } from "@/lib/hooks";
import { encabezadoDe, htmlComanda, htmlPrecuenta, imprimirHTML } from "@/lib/impresion";
import { mensajeError } from "@/lib/supabase";
import type { Comanda, Pedido, PedidoItem, Solicitud, Tiempo } from "@/lib/tipos";

const TIEMPOS: { v: Tiempo | null; t: string }[] = [
  { v: null, t: "Sin tiempo" },
  { v: "entrada", t: "Entrada" },
  { v: "fuerte", t: "Fuerte" },
  { v: "postre", t: "Postre" },
  { v: "bebida", t: "Bebida" },
];
const nombreTiempo = (v: Tiempo | null | undefined) => TIEMPOS.find((x) => x.v === (v ?? null))!.t;
const siguienteTiempo = (v: Tiempo | null | undefined) => TIEMPOS[(TIEMPOS.findIndex((x) => x.v === (v ?? null)) + 1) % TIEMPOS.length].v;

export default function PaginaPedido() {
  const { id } = useParams<{ id: string }>();
  const pedidoId = Number(id);
  const router = useRouter();
  const { supabase, perfil, puedeCobrar, esAdmin } = usePersonal();
  const { mesas, config, personal, parametros, recargar: recargarPOS } = useDatosPOS();
  const { categorias, productos, promos } = useCarta(supabase, "mesa");
  // Promociones lleva N paga M de hoy para marcar los productos en la carta
  const [nxm, setNxm] = useState<{ lleva: number; paga: number; producto_id: number | null; categoria_id: number | null }[]>([]);
  const ahora = useAhora();

  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [items, setItems] = useState<PedidoItem[]>([]);
  const [solicitudes, setSolicitudes] = useState<Solicitud[]>([]);
  const [comandas, setComandas] = useState<Comanda[]>([]);
  const [noExiste, setNoExiste] = useState(false);
  const [borrador, setBorrador] = useState<LineaBorrador[]>([]);
  const [vista, setVista] = useState<"carta" | "cuenta">("carta");
  const [enviando, setEnviando] = useState(false);
  const [modal, setModal] = useState<null | "cobrar" | "descuento" | "anular" | "mover" | "comandas" | "chat" | "separar" | "unir" | "personas">(null);
  const [anularItem, setAnularItem] = useState<PedidoItem | null>(null);
  const [cortesiaItem, setCortesiaItem] = useState<PedidoItem | null>(null);
  const [hermanas, setHermanas] = useState<Pedido[]>([]);

  const claveBorrador = `ikigai-borrador-${pedidoId}`;
  // Las cortesías están apagadas salvo que administración las prenda en Parámetros
  const cortesiasActivas = parametros.ordenes?.cortesias_activas === true;

  const cargar = useCallback(async () => {
    const [p, i, s, c] = await Promise.all([
      supabase.from("pedidos").select("*").eq("id", pedidoId).maybeSingle(),
      supabase.from("pedido_items").select("*").eq("pedido_id", pedidoId).order("id"),
      supabase.from("solicitudes").select("*").eq("pedido_id", pedidoId).order("id"),
      supabase.from("comandas").select("*").eq("pedido_id", pedidoId).order("id"),
    ]);
    if (!p.data) setNoExiste(true);
    setPedido(p.data as Pedido);
    // Otras cuentas abiertas de la misma mesa, para separar y unir
    const ped = p.data as Pedido | null;
    if (ped?.canal === "mesa" && ped.mesa_id) {
      const h = await supabase
        .from("pedidos")
        .select("*")
        .eq("mesa_id", ped.mesa_id)
        .in("estado", ["abierto", "listo"])
        .eq("pagado", false)
        .order("id");
      setHermanas(((h.data as Pedido[]) ?? []).filter((x) => x.canal === "mesa"));
    } else setHermanas([]);
    setItems((i.data as PedidoItem[]) ?? []);
    setSolicitudes((s.data as Solicitud[]) ?? []);
    setComandas((c.data as Comanda[]) ?? []);
  }, [supabase, pedidoId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
    const guardado = window.localStorage.getItem(claveBorrador);
    if (guardado) setBorrador(JSON.parse(guardado));
  }, [cargar, claveBorrador]);

  useEffect(() => {
    if (borrador.length) window.localStorage.setItem(claveBorrador, JSON.stringify(borrador));
    else window.localStorage.removeItem(claveBorrador);
  }, [borrador, claveBorrador]);

  useTiempoReal(supabase, ["pedidos", "pedido_items", "solicitudes", "comandas"], cargar);

  // Notas rápidas para cocina, se editan en Tablas
  const [preparaciones, setPreparaciones] = useState<string[]>([]);
  useEffect(() => {
    supabase
      .from("tipos_preparacion")
      .select("nombre")
      .eq("activo", true)
      .order("orden")
      .then(({ data }) => setPreparaciones(((data as { nombre: string }[]) ?? []).map((x) => x.nombre)));
  }, [supabase]);

  const canalPedido = pedido?.canal;
  useEffect(() => {
    if (!canalPedido || canalPedido === "rappi" || canalPedido === "didi") return;
    supabase.rpc("promociones_nxm_vigentes", { p_canal: canalPedido }).then(({ data }) => setNxm((data as typeof nxm) ?? []));
  }, [supabase, canalPedido]);
  const ofertas = useMemo(() => {
    const o: Record<number, string> = {};
    for (const pr of nxm) for (const p of productos) if (pr.producto_id === p.id || (!pr.producto_id && pr.categoria_id === p.categoria_id)) o[p.id] = `${pr.lleva}x${pr.paga}`;
    return o;
  }, [nxm, productos]);

  const mesa = mesas.find((m) => m.id === pedido?.mesa_id);
  const destino = useMemo(() => {
    if (!pedido) return "";
    if (pedido.canal === "mesa") return mesa?.nombre ?? "Mesa";
    if (pedido.canal === "app") return `App · ${pedido.cliente_nombre ?? ""}`;
    return `${NOMBRE_CANAL[pedido.canal]}${pedido.referencia_externa ? ` #${pedido.referencia_externa}` : ""}`;
  }, [pedido, mesa]);

  if (noExiste) {
    return (
      <div className="p-6">
        <Vacio titulo="Este pedido no existe">
          <Link href="/pos" className="font-semibold text-oro-oscuro">
            Volver a mesas
          </Link>
        </Vacio>
      </div>
    );
  }
  if (!pedido || !config) return <Cargando />;

  const abierto = ["abierto", "listo", "en_camino"].includes(pedido.estado) && !pedido.pagado;
  const totalBorrador = borrador.reduce((a, l) => a + l.precio * l.cantidad, 0);
  const pendientes = solicitudes.filter((s) => s.estado === "pendiente");
  const activos = items.filter((i) => i.estado !== "anulado");
  const anulados = items.filter((i) => i.estado === "anulado");

  function agregar(l: Omit<LineaBorrador, "clave">) {
    setBorrador((lista) => {
      const igual = lista.find((x) => x.producto_id === l.producto_id && x.variante === l.variante && x.notas === l.notas && x.precio === l.precio);
      if (igual) return lista.map((x) => (x === igual ? { ...x, cantidad: x.cantidad + l.cantidad } : x));
      return [...lista, { ...l, clave: `${Date.now()}-${Math.random()}` }];
    });
    avisar(`${l.cantidad} × ${l.nombre}${l.variante === "medio" ? " ½" : ""}`, "info");
  }

  async function enviar() {
    if (!borrador.length) return;
    setEnviando(true);
    const { error } = await supabase.rpc("enviar_a_cocina", {
      p_pedido_id: pedidoId,
      p_items: borrador.map((l) => ({
        producto_id: l.producto_id,
        variante: l.variante,
        cantidad: l.cantidad,
        notas: l.notas || null,
        tiempo: l.tiempo ?? null,
        ...(l.precioPlataforma ? { precio: l.precio } : {}),
      })),
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    setBorrador([]);
    avisar("Enviado a cocina");
    cargar();
    recargarPOS();
  }

  async function marcar(estado: "listo" | "abierto" | "en_camino") {
    const { error } = await supabase.rpc("actualizar_estado_pedido", { p_pedido_id: pedidoId, p_estado: estado });
    if (error) return avisar(mensajeError(error), "error");
    cargar();
  }

  const nombreDe = (uid: string | null) => (uid ? personal[uid]?.nombre ?? "" : "");

  const panelCuenta = (
    <div className="flex h-full flex-col bg-white">
      <div className="border-b border-arena p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <button onClick={() => router.push("/pos")} className="mb-1 text-sm text-humo hover:text-tinta">
              ← Mesas
            </button>
            <h1 className="titulo text-3xl">{destino}</h1>
            <p className="text-xs text-humo">
              Pedido {pedido.id} · {nombreDe(pedido.mesero_id)} · abierto {hora(pedido.created_at)} ·{" "}
              {duracion(minutosDesde(pedido.created_at, ahora))}
              {pedido.personas ? ` · ${pedido.personas} personas` : ""}
              {pedido.cuenta_padre ? ` · separada de la cuenta ${pedido.cuenta_padre}` : ""}
            </p>
          </div>
          <Insignia color={pedido.estado === "listo" ? "ok" : abierto ? "oro" : "gris"}>
            {pedido.canal !== "app" && pedido.estado === "abierto" ? "Abierta" : NOMBRE_ESTADO[pedido.estado]}
          </Insignia>
        </div>
        {pedido.canal === "app" && (
          <div className="mt-2 rounded-xl bg-marmol p-2 text-xs">
            {pedido.tipo_entrega === "domicilio" ? `${pedido.direccion}${pedido.detalle_direccion ? `, ${pedido.detalle_direccion}` : ""} · ` : "Recoge en el restaurante · "}
            {pedido.cliente_telefono}
          </div>
        )}
        {pedido.notas && <p className="mt-2 rounded-xl bg-oro/10 p-2 text-sm">Nota: {pedido.notas}</p>}
        {hermanas.length > 1 && (
          <div className="mt-2 flex gap-1 overflow-x-auto">
            {hermanas.map((h, n) => (
              <Link
                key={h.id}
                href={`/pos/pedido/${h.id}`}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${h.id === pedidoId ? "bg-tinta text-white" : "bg-marmol"}`}
              >
                Cuenta {n + 1} · {cop(h.total)}
              </Link>
            ))}
          </div>
        )}
        {pedido.unido_a && (
          <Link href={`/pos/pedido/${pedido.unido_a}`} className="mt-2 block text-sm font-semibold text-oro-oscuro">
            Esta cuenta se unió a la cuenta {pedido.unido_a} →
          </Link>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {borrador.length > 0 && (
          <div className="mb-5 rounded-2xl border-2 border-oro bg-oro/5 p-3">
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-oro-oscuro">Por enviar a cocina</p>
            <ul className="space-y-2">
              {borrador.map((l) => (
                <li key={l.clave} className="flex items-center gap-2">
                  <div className="flex items-center rounded-lg bg-white">
                    <button
                      className="px-2 py-1 text-lg"
                      onClick={() =>
                        setBorrador((lista) =>
                          lista.flatMap((x) => (x.clave === l.clave ? (x.cantidad > 1 ? [{ ...x, cantidad: x.cantidad - 1 }] : []) : [x])),
                        )
                      }
                    >
                      −
                    </button>
                    <span className="w-5 text-center font-bold">{l.cantidad}</span>
                    <button
                      className="px-2 py-1 text-lg"
                      onClick={() => setBorrador((lista) => lista.map((x) => (x.clave === l.clave ? { ...x, cantidad: x.cantidad + 1 } : x)))}
                    >
                      +
                    </button>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">
                      {l.nombre}
                      {l.variante === "medio" ? " · ½ rollo" : ""}
                    </p>
                    <button
                      className={`mr-1 rounded-full px-2 py-0.5 text-[0.65rem] font-bold uppercase ${l.tiempo ? "bg-tinta text-white" : "bg-white text-humo"}`}
                      title="Tiempo del plato. Toca para cambiar"
                      onClick={() => setBorrador((lista) => lista.map((x) => (x.clave === l.clave ? { ...x, tiempo: siguienteTiempo(x.tiempo) } : x)))}
                    >
                      {nombreTiempo(l.tiempo)}
                    </button>
                    <input
                      className="w-full bg-transparent text-xs text-humo outline-none placeholder:text-humo/60"
                      placeholder="Agregar nota"
                      value={l.notas}
                      onChange={(e) => setBorrador((lista) => lista.map((x) => (x.clave === l.clave ? { ...x, notas: e.target.value } : x)))}
                    />
                  </div>
                  <span className="text-sm font-semibold">{cop(l.precio * l.cantidad)}</span>
                </li>
              ))}
            </ul>
            <Boton variante="oro" tamano="lg" className="mt-3 w-full" cargando={enviando} onClick={enviar}>
              Enviar a cocina · {cop(totalBorrador)}
            </Boton>
          </div>
        )}

        {activos.length === 0 && borrador.length === 0 && (
          <p className="py-10 text-center text-sm text-humo">Toca los productos de la carta para agregarlos.</p>
        )}

        {activos.length > 0 && (
          <>
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-humo">En la cuenta</p>
            <ul className="divide-y divide-arena">
              {activos.map((i) => (
                <li key={i.id} className="flex items-start gap-3 py-2.5">
                  <span className="w-6 text-right font-bold">{i.cantidad}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold leading-tight">
                      {i.nombre}
                      {i.variante && i.variante !== "Entero" ? ` · ${i.variante}` : ""}
                    </p>
                    {i.notas && <p className="text-xs text-humo">» {i.notas}</p>}
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      {i.cortesia && <Insignia color="ok">Cortesía</Insignia>}
                      <button
                        disabled={!abierto}
                        title="Tiempo del plato. Toca para cambiar"
                        className={`rounded-full px-2 py-0.5 text-[0.65rem] font-bold uppercase ${i.tiempo ? "bg-tinta text-white" : "bg-marmol text-humo"}`}
                        onClick={async () => {
                          const { error } = await supabase.rpc("cambiar_tiempo_item", { p_item_id: i.id, p_tiempo: siguienteTiempo(i.tiempo) });
                          if (error) return avisar(mensajeError(error), "error");
                          cargar();
                        }}
                      >
                        {nombreTiempo(i.tiempo)}
                      </button>
                    </div>
                    <p className="text-[0.7rem] text-humo">
                      {hora(i.created_at)} · {nombreDe(i.creado_por)}
                      {i.precio_unitario < i.precio_original && ` · promo`}
                    </p>
                    {i.estado === "anulacion_pendiente" && <Insignia color="alerta">Anulación esperando aprobación</Insignia>}
                    {pendientes.some((s) => s.tipo === "cortesia" && s.item_id === i.id) && (
                      <Insignia color="alerta">Cortesía esperando aprobación</Insignia>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold">{i.cortesia ? "Gratis" : cop(i.precio_unitario * i.cantidad)}</p>
                    {abierto && i.estado === "activo" && (
                      <div className="flex flex-col items-end">
                        {cortesiasActivas && !i.cortesia && !pendientes.some((s) => s.item_id === i.id) && (
                          <button onClick={() => setCortesiaItem(i)} className="text-xs font-semibold text-ok hover:underline">
                            Cortesía
                          </button>
                        )}
                        <button onClick={() => setAnularItem(i)} className="text-xs font-semibold text-peligro hover:underline">
                          Anular
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}

        {anulados.length > 0 && (
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-humo">
              Anulados ({anulados.length})
            </summary>
            <ul className="mt-2 space-y-1 text-humo">
              {anulados.map((i) => (
                <li key={i.id} className="line-through">
                  {i.cantidad} × {i.nombre} {i.variante && i.variante !== "Entero" ? i.variante : ""} · {i.motivo_anulacion}
                </li>
              ))}
            </ul>
          </details>
        )}

        {pendientes.length > 0 && (
          <div className="mt-4 rounded-2xl bg-alerta/10 p-3 text-sm text-alerta">
            <p className="font-semibold">Hay {pendientes.length} solicitud(es) esperando aprobación</p>
            <ul className="mt-1 list-inside list-disc text-xs">
              {pendientes.map((s) => (
                <li key={s.id}>
                  {s.tipo === "descuento"
                    ? `Descuento de ${cop(s.monto)}`
                    : s.tipo === "anular_pedido"
                      ? "Anular pedido completo"
                      : s.tipo === "cortesia"
                        ? "Cortesía"
                        : "Anular producto"}{" "}
                  ·{" "}
                  {s.motivo}
                </li>
              ))}
            </ul>
            {puedeCobrar && (
              <Link href="/pos/solicitudes" className="mt-2 inline-block font-semibold underline">
                Revisar y aprobar
              </Link>
            )}
          </div>
        )}
      </div>

      <div className="border-t border-arena bg-marmol/60 p-4">
        <div className="space-y-0.5 text-sm">
          <div className="flex justify-between">
            <span className="text-humo">Subtotal</span>
            <span>{cop(pedido.subtotal)}</span>
          </div>
          {(pedido.descuento_promo ?? 0) > 0 && (
            <div className="flex justify-between text-ok">
              <span>Promoción · {pedido.promo_detalle}</span>
              <span>-{cop(pedido.descuento_promo ?? 0)}</span>
            </div>
          )}
          {pedido.descuento - (pedido.descuento_promo ?? 0) > 0 && (
            <div className="flex justify-between text-ok">
              <span>Descuento · {pedido.descuento_motivo}</span>
              <span>-{cop(pedido.descuento - (pedido.descuento_promo ?? 0))}</span>
            </div>
          )}
          {pedido.costo_domicilio > 0 && (
            <div className="flex justify-between">
              <span className="text-humo">Domicilio</span>
              <span>{cop(pedido.costo_domicilio)}</span>
            </div>
          )}
          <div className="flex justify-between pt-1 text-xl font-bold">
            <span>Total</span>
            <span>{cop(pedido.total)}</span>
          </div>
        </div>

        {abierto ? (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {puedeCobrar && (
              <Boton
                variante="ok"
                tamano="lg"
                className="col-span-2"
                disabled={!activos.length || borrador.length > 0 || pendientes.length > 0}
                onClick={() => setModal("cobrar")}
              >
                Cobrar {cop(pedido.total)}
              </Boton>
            )}
            <Boton
              variante="secundario"
              disabled={!activos.length}
              onClick={() =>
                imprimirHTML(
                  htmlPrecuenta(pedido, items, destino, config.propina_sugerida, {
                    enc: encabezadoDe(parametros),
                    mesero: pedido.mesero_id ? personal[pedido.mesero_id]?.nombre : undefined,
                    usuario: perfil.nombre,
                  }),
                )
              }
            >
              Precuenta
            </Boton>
            {pedido.estado === "abierto" && pedido.canal !== "mesa" ? (
              <Boton variante="secundario" onClick={() => marcar("listo")}>
                Marcar listo
              </Boton>
            ) : pedido.estado === "listo" ? (
              <Boton variante="secundario" onClick={() => marcar("abierto")}>
                Volver a abierto
              </Boton>
            ) : (
              <Boton variante="secundario" disabled={!activos.length} onClick={() => setModal("descuento")}>
                Descuento
              </Boton>
            )}
            <details className="col-span-2">
              <summary className="cursor-pointer list-none rounded-xl py-2 text-center text-sm font-semibold text-humo hover:bg-black/5">
                Más opciones
              </summary>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {pedido.canal !== "mesa" && (
                  <Boton variante="secundario" disabled={!activos.length} onClick={() => setModal("descuento")}>
                    Descuento
                  </Boton>
                )}
                {pedido.canal === "mesa" && (
                  <>
                    <Boton variante="secundario" onClick={() => setModal("mover")}>
                      Cambiar de mesa
                    </Boton>
                    <Boton variante="secundario" disabled={activos.length < 1 || borrador.length > 0} onClick={() => setModal("separar")}>
                      Separar cuenta
                    </Boton>
                    <Boton variante="secundario" onClick={() => setModal("unir")}>
                      Unir cuentas
                    </Boton>
                    <Boton variante="secundario" onClick={() => setModal("personas")}>
                      Personas{pedido.personas ? ` · ${pedido.personas}` : ""}
                    </Boton>
                  </>
                )}
                {pedido.tipo_entrega === "domicilio" && pedido.estado !== "en_camino" && (
                  <Boton variante="secundario" onClick={() => marcar("en_camino")}>
                    Salió a domicilio
                  </Boton>
                )}
                {pedido.canal === "app" && (
                  <Boton variante="secundario" onClick={() => setModal("chat")}>
                    Chat con cliente
                  </Boton>
                )}
                <Boton variante="secundario" disabled={!comandas.length} onClick={() => setModal("comandas")}>
                  Comandas ({comandas.length})
                </Boton>
                <Boton variante="secundario" className="text-peligro" onClick={() => setModal("anular")}>
                  Anular cuenta
                </Boton>
              </div>
            </details>
          </div>
        ) : (
          <div className="mt-3 rounded-xl bg-white p-3 text-center text-sm">
            {pedido.pagado ? "Este pedido ya fue cobrado." : `Pedido ${NOMBRE_ESTADO[pedido.estado].toLowerCase()}.`}
            {pedido.motivo_anulacion ? ` Motivo: ${pedido.motivo_anulacion}` : ""}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-60px)] flex-col">
      <div className="flex min-h-0 flex-1">
        {abierto && (
          <div className={`min-w-0 flex-1 ${vista === "carta" ? "flex" : "hidden"} flex-col lg:flex`}>
            <CartaPOS
              categorias={categorias}
              productos={productos}
              promos={pedido.canal === "rappi" || pedido.canal === "didi" ? {} : promos}
              preparaciones={preparaciones}
              alAgregar={agregar}
              plataforma={pedido.canal === "rappi" || pedido.canal === "didi" ? NOMBRE_CANAL[pedido.canal] : undefined}
              ofertas={ofertas}
            />
          </div>
        )}
        <div
          className={`w-full border-l border-arena lg:max-w-md ${vista === "cuenta" || !abierto ? "flex" : "hidden"} flex-col lg:flex ${
            !abierto ? "mx-auto" : ""
          }`}
        >
          {panelCuenta}
        </div>
      </div>

      {abierto && (
        <div className="grid grid-cols-2 gap-2 border-t border-arena bg-white p-2 lg:hidden">
          <button
            onClick={() => setVista("carta")}
            className={`rounded-xl py-3 font-semibold ${vista === "carta" ? "bg-tinta text-white" : "bg-marmol"}`}
          >
            Carta
          </button>
          <button
            onClick={() => setVista("cuenta")}
            className={`rounded-xl py-3 font-semibold ${vista === "cuenta" ? "bg-tinta text-white" : "bg-marmol"}`}
          >
            Cuenta {borrador.length ? `· ${borrador.reduce((a, l) => a + l.cantidad, 0)} por enviar` : `· ${cop(pedido.total)}`}
          </button>
        </div>
      )}

      {modal === "cobrar" && (
        <ModalCobrar
          abierto
          alCerrar={() => setModal(null)}
          pedido={pedido}
          items={items}
          destino={destino}
          propinaSugerida={config.propina_sugerida}
          supabase={supabase}
          alCobrar={() => {
            setModal(null);
            recargarPOS();
            router.push(pedido.canal === "app" ? "/pos/domicilios" : "/pos");
          }}
        />
      )}

      <ModalAnularItem
        item={anularItem}
        alCerrar={() => setAnularItem(null)}
        esAdmin={esAdmin}
        alEnviar={async (motivo, cantidad) => {
          const { error } = await supabase.rpc("solicitar_anulacion_item", {
            p_item_id: anularItem!.id,
            p_motivo: motivo,
            p_cantidad: cantidad,
          });
          if (error) return avisar(mensajeError(error), "error");
          avisar(esAdmin ? "Producto anulado" : "Solicitud enviada. Un administrador debe aprobarla");
          setAnularItem(null);
          cargar();
        }}
      />

      <ModalCortesia
        item={cortesiaItem}
        alCerrar={() => setCortesiaItem(null)}
        directo={puedeCobrar}
        alEnviar={async (motivo, cantidad) => {
          const { error } = await supabase.rpc("solicitar_cortesia", {
            p_item_id: cortesiaItem!.id,
            p_motivo: motivo,
            p_cantidad: cantidad,
          });
          if (error) return avisar(mensajeError(error), "error");
          avisar(puedeCobrar ? "Cortesía aplicada" : "Cortesía enviada. Caja debe aprobarla");
          setCortesiaItem(null);
          cargar();
        }}
      />

      {modal === "separar" && (
        <ModalSeparar
          items={activos.filter((i) => i.estado === "activo")}
          alCerrar={() => setModal(null)}
          alEnviar={async (sel) => {
            const { data, error } = await supabase.rpc("separar_cuenta", { p_pedido_id: pedidoId, p_items: sel });
            if (error) return avisar(mensajeError(error), "error");
            setModal(null);
            avisar("Cuenta separada");
            recargarPOS();
            router.push(`/pos/pedido/${data}`);
          }}
        />
      )}

      <Modal abierto={modal === "unir"} alCerrar={() => setModal(null)} titulo="Unir cuentas">
        <p className="mb-3 text-sm text-humo">
          Los productos de esta cuenta pasan a la que elijas y esta queda cerrada. Sirve para mesas que se juntan o para devolver una
          cuenta separada.
        </p>
        <UnirCuentas
          supabase={supabase}
          pedidoId={pedidoId}
          mesas={mesas}
          alUnir={async (destino) => {
            const { error } = await supabase.rpc("unir_cuentas", { p_origen: pedidoId, p_destino: destino });
            if (error) return avisar(mensajeError(error), "error");
            setModal(null);
            avisar(`Unida a la cuenta ${destino}`);
            recargarPOS();
            router.push(`/pos/pedido/${destino}`);
          }}
        />
      </Modal>

      <Modal abierto={modal === "personas"} alCerrar={() => setModal(null)} titulo="Número de personas">
        <div className="grid grid-cols-5 gap-2">
          {Array.from({ length: 15 }, (_, n) => n + 1).map((n) => (
            <Boton
              key={n}
              variante={pedido.personas === n ? "oro" : "secundario"}
              onClick={async () => {
                const { error } = await supabase.rpc("cambiar_personas", { p_pedido_id: pedidoId, p_personas: n });
                if (error) return avisar(mensajeError(error), "error");
                setModal(null);
                cargar();
              }}
            >
              {n}
            </Boton>
          ))}
        </div>
      </Modal>

      <ModalMotivo
        abierto={modal === "anular"}
        alCerrar={() => setModal(null)}
        titulo="Anular toda la cuenta"
        texto={
          activos.length
            ? esAdmin
              ? "La cuenta se anula de inmediato y queda registrada en la auditoría."
              : "Un administrador o el dueño debe aprobar la anulación."
            : "La cuenta está vacía, se cierra sin aprobación."
        }
        boton="Anular cuenta"
        alEnviar={async (motivo) => {
          const { data, error } = await supabase.rpc("solicitar_anulacion_pedido", { p_pedido_id: pedidoId, p_motivo: motivo });
          if (error) return avisar(mensajeError(error), "error");
          setModal(null);
          if (data === null || esAdmin) {
            avisar("Cuenta anulada");
            recargarPOS();
            router.push("/pos");
          } else {
            avisar("Solicitud enviada para aprobación");
            cargar();
          }
        }}
      />

      <ModalDescuento
        abierto={modal === "descuento"}
        alCerrar={() => setModal(null)}
        subtotal={pedido.subtotal}
        directo={puedeCobrar}
        alEnviar={async (monto, motivo) => {
          const { error } = await supabase.rpc("solicitar_descuento", { p_pedido_id: pedidoId, p_monto: monto, p_motivo: motivo });
          if (error) return avisar(mensajeError(error), "error");
          setModal(null);
          avisar(puedeCobrar ? "Descuento aplicado" : "Descuento enviado a caja para aprobación");
          cargar();
        }}
      />

      <Modal abierto={modal === "mover"} alCerrar={() => setModal(null)} titulo="Cambiar de mesa">
        <div className="grid grid-cols-3 gap-2">
          {mesas
            .filter((m) => m.tipo === "mesa" && m.id !== pedido.mesa_id)
            .map((m) => (
              <Boton
                key={m.id}
                variante="secundario"
                onClick={async () => {
                  const { error } = await supabase.rpc("mover_pedido", { p_pedido_id: pedidoId, p_mesa_id: m.id });
                  if (error) return avisar(mensajeError(error), "error");
                  avisar(`Cuenta movida a ${m.nombre}`);
                  setModal(null);
                  cargar();
                  recargarPOS();
                }}
              >
                {m.nombre}
              </Boton>
            ))}
        </div>
      </Modal>

      <Modal abierto={modal === "comandas"} alCerrar={() => setModal(null)} titulo="Comandas enviadas">
        <ul className="space-y-2">
          {comandas.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2 rounded-xl bg-marmol p-3">
              <div className="text-sm">
                <p className="font-semibold">
                  {c.tipo === "anulacion" ? "Anulación" : "Comanda"} {c.id} · {hora(c.created_at)}
                </p>
                <p className="text-xs text-humo">
                  {c.detalle.items?.map((i) => `${i.cantidad} ${i.nombre}`).join(", ")}
                </p>
                <p className="text-xs">{c.impresa_at ? `Impresa ${hora(c.impresa_at)}` : "Esperando impresora"}</p>
              </div>
              <Boton
                variante="secundario"
                tamano="sm"
                onClick={async () => {
                  await supabase.rpc("registrar_reimpresion", { p_comanda_id: c.id });
                  imprimirHTML(htmlComanda(c, true));
                }}
              >
                Reimprimir
              </Boton>
            </li>
          ))}
        </ul>
      </Modal>

      <Modal abierto={modal === "chat"} alCerrar={() => setModal(null)} titulo={`Chat · ${pedido.cliente_nombre ?? ""}`}>
        <ChatPedido supabase={supabase} pedidoId={pedidoId} soyCliente={false} miId={perfil.id} />
      </Modal>
    </div>
  );
}

function ModalAnularItem({
  item,
  alCerrar,
  alEnviar,
  esAdmin,
}: {
  item: PedidoItem | null;
  alCerrar: () => void;
  alEnviar: (motivo: string, cantidad: number) => Promise<void>;
  esAdmin: boolean;
}) {
  const [motivo, setMotivo] = useState("");
  const [cantidad, setCantidad] = useState(1);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMotivo("");
    setCantidad(item?.cantidad ?? 1);
  }, [item]);
  const motivosRapidos = ["El cliente cambió de opinión", "Se tomó mal el pedido", "Producto agotado", "Demora en cocina"];
  return (
    <Modal abierto={!!item} alCerrar={alCerrar} titulo={`Anular ${item?.nombre ?? ""}`}>
      {item && (
        <div className="space-y-3">
          <p className="text-sm text-humo">
            {esAdmin
              ? "Como administrador la anulación se aplica de inmediato y queda en la auditoría."
              : "La anulación queda pendiente hasta que un administrador o el dueño la apruebe."}
            {item.comanda_id ? " Este producto ya se envió a cocina, se imprimirá un aviso de anulación." : ""}
          </p>
          {item.cantidad > 1 && (
            <div className="flex items-center gap-3">
              <span className="text-sm">Cantidad a anular</span>
              <button className="h-9 w-9 rounded-full bg-marmol" onClick={() => setCantidad((c) => Math.max(1, c - 1))}>
                −
              </button>
              <span className="font-bold">{cantidad}</span>
              <button className="h-9 w-9 rounded-full bg-marmol" onClick={() => setCantidad((c) => Math.min(item.cantidad, c + 1))}>
                +
              </button>
              <span className="text-sm text-humo">de {item.cantidad}</span>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {motivosRapidos.map((m) => (
              <button key={m} onClick={() => setMotivo(m)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${motivo === m ? "bg-tinta text-white" : "bg-marmol"}`}>
                {m}
              </button>
            ))}
          </div>
          <AreaTexto etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <Boton
            variante="peligro"
            tamano="lg"
            className="w-full"
            disabled={motivo.trim().length < 3}
            cargando={enviando}
            onClick={async () => {
              setEnviando(true);
              await alEnviar(motivo, cantidad);
              setEnviando(false);
            }}
          >
            {esAdmin ? "Anular" : "Solicitar anulación"}
          </Boton>
        </div>
      )}
    </Modal>
  );
}

function ModalMotivo({
  abierto,
  alCerrar,
  titulo,
  texto,
  boton,
  alEnviar,
}: {
  abierto: boolean;
  alCerrar: () => void;
  titulo: string;
  texto: string;
  boton: string;
  alEnviar: (motivo: string) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo={titulo}>
      <p className="mb-3 text-sm text-humo">{texto}</p>
      <AreaTexto etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      <Boton
        variante="peligro"
        tamano="lg"
        className="mt-4 w-full"
        disabled={motivo.trim().length < 3}
        cargando={enviando}
        onClick={async () => {
          setEnviando(true);
          await alEnviar(motivo);
          setEnviando(false);
          setMotivo("");
        }}
      >
        {boton}
      </Boton>
    </Modal>
  );
}

function ModalDescuento({
  abierto,
  alCerrar,
  subtotal,
  directo,
  alEnviar,
}: {
  abierto: boolean;
  alCerrar: () => void;
  subtotal: number;
  directo: boolean;
  alEnviar: (monto: number, motivo: string) => Promise<void>;
}) {
  const [porcentaje, setPorcentaje] = useState<number | null>(10);
  const [monto, setMonto] = useState(0);
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const valor = porcentaje !== null ? Math.round((subtotal * porcentaje) / 100) : monto;
  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo="Descuento">
      <p className="mb-3 text-sm text-humo">
        {directo ? "Se aplica de inmediato y queda en la auditoría." : "Caja debe aprobarlo antes de cobrar."}
      </p>
      <div className="grid grid-cols-4 gap-2">
        {[5, 10, 15, 20].map((p) => (
          <button
            key={p}
            onClick={() => setPorcentaje(p)}
            className={`rounded-xl py-2.5 font-semibold ${porcentaje === p ? "bg-tinta text-white" : "bg-marmol"}`}
          >
            {p}%
          </button>
        ))}
      </div>
      <Campo
        className="mt-3"
        etiqueta="O un valor fijo"
        type="number"
        inputMode="numeric"
        value={porcentaje === null ? monto || "" : ""}
        onChange={(e) => {
          setPorcentaje(null);
          setMonto(Number(e.target.value) || 0);
        }}
      />
      <AreaTexto className="mt-3" etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      <Boton
        variante="oro"
        tamano="lg"
        className="mt-4 w-full"
        disabled={motivo.trim().length < 3 || valor <= 0 || valor > subtotal}
        cargando={enviando}
        onClick={async () => {
          setEnviando(true);
          await alEnviar(valor, motivo);
          setEnviando(false);
          setMotivo("");
        }}
      >
        {directo ? "Aplicar" : "Solicitar"} descuento de {cop(valor)}
      </Boton>
    </Modal>
  );
}

function ModalCortesia({
  item,
  alCerrar,
  alEnviar,
  directo,
}: {
  item: PedidoItem | null;
  alCerrar: () => void;
  alEnviar: (motivo: string, cantidad: number) => Promise<void>;
  directo: boolean;
}) {
  const [motivo, setMotivo] = useState("");
  const [cantidad, setCantidad] = useState(1);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMotivo("");
    setCantidad(item?.cantidad ?? 1);
  }, [item]);
  const motivosRapidos = ["Cumpleaños", "Cliente frecuente", "Compensación por demora", "Invitación de la casa"];
  return (
    <Modal abierto={!!item} alCerrar={alCerrar} titulo={`Cortesía · ${item?.nombre ?? ""}`}>
      {item && (
        <div className="space-y-3">
          <p className="text-sm text-humo">
            El producto queda en la cuenta en $0 y sale en el informe de cortesías.{" "}
            {directo ? "Se aplica de inmediato y queda en la auditoría." : "Caja debe aprobarla."}
          </p>
          {item.cantidad > 1 && (
            <div className="flex items-center gap-3">
              <span className="text-sm">Cantidad</span>
              <button className="h-9 w-9 rounded-full bg-marmol" onClick={() => setCantidad((c) => Math.max(1, c - 1))}>
                −
              </button>
              <span className="font-bold">{cantidad}</span>
              <button className="h-9 w-9 rounded-full bg-marmol" onClick={() => setCantidad((c) => Math.min(item.cantidad, c + 1))}>
                +
              </button>
              <span className="text-sm text-humo">de {item.cantidad}</span>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {motivosRapidos.map((m) => (
              <button key={m} onClick={() => setMotivo(m)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${motivo === m ? "bg-tinta text-white" : "bg-marmol"}`}>
                {m}
              </button>
            ))}
          </div>
          <AreaTexto etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <Boton
            variante="ok"
            tamano="lg"
            className="w-full"
            disabled={motivo.trim().length < 3}
            cargando={enviando}
            onClick={async () => {
              setEnviando(true);
              await alEnviar(motivo, cantidad);
              setEnviando(false);
            }}
          >
            {directo ? "Dar cortesía" : "Solicitar cortesía"} de {cop(item.precio_unitario * cantidad)}
          </Boton>
        </div>
      )}
    </Modal>
  );
}

function ModalSeparar({
  items,
  alCerrar,
  alEnviar,
}: {
  items: PedidoItem[];
  alCerrar: () => void;
  alEnviar: (sel: { id: number; cantidad: number }[]) => Promise<void>;
}) {
  const [sel, setSel] = useState<Record<number, number>>({});
  const [enviando, setEnviando] = useState(false);
  const elegidos = Object.entries(sel)
    .filter(([, c]) => c > 0)
    .map(([id, cantidad]) => ({ id: Number(id), cantidad }));
  const total = elegidos.reduce((a, e) => a + (items.find((i) => i.id === e.id)?.precio_unitario ?? 0) * e.cantidad, 0);
  const todo = items.every((i) => (sel[i.id] ?? 0) === i.cantidad);
  return (
    <Modal abierto alCerrar={alCerrar} titulo="Separar cuenta">
      <p className="mb-3 text-sm text-humo">
        Elige lo que va en la cuenta nueva. Queda en la misma mesa y se cobra aparte. Los productos ya enviados no se vuelven a
        imprimir en cocina.
      </p>
      <ul className="divide-y divide-arena">
        {items.map((i) => {
          const c = sel[i.id] ?? 0;
          const poner = (n: number) => setSel((x) => ({ ...x, [i.id]: Math.max(0, Math.min(i.cantidad, n)) }));
          return (
            <li key={i.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{i.nombre}</p>
                <p className="text-xs text-humo">
                  {i.cantidad} en la cuenta · {cop(i.precio_unitario)} c/u
                </p>
              </div>
              <button className="h-8 w-8 rounded-full bg-marmol" onClick={() => poner(c - 1)}>
                −
              </button>
              <span className="w-5 text-center font-bold">{c}</span>
              <button className="h-8 w-8 rounded-full bg-marmol" onClick={() => poner(c + 1)}>
                +
              </button>
            </li>
          );
        })}
      </ul>
      {todo && <p className="mt-2 text-sm text-alerta">La cuenta original no puede quedar vacía.</p>}
      <Boton
        variante="oro"
        tamano="lg"
        className="mt-4 w-full"
        disabled={!elegidos.length || todo}
        cargando={enviando}
        onClick={async () => {
          setEnviando(true);
          await alEnviar(elegidos);
          setEnviando(false);
        }}
      >
        Crear cuenta nueva · {cop(total)}
      </Boton>
    </Modal>
  );
}

function UnirCuentas({
  supabase,
  pedidoId,
  mesas,
  alUnir,
}: {
  supabase: ReturnType<typeof usePersonal>["supabase"];
  pedidoId: number;
  mesas: { id: number; nombre: string }[];
  alUnir: (destino: number) => Promise<void>;
}) {
  const [cuentas, setCuentas] = useState<Pedido[] | null>(null);
  const [enviando, setEnviando] = useState<number | null>(null);
  useEffect(() => {
    supabase
      .from("pedidos")
      .select("*")
      .eq("canal", "mesa")
      .in("estado", ["abierto", "listo"])
      .eq("pagado", false)
      .order("id")
      .then(({ data }) => setCuentas(((data as Pedido[]) ?? []).filter((p) => p.id !== pedidoId)));
  }, [supabase, pedidoId]);
  if (!cuentas) return <Cargando />;
  if (!cuentas.length) return <p className="text-sm text-humo">No hay otras cuentas de mesa abiertas.</p>;
  return (
    <ul className="space-y-2">
      {cuentas.map((c) => (
        <li key={c.id}>
          <Boton
            variante="secundario"
            className="w-full justify-between"
            cargando={enviando === c.id}
            onClick={async () => {
              setEnviando(c.id);
              await alUnir(c.id);
              setEnviando(null);
            }}
          >
            <span>
              {mesas.find((m) => m.id === c.mesa_id)?.nombre ?? "Mesa"} · cuenta {c.id}
              {c.cuenta_padre ? " separada" : ""}
            </span>
            <span>{cop(c.total)}</span>
          </Boton>
        </li>
      ))}
    </ul>
  );
}
