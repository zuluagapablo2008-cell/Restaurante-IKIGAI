"use client";

import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { avisar } from "@/components/avisos";
import { Boton, Cargando, Insignia, Vacio } from "@/components/ui";
import { cop, fechaHora, hora, NOMBRE_CANAL } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";
import { mensajeError } from "@/lib/supabase";
import type { Mesa, Pedido, PedidoItem, Perfil, Solicitud } from "@/lib/tipos";

const TITULO: Record<Solicitud["tipo"], string> = {
  anular_item: "Anular producto",
  anular_pedido: "Anular cuenta completa",
  descuento: "Descuento",
  cortesia: "Cortesía",
};

export function ListaSolicitudes({
  supabase,
  miId,
  esDueno,
  esAdmin = true,
}: {
  supabase: SupabaseClient;
  miId: string;
  esDueno: boolean;
  esAdmin?: boolean;
}) {
  const [pendientes, setPendientes] = useState<Solicitud[]>([]);
  const [historial, setHistorial] = useState<Solicitud[]>([]);
  const [pedidos, setPedidos] = useState<Record<number, Pedido>>({});
  const [items, setItems] = useState<Record<number, PedidoItem>>({});
  const [personas, setPersonas] = useState<Record<string, Perfil>>({});
  const [mesas, setMesas] = useState<Record<number, Mesa>>({});
  const [notas, setNotas] = useState<Record<number, string>>({});
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState<number | null>(null);

  const cargar = useCallback(async () => {
    const [p, h] = await Promise.all([
      supabase.from("solicitudes").select("*").eq("estado", "pendiente").order("created_at"),
      supabase.from("solicitudes").select("*").neq("estado", "pendiente").order("resuelto_at", { ascending: false }).limit(40),
    ]);
    const todas = [...((p.data as Solicitud[]) ?? []), ...((h.data as Solicitud[]) ?? [])];
    const idsPedido = [...new Set(todas.map((s) => s.pedido_id))];
    const idsItem = [...new Set(todas.map((s) => s.item_id).filter(Boolean))] as number[];
    const [ped, it, per, me] = await Promise.all([
      idsPedido.length ? supabase.from("pedidos").select("*").in("id", idsPedido) : Promise.resolve({ data: [] }),
      idsItem.length ? supabase.from("pedido_items").select("*").in("id", idsItem) : Promise.resolve({ data: [] }),
      supabase.from("perfiles").select("*").neq("rol", "cliente"),
      supabase.from("mesas").select("*"),
    ]);
    setPendientes((p.data as Solicitud[]) ?? []);
    setHistorial((h.data as Solicitud[]) ?? []);
    setPedidos(Object.fromEntries(((ped.data as Pedido[]) ?? []).map((x) => [x.id, x])));
    setItems(Object.fromEntries(((it.data as PedidoItem[]) ?? []).map((x) => [x.id, x])));
    setPersonas(Object.fromEntries(((per.data as Perfil[]) ?? []).map((x) => [x.id, x])));
    setMesas(Object.fromEntries(((me.data as Mesa[]) ?? []).map((x) => [x.id, x])));
    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["solicitudes"], cargar);

  async function resolver(s: Solicitud, aprobar: boolean) {
    setOcupado(s.id);
    const { error } = await supabase.rpc("resolver_solicitud", { p_id: s.id, p_aprobar: aprobar, p_nota: notas[s.id] || null });
    setOcupado(null);
    if (error) return avisar(mensajeError(error), "error");
    avisar(aprobar ? "Aprobada" : "Rechazada");
    cargar();
  }

  if (cargando) return <Cargando />;

  const destino = (pid: number) => {
    const p = pedidos[pid];
    if (!p) return `Pedido ${pid}`;
    if (p.canal === "mesa") return mesas[p.mesa_id ?? 0]?.nombre ?? "Mesa";
    return `${NOMBRE_CANAL[p.canal]}${p.referencia_externa ? ` #${p.referencia_externa}` : ""}`;
  };

  const detalle = (s: Solicitud) => {
    if (s.tipo === "anular_item") {
      const i = items[s.item_id ?? 0];
      return i
        ? `${s.cantidad} × ${i.nombre}${i.variante && i.variante !== "Entero" ? ` ${i.variante}` : ""} · ${cop(i.precio_unitario * (s.cantidad ?? 1))}${
            i.comanda_id ? " · ya estaba en cocina" : ""
          }`
        : "";
    }
    if (s.tipo === "anular_pedido") return `Cuenta por ${cop(s.monto)}`;
    if (s.tipo === "cortesia") {
      const i = items[s.item_id ?? 0];
      return `${s.cantidad ?? 1} × ${i?.nombre ?? "producto"} sin costo · ${cop(s.monto)}`;
    }
    return `${cop(s.monto)} sobre ${cop(pedidos[s.pedido_id]?.subtotal)}`;
  };

  return (
    <div>
      {pendientes.length === 0 ? (
        <Vacio titulo="No hay nada por aprobar" texto="Cuando un mesero pida un descuento, una cortesía o anular algo, aparecerá aquí." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {pendientes.map((s) => {
            const anulacion = s.tipo === "anular_item" || s.tipo === "anular_pedido";
            const propia = anulacion && s.solicitado_por === miId && !esDueno;
            return (
              <article key={s.id} className="rounded-2xl border-2 border-alerta/50 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Insignia color="alerta">{TITULO[s.tipo]}</Insignia>
                    <p className="mt-2 text-lg font-bold">{destino(s.pedido_id)}</p>
                    <p className="text-sm">{detalle(s)}</p>
                  </div>
                  <span className="text-xs text-humo">{hora(s.created_at)}</span>
                </div>
                <p className="mt-2 rounded-xl bg-marmol p-2 text-sm">
                  <b>{personas[s.solicitado_por]?.nombre ?? "Alguien"}</b>: {s.motivo}
                </p>
                <input
                  className="mt-2 w-full rounded-xl border border-arena px-3 py-2 text-sm"
                  placeholder="Nota opcional"
                  value={notas[s.id] ?? ""}
                  onChange={(e) => setNotas((n) => ({ ...n, [s.id]: e.target.value }))}
                />
                {anulacion && !esAdmin ? (
                  <p className="mt-2 text-sm text-humo">Las anulaciones las aprueba un administrador o el dueño.</p>
                ) : propia ? (
                  <p className="mt-2 text-sm text-humo">No puedes aprobar tu propia solicitud. Debe hacerlo otro administrador o el dueño.</p>
                ) : (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Boton variante="secundario" cargando={ocupado === s.id} onClick={() => resolver(s, false)}>
                      Rechazar
                    </Boton>
                    <Boton variante="ok" cargando={ocupado === s.id} onClick={() => resolver(s, true)}>
                      Aprobar
                    </Boton>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <h2 className="mb-2 mt-8 text-sm font-bold uppercase tracking-widest text-humo">Resueltas recientemente</h2>
      <div className="overflow-x-auto rounded-2xl border border-arena bg-white">
        <table className="w-full text-sm">
          <thead className="bg-marmol text-left text-xs uppercase text-humo">
            <tr>
              <th className="p-3">Cuándo</th>
              <th className="p-3">Qué</th>
              <th className="p-3">Pidió</th>
              <th className="p-3">Resolvió</th>
              <th className="p-3">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-arena">
            {historial.map((s) => (
              <tr key={s.id}>
                <td className="whitespace-nowrap p-3">{fechaHora(s.resuelto_at)}</td>
                <td className="p-3">
                  <p className="font-semibold">
                    {TITULO[s.tipo]} · {destino(s.pedido_id)}
                  </p>
                  <p className="text-xs text-humo">
                    {detalle(s)} · {s.motivo}
                  </p>
                </td>
                <td className="p-3">{personas[s.solicitado_por]?.nombre}</td>
                <td className="p-3">
                  {personas[s.resuelto_por ?? ""]?.nombre}
                  {s.nota_resolucion && <p className="text-xs text-humo">{s.nota_resolucion}</p>}
                </td>
                <td className="p-3">
                  <Insignia color={s.estado === "aprobada" ? "ok" : "peligro"}>{s.estado === "aprobada" ? "Aprobada" : "Rechazada"}</Insignia>
                </td>
              </tr>
            ))}
            {!historial.length && (
              <tr>
                <td colSpan={5} className="p-4 text-center text-humo">
                  Sin historial.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
