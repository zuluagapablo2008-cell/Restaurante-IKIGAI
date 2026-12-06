"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { CampoValor, Dato, Encabezado, SinPermiso } from "@/components/pos/menu-caja";
import { AreaTexto, Boton, Modal, Tarjeta } from "@/components/ui";
import { cop, fechaHora, NOMBRE_METODO } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";
import { encabezadoDe, htmlInformeDiario, imprimirHTML } from "@/lib/impresion";
import { mensajeError } from "@/lib/supabase";
import type { Caja, ConceptoCaja, MetodoPago, MovimientoCaja, Pedido } from "@/lib/tipos";

const DENOMINACIONES_BASE = [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50];
// Estas formas de pago no se cuentan en el cierre: las controla el sistema
const SIN_DECLARAR = ["efectivo", "credito", "bono", "retencion", "rappi", "didi", "wompi"];

interface Pago {
  metodo: MetodoPago;
  monto: number;
  pedido_id: number;
}

// Fin del rango del informe diario. Si la caja sigue abierta, hasta ahora
function unSegundoDespues(iso: string | null) {
  return new Date((iso ? new Date(iso).getTime() : Date.now()) + 1000).toISOString();
}

export default function PaginaCaja() {
  const { supabase, puedeCobrar, esAdmin } = usePersonal();
  const { caja, pedidos, personal, parametros, formasPago, recargar } = useDatosPOS();
  const [denominaciones, setDenominaciones] = useState<number[]>(DENOMINACIONES_BASE);
  const [pagos, setPagos] = useState<Pago[]>([]);
  const [cobrados, setCobrados] = useState<Pedido[]>([]);
  const [movs, setMovs] = useState<MovimientoCaja[]>([]);
  const [conceptos, setConceptos] = useState<Record<number, ConceptoCaja>>({});
  const [historial, setHistorial] = useState<Caja[]>([]);
  const [conteo, setConteo] = useState<Record<number, number>>({});
  const [base, setBase] = useState<number | "">("");
  const [declarado, setDeclarado] = useState<Record<string, number | "">>({});
  const [notas, setNotas] = useState("");
  const [cerrando, setCerrando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [resultado, setResultado] = useState<Caja | null>(null);
  const [enviando, setEnviando] = useState(false);

  const ciego = parametros.documentos_caja?.cierre_ciego !== false && !esAdmin;
  const enc = encabezadoDe(parametros);

  const cargar = useCallback(async () => {
    const [h, d, cc] = await Promise.all([
      supabase.from("cajas").select("*").eq("estado", "cerrada").order("cerrada_at", { ascending: false }).limit(10),
      supabase.from("denominaciones").select("valor").eq("activo", true).order("valor", { ascending: false }),
      supabase.from("conceptos_caja").select("*"),
    ]);
    setHistorial((h.data as Caja[]) ?? []);
    const ds = ((d.data as { valor: number }[]) ?? []).map((x) => x.valor);
    if (ds.length) setDenominaciones(ds);
    const mapa: Record<number, ConceptoCaja> = {};
    for (const c of (cc.data as ConceptoCaja[]) ?? []) mapa[c.id] = c;
    setConceptos(mapa);
    if (!caja) return;
    const [p, c, m] = await Promise.all([
      supabase.from("pagos").select("metodo,monto,pedido_id").eq("caja_id", caja.id),
      supabase.from("pedidos").select("*").eq("caja_id", caja.id),
      supabase.from("movimientos_caja").select("*").eq("caja_id", caja.id).order("id", { ascending: false }),
    ]);
    setPagos((p.data as Pago[]) ?? []);
    setCobrados((c.data as Pedido[]) ?? []);
    setMovs((m.data as MovimientoCaja[]) ?? []);
  }, [supabase, caja]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["pedidos", "cajas", "movimientos_caja"], cargar);

  // Desde el menú de transacciones se llega con ?cierre=1
  useEffect(() => {
    if (caja && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("cierre") === "1") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCerrando(true);
      window.history.replaceState(null, "", "/pos/caja");
    }
  }, [caja]);

  const r = useMemo(() => {
    const porMetodo: Record<string, number> = {};
    for (const p of pagos) porMetodo[p.metodo] = (porMetodo[p.metodo] ?? 0) + p.monto;
    const vivos = movs.filter((m) => !m.anulado);
    const suma = (f: (m: MovimientoCaja) => boolean) => vivos.filter(f).reduce((a, m) => a + m.valor, 0);
    const ingresos = suma((m) => m.tipo === "ingreso");
    const egresos = suma((m) => m.tipo === "egreso");
    const ingEf = suma((m) => m.tipo === "ingreso" && m.forma_pago === "efectivo");
    const egrEf = suma((m) => m.tipo === "egreso" && m.forma_pago === "efectivo");
    return {
      porMetodo,
      ingresos,
      egresos,
      ingEf,
      egrEf,
      total: pagos.reduce((a, p) => a + p.monto, 0),
      ventas: cobrados.reduce((a, p) => a + p.subtotal - p.descuento, 0),
      propinas: cobrados.reduce((a, p) => a + p.propina, 0),
      esperado: (caja?.base_inicial ?? 0) + (porMetodo.efectivo ?? 0) + ingEf - egrEf,
    };
  }, [pagos, cobrados, movs, caja]);

  const contado = denominaciones.reduce((a, d) => a + d * (conteo[d] ?? 0), 0);
  const abiertos = pedidos.filter((p) => ["abierto", "listo", "en_camino"].includes(p.estado)).length;
  const aDeclarar = Object.keys(r.porMetodo).filter((m) => !SIN_DECLARAR.includes(m));
  const nombre = (id: string | null) => (id ? personal[id]?.nombre ?? "" : "");
  const nombreForma = (m: string) => formasPago.find((f) => f.codigo === m)?.nombre ?? NOMBRE_METODO[m as MetodoPago] ?? m;

  if (!puedeCobrar) return <SinPermiso />;

  async function abrir() {
    const valor = contado > 0 ? contado : Number(base) || 0;
    setEnviando(true);
    const { error } = await supabase.rpc("abrir_caja", { p_base: valor, p_conteo: contado > 0 ? conteo : null });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Caja abierta. Ya puedes facturar");
    setBase("");
    setConteo({});
    recargar();
  }

  async function cerrar() {
    setEnviando(true);
    const dec: Record<string, number> = {};
    for (const m of aDeclarar) dec[m] = Number(declarado[m]) || 0;
    const { data, error } = await supabase.rpc("cerrar_caja", {
      p_efectivo_contado: contado,
      p_notas: notas || null,
      p_conteo: conteo,
      p_declarado: dec,
    });
    setEnviando(false);
    setConfirmar(false);
    if (error) return avisar(mensajeError(error), "error");
    setCerrando(false);
    setResultado(data as Caja);
    setConteo({});
    setDeclarado({});
    setNotas("");
    recargar();
    cargar();
  }

  async function imprimirInforme(c: Caja) {
    const { data } = await supabase.rpc("informe", {
      p_tipo: "fiscal_dian",
      p_desde: new Date(new Date(c.abierta_at).getTime() - 1000).toISOString(),
      p_hasta: unSegundoDespues(c.cerrada_at),
      p_filtros: {},
    });
    const fila = ((data as Record<string, unknown>[]) ?? []).find((x) => Number(x.arqueo) === c.id) ?? null;
    const [ps, pg] = await Promise.all([
      supabase.from("pedidos").select("personas").eq("caja_id", c.id).eq("estado", "cerrado"),
      supabase.from("pagos").select("metodo,pedido_id").eq("caja_id", c.id),
    ]);
    const personas = ((ps.data as { personas: number | null }[]) ?? []).reduce((a, x) => a + (x.personas ?? 0), 0);
    const porMetodo: Record<string, Set<number>> = {};
    for (const x of (pg.data as { metodo: string; pedido_id: number }[]) ?? []) (porMetodo[x.metodo] ??= new Set()).add(x.pedido_id);
    const facturasPorMetodo = Object.fromEntries(Object.entries(porMetodo).map(([m, v]) => [m, v.size]));
    imprimirHTML(htmlInformeDiario(c, fila, nombre(c.abierta_por), nombre(c.cerrada_por), enc, { personas, facturasPorMetodo }));
  }

  const conteoBilletes = (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {denominaciones.map((d) => (
        <label key={d} className="flex items-center gap-2 rounded-xl bg-marmol px-3 py-2 text-sm">
          <span className="w-16 font-semibold">{cop(d)}</span>
          <span className="text-humo">x</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            className="w-full min-w-0 rounded-lg border border-arena px-2 py-1"
            value={conteo[d] || ""}
            onChange={(e) => setConteo((c) => ({ ...c, [d]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))}
          />
        </label>
      ))}
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl p-3 sm:p-5">
      <Encabezado titulo={caja ? "Caja abierta" : "Apertura de caja"} volver={{ href: "/pos/transacciones", texto: "Transacciones" }} />

      {!caja ? (
        <Tarjeta className="max-w-2xl">
          <p className="font-semibold">Cuenta la base con la que empieza el turno</p>
          <p className="mb-4 text-sm text-humo">
            Escribe cuántos billetes y monedas hay de cada valor. Queda guardado quién abrió y con qué conteo.
          </p>
          {conteoBilletes}
          {contado === 0 && (
            <div className="mt-3">
              <CampoValor etiqueta="O escribe la base total" valor={base} alCambiar={setBase} atajos={[100000, 200000, 300000]} />
            </div>
          )}
          <div className="mt-4 rounded-2xl bg-tinta p-4 text-white">
            <p className="text-sm text-white/70">Base inicial</p>
            <p className="text-3xl font-bold">{cop(contado || Number(base) || 0)}</p>
          </div>
          <Boton variante="oro" tamano="lg" className="mt-4 w-full" disabled={contado === 0 && base === ""} cargando={enviando} onClick={abrir}>
            Hacer apertura de caja
          </Boton>
        </Tarjeta>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Tarjeta className="lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">Arqueo #{caja.id}</p>
                <p className="text-sm text-humo">
                  Abrió {nombre(caja.abierta_por)} · {fechaHora(caja.abierta_at)} · base {cop(caja.base_inicial)}
                </p>
              </div>
              <Boton variante="primario" onClick={() => setCerrando(true)}>
                Hacer cierre de caja
              </Boton>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Dato titulo="Órdenes cobradas" valor={cobrados.length} />
              <Dato titulo="Ventas" valor={cop(r.ventas)} />
              <Dato titulo="Propinas" valor={cop(r.propinas)} />
              <Dato titulo="Recaudado" valor={cop(r.total)} />
              <Dato titulo="Ingresos de caja" valor={cop(r.ingresos)} />
              <Dato titulo="Egresos de caja" valor={cop(r.egresos)} />
              <Dato titulo="Cuentas abiertas" valor={abiertos} />
              {!ciego && <Dato titulo="Efectivo esperado" valor={cop(r.esperado)} oscuro />}
            </div>
            <h3 className="mb-2 mt-5 text-sm font-bold">Por forma de pago</h3>
            <ul className="divide-y divide-arena text-sm">
              {Object.entries(r.porMetodo).map(([m, v]) => (
                <li key={m} className="flex justify-between py-1.5">
                  <span>{nombreForma(m)}</span>
                  <span className="font-semibold">{cop(v)}</span>
                </li>
              ))}
              {!pagos.length && <li className="py-2 text-humo">Aún no hay pagos en esta caja.</li>}
            </ul>
            {!ciego && (
              <>
                <h3 className="mb-2 mt-5 text-sm font-bold">Cuadre de efectivo</h3>
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-arena">
                    <tr>
                      <td className="py-1.5">Efectivo de ventas, propinas incluidas</td>
                      <td className="py-1.5 text-right">{cop(r.porMetodo.efectivo ?? 0)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5">Más ingresos en efectivo</td>
                      <td className="py-1.5 text-right">{cop(r.ingEf)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5">Menos egresos en efectivo</td>
                      <td className="py-1.5 text-right text-peligro">-{cop(r.egrEf)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5">Más base en caja</td>
                      <td className="py-1.5 text-right">{cop(caja.base_inicial)}</td>
                    </tr>
                    <tr className="font-bold">
                      <td className="py-1.5">Total efectivo en caja</td>
                      <td className="py-1.5 text-right">{cop(r.esperado)}</td>
                    </tr>
                  </tbody>
                </table>
              </>
            )}
          </Tarjeta>
          <Tarjeta>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-bold">Documentos de caja</h3>
              <Link href="/pos/transacciones/ingresos-egresos" className="text-xs font-semibold text-oro-oscuro">
                + Nuevo
              </Link>
            </div>
            <ul className="divide-y divide-arena text-sm">
              {movs.slice(0, 8).map((m) => (
                <li key={m.id} className={`flex justify-between gap-2 py-1.5 ${m.anulado ? "text-humo line-through" : ""}`}>
                  <span className="min-w-0 truncate">
                    {m.tipo === "ingreso" ? "I" : "E"}-{m.numero} {conceptos[m.concepto_id]?.nombre}
                  </span>
                  <span className={`shrink-0 font-semibold ${m.tipo === "egreso" ? "text-peligro" : "text-ok"}`}>
                    {m.tipo === "egreso" ? "-" : "+"}
                    {cop(m.valor)}
                  </span>
                </li>
              ))}
              {!movs.length && <li className="py-2 text-humo">Sin ingresos ni egresos todavía.</li>}
            </ul>
            {movs.length > 8 && (
              <Link href="/pos/transacciones/documentos" className="mt-2 block text-xs font-semibold text-oro-oscuro">
                Ver los {movs.length}
              </Link>
            )}
          </Tarjeta>
        </div>
      )}

      <h2 className="mb-2 mt-8 text-sm font-bold uppercase tracking-widest text-humo">Últimos cierres</h2>
      <div className="overflow-x-auto rounded-2xl border border-arena bg-white">
        <table className="w-full text-sm">
          <thead className="bg-marmol text-left text-xs uppercase text-humo">
            <tr>
              <th className="p-3">Arqueo</th>
              <th className="p-3">Cerró</th>
              <th className="p-3">Facturas</th>
              <th className="p-3 text-right">Recaudado</th>
              <th className="p-3 text-right">Diferencia</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-arena">
            {historial.map((c) => (
              <tr key={c.id}>
                <td className="p-3">#{c.id}</td>
                <td className="p-3">
                  {nombre(c.cerrada_por)} · {fechaHora(c.cerrada_at)}
                </td>
                <td className="p-3 text-xs text-humo">
                  {c.resumen?.factura_desde ? `${c.resumen.factura_desde} a ${c.resumen.factura_hasta}` : ""}
                </td>
                <td className="p-3 text-right">{cop(c.resumen?.total_recaudado)}</td>
                <td className={`p-3 text-right font-semibold ${c.diferencia ? "text-peligro" : "text-ok"}`}>{cop(c.diferencia)}</td>
                <td className="p-3 text-right">
                  <button className="text-xs font-semibold text-oro-oscuro" onClick={() => imprimirInforme(c)}>
                    Informe diario
                  </button>
                </td>
              </tr>
            ))}
            {!historial.length && (
              <tr>
                <td colSpan={6} className="p-4 text-center text-humo">
                  Todavía no hay cierres.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal abierto={cerrando} alCerrar={() => setCerrando(false)} titulo="Cierre de caja" ancho="max-w-2xl">
        {abiertos > 0 && (
          <p className="mb-3 rounded-xl bg-alerta/10 p-3 text-sm text-alerta">
            Hay {abiertos} cuenta{abiertos === 1 ? "" : "s"} sin cobrar. Puedes cerrar igual y quedan para la siguiente caja.
          </p>
        )}
        <p className="mb-2 text-sm font-semibold">1. Cuenta el efectivo, incluida la base</p>
        {conteoBilletes}
        <div className="mt-3 rounded-2xl bg-tinta p-4 text-white">
          <p className="text-sm text-white/70">Efectivo contado</p>
          <p className="text-3xl font-bold">{cop(contado)}</p>
          {!ciego && (
            <p className={`mt-1 text-sm ${contado - r.esperado ? "text-oro-claro" : "text-white/70"}`}>
              Esperado {cop(r.esperado)} · diferencia {cop(contado - r.esperado)}
            </p>
          )}
        </div>
        {aDeclarar.length > 0 && (
          <>
            <p className="mb-2 mt-5 text-sm font-semibold">2. Escribe lo que dicen el datáfono y los comprobantes</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {aDeclarar.map((m) => (
                <CampoValor
                  key={m}
                  etiqueta={nombreForma(m)}
                  valor={declarado[m] ?? ""}
                  alCambiar={(v) => setDeclarado((d) => ({ ...d, [m]: v }))}
                  ayuda={ciego ? undefined : `Sistema ${cop(r.porMetodo[m])}`}
                />
              ))}
            </div>
          </>
        )}
        <AreaTexto className="mt-4" etiqueta="Notas del cierre" value={notas} onChange={(e) => setNotas(e.target.value)} />
        {ciego && (
          <p className="mt-3 text-xs text-humo">
            Cierre ciego. El sistema compara lo contado con lo esperado después de cerrar, para que el conteo sea honesto.
          </p>
        )}
        <Boton variante="oro" tamano="lg" className="mt-4 w-full" onClick={() => setConfirmar(true)}>
          Revisar y cerrar
        </Boton>
      </Modal>

      <Modal abierto={confirmar} alCerrar={() => setConfirmar(false)} titulo="¿Cerrar la caja?">
        <p className="text-sm text-humo">
          Efectivo contado {cop(contado)}. Después del cierre no se puede facturar hasta la próxima apertura y todos los que están
          marcados en presencia quedan con salida.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Boton variante="secundario" tamano="lg" onClick={() => setConfirmar(false)}>
            Volver
          </Boton>
          <Boton variante="peligro" tamano="lg" cargando={enviando} onClick={cerrar}>
            Sí, cerrar caja
          </Boton>
        </div>
      </Modal>

      <Modal abierto={!!resultado} alCerrar={() => setResultado(null)} titulo={`Arqueo #${resultado?.id ?? ""} cerrado`} ancho="max-w-xl">
        {resultado && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <Dato titulo="Esperado" valor={cop(resultado.efectivo_esperado)} />
              <Dato titulo="Contado" valor={cop(resultado.efectivo_contado)} />
              <Dato titulo="Diferencia" valor={cop(resultado.diferencia)} alerta={!!resultado.diferencia} />
            </div>
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-humo">
                <tr>
                  <th className="py-1">Forma de pago</th>
                  <th className="py-1 text-right">Sistema</th>
                  <th className="py-1 text-right">Cajero</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-arena">
                {Object.entries(resultado.resumen?.por_metodo ?? {}).map(([m, v]) => {
                  const cajero = m === "efectivo" ? null : resultado.declarado?.[m];
                  const mal = cajero != null && cajero !== v;
                  return (
                    <tr key={m}>
                      <td className="py-1.5">{nombreForma(m)}</td>
                      <td className="py-1.5 text-right">{cop(v as number)}</td>
                      <td className={`py-1.5 text-right font-semibold ${mal ? "text-peligro" : ""}`}>{cajero == null ? "" : cop(cajero)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {resultado.diferencia ? (
              <p className="rounded-xl bg-peligro/10 p-3 text-sm text-peligro">
                {resultado.diferencia < 0 ? "Falta" : "Sobra"} efectivo. El dueño verá esta diferencia en su app.
              </p>
            ) : (
              <p className="rounded-xl bg-ok/10 p-3 text-sm text-ok">El efectivo cuadra perfecto.</p>
            )}
            <Boton variante="secundario" tamano="lg" className="w-full" onClick={() => imprimirInforme(resultado)}>
              Imprimir comprobante de informe diario
            </Boton>
          </div>
        )}
      </Modal>
    </div>
  );
}
