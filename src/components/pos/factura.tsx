"use client";

import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { avisar } from "@/components/avisos";
import { AreaTexto, Boton, Campo, Cargando, Modal, Selector } from "@/components/ui";
import { cop, NOMBRE_METODO } from "@/lib/formato";
import { htmlFactura, imprimirHTML } from "@/lib/impresion";
import { mensajeError } from "@/lib/supabase";
import type { Configuracion, MetodoPago, Pedido, PedidoItem } from "@/lib/tipos";

const METODOS: MetodoPago[] = ["efectivo", "tarjeta", "transferencia", "nequi", "wompi"];

// Prefactura del domicilio. Sale junto con la comanda cuando el pedido se
// manda a cocina: con el pago por delante o cuando paga al recibir
export async function imprimirPrefacturaDomicilio(supabase: SupabaseClient, pedidoId: number, config: Configuracion) {
  const [p, i] = await Promise.all([
    supabase.from("pedidos").select("*").eq("id", pedidoId).single(),
    supabase.from("pedido_items").select("*").eq("pedido_id", pedidoId).order("id"),
  ]);
  const pedido = p.data as Pedido | null;
  if (!pedido) return avisar("No se encontró el pedido", "error");
  let barrio: string | null = pedido.barrio ?? null;
  if (!barrio && pedido.zona_id) {
    const z = await supabase.from("zonas_domicilio").select("nombre").eq("id", pedido.zona_id).maybeSingle();
    barrio = (z.data as { nombre: string } | null)?.nombre ?? null;
  }
  const { error } = await supabase.rpc("registrar_factura", { p_pedido_id: pedidoId });
  if (error) return avisar(mensajeError(error), "error");
  await imprimirHTML(
    htmlFactura(pedido, ((i.data as PedidoItem[]) ?? []).filter((x) => x.estado !== "anulado"), {
      barrio,
      negocio: config.nombre_negocio,
      telefono: config.telefono,
      direccionLocal: config.direccion,
    }),
  );
}

// Vista previa de la prefactura del pedido. Se revisa, se corrige y se imprime
// las veces que haga falta sin cerrar ni cobrar el pedido.
export function ModalFactura({
  supabase,
  pedidoId,
  config,
  esAdmin,
  alCerrar,
  alCambiar,
}: {
  supabase: SupabaseClient;
  pedidoId: number | null;
  config: Configuracion;
  esAdmin: boolean;
  alCerrar: () => void;
  alCambiar?: () => void;
}) {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [items, setItems] = useState<PedidoItem[]>([]);
  const [barrio, setBarrio] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [imprimiendo, setImprimiendo] = useState(false);

  const cargar = useCallback(async () => {
    if (!pedidoId) return;
    const [p, i] = await Promise.all([
      supabase.from("pedidos").select("*").eq("id", pedidoId).single(),
      supabase.from("pedido_items").select("*").eq("pedido_id", pedidoId).order("id"),
    ]);
    const ped = p.data as Pedido;
    setPedido(ped);
    setItems((i.data as PedidoItem[]) ?? []);
    if (ped?.barrio) setBarrio(ped.barrio);
    else if (ped?.zona_id) {
      const z = await supabase.from("zonas_domicilio").select("nombre").eq("id", ped.zona_id).maybeSingle();
      setBarrio((z.data as { nombre: string } | null)?.nombre ?? null);
    } else setBarrio(null);
  }, [supabase, pedidoId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEditando(false);
    cargar();
  }, [cargar]);

  if (!pedidoId) return null;

  const extra = { barrio, negocio: config.nombre_negocio, telefono: config.telefono, direccionLocal: config.direccion };

  async function imprimir() {
    if (!pedido) return;
    setImprimiendo(true);
    const { error } = await supabase.rpc("registrar_factura", { p_pedido_id: pedido.id });
    if (error) {
      setImprimiendo(false);
      return avisar(mensajeError(error), "error");
    }
    await imprimirHTML(htmlFactura(pedido, items, extra));
    setImprimiendo(false);
    avisar("Prefactura enviada a la impresora");
    cargar();
    alCambiar?.();
  }

  return (
    <Modal abierto alCerrar={alCerrar} titulo={`Prefactura del pedido #${pedidoId}`} ancho="max-w-3xl">
      {!pedido ? (
        <Cargando />
      ) : editando ? (
        <EditarFactura
          supabase={supabase}
          pedido={pedido}
          esAdmin={esAdmin}
          alTerminar={(cambio) => {
            setEditando(false);
            if (cambio) {
              cargar();
              alCambiar?.();
            }
          }}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]">
          <div className="rounded-2xl bg-marmol p-3">
            <iframe
              title="Vista previa de la prefactura"
              srcDoc={htmlFactura(pedido, items, { ...extra, borrador: true })}
              className="mx-auto h-[60vh] w-full max-w-[320px] rounded-lg bg-white shadow"
            />
          </div>
          <div className="space-y-3">
            <p className="text-sm text-humo">
              Revisa que los platos, la dirección y el total estén bien antes de entregarla. Corregir no cierra el pedido.
            </p>
            <div className="rounded-2xl border border-arena p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-humo">Total</span>
                <span className="text-lg font-bold">{cop(pedido.total)}</span>
              </div>
              <p className="mt-1 text-xs text-humo">
                {pedido.facturas_impresas ? `Impresa ${pedido.facturas_impresas} ${pedido.facturas_impresas === 1 ? "vez" : "veces"}` : "Aún no se ha impreso"}
              </p>
            </div>
            <Boton variante="oro" tamano="lg" className="w-full" cargando={imprimiendo} onClick={imprimir}>
              {pedido.facturas_impresas ? "Imprimir de nuevo" : "Imprimir prefactura"}
            </Boton>
            <Boton variante="secundario" className="w-full" onClick={() => setEditando(true)} disabled={["cerrado", "anulado", "rechazado"].includes(pedido.estado)}>
              Corregir datos
            </Boton>
            <p className="text-xs text-humo">Para quitar o cambiar platos usa Ver detalle. Las anulaciones necesitan aprobación.</p>
            <Boton variante="fantasma" className="w-full" onClick={alCerrar}>
              Listo
            </Boton>
          </div>
        </div>
      )}
    </Modal>
  );
}

function EditarFactura({
  supabase,
  pedido,
  esAdmin,
  alTerminar,
}: {
  supabase: SupabaseClient;
  pedido: Pedido;
  esAdmin: boolean;
  alTerminar: (cambio: boolean) => void;
}) {
  const [d, setD] = useState({
    nombre: pedido.cliente_nombre ?? "",
    telefono: pedido.cliente_telefono ?? "",
    direccion: pedido.direccion ?? "",
    detalle: pedido.detalle_direccion ?? "",
    referencia: pedido.referencia_direccion ?? "",
    metodo: (pedido.metodo_pago_previsto ?? "efectivo") as MetodoPago,
    pagaCon: pedido.paga_con ?? ("" as number | ""),
    notas: pedido.notas ?? "",
  });
  const [costo, setCosto] = useState<number | "">(pedido.costo_domicilio);
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const esDomicilio = pedido.tipo_entrega === "domicilio";
  const cambiaCosto = esDomicilio && costo !== "" && costo !== pedido.costo_domicilio;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true);
    const { error } = await supabase.rpc("editar_datos_factura", {
      p_pedido_id: pedido.id,
      p_nombre: d.nombre,
      p_telefono: d.telefono,
      p_direccion: d.direccion,
      p_detalle_direccion: d.detalle,
      p_referencia: d.referencia,
      p_metodo_pago: d.metodo,
      p_paga_con: d.metodo === "efectivo" && d.pagaCon ? d.pagaCon : null,
      p_notas: d.notas,
    });
    if (error) {
      setGuardando(false);
      return avisar(mensajeError(error), "error");
    }
    if (cambiaCosto) {
      const r = await supabase.rpc("cambiar_costo_domicilio", { p_pedido_id: pedido.id, p_costo: costo, p_motivo: motivo });
      if (r.error) {
        setGuardando(false);
        return avisar(mensajeError(r.error), "error");
      }
    }
    setGuardando(false);
    avisar("Prefactura corregida. Revisa la vista previa");
    alTerminar(true);
  }

  return (
    <form onSubmit={guardar} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta="Nombre del cliente" value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} required minLength={2} />
        <Campo etiqueta="Celular" type="tel" value={d.telefono} onChange={(e) => setD({ ...d, telefono: e.target.value })} />
        {esDomicilio && (
          <>
            <Campo className="sm:col-span-2" etiqueta="Dirección" value={d.direccion} onChange={(e) => setD({ ...d, direccion: e.target.value })} />
            <Campo etiqueta="Edificio, torre o apartamento" value={d.detalle} onChange={(e) => setD({ ...d, detalle: e.target.value })} />
            <Campo etiqueta="Indicaciones para el domiciliario" value={d.referencia} onChange={(e) => setD({ ...d, referencia: e.target.value })} />
          </>
        )}
        <Selector etiqueta="Forma de pago" value={d.metodo} onChange={(e) => setD({ ...d, metodo: e.target.value as MetodoPago })}>
          {METODOS.map((m) => (
            <option key={m} value={m}>
              {NOMBRE_METODO[m]}
            </option>
          ))}
        </Selector>
        {d.metodo === "efectivo" && (
          <Campo
            etiqueta="Paga con"
            type="number"
            inputMode="numeric"
            value={d.pagaCon}
            onChange={(e) => setD({ ...d, pagaCon: e.target.value === "" ? "" : Number(e.target.value) })}
          />
        )}
      </div>
      <AreaTexto etiqueta="Nota del pedido" value={d.notas} onChange={(e) => setD({ ...d, notas: e.target.value })} />

      {esDomicilio && (
        <div className="rounded-2xl bg-marmol p-3">
          <Campo
            etiqueta="Valor del domicilio"
            type="number"
            inputMode="numeric"
            value={costo}
            disabled={!esAdmin}
            onChange={(e) => setCosto(e.target.value === "" ? "" : Number(e.target.value))}
            ayuda={esAdmin ? "Cambiarlo queda en la auditoría con el motivo" : "Solo caja puede cambiar este valor"}
          />
          {cambiaCosto && <Campo className="mt-2" etiqueta="Motivo del cambio" value={motivo} onChange={(e) => setMotivo(e.target.value)} required minLength={3} />}
        </div>
      )}

      <div className="flex gap-2">
        <Boton type="button" variante="secundario" className="flex-1" onClick={() => alTerminar(false)}>
          Volver
        </Boton>
        <Boton type="submit" variante="primario" className="flex-1" cargando={guardando}>
          Guardar y ver
        </Boton>
      </div>
    </form>
  );
}
