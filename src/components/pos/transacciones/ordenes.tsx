"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { Insignia, Vacio } from "@/components/ui";
import { cop, duracion, hora, minutosDesde, NOMBRE_CANAL, NOMBRE_ESTADO } from "@/lib/formato";
import { useAhora, useTiempoReal } from "@/lib/hooks";
import type { Mesa, Pedido } from "@/lib/tipos";

export function destinoPedido(p: Pedido, mesas: Mesa[]) {
  const m = mesas.find((x) => x.id === p.mesa_id);
  if (p.canal === "mesa") return m?.nombre ?? "Mesa";
  if (p.canal === "app") return `App · ${p.cliente_nombre ?? ""}`;
  const ref = p.referencia_externa ? ` #${p.referencia_externa}` : "";
  return `${NOMBRE_CANAL[p.canal]}${ref}${p.cliente_nombre ? ` · ${p.cliente_nombre}` : ""}`;
}

export function factura(p: Pick<Pedido, "factura_prefijo" | "factura_numero">) {
  return p.factura_numero ? `${p.factura_prefijo ?? ""}${p.factura_numero}` : "";
}

export function Facturar() {
  const { pedidos, mesas, personal } = useDatosPOS();
  const ahora = useAhora();
  const cuentas = pedidos
    .filter((p) => ["abierto", "listo", "en_camino"].includes(p.estado))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (!cuentas.length) return <Vacio titulo="No hay cuentas abiertas" texto="Cuando un mesero abra una mesa aparecerá aquí para cobrarla." />;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {cuentas.map((p) => {
        const min = minutosDesde(p.created_at, ahora);
        return (
          <Link
            key={p.id}
            href={`/pos/pedido/${p.id}`}
            className="rounded-2xl border border-arena bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-oro"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold">{destinoPedido(p, mesas)}</p>
                <p className="text-xs text-humo">
                  Orden {p.id} · {personal[p.mesero_id ?? ""]?.nombre ?? "Caja"} · {hora(p.created_at)}
                </p>
              </div>
              <Insignia color={p.estado === "listo" ? "ok" : min > 90 ? "alerta" : "gris"}>{NOMBRE_ESTADO[p.estado]}</Insignia>
            </div>
            <div className="mt-3 flex items-end justify-between">
              <span className="text-xs text-humo">{duracion(min)}</span>
              <span className="text-xl font-bold">{cop(p.subtotal - p.descuento + p.costo_domicilio)}</span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

const FILTROS = [
  { clave: "todas", texto: "Todas" },
  { clave: "abiertas", texto: "Abiertas" },
  { clave: "cerrado", texto: "Cobradas" },
  { clave: "anulado", texto: "Anuladas" },
];

export function Ordenes() {
  const { supabase } = usePersonal();
  const { caja, mesas, personal } = useDatosPOS();
  const [lista, setLista] = useState<Pedido[]>([]);
  const [filtro, setFiltro] = useState("todas");

  const cargar = useCallback(async () => {
    if (!caja) return;
    const { data } = await supabase
      .from("pedidos")
      .select("*")
      .gte("created_at", new Date(new Date(caja.abierta_at).getTime() - 12 * 3600000).toISOString())
      .order("created_at", { ascending: false });
    setLista((data as Pedido[]) ?? []);
  }, [supabase, caja]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["pedidos"], cargar);

  const vista = useMemo(
    () =>
      lista.filter((p) =>
        filtro === "todas" ? true : filtro === "abiertas" ? ["pendiente", "abierto", "listo", "en_camino"].includes(p.estado) : p.estado === filtro,
      ),
    [lista, filtro],
  );

  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        {FILTROS.map((f) => (
          <button
            key={f.clave}
            onClick={() => setFiltro(f.clave)}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${filtro === f.clave ? "bg-tinta text-white" : "bg-white text-carbon hover:bg-arena"}`}
          >
            {f.texto}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto rounded-2xl border border-arena bg-white">
        <table className="w-full text-sm">
          <thead className="bg-marmol text-left text-xs uppercase text-humo">
            <tr>
              <th className="p-3">Orden</th>
              <th className="p-3">Factura</th>
              <th className="p-3">Destino</th>
              <th className="p-3">Mesero</th>
              <th className="p-3">Hora</th>
              <th className="p-3">Estado</th>
              <th className="p-3 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-arena">
            {vista.map((p) => (
              <tr key={p.id} className="hover:bg-marmol/60">
                <td className="p-3">
                  <Link href={`/pos/pedido/${p.id}`} className="font-semibold text-oro-oscuro">
                    {p.id}
                  </Link>
                </td>
                <td className="p-3">{factura(p)}</td>
                <td className="p-3">{destinoPedido(p, mesas)}</td>
                <td className="p-3">{personal[p.mesero_id ?? ""]?.nombre ?? ""}</td>
                <td className="p-3">{hora(p.created_at)}</td>
                <td className="p-3">
                  <Insignia color={p.estado === "cerrado" ? "ok" : p.estado === "anulado" || p.estado === "rechazado" ? "peligro" : "oro"}>
                    {NOMBRE_ESTADO[p.estado]}
                  </Insignia>
                  {!!p.devuelto && <span className="ml-1 text-xs text-peligro">devolución {cop(p.devuelto)}</span>}
                </td>
                <td className="p-3 text-right font-semibold">{cop(p.estado === "cerrado" ? p.total : p.subtotal - p.descuento)}</td>
              </tr>
            ))}
            {!vista.length && (
              <tr>
                <td colSpan={7} className="p-4 text-center text-humo">
                  No hay órdenes con este filtro.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
