"use client";

import { useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { avisar } from "@/components/avisos";
import { usePersonal } from "@/components/acceso-personal";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { faltanDatosFactura, SelectorTercero } from "@/components/pos/menu-caja";
import { Boton, Modal } from "@/components/ui";
import { cop, NOMBRE_METODO } from "@/lib/formato";
import { encabezadoDe, htmlRecibo, imprimirHTML, type DatosImpresion } from "@/lib/impresion";
import { dispararEnvioDian, facturaDePedido, type DatosFacturaElectronica } from "@/lib/dian-cliente";
import { mensajeError } from "@/lib/supabase";
import type { Bono, MetodoPago, Pedido, PedidoItem, Tercero } from "@/lib/tipos";

interface ResultadoCobro {
  factura_prefijo: string | null;
  factura_numero: number | null;
  tipo_documento: string | null;
  resolucion: string | null;
  presentes_propina: number;
}

interface FilaPago {
  metodo: MetodoPago;
  monto: number;
  referencia: string;
}

const METODOS_SALON: MetodoPago[] = ["efectivo", "tarjeta", "qr", "transferencia", "nequi"];

function metodoInicial(p: Pedido): MetodoPago {
  if (p.canal === "rappi") return "rappi";
  if (p.canal === "didi") return "didi";
  if (p.canal === "app" && p.metodo_pago_previsto) return p.metodo_pago_previsto;
  return "efectivo";
}

export function ModalCobrar({
  abierto,
  alCerrar,
  pedido,
  items,
  destino,
  propinaSugerida,
  supabase,
  alCobrar,
  imprimir = "prefactura",
  alPagar,
}: {
  // Se llama apenas queda registrado el pago, antes de esperar a la DIAN
  alPagar?: () => void;
  // En mesa la prefactura sale al pagar. En domicilio la prefactura ya
  // salió con la comanda, así que el cobro no imprime
  imprimir?: "prefactura" | "ninguno";
  abierto: boolean;
  alCerrar: () => void;
  pedido: Pedido;
  items: PedidoItem[];
  destino: string;
  propinaSugerida: number;
  supabase: SupabaseClient;
  alCobrar: () => void;
}) {
  const base = pedido.subtotal - pedido.descuento + pedido.costo_domicilio;
  const sugerida = Math.round(((pedido.subtotal - pedido.descuento) * propinaSugerida) / 100);
  const [modoPropina, setModoPropina] = useState<"no" | "sugerida" | "otra">("no");
  const [propinaOtra, setPropinaOtra] = useState(0);
  const [pagos, setPagos] = useState<FilaPago[]>([]);
  const [recibido, setRecibido] = useState<number | "">("");
  const [enviando, setEnviando] = useState(false);
  const [cobrado, setCobrado] = useState<{ pedido: Pedido; pagos: FilaPago[]; resultado: ResultadoCobro | null } | null>(null);
  const [tercero, setTercero] = useState<Tercero | null>(null);
  const [verTercero, setVerTercero] = useState(false);
  const [bonos, setBonos] = useState<Record<string, Bono | null>>({});
  // Anticipo que el cliente pagó al confirmar la cotización del evento
  const [anticipo, setAnticipo] = useState<Bono | null>(null);
  // Factura electrónica de la venta: null mientras la DIAN responde
  const [fe, setFe] = useState<DatosFacturaElectronica | null>(null);
  const [esperandoDian, setEsperandoDian] = useState(false);
  const { formasPago, parametros, personal } = useDatosPOS();
  const { perfil } = usePersonal();

  const datosImpresion: DatosImpresion = {
    enc: encabezadoDe(parametros),
    mesero: pedido.mesero_id ? personal[pedido.mesero_id]?.nombre : undefined,
    usuario: perfil.nombre,
    cliente: tercero ? { nombre: tercero.nombre, documento: tercero.documento } : null,
    nombreMetodo: (m) => formasPago.find((f) => f.codigo === m)?.nombre ?? NOMBRE_METODO[m] ?? m,
    factura: { resolucion: cobrado?.resultado?.resolucion ?? null, cufe: fe?.cufe ?? null, qrSvg: fe?.qrSvg ?? null },
  };
  const metodo0 = metodoInicial(pedido);
  const canal = pedido.canal;
  const propina = modoPropina === "no" ? 0 : modoPropina === "sugerida" ? sugerida : Math.max(0, propinaOtra);
  const total = base + propina;

  useEffect(() => {
    if (!abierto) return;
    const modo = canal === "mesa" ? "sugerida" : "no";
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setModoPropina(modo);
    setPropinaOtra(0);
    setRecibido("");
    setCobrado(null);
    setTercero(null);
    setVerTercero(false);
    const t = base + (modo === "sugerida" ? sugerida : 0);
    setPagos([{ metodo: metodo0, monto: t, referencia: "" }]);
    setAnticipo(null);
  }, [abierto, canal, metodo0, base, sugerida]);

  // Si la orden viene de una cotización con anticipo, se descuenta solo
  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    (async () => {
      const { data: cot } = await supabase.from("cotizaciones_venta").select("bono_id").eq("pedido_id", pedido.id).not("bono_id", "is", null).maybeSingle();
      const bonoId = (cot as { bono_id: number } | null)?.bono_id;
      if (!bonoId) return;
      const { data: b } = await supabase.from("bonos").select("*").eq("id", bonoId).maybeSingle();
      const bono = b as Bono | null;
      if (!vivo || !bono || bono.estado !== "activo" || bono.saldo <= 0) return;
      setAnticipo(bono);
      setBonos((x) => ({ ...x, [bono.codigo]: bono }));
      setPagos((lista) => {
        const t = lista.reduce((a, p) => a + p.monto, 0);
        const usa = Math.min(bono.saldo, t);
        return [{ metodo: "bono", monto: usa, referencia: bono.codigo }, ...(t > usa ? [{ metodo: metodo0, monto: t - usa, referencia: "" }] : [])];
      });
    })();
    return () => {
      vivo = false;
    };
  }, [abierto, supabase, pedido.id, metodo0]);

  // Si hay un solo pago, se ajusta solo al total cuando cambia la propina
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPagos((lista) => (lista.length === 1 ? [{ ...lista[0], monto: total }] : lista));
  }, [total]);

  const suma = pagos.reduce((a, p) => a + (Number(p.monto) || 0), 0);
  const falta = total - suma;
  const efectivo = pagos.filter((p) => p.metodo === "efectivo").reduce((a, p) => a + (Number(p.monto) || 0), 0);
  const cambio = typeof recibido === "number" && recibido > efectivo ? recibido - efectivo : 0;
  const metodos = useMemo<MetodoPago[]>(() => {
    // Formas de pago activas en la tabla. Las de plataforma solo en su canal
    const activas = formasPago.filter((f) => f.activo);
    if (!activas.length) {
      const lista = [...METODOS_SALON];
      if (pedido.canal === "rappi") lista.unshift("rappi");
      if (pedido.canal === "didi") lista.unshift("didi");
      if (pedido.canal === "app") lista.push("wompi");
      return lista;
    }
    // El crédito de consumo se quitó y el bono solo sirve para el anticipo de una cotización
    return activas
      .filter((f) => !f.canales?.length || f.canales.includes(pedido.canal))
      .filter((f) => f.codigo !== "credito" && (f.codigo !== "bono" || !!anticipo))
      .map((f) => f.codigo);
  }, [pedido.canal, formasPago, anticipo]);
  const nombreMetodo = (m: MetodoPago) => formasPago.find((f) => f.codigo === m)?.nombre ?? NOMBRE_METODO[m];
  const pideReferencia = (m: MetodoPago) => m === "bono" || m === "retencion" || !!formasPago.find((f) => f.codigo === m)?.pide_referencia;
  const usaCredito = pagos.some((p) => p.metodo === "credito" && p.monto > 0);
  const feActiva = parametros.facturacion_electronica?.activa === true;
  // Factura a nombre del cliente: deben estar todos los datos que pide la DIAN
  const faltanDatosCliente = !!tercero && !usaCredito && faltanDatosFactura(tercero).length > 0;
  const faltaReferencia = pagos.some((p) => p.monto > 0 && (p.metodo === "bono" || p.metodo === "retencion") && !p.referencia.trim());
  const bonoMalo = pagos.some((p) => {
    if (p.metodo !== "bono" || !p.referencia.trim()) return false;
    const b = bonos[p.referencia.trim().toUpperCase()];
    return b === null || (b && (b.estado !== "activo" || b.saldo < p.monto));
  });

  async function revisarBono(codigo: string) {
    const c = codigo.trim().toUpperCase();
    if (c.length < 4 || c in bonos) return;
    const { data } = await supabase.from("bonos").select("*").eq("codigo", c).maybeSingle();
    setBonos((b) => ({ ...b, [c]: (data as Bono) ?? null }));
  }

  function cambiarPago(i: number, cambios: Partial<FilaPago>) {
    setPagos((lista) => lista.map((p, j) => (j === i ? { ...p, ...cambios } : p)));
  }

  async function cobrar() {
    if (falta !== 0) return;
    if (typeof recibido === "number" && efectivo > 0 && recibido < efectivo) {
      return avisar("El efectivo recibido es menor que el valor en efectivo", "error");
    }
    setEnviando(true);
    const filas = pagos.filter((p) => p.monto > 0);
    const { data, error } = await supabase.rpc("cobrar_pedido", {
      p_pedido_id: pedido.id,
      p_propina: propina,
      p_pagos: filas.map((p) => ({ metodo: p.metodo, monto: p.monto, referencia: p.referencia.trim().toUpperCase() || null })),
      p_tercero_id: tercero?.id ?? null,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    const r = (data as ResultadoCobro) ?? null;
    avisar(`Pedido ${pedido.id} cobrado`);
    alPagar?.();
    const final = { ...pedido, propina, total, factura_prefijo: r?.factura_prefijo ?? null, factura_numero: r?.factura_numero ?? null };
    setCobrado({ pedido: final, pagos: filas, resultado: r });
    // La factura va a la DIAN de una. Se espera el CUFE unos segundos para imprimirlo con su QR.
    // Si no llega, la venta queda en cola y se reimprime desde Documentos DIAN
    let datosFe: DatosFacturaElectronica | null = null;
    if (feActiva && r?.factura_numero) {
      setEsperandoDian(true);
      await Promise.race([dispararEnvioDian(supabase), new Promise((ok) => setTimeout(ok, 10000))]);
      datosFe = await facturaDePedido(supabase, pedido.id);
      setFe(datosFe);
      setEsperandoDian(false);
    }
    // Al pagar sale la prefactura para el cliente. Se apaga en Parámetros, Facturación
    if (imprimir === "prefactura" && parametros.facturacion?.imprimir_al_cobrar !== false)
      void imprimirHTML(
        htmlRecibo(final, items, destino, filas, typeof recibido === "number" ? recibido : undefined, {
          ...datosImpresion,
          documento: "prefactura",
          factura: datosDeFactura(r, datosFe),
        }),
      );
  }

  function datosDeFactura(r: ResultadoCobro | null, d: DatosFacturaElectronica | null): DatosImpresion["factura"] {
    return { resolucion: r?.resolucion ?? null, prefijo: d?.prefijo, numero: d?.numero, estado: d?.estado, cufe: d?.cufe ?? null, qrSvg: d?.qrSvg ?? null };
  }

  function imprimirDocumento(documento: "prefactura" | "factura") {
    if (!cobrado) return;
    void imprimirHTML(
      htmlRecibo(cobrado.pedido, items, destino, cobrado.pagos, typeof recibido === "number" ? recibido : undefined, {
        ...datosImpresion,
        documento,
        factura: datosDeFactura(cobrado.resultado, fe),
      }),
    );
  }

  if (cobrado) {
    return (
      <Modal abierto={abierto} alCerrar={alCobrar} titulo="Cobro registrado">
        <div className="text-center">
          <p className="text-sm text-humo">Total cobrado</p>
          <p className="text-4xl font-bold">{cop(cobrado.pedido.total)}</p>
          {cobrado.resultado?.factura_numero && (
            <p className="mt-1 text-sm font-semibold">
              Factura electrónica {fe?.numero ? `${fe.prefijo ?? ""}${fe.numero}` : `${cobrado.resultado.factura_prefijo ?? ""}${cobrado.resultado.factura_numero}`}
            </p>
          )}
          {cobrado.resultado?.factura_numero && feActiva && (
            <p
              className={`mx-auto mt-2 max-w-sm rounded-xl px-3 py-2 text-xs ${
                esperandoDian ? "bg-marmol text-humo" : fe?.cufe ? "bg-ok/10 text-ok" : "bg-alerta/10 text-alerta"
              }`}
            >
              {esperandoDian
                ? "Siigo está enviando la factura electrónica a la DIAN…"
                : fe?.cufe
                  ? "La DIAN aceptó la factura electrónica"
                  : `La DIAN no respondió todavía${fe?.mensaje ? `: ${fe.mensaje}` : ""}. Quedó en cola y se reintenta en Documentos DIAN`}
            </p>
          )}
          {cobrado.pedido.propina > 0 && (
            <p className="mt-1 text-xs text-humo">
              La propina se reparte entre {cobrado.resultado?.presentes_propina ?? 0} personas marcadas en presencia
            </p>
          )}
          {cambio > 0 && (
            <p className="mt-3 rounded-2xl bg-oro/15 py-3 text-xl font-bold text-oro-oscuro">Cambio {cop(cambio)}</p>
          )}
        </div>
        <div className="mt-6 grid gap-2">
          <Boton variante="secundario" tamano="lg" disabled={esperandoDian} onClick={() => imprimirDocumento("prefactura")}>
            {imprimir === "prefactura" ? "Imprimir otra vez la prefactura" : "Imprimir prefactura"}
          </Boton>
          {cobrado.resultado?.factura_numero && (
            <Boton variante="secundario" tamano="lg" disabled={esperandoDian || !fe?.cufe} onClick={() => imprimirDocumento("factura")}>
              Imprimir factura electrónica con CUFE y QR
            </Boton>
          )}
          <Boton variante="primario" tamano="lg" onClick={alCobrar}>
            Listo
          </Boton>
        </div>
      </Modal>
    );
  }

  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo={`Cobrar · ${destino}`}>
      <div className="space-y-1 rounded-2xl bg-marmol p-4 text-sm">
        <Fila texto="Subtotal" valor={cop(pedido.subtotal)} />
        {pedido.descuento > 0 && <Fila texto="Descuento" valor={`-${cop(pedido.descuento)}`} />}
        {pedido.costo_domicilio > 0 && <Fila texto="Domicilio" valor={cop(pedido.costo_domicilio)} />}
        {propina > 0 && <Fila texto="Propina" valor={cop(propina)} />}
        <div className="flex justify-between border-t border-arena pt-2 text-xl font-bold">
          <span>Total</span>
          <span>{cop(total)}</span>
        </div>
      </div>

      <div className="mt-4">
        <p className="mb-2 text-sm font-semibold">Propina</p>
        <div className="grid grid-cols-3 gap-2">
          <Opcion activo={modoPropina === "no"} onClick={() => setModoPropina("no")}>
            Sin propina
          </Opcion>
          <Opcion activo={modoPropina === "sugerida"} onClick={() => setModoPropina("sugerida")}>
            {propinaSugerida}% · {cop(sugerida)}
          </Opcion>
          <Opcion activo={modoPropina === "otra"} onClick={() => setModoPropina("otra")}>
            Otro valor
          </Opcion>
        </div>
        {modoPropina === "otra" && (
          <input
            type="number"
            inputMode="numeric"
            min={0}
            className="mt-2 w-full rounded-xl border border-arena px-3 py-2.5"
            placeholder="Valor de la propina"
            value={propinaOtra || ""}
            onChange={(e) => setPropinaOtra(Number(e.target.value) || 0)}
          />
        )}
      </div>

      <div className="mt-4">
        <p className="mb-2 text-sm font-semibold">Forma de pago</p>
        <div className="space-y-2">
          {pagos.map((p, i) => (
            <div key={i} className="flex gap-2">
              <select
                className="w-36 rounded-xl border border-arena bg-white px-2 py-2.5 text-sm"
                value={p.metodo}
                onChange={(e) => cambiarPago(i, { metodo: e.target.value as MetodoPago })}
              >
                {metodos.map((m) => (
                  <option key={m} value={m}>
                    {nombreMetodo(m)}
                  </option>
                ))}
              </select>
              <input
                type="number"
                inputMode="numeric"
                className="min-w-0 flex-1 rounded-xl border border-arena px-3 py-2.5"
                value={p.monto || ""}
                onChange={(e) => cambiarPago(i, { monto: Number(e.target.value) || 0 })}
              />
              {pideReferencia(p.metodo) && (
                <input
                  className="w-28 min-w-0 rounded-xl border border-arena px-3 py-2.5 font-mono uppercase"
                  placeholder={p.metodo === "bono" ? "Código" : "Referencia"}
                  value={p.referencia}
                  onChange={(e) => cambiarPago(i, { referencia: e.target.value })}
                  onBlur={(e) => p.metodo === "bono" && revisarBono(e.target.value)}
                />
              )}
              {pagos.length > 1 && (
                <button
                  className="rounded-xl px-3 text-xl text-humo hover:bg-black/5"
                  onClick={() => setPagos((l) => l.filter((_, j) => j !== i))}
                  aria-label="Quitar pago"
                >
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
        <button
          className="mt-2 text-sm font-semibold text-oro-oscuro"
          onClick={() =>
            setPagos((l) => [...l, { metodo: l[0]?.metodo === "efectivo" ? "tarjeta" : "efectivo", monto: Math.max(0, falta), referencia: "" }])
          }
        >
          + Dividir en otro método
        </button>
        {pagos.map((p, i) => {
          if (p.metodo !== "bono" || !p.referencia.trim()) return null;
          const b = bonos[p.referencia.trim().toUpperCase()];
          if (b === undefined) return null;
          return (
            <p key={i} className={`mt-2 text-sm font-semibold ${!b || b.estado !== "activo" || b.saldo < p.monto ? "text-peligro" : "text-ok"}`}>
              {!b ? "Ese código no existe" : b.estado !== "activo" ? `El ${b.tipo} está ${b.estado}` : `Saldo del ${b.tipo} ${cop(b.saldo)}`}
            </p>
          );
        })}
        {falta !== 0 && (
          <p className="mt-2 text-sm font-semibold text-peligro">
            {falta > 0 ? `Faltan ${cop(falta)}` : `Sobran ${cop(-falta)}`} para cuadrar el total
          </p>
        )}
      </div>

      <div className="mt-4">
        {usaCredito || verTercero ? (
          <SelectorTercero
            supabase={supabase}
            valor={tercero}
            alCambiar={setTercero}
            etiqueta={usaCredito ? "Cliente del crédito" : "Factura electrónica a nombre de"}
            soloCredito={usaCredito}
            paraFactura={!usaCredito}
          />
        ) : (
          <button className="text-sm font-semibold text-oro-oscuro" onClick={() => setVerTercero(true)}>
            + Factura electrónica a nombre del cliente
          </button>
        )}
      </div>

      {efectivo > 0 && (
        <div className="mt-4 rounded-2xl border border-arena p-3">
          <label className="text-sm font-semibold">
            Efectivo recibido
            <input
              type="number"
              inputMode="numeric"
              className="mt-1 w-full rounded-xl border border-arena px-3 py-2.5 text-lg"
              value={recibido}
              onChange={(e) => setRecibido(e.target.value === "" ? "" : Number(e.target.value))}
            />
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            {[efectivo, 50000, 100000, 150000, 200000]
              .filter((v, i, a) => v >= efectivo && a.indexOf(v) === i)
              .slice(0, 4)
              .map((v) => (
                <button key={v} onClick={() => setRecibido(v)} className="rounded-lg bg-marmol px-3 py-1.5 text-sm font-semibold">
                  {cop(v)}
                </button>
              ))}
          </div>
          {cambio > 0 && <p className="mt-2 text-lg font-bold text-oro-oscuro">Cambio: {cop(cambio)}</p>}
        </div>
      )}

      <Boton variante="ok" tamano="lg" className="mt-5 w-full" disabled={falta !== 0 || faltaReferencia || bonoMalo || (usaCredito && !tercero) || faltanDatosCliente}
        cargando={enviando}
        onClick={cobrar}
      >
        Confirmar cobro de {cop(total)}
      </Boton>
      {faltanDatosCliente && <p className="mt-2 text-center text-sm text-alerta">Completa los datos del cliente o quítalo para facturar a consumidor final.</p>}
    </Modal>
  );
}

function Fila({ texto, valor }: { texto: string; valor: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-humo">{texto}</span>
      <span className="font-semibold">{valor}</span>
    </div>
  );
}

function Opcion({ activo, onClick, children }: { activo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-xl px-2 py-2.5 text-sm font-semibold transition ${activo ? "bg-tinta text-white" : "bg-marmol hover:bg-arena"}`}
    >
      {children}
    </button>
  );
}
