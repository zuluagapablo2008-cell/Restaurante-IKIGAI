"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { AreaTexto, Boton, Campo, Modal, Tarjeta, Vacio } from "@/components/ui";
import { cop, fechaHora, NOMBRE_METODO } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";
import { htmlCierreCaja, imprimirHTML } from "@/lib/impresion";
import { mensajeError } from "@/lib/supabase";
import type { Caja, MetodoPago, Pedido } from "@/lib/tipos";

const DENOMINACIONES = [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50];

interface Pago {
  metodo: MetodoPago;
  monto: number;
  pedido_id: number;
}

export default function PaginaCaja() {
  const { supabase, puedeCobrar, esAdmin } = usePersonal();
  const { caja, pedidos, personal, recargar } = useDatosPOS();
  const [base, setBase] = useState<number | "">("");
  const [pagos, setPagos] = useState<Pago[]>([]);
  const [cobrados, setCobrados] = useState<Pedido[]>([]);
  const [historial, setHistorial] = useState<Caja[]>([]);
  const [conteo, setConteo] = useState<Record<number, number>>({});
  const [otroValor, setOtroValor] = useState<number | "">("");
  const [notas, setNotas] = useState("");
  const [cerrando, setCerrando] = useState(false);
  const [resultado, setResultado] = useState<Caja | null>(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    const h = await supabase.from("cajas").select("*").eq("estado", "cerrada").order("cerrada_at", { ascending: false }).limit(10);
    setHistorial((h.data as Caja[]) ?? []);
    if (!caja) return;
    const [p, c] = await Promise.all([
      supabase.from("pagos").select("metodo,monto,pedido_id").eq("caja_id", caja.id),
      supabase.from("pedidos").select("*").eq("caja_id", caja.id),
    ]);
    setPagos((p.data as Pago[]) ?? []);
    setCobrados((c.data as Pedido[]) ?? []);
  }, [supabase, caja]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["pedidos", "cajas"], cargar);

  const resumen = useMemo(() => {
    const porMetodo: Record<string, number> = {};
    for (const p of pagos) porMetodo[p.metodo] = (porMetodo[p.metodo] ?? 0) + p.monto;
    const propinas: Record<string, number> = {};
    for (const p of cobrados) {
      const n = personal[p.mesero_id ?? ""]?.nombre ?? "Sin mesero";
      propinas[n] = (propinas[n] ?? 0) + p.propina;
    }
    return {
      porMetodo,
      propinas,
      total: pagos.reduce((a, p) => a + p.monto, 0),
      ventas: cobrados.reduce((a, p) => a + p.subtotal - p.descuento, 0),
      propinaTotal: cobrados.reduce((a, p) => a + p.propina, 0),
    };
  }, [pagos, cobrados, personal]);

  const contado = DENOMINACIONES.reduce((a, d) => a + d * (conteo[d] ?? 0), 0) + (Number(otroValor) || 0);
  const abiertos = pedidos.filter((p) => ["abierto", "listo", "en_camino"].includes(p.estado)).length;

  if (!puedeCobrar) return <div className="p-6"><Vacio titulo="Solo caja y administración pueden ver esta sección" /></div>;

  async function abrir() {
    if (base === "") return;
    setEnviando(true);
    const { error } = await supabase.rpc("abrir_caja", { p_base: base });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Caja abierta");
    setBase("");
    recargar();
  }

  async function cerrar() {
    setEnviando(true);
    const { data, error } = await supabase.rpc("cerrar_caja", { p_efectivo_contado: contado, p_notas: notas || null });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    setCerrando(false);
    setResultado(data as Caja);
    setConteo({});
    setOtroValor("");
    setNotas("");
    recargar();
    cargar();
  }

  const nombre = (id: string | null) => (id ? personal[id]?.nombre ?? "" : "");

  return (
    <div className="mx-auto max-w-5xl p-3 sm:p-5">
      <h1 className="titulo mb-4 text-3xl">Caja</h1>

      {!caja ? (
        <Tarjeta className="max-w-md">
          <p className="font-semibold">La caja está cerrada</p>
          <p className="mb-4 text-sm text-humo">Ábrela con la base en efectivo para poder cobrar.</p>
          <Campo
            etiqueta="Base inicial en efectivo"
            type="number"
            inputMode="numeric"
            value={base}
            onChange={(e) => setBase(e.target.value === "" ? "" : Number(e.target.value))}
          />
          <Boton variante="oro" tamano="lg" className="mt-4 w-full" disabled={base === ""} cargando={enviando} onClick={abrir}>
            Abrir caja
          </Boton>
        </Tarjeta>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Tarjeta className="lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">Caja #{caja.id} abierta</p>
                <p className="text-sm text-humo">
                  Por {nombre(caja.abierta_por)} · {fechaHora(caja.abierta_at)} · base {cop(caja.base_inicial)}
                </p>
              </div>
              <Boton variante="primario" onClick={() => setCerrando(true)}>
                Hacer cierre de caja
              </Boton>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Dato titulo="Pedidos cobrados" valor={String(cobrados.length)} />
              <Dato titulo="Ventas" valor={cop(resumen.ventas)} />
              <Dato titulo="Propinas" valor={cop(resumen.propinaTotal)} />
              <Dato titulo="Recaudado" valor={cop(resumen.total)} />
              <Dato titulo="Cuentas abiertas" valor={String(abiertos)} />
              {esAdmin && <Dato titulo="Efectivo esperado" valor={cop(caja.base_inicial + (resumen.porMetodo.efectivo ?? 0))} />}
            </div>
            <h3 className="mb-2 mt-5 text-sm font-bold">Por método de pago</h3>
            <ul className="divide-y divide-arena text-sm">
              {Object.entries(resumen.porMetodo).map(([m, v]) => (
                <li key={m} className="flex justify-between py-1.5">
                  <span>{NOMBRE_METODO[m as MetodoPago]}</span>
                  <span className="font-semibold">{cop(v)}</span>
                </li>
              ))}
              {!pagos.length && <li className="py-2 text-humo">Aún no hay pagos en esta caja.</li>}
            </ul>
          </Tarjeta>
          <Tarjeta>
            <h3 className="mb-2 text-sm font-bold">Propinas por mesero</h3>
            <ul className="divide-y divide-arena text-sm">
              {Object.entries(resumen.propinas)
                .filter(([, v]) => v > 0)
                .map(([n, v]) => (
                  <li key={n} className="flex justify-between py-1.5">
                    <span>{n}</span>
                    <span className="font-semibold">{cop(v)}</span>
                  </li>
                ))}
              {resumen.propinaTotal === 0 && <li className="py-2 text-humo">Sin propinas todavía.</li>}
            </ul>
          </Tarjeta>
        </div>
      )}

      <h2 className="mb-2 mt-8 text-sm font-bold uppercase tracking-widest text-humo">Últimos cierres</h2>
      <div className="overflow-x-auto rounded-2xl border border-arena bg-white">
        <table className="w-full text-sm">
          <thead className="bg-marmol text-left text-xs uppercase text-humo">
            <tr>
              <th className="p-3">Caja</th>
              <th className="p-3">Cerró</th>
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
                <td className="p-3 text-right">{cop(c.resumen?.total_recaudado)}</td>
                <td className={`p-3 text-right font-semibold ${c.diferencia ? "text-peligro" : "text-ok"}`}>{cop(c.diferencia)}</td>
                <td className="p-3 text-right">
                  <button
                    className="text-xs font-semibold text-oro-oscuro"
                    onClick={() => imprimirHTML(htmlCierreCaja(c, nombre(c.abierta_por), nombre(c.cerrada_por)))}
                  >
                    Imprimir
                  </button>
                </td>
              </tr>
            ))}
            {!historial.length && (
              <tr>
                <td colSpan={5} className="p-4 text-center text-humo">
                  Todavía no hay cierres.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal abierto={cerrando} alCerrar={() => setCerrando(false)} titulo="Cierre de caja" ancho="max-w-xl">
        {abiertos > 0 && (
          <p className="mb-3 rounded-xl bg-alerta/10 p-3 text-sm text-alerta">
            Hay {abiertos} cuenta(s) sin cobrar. Puedes cerrar igual, quedarán para la siguiente caja.
          </p>
        )}
        <p className="mb-3 text-sm text-humo">
          Cuenta el efectivo que hay en la caja, incluida la base. El sistema compara con lo esperado al cerrar.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {DENOMINACIONES.map((d) => (
            <label key={d} className="flex items-center gap-2 rounded-xl bg-marmol px-3 py-2 text-sm">
              <span className="w-16 font-semibold">{cop(d)}</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                className="w-full min-w-0 rounded-lg border border-arena px-2 py-1"
                value={conteo[d] || ""}
                onChange={(e) => setConteo((c) => ({ ...c, [d]: Math.max(0, Number(e.target.value) || 0) }))}
              />
            </label>
          ))}
        </div>
        <Campo
          className="mt-3"
          etiqueta="O escribe el total contado"
          type="number"
          inputMode="numeric"
          value={otroValor}
          onChange={(e) => setOtroValor(e.target.value === "" ? "" : Number(e.target.value))}
        />
        <AreaTexto className="mt-3" etiqueta="Notas del cierre" value={notas} onChange={(e) => setNotas(e.target.value)} />
        <div className="mt-4 rounded-2xl bg-tinta p-4 text-white">
          <p className="text-sm text-white/70">Efectivo contado</p>
          <p className="text-3xl font-bold">{cop(contado)}</p>
        </div>
        <Boton variante="oro" tamano="lg" className="mt-4 w-full" cargando={enviando} onClick={cerrar}>
          Cerrar caja
        </Boton>
      </Modal>

      <Modal abierto={!!resultado} alCerrar={() => setResultado(null)} titulo="Caja cerrada">
        {resultado && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <Dato titulo="Esperado" valor={cop(resultado.efectivo_esperado)} />
              <Dato titulo="Contado" valor={cop(resultado.efectivo_contado)} />
              <Dato titulo="Diferencia" valor={cop(resultado.diferencia)} alerta={!!resultado.diferencia} />
            </div>
            {resultado.diferencia ? (
              <p className="rounded-xl bg-peligro/10 p-3 text-sm text-peligro">
                {resultado.diferencia < 0 ? "Falta" : "Sobra"} efectivo. El dueño verá esta diferencia en su app.
              </p>
            ) : (
              <p className="rounded-xl bg-ok/10 p-3 text-sm text-ok">La caja cuadra perfecto.</p>
            )}
            <Boton
              variante="secundario"
              tamano="lg"
              className="w-full"
              onClick={() => imprimirHTML(htmlCierreCaja(resultado, nombre(resultado.abierta_por), nombre(resultado.cerrada_por)))}
            >
              Imprimir cierre
            </Boton>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Dato({ titulo, valor, alerta }: { titulo: string; valor: string; alerta?: boolean }) {
  return (
    <div className="rounded-xl bg-marmol p-3">
      <p className="text-xs text-humo">{titulo}</p>
      <p className={`text-lg font-bold ${alerta ? "text-peligro" : ""}`}>{valor}</p>
    </div>
  );
}

