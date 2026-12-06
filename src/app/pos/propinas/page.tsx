"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { Dato, Encabezado, SinPermiso } from "@/components/pos/menu-caja";
import { AreaTexto, Boton, Cargando, Insignia, Modal, Selector, Tarjeta, Vacio } from "@/components/ui";
import { cop, desdeFechaISO, fechaHora, fechaISO, hora } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";
import { encabezadoDe, htmlLiquidacionPropinas, htmlPropinasPersona, imprimirHTML, type PartePropina } from "@/lib/impresion";
import { mensajeError } from "@/lib/supabase";

interface Persona {
  trabajador_id: number;
  nombre: string;
  cargo: string;
  peso: number;
  participa: string;
  propinas: number;
  pagado: number;
  pendiente: number;
  propinas_compartidas: number;
  promedio: number | null;
  horas: number;
  turnos: number;
  por_hora: number | null;
}

interface Orden {
  orden: number;
  abierta: string;
  hora: string;
  mesa: string;
  mesero: string | null;
  propina: number;
  factura: string;
  personas: number;
  presentes: string;
  liquidado: string;
}

interface Parte extends PartePropina {
  trabajador_id: number;
  nombre: string;
  cargo: string;
}

interface Reparto {
  modo: string;
  ordenes: number;
  total: number;
  repartido: number;
  liquidado: number;
  pendiente: number;
  sin_repartir: number;
  trabajadores: Persona[];
  detalle: Orden[];
  partes: Parte[];
}

interface Liquidacion {
  id: number;
  desde: string;
  hasta: string;
  total: number;
  ordenes: number;
  forma_pago: string | null;
  creado_por: string | null;
  created_at: string;
  anulada: boolean;
  motivo_anulacion: string | null;
}

interface DetalleLiq {
  liquidacion_id: number;
  trabajador_id: number;
  valor: number;
  ordenes: number;
  movimiento_id: number | null;
}

const MODOS: Record<string, { titulo: string; texto: string }> = {
  durante: {
    titulo: "Entre todos los que estuvieron durante la orden",
    texto: "Cada propina se reparte entre las personas que marcaron presencia en algún momento entre que se abrió la orden y se cobró.",
  },
  proporcional: {
    titulo: "Según los minutos que cada uno estuvo durante la orden",
    texto: "Participan los mismos que en el modo normal, pero quien estuvo más tiempo mientras la orden estaba abierta recibe más.",
  },
  cobro: {
    titulo: "Solo entre los que estaban al cobrar",
    texto: "Cada propina se reparte entre las personas que estaban marcadas en el restaurante en el momento del cobro.",
  },
};

function lunes(d: Date) {
  const x = new Date(desdeFechaISO(fechaISO(d)));
  const dia = (x.getUTCDay() + 6) % 7;
  return new Date(x.getTime() - dia * 86400000);
}

function preset(p: string): [string, string] {
  const hoy = new Date();
  const h = fechaISO(hoy);
  const [y, m, d] = h.split("-").map(Number);
  const mm = String(m).padStart(2, "0");
  if (p === "ayer") {
    const a = fechaISO(new Date(hoy.getTime() - 86400000));
    return [a, a];
  }
  if (p === "semana") return [fechaISO(new Date(lunes(hoy).getTime() + 5 * 3600000)), h];
  if (p === "quincena") return d <= 15 ? [`${y}-${mm}-01`, h] : [`${y}-${mm}-16`, h];
  if (p === "mes") return [`${y}-${mm}-01`, h];
  return [h, h];
}

const PRESETS = [
  ["hoy", "Hoy"],
  ["ayer", "Ayer"],
  ["semana", "Esta semana"],
  ["quincena", "Esta quincena"],
  ["mes", "Este mes"],
] as const;

export default function PaginaPropinas() {
  const { supabase, puedeCobrar, esAdmin, perfil, personal } = usePersonalConNombres();
  const { parametros, formasPago } = useDatosPOS();
  const cfg = (parametros.propinas ?? {}) as { modo?: string; liquida_caja?: boolean };
  const puedeLiquidar = esAdmin || (cfg.liquida_caja === true && puedeCobrar);
  const enc = encabezadoDe(parametros);

  const [desde, setDesde] = useState(() => preset("hoy")[0]);
  const [hasta, setHasta] = useState(() => preset("hoy")[1]);
  const [datos, setDatos] = useState<Reparto | null>(null);
  const [abierto, setAbierto] = useState<number | null>(null);
  const [vista, setVista] = useState<"personas" | "ordenes">("personas");
  const [liqs, setLiqs] = useState<Liquidacion[]>([]);
  const [detLiq, setDetLiq] = useState<DetalleLiq[]>([]);
  const [trabajadores, setTrabajadores] = useState<Record<number, { nombre: string; cargo: string }>>({});
  const [movs, setMovs] = useState<Record<number, number>>({});
  const [liquidando, setLiquidando] = useState(false);
  const [forma, setForma] = useState("efectivo");
  const [notas, setNotas] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [anular, setAnular] = useState<Liquidacion | null>(null);
  const [motivo, setMotivo] = useState("");

  const rango = useMemo(() => {
    const d = desdeFechaISO(desde);
    const h = new Date(desdeFechaISO(hasta).getTime() + 86400000);
    return { d, h };
  }, [desde, hasta]);

  const cargar = useCallback(async () => {
    const [r, l, t] = await Promise.all([
      supabase.rpc("reparto_propinas", { p_desde: rango.d.toISOString(), p_hasta: rango.h.toISOString() }),
      supabase.from("liquidaciones_propinas").select("*").order("id", { ascending: false }).limit(15),
      supabase.from("trabajadores").select("id,nombre,cargo"),
    ]);
    if (r.error) {
      avisar(mensajeError(r.error), "error");
      setDatos(null);
    } else setDatos(r.data as Reparto);
    const lista = (l.data as Liquidacion[]) ?? [];
    setLiqs(lista);
    const mapa: Record<number, { nombre: string; cargo: string }> = {};
    for (const x of (t.data as { id: number; nombre: string; cargo: string }[]) ?? []) mapa[x.id] = x;
    setTrabajadores(mapa);
    if (lista.length) {
      const d = await supabase.from("liquidacion_propinas_detalle").select("*").in("liquidacion_id", lista.map((x) => x.id));
      const det = (d.data as DetalleLiq[]) ?? [];
      setDetLiq(det);
      const ids = det.map((x) => x.movimiento_id).filter((x): x is number => !!x);
      if (ids.length) {
        const m = await supabase.from("movimientos_caja").select("id,numero").in("id", ids);
        const mm: Record<number, number> = {};
        for (const x of (m.data as { id: number; numero: number }[]) ?? []) mm[x.id] = x.numero;
        setMovs(mm);
      }
    } else setDetLiq([]);
  }, [supabase, rango]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["pedidos", "asistencias", "liquidaciones_propinas"], cargar);

  if (!puedeCobrar) return <SinPermiso />;

  const modo = MODOS[datos?.modo ?? cfg.modo ?? "durante"] ?? MODOS.durante;
  const textoRango = desde === hasta ? `Día ${desde}` : `Del ${desde} al ${hasta}`;
  const partesDe = (id: number) => (datos?.partes ?? []).filter((x) => x.trabajador_id === id);
  const conPendiente = (datos?.trabajadores ?? []).filter((t) => t.pendiente > 0);
  const nombreForma = (c: string | null) => (c ? (formasPago.find((f) => f.codigo === c)?.nombre ?? c) : "Por fuera de la caja");

  function imprimirPersona(t: Persona) {
    return imprimirHTML(htmlPropinasPersona({ nombre: t.nombre, cargo: t.cargo, horas: t.horas, turnos: t.turnos }, partesDe(t.trabajador_id), textoRango, enc));
  }

  async function imprimirTodos() {
    for (const t of datos?.trabajadores ?? []) if (t.propinas > 0) await imprimirPersona(t);
  }

  function imprimirLiquidacion(l: Liquidacion) {
    const det = detLiq
      .filter((d) => d.liquidacion_id === l.id)
      .map((d) => ({
        nombre: trabajadores[d.trabajador_id]?.nombre ?? "",
        cargo: trabajadores[d.trabajador_id]?.cargo,
        valor: d.valor,
        ordenes: d.ordenes,
        egreso: d.movimiento_id ? movs[d.movimiento_id] : null,
      }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
    imprimirHTML(
      htmlLiquidacionPropinas(
        {
          id: l.id,
          desde: l.desde,
          hasta: l.hasta,
          total: l.total,
          ordenes: l.ordenes,
          forma: nombreForma(l.forma_pago),
          liquido: (l.creado_por && personal[l.creado_por]?.nombre) || "",
          anulada: l.anulada,
        },
        det,
        enc,
      ),
    );
  }

  async function confirmarLiquidacion() {
    setEnviando(true);
    const { data, error } = await supabase.rpc("liquidar_propinas", {
      p_desde: rango.d.toISOString(),
      p_hasta: rango.h.toISOString(),
      p_forma_pago: forma,
      p_notas: notas || null,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    const r = data as { id: number; total: number; ordenes: number; detalle: { nombre: string; cargo: string; valor: number; ordenes: number; egreso: number | null }[] };
    setLiquidando(false);
    setNotas("");
    avisar(`Liquidación ${r.id} por ${cop(r.total)}`);
    imprimirHTML(
      htmlLiquidacionPropinas(
        { id: r.id, desde: rango.d.toISOString(), hasta: (rango.h > new Date() ? new Date() : rango.h).toISOString(), total: r.total, ordenes: r.ordenes, forma: nombreForma(forma === "ninguna" ? null : forma), liquido: perfil.nombre },
        r.detalle,
        enc,
      ),
    );
    cargar();
  }

  async function confirmarAnulacion() {
    if (!anular) return;
    setEnviando(true);
    const { error } = await supabase.rpc("anular_liquidacion_propinas", { p_id: anular.id, p_motivo: motivo });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Liquidación anulada. Las propinas vuelven a quedar pendientes");
    setAnular(null);
    setMotivo("");
    cargar();
  }

  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <Encabezado
        titulo="Propinas del equipo"
        texto="Cuánto le toca a cada persona según quién estaba en el restaurante en cada orden. Todo sale de las entradas y salidas de Presencia."
        volver={{ href: "/pos/presencia", texto: "Presencia" }}
      >
        <Boton variante="secundario" onClick={imprimirTodos} disabled={!datos?.trabajadores.some((t) => t.propinas > 0)}>
          Imprimir por persona
        </Boton>
        {puedeLiquidar && (
          <Boton variante="oro" onClick={() => setLiquidando(true)} disabled={!datos?.pendiente}>
            Liquidar y pagar
          </Boton>
        )}
      </Encabezado>

      <Tarjeta className="mb-4 p-3">
        <div className="flex flex-wrap items-end gap-2">
          {PRESETS.map(([k, t]) => {
            const [a, b] = preset(k);
            return (
              <button
                key={k}
                onClick={() => {
                  setDesde(a);
                  setHasta(b);
                }}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold ${a === desde && b === hasta ? "bg-tinta text-white" : "bg-marmol hover:bg-arena"}`}
              >
                {t}
              </button>
            );
          })}
          <label className="ml-auto text-xs text-humo">
            Desde
            <input type="date" className="ml-1 rounded-lg border border-arena px-2 py-1.5 text-sm text-tinta" value={desde} onChange={(e) => setDesde(e.target.value)} />
          </label>
          <label className="text-xs text-humo">
            Hasta
            <input type="date" className="ml-1 rounded-lg border border-arena px-2 py-1.5 text-sm text-tinta" value={hasta} onChange={(e) => setHasta(e.target.value)} />
          </label>
        </div>
      </Tarjeta>

      <Tarjeta className="mb-4 border-oro/40 bg-oro/5 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-bold">Regla: {modo.titulo}</p>
            <p className="mt-1 text-sm text-humo">{modo.texto} Si alguien tiene peso 2, recibe el doble que quien tiene peso 1.</p>
          </div>
          {esAdmin && (
            <Link href="/pos/parametros/propinas" className="text-sm font-semibold text-oro-oscuro hover:underline">
              Cambiar regla
            </Link>
          )}
        </div>
      </Tarjeta>

      {!datos ? (
        <Cargando />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Dato titulo="Propinas cobradas" valor={cop(datos.total)} oscuro />
            <Dato titulo="Órdenes con propina" valor={datos.ordenes} />
            <Dato titulo="Repartido" valor={cop(datos.repartido)} />
            <Dato titulo="Ya pagado" valor={cop(datos.liquidado)} />
            <Dato titulo="Por pagar" valor={cop(datos.pendiente)} alerta={datos.pendiente > 0} />
            <Dato titulo="Sin nadie marcado" valor={cop(datos.sin_repartir)} alerta={datos.sin_repartir > 0} />
          </div>
          {datos.sin_repartir > 0 && (
            <p className="mb-4 rounded-xl bg-peligro/10 p-3 text-sm text-peligro">
              Hay propinas de órdenes en las que nadie tenía la presencia marcada. Un administrador debe corregir la presencia en la pantalla de Presencia para
              que se repartan.
            </p>
          )}

          <div className="mb-3 flex gap-1.5">
            {(
              [
                ["personas", "Por persona"],
                ["ordenes", "Por orden"],
              ] as const
            ).map(([k, t]) => (
              <button
                key={k}
                onClick={() => setVista(k)}
                className={`rounded-full px-4 py-1.5 text-sm font-semibold ${vista === k ? "bg-tinta text-white" : "bg-white hover:bg-marmol"}`}
              >
                {t}
              </button>
            ))}
          </div>

          {vista === "personas" ? (
            !datos.trabajadores.length ? (
              <Vacio titulo="Nadie marcó presencia en este rango" texto="Cada persona marca entrada y salida en Presencia con su clave." />
            ) : (
              <Tarjeta className="mb-6 overflow-x-auto p-0">
                <table className="w-full text-sm">
                  <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
                    <tr>
                      <th className="px-3 py-2">Persona</th>
                      <th className="px-3 py-2 text-right">Turnos</th>
                      <th className="px-3 py-2 text-right">Horas</th>
                      <th className="px-3 py-2 text-right">Órdenes</th>
                      <th className="px-3 py-2 text-right">Por hora</th>
                      <th className="px-3 py-2 text-right">Le corresponde</th>
                      <th className="px-3 py-2 text-right">Pagado</th>
                      <th className="px-3 py-2 text-right">Por pagar</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {datos.trabajadores.map((t) => (
                      <Fragment key={t.trabajador_id}>
                        <tr className="cursor-pointer border-t border-arena/60 hover:bg-marmol/50" onClick={() => setAbierto(abierto === t.trabajador_id ? null : t.trabajador_id)}>
                          <td className="px-3 py-2">
                            <p className="font-semibold">
                              {abierto === t.trabajador_id ? "▾" : "▸"} {t.nombre}
                            </p>
                            <p className="text-xs text-humo">
                              {t.cargo}
                              {t.peso !== 1 && ` · peso ${t.peso}`}
                              {t.participa === "No" && " · no participa"}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-right">{t.turnos}</td>
                          <td className="px-3 py-2 text-right">{String(t.horas).replace(".", ",")}</td>
                          <td className="px-3 py-2 text-right">{t.propinas_compartidas}</td>
                          <td className="px-3 py-2 text-right">{t.por_hora ? cop(t.por_hora) : ""}</td>
                          <td className="px-3 py-2 text-right text-base font-bold">{cop(t.propinas)}</td>
                          <td className="px-3 py-2 text-right text-ok">{cop(t.pagado)}</td>
                          <td className={`px-3 py-2 text-right font-semibold ${t.pendiente ? "text-peligro" : ""}`}>{cop(t.pendiente)}</td>
                          <td className="px-3 py-2 text-right">
                            <button
                              className="text-sm font-semibold text-oro-oscuro hover:underline"
                              onClick={(e) => {
                                e.stopPropagation();
                                imprimirPersona(t);
                              }}
                            >
                              Imprimir
                            </button>
                          </td>
                        </tr>
                        {abierto === t.trabajador_id && (
                          <tr className="bg-marmol/40">
                            <td colSpan={9} className="px-3 py-2">
                              {!partesDe(t.trabajador_id).length ? (
                                <p className="text-sm text-humo">No coincidió con ninguna orden con propina.</p>
                              ) : (
                                <table className="w-full text-xs">
                                  <thead className="text-left text-humo">
                                    <tr>
                                      <th className="py-1">Orden</th>
                                      <th className="py-1">Mesa</th>
                                      <th className="py-1">Cobrada</th>
                                      <th className="py-1 text-right">Propina</th>
                                      <th className="py-1 text-right">Entre</th>
                                      <th className="py-1 text-right">Minutos presente</th>
                                      <th className="py-1 text-right">Su parte</th>
                                      <th className="py-1 text-right">Pagada</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {partesDe(t.trabajador_id).map((x) => (
                                      <tr key={x.orden} className="border-t border-arena/60">
                                        <td className="py-1">
                                          <Link href={`/pos/pedido/${x.orden}`} className="font-semibold text-oro-oscuro hover:underline">
                                            #{x.orden}
                                          </Link>{" "}
                                          {x.factura}
                                        </td>
                                        <td className="py-1">{x.mesa}</td>
                                        <td className="py-1">{fechaHora(x.hora)}</td>
                                        <td className="py-1 text-right">{cop(x.propina)}</td>
                                        <td className="py-1 text-right">{x.personas}</td>
                                        <td className="py-1 text-right">{Math.round(x.minutos)}</td>
                                        <td className="py-1 text-right font-bold">{cop(x.parte)}</td>
                                        <td className="py-1 text-right">{x.liquidado}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                  <tfoot className="bg-tinta text-white">
                    <tr>
                      <td className="px-3 py-2 font-bold" colSpan={5}>
                        Total
                      </td>
                      <td className="px-3 py-2 text-right font-bold">{cop(datos.repartido)}</td>
                      <td className="px-3 py-2 text-right">{cop(datos.trabajadores.reduce((a, t) => a + t.pagado, 0))}</td>
                      <td className="px-3 py-2 text-right font-bold">{cop(datos.pendiente)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </Tarjeta>
            )
          ) : !datos.detalle.length ? (
            <Vacio titulo="No hay propinas en este rango" />
          ) : (
            <Tarjeta className="mb-6 overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
                  <tr>
                    <th className="px-3 py-2">Orden</th>
                    <th className="px-3 py-2">Abierta y cobrada</th>
                    <th className="px-3 py-2 text-right">Propina</th>
                    <th className="px-3 py-2">Quiénes y cuánto</th>
                    <th className="px-3 py-2">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {datos.detalle.map((o) => (
                    <tr key={o.orden} className="border-t border-arena/60 align-top">
                      <td className="px-3 py-2">
                        <Link href={`/pos/pedido/${o.orden}`} className="font-semibold text-oro-oscuro hover:underline">
                          #{o.orden}
                        </Link>
                        <p className="text-xs text-humo">
                          {o.mesa} {o.factura}
                          {o.mesero && ` · ${o.mesero}`}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs">
                        {hora(o.abierta)} a {fechaHora(o.hora)}
                      </td>
                      <td className="px-3 py-2 text-right font-bold">{cop(o.propina)}</td>
                      <td className={`px-3 py-2 text-xs ${o.personas ? "" : "font-semibold text-peligro"}`}>{o.presentes}</td>
                      <td className="px-3 py-2">
                        <Insignia color={o.liquidado === "Pendiente" ? "alerta" : "ok"}>{o.liquidado}</Insignia>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Tarjeta>
          )}
        </>
      )}

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold uppercase tracking-widest text-humo">Liquidaciones</h2>
        <div className="flex flex-wrap gap-2 text-sm">
          {[
            ["propinas-persona", "Por persona y orden"],
            ["propinas-dia", "Por día"],
            ["liquidaciones-propinas", "Liquidaciones"],
            ["reparto-propinas", "Reparto en Excel"],
          ].map(([k, t]) => (
            <Link key={k} href={`/pos/informes/${k}?desde=${desde}&hasta=${hasta}`} className="rounded-full bg-oro/10 px-3 py-1 font-semibold text-oro-oscuro hover:bg-oro/20">
              {t} →
            </Link>
          ))}
        </div>
      </div>
      {!liqs.length ? (
        <p className="rounded-2xl border border-arena bg-white p-4 text-sm text-humo">Todavía no se ha liquidado ninguna propina.</p>
      ) : (
        <Tarjeta className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
              <tr>
                <th className="px-3 py-2">No.</th>
                <th className="px-3 py-2">Periodo</th>
                <th className="px-3 py-2">Personas</th>
                <th className="px-3 py-2">Forma</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {liqs.map((l) => (
                <tr key={l.id} className={`border-t border-arena/60 align-top ${l.anulada ? "text-humo line-through" : ""}`}>
                  <td className="px-3 py-2 font-semibold">{l.id}</td>
                  <td className="px-3 py-2 text-xs">
                    {fechaHora(l.desde)} a {fechaHora(l.hasta)}
                    <p className="text-humo">
                      Liquidó {(l.creado_por && personal[l.creado_por]?.nombre) || ""} {fechaHora(l.created_at)}
                    </p>
                    {l.anulada && <p className="text-peligro no-underline">Anulada. {l.motivo_anulacion}</p>}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {detLiq
                      .filter((d) => d.liquidacion_id === l.id)
                      .map((d) => `${trabajadores[d.trabajador_id]?.nombre ?? ""} ${cop(d.valor)}`)
                      .join(", ")}
                  </td>
                  <td className="px-3 py-2 text-xs">{nombreForma(l.forma_pago)}</td>
                  <td className="px-3 py-2 text-right font-bold">{cop(l.total)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <button className="text-sm font-semibold text-oro-oscuro hover:underline" onClick={() => imprimirLiquidacion(l)}>
                      Imprimir
                    </button>
                    {esAdmin && !l.anulada && (
                      <button className="ml-3 text-sm font-semibold text-peligro hover:underline" onClick={() => setAnular(l)}>
                        Anular
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Tarjeta>
      )}

      <Modal abierto={liquidando} alCerrar={() => setLiquidando(false)} titulo="Liquidar propinas" ancho="max-w-xl">
        <p className="text-sm text-humo">
          {textoRango}. Se pagan todas las propinas pendientes de ese periodo y quedan marcadas como pagadas para que no se paguen dos veces.
        </p>
        <ul className="my-3 divide-y divide-arena rounded-xl border border-arena text-sm">
          {conPendiente.map((t) => (
            <li key={t.trabajador_id} className="flex justify-between px-3 py-2">
              <span>
                {t.nombre} <span className="text-xs text-humo">{t.cargo}</span>
              </span>
              <span className="font-semibold">{cop(t.pendiente)}</span>
            </li>
          ))}
          <li className="flex justify-between bg-tinta px-3 py-2 font-bold text-white">
            <span>Total a pagar</span>
            <span>{cop(datos?.pendiente)}</span>
          </li>
        </ul>
        <Selector etiqueta="Cómo se pagan" value={forma} onChange={(e) => setForma(e.target.value)}>
          <option value="efectivo">En efectivo de la caja, un egreso por persona</option>
          {formasPago
            .filter((f) => !["efectivo", "credito", "bono", "retencion", "rappi", "didi", "wompi"].includes(f.codigo))
            .map((f) => (
              <option key={f.codigo} value={f.codigo}>
                {f.nombre}, queda como egreso de caja
              </option>
            ))}
          <option value="ninguna">Por fuera de la caja, solo queda registrado</option>
        </Selector>
        <AreaTexto className="mt-3" etiqueta="Notas" value={notas} onChange={(e) => setNotas(e.target.value)} />
        <p className="mt-3 text-xs text-humo">Al confirmar se imprime el comprobante con espacio para que cada persona firme que recibió.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Boton variante="secundario" tamano="lg" onClick={() => setLiquidando(false)}>
            Volver
          </Boton>
          <Boton variante="oro" tamano="lg" cargando={enviando} onClick={confirmarLiquidacion}>
            Sí, liquidar {cop(datos?.pendiente)}
          </Boton>
        </div>
      </Modal>

      <Modal abierto={!!anular} alCerrar={() => setAnular(null)} titulo={`Anular liquidación ${anular?.id ?? ""}`}>
        <p className="text-sm text-humo">
          Las propinas vuelven a quedar por pagar y se anulan los egresos de caja si la caja sigue abierta. Si ya se entregó el dinero, no la anules.
        </p>
        <AreaTexto className="mt-3" etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Boton variante="secundario" tamano="lg" onClick={() => setAnular(null)}>
            Volver
          </Boton>
          <Boton variante="peligro" tamano="lg" cargando={enviando} disabled={motivo.trim().length < 4} onClick={confirmarAnulacion}>
            Sí, anular
          </Boton>
        </div>
      </Modal>
    </div>
  );
}

// El perfil del personal viene de la sesión y los nombres de la caja
function usePersonalConNombres() {
  const p = usePersonal();
  const { personal } = useDatosPOS();
  return { ...p, personal };
}
