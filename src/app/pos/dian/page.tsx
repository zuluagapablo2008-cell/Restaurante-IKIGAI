"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { Dato, Encabezado, SinPermiso } from "@/components/pos/menu-caja";
import { Boton, Insignia, Modal, Tarjeta, Vacio } from "@/components/ui";
import { fechaHora, NOMBRE_CANAL } from "@/lib/formato";
import { encabezadoDe, htmlRecibo, imprimirHTML } from "@/lib/impresion";
import type { Mesa, MetodoPago, Pedido, PedidoItem, Tercero } from "@/lib/tipos";
import { NOMBRE_DOCUMENTO, type TipoDocumento } from "@/lib/dian";
import { dispararEnvioDian, facturaDePedido } from "@/lib/dian-cliente";
import { useTiempoReal } from "@/lib/hooks";
import { mensajeError } from "@/lib/supabase";

interface DocumentoElectronico {
  id: number;
  pedido_id: number | null;
  devolucion_id: number | null;
  tipo: TipoDocumento;
  prefijo: string | null;
  numero: number | null;
  estado: "pendiente" | "enviado" | "aceptado" | "rechazado" | "error";
  proveedor: string | null;
  ambiente: string | null;
  cufe: string | null;
  qr: string | null;
  mensaje: string | null;
  respuesta: unknown;
  intentos: number;
  created_at: string;
  updated_at: string;
}

const COLOR = { pendiente: "gris", enviado: "oro", aceptado: "ok", rechazado: "peligro", error: "alerta" } as const;
const ESTADOS = ["todos", "pendiente", "enviado", "aceptado", "rechazado", "error"] as const;

export default function PaginaDian() {
  const { supabase, puedeCobrar } = usePersonal();
  const { parametros, formasPago } = useDatosPOS();
  const fe = (parametros.facturacion_electronica ?? {}) as { activa?: boolean; proveedor?: string; ambiente?: string };
  const [docs, setDocs] = useState<DocumentoElectronico[]>([]);
  const [filtro, setFiltro] = useState<(typeof ESTADOS)[number]>("todos");
  const [enviando, setEnviando] = useState(false);
  const [ver, setVer] = useState<DocumentoElectronico | null>(null);

  const cargar = useCallback(async () => {
    const { data } = await supabase.from("documentos_electronicos").select("*").order("id", { ascending: false }).limit(200);
    setDocs((data as DocumentoElectronico[]) ?? []);
  }, [supabase]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["documentos_electronicos"], cargar);

  if (!puedeCobrar) return <SinPermiso />;

  // Reimprime la factura de una venta con su CUFE y su QR
  async function imprimirFactura(d: DocumentoElectronico) {
    if (!d.pedido_id) return;
    const [p, it, pg] = await Promise.all([
      supabase.from("pedidos").select("*").eq("id", d.pedido_id).single(),
      supabase.from("pedido_items").select("*").eq("pedido_id", d.pedido_id).neq("estado", "anulado").order("id"),
      supabase.from("pagos").select("metodo, monto").eq("pedido_id", d.pedido_id).order("id"),
    ]);
    const pedido = p.data as (Pedido & { tercero_id?: number | null; resolucion_id?: number | null }) | null;
    if (!pedido) return avisar("No se encontró la venta", "error");
    const [mesa, tercero, res, fe] = await Promise.all([
      pedido.mesa_id ? supabase.from("mesas").select("*").eq("id", pedido.mesa_id).maybeSingle() : Promise.resolve({ data: null }),
      pedido.tercero_id ? supabase.from("terceros").select("*").eq("id", pedido.tercero_id).maybeSingle() : Promise.resolve({ data: null }),
      pedido.resolucion_id ? supabase.from("resoluciones").select("numero").eq("id", pedido.resolucion_id).maybeSingle() : Promise.resolve({ data: null }),
      facturaDePedido(supabase, d.pedido_id),
    ]);
    const m = mesa.data as Mesa | null;
    const t = tercero.data as Tercero | null;
    const destino = pedido.canal === "mesa" ? (m?.nombre ?? "Mesa") : NOMBRE_CANAL[pedido.canal];
    imprimirHTML(
      htmlRecibo(pedido, (it.data as PedidoItem[]) ?? [], destino, (pg.data as { metodo: MetodoPago; monto: number }[]) ?? [], undefined, {
        enc: encabezadoDe(parametros),
        cliente: t && t.documento !== "222222222222" ? { nombre: t.nombre, documento: t.documento } : null,
        nombreMetodo: (x) => formasPago.find((f) => f.codigo === x)?.nombre ?? x,
        documento: "factura",
        factura: {
          resolucion: (res.data as { numero: string } | null)?.numero ?? null,
          prefijo: fe?.prefijo,
          numero: fe?.numero,
          cufe: fe?.cufe ?? null,
          qrSvg: fe?.qrSvg ?? null,
        },
      }),
    );
  }

  const cuenta = (e: string) => docs.filter((d) => d.estado === e).length;
  const lista = filtro === "todos" ? docs : docs.filter((d) => d.estado === filtro);

  async function enviarAhora() {
    setEnviando(true);
    const r = await dispararEnvioDian(supabase);
    setEnviando(false);
    if (!r) return avisar("Inicia sesión de nuevo", "error");
    if ("error" in r) return avisar(r.error, "error");
    avisar(r.procesados ? `${r.procesados} enviados, ${r.aceptados} aceptados` : "No había documentos pendientes");
    cargar();
  }

  async function reintentar(d: DocumentoElectronico) {
    const { error } = await supabase.rpc("reintentar_documento", { p_id: d.id });
    if (error) return avisar(mensajeError(error), "error");
    await enviarAhora();
  }

  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <Encabezado
        titulo="Documentos DIAN"
        texto="Cada venta con número de factura y cada devolución aprobada queda aquí. El servidor la manda al proveedor tecnológico, que la valida con la DIAN y devuelve el CUFE."
        volver={{ href: "/pos/informes", texto: "Informes" }}
      >
        <Boton variante="oro" cargando={enviando} onClick={enviarAhora}>
          Enviar pendientes ahora
        </Boton>
      </Encabezado>

      <Tarjeta className={`mb-5 p-4 ${fe.activa ? "" : "border-alerta/40 bg-alerta/5"}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-bold">
              {fe.activa ? "Facturación electrónica activa" : "Facturación electrónica apagada"}
              {fe.activa && (
                <span className="ml-2 align-middle">
                  <Insignia color={fe.proveedor === "http" ? "ok" : "alerta"}>{fe.proveedor === "http" ? "Proveedor real" : "Simulada"}</Insignia>{" "}
                  <Insignia>{fe.ambiente === "produccion" ? "Producción" : "Pruebas"}</Insignia>
                </span>
              )}
            </p>
            <p className="mt-1 text-sm text-humo">
              {fe.activa
                ? fe.proveedor === "http"
                  ? "Los documentos van al proveedor configurado en el servidor."
                  : "Se calcula un CUFE de prueba para revisar el flujo. Nada llega a la DIAN."
                : "Las ventas se numeran con la resolución pero no se mandan. Actívala en Parámetros cuando el proveedor esté listo."}
            </p>
          </div>
          {puedeCobrar && (
            <Link href="/pos/parametros/facturacion_electronica" className="text-sm font-semibold text-oro-oscuro hover:underline">
              Configurar
            </Link>
          )}
        </div>
      </Tarjeta>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Dato titulo="Aceptados" valor={cuenta("aceptado")} oscuro />
        <Dato titulo="Pendientes" valor={cuenta("pendiente")} />
        <Dato titulo="Enviados sin respuesta" valor={cuenta("enviado")} />
        <Dato titulo="Rechazados" valor={cuenta("rechazado")} alerta={cuenta("rechazado") > 0} />
        <Dato titulo="Con error" valor={cuenta("error")} alerta={cuenta("error") > 0} />
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {ESTADOS.map((e) => (
          <button
            key={e}
            onClick={() => setFiltro(e)}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold capitalize ${filtro === e ? "bg-tinta text-white" : "bg-white hover:bg-marmol"}`}
          >
            {e}
          </button>
        ))}
      </div>

      {lista.length === 0 ? (
        <Vacio titulo="No hay documentos" texto={fe.activa ? "Aparecen al cobrar con número de factura." : "Activa la facturación electrónica para empezar a enviarlos."} />
      ) : (
        <Tarjeta className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
              <tr>
                <th className="px-3 py-2">Documento</th>
                <th className="px-3 py-2">Número</th>
                <th className="px-3 py-2">Orden</th>
                <th className="px-3 py-2">Fecha</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2">Mensaje</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {lista.map((d) => (
                <tr key={d.id} className="border-t border-arena/60 align-top">
                  <td className="px-3 py-2">{NOMBRE_DOCUMENTO[d.tipo]}</td>
                  <td className="px-3 py-2 font-semibold">{d.tipo === "nota_credito" ? `NC${d.id}` : `${d.prefijo ?? ""}${d.numero ?? ""}`}</td>
                  <td className="px-3 py-2">{d.pedido_id ? `#${d.pedido_id}` : ""}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{fechaHora(d.created_at)}</td>
                  <td className="px-3 py-2">
                    <Insignia color={COLOR[d.estado]}>{d.estado}</Insignia>
                    {d.intentos > 1 && <span className="ml-1 text-xs text-humo">{d.intentos} intentos</span>}
                  </td>
                  <td className="max-w-xs px-3 py-2 text-xs text-humo">{d.mensaje}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <button className="text-sm font-semibold text-oro-oscuro hover:underline" onClick={() => setVer(d)}>
                      Ver
                    </button>
                    {["error", "rechazado", "enviado"].includes(d.estado) && (
                      <button className="ml-3 text-sm font-semibold text-oro-oscuro hover:underline" onClick={() => reintentar(d)}>
                        Reintentar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Tarjeta>
      )}

      <Modal abierto={!!ver} alCerrar={() => setVer(null)} titulo={ver ? NOMBRE_DOCUMENTO[ver.tipo] : ""} ancho="max-w-2xl">
        {ver && (
          <div className="space-y-3 text-sm">
            <p>
              <span className="text-humo">Estado </span>
              <Insignia color={COLOR[ver.estado]}>{ver.estado}</Insignia>
              <span className="ml-2 text-humo">Última actualización {fechaHora(ver.updated_at)}</span>
            </p>
            {ver.cufe && (
              <div>
                <p className="text-humo">CUFE o CUDE</p>
                <p className="break-all font-mono text-xs">{ver.cufe}</p>
              </div>
            )}
            {ver.qr && (
              <a href={ver.qr} target="_blank" rel="noreferrer" className="inline-block font-semibold text-oro-oscuro hover:underline">
                Consultar en el catálogo de la DIAN
              </a>
            )}
            {ver.mensaje && <p className="rounded-xl bg-marmol p-3">{ver.mensaje}</p>}
            {ver.tipo === "factura_electronica" && ver.pedido_id && (
              <Boton variante="secundario" onClick={() => imprimirFactura(ver)}>
                Imprimir factura{ver.cufe ? " con CUFE y QR" : ""}
              </Boton>
            )}
            {ver.respuesta != null && (
              <details>
                <summary className="cursor-pointer font-semibold">Datos enviados y respuesta del proveedor</summary>
                <pre className="mt-2 max-h-80 overflow-auto rounded-xl bg-tinta p-3 text-xs text-white">{JSON.stringify(ver.respuesta, null, 2)}</pre>
              </details>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
