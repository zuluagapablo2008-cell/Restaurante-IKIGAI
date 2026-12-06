"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { CampoValor, Dato } from "@/components/pos/menu-caja";
import { Boton, Modal, Selector, Vacio } from "@/components/ui";
import { cop, fechaHora } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";
import { encabezadoDe, htmlMovimiento, imprimirHTML } from "@/lib/impresion";
import { mensajeError } from "@/lib/supabase";
import type { ConceptoCaja, MovimientoCaja } from "@/lib/tipos";

// La cartera se calcula desde siempre hasta mañana
const rangoTotal = () => ({ p_desde: "2000-01-01T00:00:00Z", p_hasta: new Date(Date.now() + 86400000).toISOString() });

interface Cuenta {
  tercero_id: number;
  tercero: string;
  documento: string;
  cupo: number;
  cargos: number;
  abonos: number;
  saldo: number;
}
interface Movimiento {
  fecha: string;
  documento: string;
  descripcion: string;
  cargo: number;
  abono: number;
  saldo: number;
}

export function Creditos() {
  const { supabase } = usePersonal();
  const { formasPago, parametros, personal } = useDatosPOS();
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [detalle, setDetalle] = useState<Cuenta | null>(null);
  const [movs, setMovs] = useState<Movimiento[]>([]);
  const [abono, setAbono] = useState<number | "">("");
  const [forma, setForma] = useState("transferencia");
  const [concepto, setConcepto] = useState<ConceptoCaja | null>(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    const [c, k] = await Promise.all([
      supabase.rpc("informe", { p_tipo: "cartera", ...rangoTotal(), p_filtros: {} }),
      supabase.from("conceptos_caja").select("*").eq("sistema", "abono_credito").maybeSingle(),
    ]);
    setCuentas((c.data as Cuenta[]) ?? []);
    setConcepto((k.data as ConceptoCaja) ?? null);
  }, [supabase]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["movimientos_caja", "pedidos"], cargar);

  async function abrir(c: Cuenta) {
    setDetalle(c);
    setAbono("");
    const { data } = await supabase.rpc("informe", { p_tipo: "cartera", ...rangoTotal(), p_filtros: { tercero_id: c.tercero_id } });
    setMovs((data as Movimiento[]) ?? []);
  }

  async function abonar() {
    if (!detalle || !concepto) return;
    setEnviando(true);
    const { data, error } = await supabase.rpc("registrar_movimiento", {
      p_concepto_id: concepto.id,
      p_valor: abono,
      p_forma_pago: forma,
      p_tercero_id: detalle.tercero_id,
      p_pedido_id: null,
      p_descripcion: `Abono a la cuenta de ${detalle.tercero}`,
      p_banco_id: null,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    const m = data as MovimientoCaja;
    avisar(`Abono I-${m.numero} registrado`);
    imprimirHTML(htmlMovimiento(m, concepto.nombre, detalle.tercero, personal[m.creado_por ?? ""]?.nombre ?? "", encabezadoDe(parametros)));
    await cargar();
    await abrir({ ...detalle, saldo: detalle.saldo - Number(abono) });
  }

  const total = cuentas.reduce((a, c) => a + c.saldo, 0);
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Dato titulo="Clientes con crédito" valor={cuentas.length} />
        <Dato titulo="Cartera por cobrar" valor={cop(total)} oscuro />
      </div>
      <p className="mb-3 text-sm text-humo">
        Para vender a crédito, al cobrar una cuenta elige la forma de pago Crédito y el cliente. El cupo se asigna en{" "}
        <Link href="/pos/tablas/terceros" className="font-semibold text-oro-oscuro">
          Tablas, terceros
        </Link>
        .
      </p>
      {!cuentas.length && <Vacio titulo="Ningún cliente tiene crédito todavía" />}
      <div className="overflow-x-auto rounded-2xl border border-arena bg-white">
        <table className="w-full text-sm">
          <thead className="bg-marmol text-left text-xs uppercase text-humo">
            <tr>
              <th className="p-3">Cliente</th>
              <th className="p-3 text-right">Cupo</th>
              <th className="p-3 text-right">Consumos</th>
              <th className="p-3 text-right">Abonos</th>
              <th className="p-3 text-right">Saldo</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-arena">
            {cuentas.map((c) => (
              <tr key={c.tercero_id}>
                <td className="p-3">
                  <p className="font-semibold">{c.tercero}</p>
                  <p className="text-xs text-humo">{c.documento}</p>
                </td>
                <td className="p-3 text-right">{cop(c.cupo)}</td>
                <td className="p-3 text-right">{cop(c.cargos)}</td>
                <td className="p-3 text-right">{cop(c.abonos)}</td>
                <td className={`p-3 text-right font-bold ${c.cupo && c.saldo > c.cupo * 0.9 ? "text-peligro" : ""}`}>{cop(c.saldo)}</td>
                <td className="p-3 text-right">
                  <button className="text-xs font-semibold text-oro-oscuro" onClick={() => abrir(c)}>
                    Estado de cuenta y abono
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal abierto={!!detalle} alCerrar={() => setDetalle(null)} titulo={detalle?.tercero} ancho="max-w-2xl">
        {detalle && (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Dato titulo="Cupo" valor={cop(detalle.cupo)} />
              <Dato titulo="Disponible" valor={cop(Math.max(0, detalle.cupo - detalle.saldo))} />
              <Dato titulo="Saldo" valor={cop(detalle.saldo)} oscuro />
            </div>
            <div className="mt-3 max-h-64 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-humo">
                  <tr>
                    <th className="py-1">Fecha</th>
                    <th className="py-1">Documento</th>
                    <th className="py-1 text-right">Cargo</th>
                    <th className="py-1 text-right">Abono</th>
                    <th className="py-1 text-right">Saldo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-arena">
                  {movs.map((m, i) => (
                    <tr key={i}>
                      <td className="py-1.5">{fechaHora(m.fecha)}</td>
                      <td className="py-1.5">{m.documento}</td>
                      <td className="py-1.5 text-right">{m.cargo ? cop(m.cargo) : ""}</td>
                      <td className="py-1.5 text-right text-ok">{m.abono ? cop(m.abono) : ""}</td>
                      <td className="py-1.5 text-right font-semibold">{cop(m.saldo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {detalle.saldo > 0 && (
              <div className="mt-4 grid gap-3 rounded-2xl bg-marmol p-3 sm:grid-cols-2">
                <CampoValor etiqueta="Valor del abono" valor={abono} alCambiar={setAbono} atajos={[detalle.saldo]} />
                <Selector etiqueta="Forma de pago" value={forma} onChange={(e) => setForma(e.target.value)}>
                  {formasPago
                    .filter((f) => f.activo && !["credito", "bono", "retencion", "rappi", "didi", "wompi"].includes(f.codigo))
                    .map((f) => (
                      <option key={f.codigo} value={f.codigo}>
                        {f.nombre}
                      </option>
                    ))}
                </Selector>
                <Boton variante="ok" tamano="lg" className="sm:col-span-2" disabled={!abono || Number(abono) > detalle.saldo} cargando={enviando} onClick={abonar}>
                  Registrar abono
                </Boton>
              </div>
            )}
          </>
        )}
      </Modal>
    </>
  );
}
