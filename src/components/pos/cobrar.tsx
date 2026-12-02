"use client";

import { useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { avisar } from "@/components/avisos";
import { Boton, Modal } from "@/components/ui";
import { cop, NOMBRE_METODO } from "@/lib/formato";
import { htmlRecibo, imprimirHTML } from "@/lib/impresion";
import { mensajeError } from "@/lib/supabase";
import type { MetodoPago, Pedido, PedidoItem } from "@/lib/tipos";

interface FilaPago {
  metodo: MetodoPago;
  monto: number;
  referencia: string;
}

const METODOS_SALON: MetodoPago[] = ["efectivo", "tarjeta", "transferencia", "nequi"];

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
}: {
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
  const [cobrado, setCobrado] = useState<{ pedido: Pedido; pagos: FilaPago[] } | null>(null);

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
    const t = base + (modo === "sugerida" ? sugerida : 0);
    setPagos([{ metodo: metodo0, monto: t, referencia: "" }]);
  }, [abierto, canal, metodo0, base, sugerida]);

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
    const lista = [...METODOS_SALON];
    if (pedido.canal === "rappi") lista.unshift("rappi");
    if (pedido.canal === "didi") lista.unshift("didi");
    if (pedido.canal === "app") lista.push("wompi");
    return lista;
  }, [pedido.canal]);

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
    const { error } = await supabase.rpc("cobrar_pedido", {
      p_pedido_id: pedido.id,
      p_propina: propina,
      p_pagos: filas.map((p) => ({ metodo: p.metodo, monto: p.monto, referencia: p.referencia || null })),
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(`Pedido ${pedido.id} cobrado`);
    setCobrado({ pedido: { ...pedido, propina, total }, pagos: filas });
  }

  if (cobrado) {
    return (
      <Modal abierto={abierto} alCerrar={alCobrar} titulo="Cobro registrado">
        <div className="text-center">
          <p className="text-sm text-humo">Total cobrado</p>
          <p className="text-4xl font-bold">{cop(cobrado.pedido.total)}</p>
          {cambio > 0 && (
            <p className="mt-3 rounded-2xl bg-oro/15 py-3 text-xl font-bold text-oro-oscuro">Cambio {cop(cambio)}</p>
          )}
        </div>
        <div className="mt-6 grid gap-2">
          <Boton
            variante="secundario"
            tamano="lg"
            onClick={() =>
              imprimirHTML(
                htmlRecibo(cobrado.pedido, items, destino, cobrado.pagos, typeof recibido === "number" ? recibido : undefined),
              )
            }
          >
            Imprimir comprobante
          </Boton>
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
                    {NOMBRE_METODO[m]}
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
        {falta !== 0 && (
          <p className="mt-2 text-sm font-semibold text-peligro">
            {falta > 0 ? `Faltan ${cop(falta)}` : `Sobran ${cop(-falta)}`} para cuadrar el total
          </p>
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

      <Boton variante="ok" tamano="lg" className="mt-5 w-full" disabled={falta !== 0} cargando={enviando} onClick={cobrar}>
        Confirmar cobro de {cop(total)}
      </Boton>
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
