"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { CampoValor, Dato, SelectorTercero } from "@/components/pos/menu-caja";
import { AreaTexto, Boton, Campo, Insignia, Modal, Selector, Tarjeta, Vacio } from "@/components/ui";
import { cop, fechaHora, hora, NOMBRE_METODO } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";
import { encabezadoDe, htmlMovimiento, imprimirHTML } from "@/lib/impresion";
import { mensajeError } from "@/lib/supabase";
import type { ConceptoCaja, MetodoPago, MovimientoCaja, Pedido, Tercero } from "@/lib/tipos";
import { destinoPedido } from "./ordenes";

// Formas de pago que pueden mover dinero de un documento de caja
const NO_CAJA = ["credito", "bono", "retencion", "rappi", "didi", "wompi"];
const SISTEMA_PERMITIDO = ["pago_domicilio", "pago_propinas", "abono_credito"];

function useDocumentos() {
  const { supabase } = usePersonal();
  const { caja } = useDatosPOS();
  const [movs, setMovs] = useState<MovimientoCaja[]>([]);
  const [conceptos, setConceptos] = useState<ConceptoCaja[]>([]);
  const [terceros, setTerceros] = useState<Record<number, Tercero>>({});
  const cargar = useCallback(async () => {
    const [m, c, t] = await Promise.all([
      caja ? supabase.from("movimientos_caja").select("*").eq("caja_id", caja.id).order("id", { ascending: false }) : Promise.resolve({ data: [] }),
      supabase.from("conceptos_caja").select("*").order("orden"),
      supabase.from("terceros").select("*"),
    ]);
    setMovs((m.data as MovimientoCaja[]) ?? []);
    setConceptos((c.data as ConceptoCaja[]) ?? []);
    const mapa: Record<number, Tercero> = {};
    for (const x of (t.data as Tercero[]) ?? []) mapa[x.id] = x;
    setTerceros(mapa);
  }, [supabase, caja]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["movimientos_caja"], cargar);
  return { movs, conceptos, terceros, recargar: cargar };
}

function ListaMovimientos({
  movs,
  conceptos,
  terceros,
  alAnular,
}: {
  movs: MovimientoCaja[];
  conceptos: ConceptoCaja[];
  terceros: Record<number, Tercero>;
  alAnular?: (m: MovimientoCaja) => void;
}) {
  const { personal, parametros } = useDatosPOS();
  const concepto = (id: number) => conceptos.find((c) => c.id === id)?.nombre ?? "";
  if (!movs.length) return <Vacio titulo="Aún no hay documentos de caja en este turno" />;
  return (
    <div className="overflow-x-auto rounded-2xl border border-arena bg-white">
      <table className="w-full text-sm">
        <thead className="bg-marmol text-left text-xs uppercase text-humo">
          <tr>
            <th className="p-3">Número</th>
            <th className="p-3">Hora</th>
            <th className="p-3">Concepto</th>
            <th className="p-3">Tercero u orden</th>
            <th className="p-3">Forma</th>
            <th className="p-3 text-right">Valor</th>
            <th className="p-3" />
          </tr>
        </thead>
        <tbody className="divide-y divide-arena">
          {movs.map((m) => (
            <tr key={m.id} className={m.anulado ? "text-humo" : ""}>
              <td className="p-3 font-semibold">
                {m.tipo === "ingreso" ? "I" : "E"}-{m.numero}
                {m.anulado && (
                  <span className="ml-2">
                    <Insignia color="peligro">Anulado</Insignia>
                  </span>
                )}
              </td>
              <td className="p-3">{hora(m.created_at)}</td>
              <td className="p-3">
                {concepto(m.concepto_id)}
                {m.descripcion && <span className="block text-xs text-humo">{m.descripcion}</span>}
              </td>
              <td className="p-3">
                {m.tercero_id ? terceros[m.tercero_id]?.nombre : ""}
                {m.pedido_id ? <span className="block text-xs text-humo">Orden {m.pedido_id}</span> : null}
              </td>
              <td className="p-3">{NOMBRE_METODO[m.forma_pago as MetodoPago] ?? m.forma_pago}</td>
              <td className={`p-3 text-right font-semibold ${m.anulado ? "line-through" : m.tipo === "egreso" ? "text-peligro" : "text-ok"}`}>
                {m.tipo === "egreso" ? "-" : "+"}
                {cop(m.valor)}
              </td>
              <td className="whitespace-nowrap p-3 text-right">
                <button
                  className="text-xs font-semibold text-oro-oscuro"
                  onClick={() =>
                    imprimirHTML(
                      htmlMovimiento(
                        m,
                        concepto(m.concepto_id),
                        m.tercero_id ? terceros[m.tercero_id]?.nombre ?? null : null,
                        personal[m.creado_por ?? ""]?.nombre ?? "",
                        encabezadoDe(parametros),
                      ),
                    )
                  }
                >
                  Imprimir
                </button>
                {alAnular && !m.anulado && (
                  <button className="ml-3 text-xs font-semibold text-peligro" onClick={() => alAnular(m)}>
                    Anular
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Documentos() {
  const { supabase, esAdmin } = usePersonal();
  const { movs, conceptos, terceros } = useDocumentos();
  const [tipo, setTipo] = useState<"todos" | "ingreso" | "egreso">("todos");
  const [anular, setAnular] = useState<MovimientoCaja | null>(null);
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const vista = movs.filter((m) => tipo === "todos" || m.tipo === tipo);
  const total = (t: string) => movs.filter((m) => m.tipo === t && !m.anulado).reduce((a, m) => a + m.valor, 0);

  async function confirmarAnulacion() {
    if (!anular) return;
    setEnviando(true);
    const { error } = await supabase.rpc("anular_movimiento", { p_id: anular.id, p_motivo: motivo });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Documento anulado");
    setAnular(null);
    setMotivo("");
  }

  return (
    <>
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Dato titulo="Ingresos" valor={cop(total("ingreso"))} />
        <Dato titulo="Egresos" valor={cop(total("egreso"))} />
        <Dato titulo="Neto" valor={cop(total("ingreso") - total("egreso"))} oscuro />
      </div>
      <div className="mb-3 flex gap-2">
        {(["todos", "ingreso", "egreso"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTipo(t)}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${tipo === t ? "bg-tinta text-white" : "bg-white hover:bg-arena"}`}
          >
            {t === "todos" ? "Todos" : t === "ingreso" ? "Ingresos" : "Egresos"}
          </button>
        ))}
      </div>
      <ListaMovimientos movs={vista} conceptos={conceptos} terceros={terceros} alAnular={esAdmin ? setAnular : undefined} />
      {!esAdmin && <p className="mt-2 text-xs text-humo">Para anular un documento pide ayuda a un administrador.</p>}
      <Modal abierto={!!anular} alCerrar={() => setAnular(null)} titulo={`Anular ${anular?.tipo === "ingreso" ? "I" : "E"}-${anular?.numero ?? ""}`}>
        <p className="mb-3 text-sm text-humo">El documento queda visible como anulado y su valor deja de contar en el cierre.</p>
        <AreaTexto etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <Boton variante="peligro" tamano="lg" className="mt-4 w-full" disabled={motivo.trim().length < 4} cargando={enviando} onClick={confirmarAnulacion}>
          Anular documento
        </Boton>
      </Modal>
    </>
  );
}

export function IngresosEgresos() {
  const { supabase, esAdmin } = usePersonal();
  const { caja, mesas, formasPago, parametros, personal } = useDatosPOS();
  const { movs, conceptos, terceros } = useDocumentos();
  const [tipo, setTipo] = useState<"egreso" | "ingreso">("egreso");
  const [conceptoId, setConceptoId] = useState<number | null>(null);
  const [valor, setValor] = useState<number | "">("");
  const [forma, setForma] = useState("efectivo");
  const [tercero, setTercero] = useState<Tercero | null>(null);
  const [pedidoId, setPedidoId] = useState<number | null>(null);
  const [descripcion, setDescripcion] = useState("");
  const [ordenes, setOrdenes] = useState<Pedido[]>([]);
  const [reparto, setReparto] = useState<{ nombre: string; propinas: number }[]>([]);
  const [saldo, setSaldo] = useState<number | null>(null);
  const [enviando, setEnviando] = useState(false);

  const tope = Number(parametros.documentos_caja?.tope_egreso_cajero ?? 0);
  const lista = conceptos.filter((c) => c.activo && c.tipo === tipo && (!c.sistema || SISTEMA_PERMITIDO.includes(c.sistema)));
  const concepto = conceptos.find((c) => c.id === conceptoId) ?? null;
  const esAbono = concepto?.sistema === "abono_credito";
  const esDomicilio = concepto?.sistema === "pago_domicilio";
  const esPropinas = concepto?.sistema === "pago_propinas";

  useEffect(() => {
    if (!caja) return;
    supabase
      .from("pedidos")
      .select("*")
      .gte("created_at", new Date(new Date(caja.abierta_at).getTime() - 12 * 3600000).toISOString())
      .order("created_at", { ascending: false })
      .then(({ data }) => setOrdenes((data as Pedido[]) ?? []));
  }, [supabase, caja]);

  useEffect(() => {
    if (!esPropinas || !caja) return;
    supabase.rpc("reparto_propinas", { p_desde: caja.abierta_at, p_hasta: new Date().toISOString() }).then(({ data }) => {
      const d = data as { trabajadores?: { nombre: string; propinas: number }[] } | null;
      setReparto(d?.trabajadores ?? []);
    });
  }, [esPropinas, supabase, caja]);

  useEffect(() => {
    if (!esAbono || !tercero) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSaldo(null);
      return;
    }
    supabase.rpc("saldo_credito", { p_tercero_id: tercero.id }).then(({ data }) => setSaldo((data as number) ?? 0));
  }, [esAbono, tercero, supabase]);

  // Ordenes sugeridas: para domicilio primero las de la app con envío
  const ordenesSugeridas = useMemo(() => {
    const ok = ordenes.filter((p) => p.estado !== "anulado" && p.estado !== "rechazado");
    if (esDomicilio) return [...ok.filter((p) => p.tipo_entrega === "domicilio"), ...ok.filter((p) => p.tipo_entrega !== "domicilio")];
    return ok;
  }, [ordenes, esDomicilio]);

  function elegirPedido(id: number | null) {
    setPedidoId(id);
    const p = ordenes.find((x) => x.id === id);
    if (esDomicilio && p?.costo_domicilio && valor === "") setValor(p.costo_domicilio);
  }

  const formas = formasPago.filter((f) => f.activo && !NO_CAJA.includes(f.codigo));
  const faltaPedido = concepto?.pide_pedido && !pedidoId;
  const faltaTercero = (concepto?.pide_tercero || esAbono) && !tercero;
  const superaTope = tipo === "egreso" && !esAdmin && tope > 0 && Number(valor) > tope;

  async function guardar() {
    if (!concepto || !valor) return;
    setEnviando(true);
    const { data, error } = await supabase.rpc("registrar_movimiento", {
      p_concepto_id: concepto.id,
      p_valor: valor,
      p_forma_pago: forma,
      p_tercero_id: tercero?.id ?? null,
      p_pedido_id: pedidoId,
      p_descripcion: descripcion || null,
      p_banco_id: null,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    const m = data as MovimientoCaja;
    avisar(`${tipo === "ingreso" ? "Ingreso I" : "Egreso E"}-${m.numero} registrado`);
    if (parametros.documentos_caja?.imprimir_comprobante !== false) {
      imprimirHTML(htmlMovimiento(m, concepto.nombre, tercero?.nombre ?? null, personal[m.creado_por ?? ""]?.nombre ?? "", encabezadoDe(parametros)));
    }
    setValor("");
    setDescripcion("");
    setPedidoId(null);
    setTercero(null);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <Tarjeta className="lg:col-span-2">
        <div className="grid grid-cols-2 gap-2">
          {(["egreso", "ingreso"] as const).map((t) => (
            <button
              key={t}
              onClick={() => {
                setTipo(t);
                setConceptoId(null);
              }}
              className={`rounded-xl py-3 font-bold ${tipo === t ? (t === "egreso" ? "bg-peligro text-white" : "bg-ok text-white") : "bg-marmol"}`}
            >
              {t === "egreso" ? "Egreso, sale dinero" : "Ingreso, entra dinero"}
            </button>
          ))}
        </div>
        <p className="mb-2 mt-4 text-sm font-semibold">Concepto</p>
        <div className="flex flex-wrap gap-2">
          {lista.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                setConceptoId(c.id);
                setPedidoId(null);
              }}
              className={`rounded-xl px-3 py-2 text-sm font-semibold ${conceptoId === c.id ? "bg-tinta text-white" : "bg-marmol hover:bg-arena"}`}
            >
              {c.nombre}
            </button>
          ))}
        </div>

        {concepto && (
          <div className="mt-4 space-y-3">
            {concepto.pide_pedido && (
              <Selector etiqueta="Orden relacionada" value={pedidoId ?? ""} onChange={(e) => elegirPedido(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Elige la orden</option>
                {ordenesSugeridas.map((p) => (
                  <option key={p.id} value={p.id}>
                    Orden {p.id} · {destinoPedido(p, mesas)}
                    {p.costo_domicilio ? ` · domicilio ${cop(p.costo_domicilio)}` : ""}
                  </option>
                ))}
              </Selector>
            )}
            {(concepto.pide_tercero || esAbono) && (
              <SelectorTercero
                supabase={supabase}
                valor={tercero}
                alCambiar={setTercero}
                etiqueta={esAbono ? "Cliente que abona" : tipo === "egreso" ? "A quién se le paga" : "Quién entrega"}
                soloCredito={esAbono}
              />
            )}
            {esAbono && saldo !== null && (
              <p className="rounded-xl bg-oro/10 p-3 text-sm">
                Saldo pendiente <b>{cop(saldo)}</b>
              </p>
            )}
            {esPropinas && reparto.length > 0 && (
              <div className="rounded-xl bg-marmol p-3 text-sm">
                <p className="mb-1 font-semibold">Reparto de propinas del turno según presencia</p>
                {reparto.map((t) => (
                  <div key={t.nombre} className="flex justify-between">
                    <span>{t.nombre}</span>
                    <span className="font-semibold">{cop(t.propinas)}</span>
                  </div>
                ))}
              </div>
            )}
            <CampoValor
              etiqueta="Valor"
              valor={valor}
              alCambiar={setValor}
              atajos={tipo === "egreso" ? [5000, 6000, 8000, 10000, 20000] : undefined}
              ayuda={!esAdmin && tipo === "egreso" && tope ? `Egresos mayores a ${cop(tope)} los registra un administrador` : undefined}
            />
            <Selector etiqueta="Forma de pago" value={forma} onChange={(e) => setForma(e.target.value)}>
              {formas.map((f) => (
                <option key={f.codigo} value={f.codigo}>
                  {f.nombre}
                </option>
              ))}
            </Selector>
            <Campo etiqueta="Descripción" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Opcional" />
            {superaTope && <p className="text-sm font-semibold text-peligro">Supera el tope de {cop(tope)} para caja.</p>}
            <Boton
              variante={tipo === "egreso" ? "peligro" : "ok"}
              tamano="lg"
              className="w-full"
              disabled={!valor || !!faltaPedido || !!faltaTercero || superaTope}
              cargando={enviando}
              onClick={guardar}
            >
              Registrar {tipo} de {cop(Number(valor) || 0)}
            </Boton>
          </div>
        )}
      </Tarjeta>
      <div className="lg:col-span-3">
        <h2 className="mb-2 text-sm font-bold uppercase tracking-widest text-humo">Documentos de este turno</h2>
        <ListaMovimientos movs={movs} conceptos={conceptos} terceros={terceros} />
      </div>
    </div>
  );
}

export function Traslados() {
  const { supabase } = usePersonal();
  const { parametros, personal } = useDatosPOS();
  const { movs, conceptos, terceros } = useDocumentos();
  const [valor, setValor] = useState<number | "">("");
  const [destino, setDestino] = useState("Caja fuerte");
  const [bancos, setBancos] = useState<{ id: number; nombre: string; numero_cuenta: string | null }[]>([]);
  const [bancoId, setBancoId] = useState<number | null>(null);
  const [notas, setNotas] = useState("");
  const [enviando, setEnviando] = useState(false);
  const traslado = conceptos.find((c) => c.sistema === "traslado");
  const lista = movs.filter((m) => m.concepto_id === traslado?.id);

  useEffect(() => {
    supabase
      .from("bancos")
      .select("*")
      .eq("activo", true)
      .then(({ data }) => setBancos((data as typeof bancos) ?? []));
  }, [supabase]);

  async function guardar() {
    setEnviando(true);
    const banco = bancos.find((b) => b.id === bancoId);
    const { data, error } = await supabase.rpc("trasladar_efectivo", {
      p_valor: valor,
      p_destino: destino === "Banco" ? `banco ${banco?.nombre ?? ""}`.trim() : destino,
      p_banco_id: destino === "Banco" ? bancoId : null,
      p_notas: notas || null,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    const m = data as MovimientoCaja;
    avisar(`Traslado E-${m.numero} registrado`);
    imprimirHTML(htmlMovimiento(m, "Traslado de efectivo", null, personal[m.creado_por ?? ""]?.nombre ?? "", encabezadoDe(parametros)));
    setValor("");
    setNotas("");
  }

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <Tarjeta className="lg:col-span-2">
        <CampoValor etiqueta="Efectivo que sale de la caja" valor={valor} alCambiar={setValor} atajos={[100000, 200000, 500000, 1000000]} />
        <p className="mb-2 mt-4 text-sm font-semibold">Destino</p>
        <div className="grid grid-cols-2 gap-2">
          {["Caja fuerte", "Banco"].map((d) => (
            <button key={d} onClick={() => setDestino(d)} className={`rounded-xl py-2.5 font-semibold ${destino === d ? "bg-tinta text-white" : "bg-marmol"}`}>
              {d}
            </button>
          ))}
        </div>
        {destino === "Banco" && (
          <Selector className="mt-3" etiqueta="Cuenta" value={bancoId ?? ""} onChange={(e) => setBancoId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Elige la cuenta</option>
            {bancos.map((b) => (
              <option key={b.id} value={b.id}>
                {b.nombre} {b.numero_cuenta ?? ""}
              </option>
            ))}
          </Selector>
        )}
        <Campo className="mt-3" etiqueta="Notas" value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Quién lo recibe" />
        <Boton variante="primario" tamano="lg" className="mt-4 w-full" disabled={!valor || (destino === "Banco" && !bancoId)} cargando={enviando} onClick={guardar}>
          Registrar traslado
        </Boton>
        <p className="mt-3 text-xs text-humo">
          El traslado baja el efectivo esperado del cierre. Si existe una segunda caja, aquí se elegiría como destino.
        </p>
      </Tarjeta>
      <div className="lg:col-span-3">
        <h2 className="mb-2 text-sm font-bold uppercase tracking-widest text-humo">Traslados del turno</h2>
        <ListaMovimientos movs={lista} conceptos={conceptos} terceros={terceros} />
        {lista.length > 0 && <p className="mt-2 text-sm text-humo">Último {fechaHora(lista[0].created_at)}</p>}
      </div>
    </div>
  );
}
