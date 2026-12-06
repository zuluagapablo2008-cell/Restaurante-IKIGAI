"use client";

import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { AreaTexto, Boton, Campo, Insignia, Selector, Tarjeta, Vacio } from "@/components/ui";
import { cop, fechaHora } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";
import { encabezadoDe, htmlBono, imprimirHTML } from "@/lib/impresion";
import { dispararEnvioDian } from "@/lib/dian-cliente";
import { mensajeError } from "@/lib/supabase";
import type { Bono, Devolucion, Pedido, PedidoItem } from "@/lib/tipos";
import { destinoPedido, factura } from "./ordenes";

const REEMBOLSOS = [
  { clave: "efectivo", texto: "Efectivo de la caja" },
  { clave: "vale", texto: "Vale para consumir después" },
  { clave: "tarjeta", texto: "Reverso en datáfono" },
  { clave: "transferencia", texto: "Transferencia" },
  { clave: "nequi", texto: "Nequi" },
  { clave: "qr", texto: "Código QR" },
];

export function Devoluciones() {
  const { supabase, esAdmin } = usePersonal();
  const { mesas } = useDatosPOS();
  const [buscar, setBuscar] = useState("");
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [items, setItems] = useState<PedidoItem[]>([]);
  const [cant, setCant] = useState<Record<number, number>>({});
  const [motivo, setMotivo] = useState("");
  const [forma, setForma] = useState("efectivo");
  const [enviando, setEnviando] = useState(false);

  async function encontrar() {
    const t = buscar.trim().toUpperCase();
    const num = Number(t.replace(/\D/g, ""));
    if (!num) return;
    // Primero por número de factura, luego por número de orden
    let r = await supabase.from("pedidos").select("*").eq("factura_numero", num).maybeSingle();
    if (!r.data) r = await supabase.from("pedidos").select("*").eq("id", num).maybeSingle();
    const p = r.data as Pedido | null;
    if (!p) return avisar("No se encontró esa factura u orden", "error");
    if (p.estado !== "cerrado") return avisar("Solo se devuelven órdenes ya cobradas", "error");
    const it = await supabase.from("pedido_items").select("*").eq("pedido_id", p.id).eq("estado", "activo");
    setPedido(p);
    setItems((it.data as PedidoItem[]) ?? []);
    setCant({});
  }

  const valor = items.reduce((a, i) => a + i.precio_unitario * (cant[i.id] ?? 0), 0);

  async function registrar() {
    if (!pedido) return;
    setEnviando(true);
    const { data, error } = await supabase.rpc("solicitar_devolucion", {
      p_pedido_id: pedido.id,
      p_items: Object.entries(cant)
        .filter(([, n]) => n > 0)
        .map(([id, n]) => ({ item_id: Number(id), cantidad: n })),
      p_motivo: motivo,
      p_forma_reembolso: forma,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    const d = data as Devolucion;
    avisar(d.estado === "aprobada" ? "Devolución aprobada y registrada" : "Devolución enviada a aprobación");
    setPedido(null);
    setItems([]);
    setMotivo("");
    setBuscar("");
  }

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <Tarjeta className="lg:col-span-2">
        <div className="flex items-end gap-2">
          <Campo
            className="flex-1"
            etiqueta="Número de factura u orden"
            inputMode="numeric"
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && encontrar()}
          />
          <Boton onClick={encontrar}>Buscar</Boton>
        </div>
        {pedido && (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl bg-marmol p-3 text-sm">
              <p className="font-semibold">
                {factura(pedido) ? `Factura ${factura(pedido)} · ` : ""}Orden {pedido.id}
              </p>
              <p className="text-humo">
                {destinoPedido(pedido, mesas)} · {fechaHora(pedido.cerrado_at)} · {cop(pedido.total)}
              </p>
            </div>
            <p className="text-sm font-semibold">¿Qué se devuelve?</p>
            {items.map((i) => (
              <div key={i.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 flex-1">
                  {i.nombre}
                  {i.variante ? ` (${i.variante})` : ""} <span className="text-humo">x{i.cantidad}</span>
                </span>
                <div className="flex items-center gap-1">
                  <button className="h-8 w-8 rounded-lg bg-marmol" onClick={() => setCant((c) => ({ ...c, [i.id]: Math.max(0, (c[i.id] ?? 0) - 1) }))}>
                    −
                  </button>
                  <span className="w-6 text-center font-bold">{cant[i.id] ?? 0}</span>
                  <button className="h-8 w-8 rounded-lg bg-marmol" onClick={() => setCant((c) => ({ ...c, [i.id]: Math.min(i.cantidad, (c[i.id] ?? 0) + 1) }))}>
                    +
                  </button>
                </div>
              </div>
            ))}
            <Selector etiqueta="Cómo se le devuelve el dinero" value={forma} onChange={(e) => setForma(e.target.value)}>
              {REEMBOLSOS.map((r) => (
                <option key={r.clave} value={r.clave}>
                  {r.texto}
                </option>
              ))}
            </Selector>
            <AreaTexto etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            <Boton variante="oro" tamano="lg" className="w-full" disabled={!valor || motivo.trim().length < 4} cargando={enviando} onClick={registrar}>
              {esAdmin ? "Registrar devolución" : "Pedir aprobación"} de {cop(valor)}
            </Boton>
            {!esAdmin && <p className="text-xs text-humo">Un administrador debe aprobarla antes de que salga dinero de la caja.</p>}
          </div>
        )}
      </Tarjeta>
      <div className="lg:col-span-3">
        <h2 className="mb-2 text-sm font-bold uppercase tracking-widest text-humo">Devoluciones recientes</h2>
        <ListaDevoluciones supabase={supabase} puedeResolver={esAdmin} />
      </div>
    </div>
  );
}

export function ListaDevoluciones({ supabase, puedeResolver, soloPendientes }: { supabase: SupabaseClient; puedeResolver: boolean; soloPendientes?: boolean }) {
  const { personal, parametros } = useDatosPOS();
  const [lista, setLista] = useState<Devolucion[]>([]);
  const [nota, setNota] = useState<Record<number, string>>({});
  const [enviando, setEnviando] = useState<number | null>(null);

  const cargar = useCallback(async () => {
    let q = supabase.from("devoluciones").select("*").order("created_at", { ascending: false }).limit(30);
    if (soloPendientes) q = q.eq("estado", "pendiente");
    const { data } = await q;
    setLista((data as Devolucion[]) ?? []);
  }, [supabase, soloPendientes]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["devoluciones"], cargar);

  async function resolver(d: Devolucion, aprobar: boolean) {
    setEnviando(d.id);
    const { error } = await supabase.rpc("resolver_devolucion", { p_id: d.id, p_aprobar: aprobar, p_nota: nota[d.id] || null });
    setEnviando(null);
    if (error) return avisar(mensajeError(error), "error");
    avisar(aprobar ? "Devolución aprobada" : "Devolución rechazada");
    if (aprobar && (parametros.facturacion_electronica ?? {}).activa) void dispararEnvioDian(supabase);
    if (aprobar && d.forma_reembolso === "vale") {
      const r = await supabase.from("devoluciones").select("bono_id").eq("id", d.id).single();
      const id = (r.data as { bono_id: number | null } | null)?.bono_id;
      if (id) {
        const b = await supabase.from("bonos").select("*").eq("id", id).single();
        if (b.data) imprimirHTML(htmlBono(b.data as Bono, encabezadoDe(parametros)));
      }
    }
  }

  if (!lista.length) return <Vacio titulo={soloPendientes ? "No hay devoluciones por aprobar" : "Sin devoluciones"} />;
  return (
    <div className="space-y-2">
      {lista.map((d) => (
        <div key={d.id} className="rounded-2xl border border-arena bg-white p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-semibold">
                Devolución {d.id} · orden {d.pedido_id} · {cop(d.valor)}
              </p>
              <p className="text-xs text-humo">
                {fechaHora(d.created_at)} · pidió {personal[d.solicitado_por]?.nombre ?? ""} · reembolso {d.forma_reembolso}
              </p>
            </div>
            <Insignia color={d.estado === "aprobada" ? "ok" : d.estado === "rechazada" ? "peligro" : "alerta"}>
              {d.estado === "pendiente" ? "Por aprobar" : d.estado === "aprobada" ? "Aprobada" : "Rechazada"}
            </Insignia>
          </div>
          <p className="mt-1 text-sm">{d.items.map((i) => `${i.cantidad} ${i.nombre}`).join(", ")}</p>
          <p className="text-sm text-humo">Motivo: {d.motivo}</p>
          {puedeResolver && d.estado === "pendiente" && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                className="min-w-0 flex-1 rounded-xl border border-arena px-3 py-2 text-sm"
                placeholder="Nota opcional"
                value={nota[d.id] ?? ""}
                onChange={(e) => setNota((n) => ({ ...n, [d.id]: e.target.value }))}
              />
              <Boton tamano="sm" variante="secundario" cargando={enviando === d.id} onClick={() => resolver(d, false)}>
                Rechazar
              </Boton>
              <Boton tamano="sm" variante="ok" cargando={enviando === d.id} onClick={() => resolver(d, true)}>
                Aprobar
              </Boton>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
