"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { CampoValor } from "@/components/pos/menu-caja";
import { Boton, Campo, Insignia, Modal, Selector, Tarjeta, Vacio } from "@/components/ui";
import { cop, fechaHora } from "@/lib/formato";
import { useAhora, useCarta, useTiempoReal } from "@/lib/hooks";
import { encabezadoDe, htmlBono, htmlCotizacion, imprimirHTML } from "@/lib/impresion";
import { mensajeError } from "@/lib/supabase";
import type { Bono, CotizacionVenta } from "@/lib/tipos";

interface Linea {
  producto_id: number;
  nombre: string;
  variante: "entero" | "medio";
  precio: number;
  cantidad: number;
}

function useCotizaciones(estados: string[]) {
  const { supabase } = usePersonal();
  const [lista, setLista] = useState<CotizacionVenta[]>([]);
  const [vales, setVales] = useState<Record<number, Bono>>({});
  const clave = estados.join(",");
  const cargar = useCallback(async () => {
    const { data } = await supabase.from("cotizaciones_venta").select("*").in("estado", clave.split(",")).order("created_at", { ascending: false }).limit(60);
    const l = (data as (CotizacionVenta & { bono_id: number | null })[]) ?? [];
    setLista(l);
    const ids = l.map((c) => c.bono_id).filter(Boolean) as number[];
    if (ids.length) {
      const b = await supabase.from("bonos").select("*").in("id", ids);
      const m: Record<number, Bono> = {};
      for (const x of (b.data as Bono[]) ?? []) m[x.id] = x;
      setVales(m);
    }
  }, [supabase, clave]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["cotizaciones_venta"], cargar);
  return { lista, vales, recargar: cargar };
}

export function Cotizar() {
  const ahora = useAhora(60000);
  const { supabase } = usePersonal();
  const { parametros, formasPago } = useDatosPOS();
  const { productos } = useCarta(supabase, "mesa");
  const { lista, recargar } = useCotizaciones(["cotizacion"]);
  const [editando, setEditando] = useState<number | null>(null);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [buscar, setBuscar] = useState("");
  const [cliente, setCliente] = useState("");
  const [telefono, setTelefono] = useState("");
  const [validez, setValidez] = useState(8);
  const [notas, setNotas] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [convertir, setConvertir] = useState<CotizacionVenta | null>(null);
  const [entrega, setEntrega] = useState("");
  const [anticipo, setAnticipo] = useState<number | "">("");
  const [forma, setForma] = useState("efectivo");
  const enc = encabezadoDe(parametros);

  const t = buscar.trim().toLowerCase();
  const encontrados = useMemo(() => (t.length < 2 ? [] : productos.filter((p) => p.nombre.toLowerCase().includes(t)).slice(0, 8)), [productos, t]);
  const total = lineas.reduce((a, l) => a + l.precio * l.cantidad, 0);

  function agregar(id: number) {
    const p = productos.find((x) => x.id === id);
    if (!p) return;
    setLineas((ls) => {
      const i = ls.findIndex((l) => l.producto_id === id && l.variante === "entero");
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, cantidad: l.cantidad + 1 } : l));
      return [...ls, { producto_id: p.id, nombre: p.nombre, variante: "entero", precio: p.precio, cantidad: 1 }];
    });
    setBuscar("");
  }

  function limpiar() {
    setEditando(null);
    setLineas([]);
    setCliente("");
    setTelefono("");
    setNotas("");
    setValidez(8);
  }

  function editar(c: CotizacionVenta) {
    setEditando(c.id);
    setCliente(c.cliente_nombre);
    setTelefono(c.cliente_telefono ?? "");
    setNotas(c.notas ?? "");
    setValidez(c.validez_dias);
    setLineas(
      c.items.map((i) => ({
        producto_id: i.producto_id,
        nombre: i.nombre ?? "",
        variante: i.variante === "medio" ? "medio" : "entero",
        precio: i.precio ?? 0,
        cantidad: i.cantidad,
      })),
    );
  }

  async function guardar() {
    setEnviando(true);
    const { data, error } = await supabase.rpc("guardar_cotizacion", {
      p_id: editando,
      p_cliente_nombre: cliente,
      p_cliente_telefono: telefono || null,
      p_tercero_id: null,
      p_items: lineas.map((l) => ({ producto_id: l.producto_id, variante: l.variante, cantidad: l.cantidad })),
      p_validez_dias: validez,
      p_notas: notas || null,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(`Cotización ${data} guardada`);
    const c = await supabase.from("cotizaciones_venta").select("*").eq("id", data).single();
    if (c.data) imprimirHTML(htmlCotizacion(c.data as CotizacionVenta, enc));
    limpiar();
    recargar();
  }

  async function anular(c: CotizacionVenta) {
    if (!window.confirm(`¿Anular la cotización ${c.id} de ${c.cliente_nombre}?`)) return;
    const { error } = await supabase.rpc("anular_cotizacion", { p_id: c.id });
    if (error) return avisar(mensajeError(error), "error");
    avisar("Cotización anulada");
  }

  async function confirmarPedido() {
    if (!convertir) return;
    setEnviando(true);
    const { data, error } = await supabase.rpc("convertir_en_pedido_comercial", {
      p_id: convertir.id,
      p_fecha_entrega: new Date(entrega).toISOString(),
      p_anticipo: Number(anticipo) || 0,
      p_forma_pago: forma,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    const r = data as { vale: string | null };
    avisar(r.vale ? `Pedido confirmado. Vale del anticipo ${r.vale}` : "Pedido confirmado");
    if (r.vale) {
      const b = await supabase.from("bonos").select("*").eq("codigo", r.vale).single();
      if (b.data) imprimirHTML(htmlBono(b.data as Bono, enc));
    }
    setConvertir(null);
    setAnticipo("");
    setEntrega("");
  }

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <Tarjeta className="lg:col-span-3">
        <div className="mb-3 flex items-center justify-between">
          <p className="font-bold">{editando ? `Editando cotización ${editando}` : "Nueva cotización"}</p>
          {editando && (
            <button className="text-sm font-semibold text-oro-oscuro" onClick={limpiar}>
              Empezar otra
            </button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Cliente o empresa" value={cliente} onChange={(e) => setCliente(e.target.value)} />
          <Campo etiqueta="Teléfono" inputMode="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
        </div>
        <Campo className="mt-3" etiqueta="Agregar producto" placeholder="Escribe parte del nombre" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        {encontrados.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1.5">
            {encontrados.map((p) => (
              <button key={p.id} onClick={() => agregar(p.id)} className="rounded-lg bg-marmol px-2.5 py-1.5 text-sm hover:bg-arena">
                {p.nombre} · {cop(p.precio)}
              </button>
            ))}
          </div>
        )}
        <div className="mt-3 divide-y divide-arena rounded-xl border border-arena">
          {lineas.map((l, i) => {
            const prod = productos.find((p) => p.id === l.producto_id);
            return (
              <div key={i} className="flex flex-wrap items-center gap-2 p-2 text-sm">
                <span className="min-w-0 flex-1 font-semibold">{l.nombre}</span>
                {prod?.precio_medio && (
                  <button
                    className="rounded-lg bg-marmol px-2 py-1 text-xs"
                    onClick={() =>
                      setLineas((ls) =>
                        ls.map((x, j) =>
                          j === i ? { ...x, variante: x.variante === "medio" ? "entero" : "medio", precio: x.variante === "medio" ? prod.precio : prod.precio_medio! } : x,
                        ),
                      )
                    }
                  >
                    {l.variante === "medio" ? "Media" : "Entera"}
                  </button>
                )}
                <input
                  type="number"
                  min={1}
                  className="w-16 rounded-lg border border-arena px-2 py-1"
                  value={l.cantidad}
                  onChange={(e) => setLineas((ls) => ls.map((x, j) => (j === i ? { ...x, cantidad: Math.max(1, Number(e.target.value) || 1) } : x)))}
                />
                <span className="w-24 text-right font-semibold">{cop(l.precio * l.cantidad)}</span>
                <button className="px-2 text-lg text-humo" onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))} aria-label="Quitar">
                  ×
                </button>
              </div>
            );
          })}
          {!lineas.length && <p className="p-3 text-sm text-humo">Busca productos de la carta para agregarlos.</p>}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Campo etiqueta="Válida por días" type="number" min={1} max={90} value={validez} onChange={(e) => setValidez(Number(e.target.value) || 8)} />
          <Campo className="sm:col-span-2" etiqueta="Notas" value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Personas, montaje, horario" />
        </div>
        <div className="mt-4 flex items-center justify-between rounded-2xl bg-tinta p-4 text-white">
          <span className="text-white/70">Total con impuestos</span>
          <span className="text-2xl font-bold">{cop(total)}</span>
        </div>
        <Boton variante="oro" tamano="lg" className="mt-3 w-full" disabled={!lineas.length || cliente.trim().length < 2} cargando={enviando} onClick={guardar}>
          Guardar e imprimir cotización
        </Boton>
      </Tarjeta>
      <div className="lg:col-span-2">
        <h2 className="mb-2 text-sm font-bold uppercase tracking-widest text-humo">Cotizaciones vigentes</h2>
        {!lista.length && <Vacio titulo="No hay cotizaciones abiertas" />}
        <div className="space-y-2">
          {lista.map((c) => {
            const vence = new Date(new Date(c.created_at).getTime() + c.validez_dias * 86400000);
            const vencida = vence.getTime() < ahora;
            return (
              <div key={c.id} className="rounded-2xl border border-arena bg-white p-3">
                <div className="flex justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      {c.id} · {c.cliente_nombre}
                    </p>
                    <p className="text-xs text-humo">
                      {fechaHora(c.created_at)} · {c.items.length} productos
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold">{cop(c.subtotal)}</p>
                    {vencida && <Insignia color="alerta">Vencida</Insignia>}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold">
                  <button className="text-oro-oscuro" onClick={() => imprimirHTML(htmlCotizacion(c, enc))}>
                    Imprimir
                  </button>
                  <button className="text-oro-oscuro" onClick={() => editar(c)}>
                    Editar
                  </button>
                  <button className="text-ok" onClick={() => setConvertir(c)}>
                    Convertir en pedido
                  </button>
                  <button className="text-peligro" onClick={() => anular(c)}>
                    Anular
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <Modal abierto={!!convertir} alCerrar={() => setConvertir(null)} titulo={`Confirmar pedido de ${convertir?.cliente_nombre ?? ""}`}>
        <div className="space-y-3">
          <Campo etiqueta="Fecha y hora de entrega" type="datetime-local" value={entrega} onChange={(e) => setEntrega(e.target.value)} />
          <CampoValor
            etiqueta="Anticipo que paga hoy"
            valor={anticipo}
            alCambiar={setAnticipo}
            atajos={convertir ? [Math.round(convertir.subtotal / 2 / 100) * 100, convertir.subtotal] : undefined}
            ayuda="El anticipo queda como vale con código. El día de la entrega se usa como forma de pago."
          />
          {!!anticipo && (
            <Selector etiqueta="Cómo paga el anticipo" value={forma} onChange={(e) => setForma(e.target.value)}>
              {formasPago
                .filter((f) => f.activo && !["credito", "bono", "retencion", "rappi", "didi", "wompi"].includes(f.codigo))
                .map((f) => (
                  <option key={f.codigo} value={f.codigo}>
                    {f.nombre}
                  </option>
                ))}
            </Selector>
          )}
          <Boton variante="ok" tamano="lg" className="w-full" disabled={!entrega} cargando={enviando} onClick={confirmarPedido}>
            Confirmar pedido comercial
          </Boton>
        </div>
      </Modal>
    </div>
  );
}

export function PedidosComerciales() {
  const { supabase } = usePersonal();
  const { parametros, recargar: recargarPOS } = useDatosPOS();
  const router = useRouter();
  const { lista, vales } = useCotizaciones(["pedido", "entregado"]);
  const [abriendo, setAbriendo] = useState<number | null>(null);
  const enc = encabezadoDe(parametros);
  const pendientes = lista.filter((c) => c.estado === "pedido").sort((a, b) => (a.fecha_entrega ?? "").localeCompare(b.fecha_entrega ?? ""));
  const entregados = lista.filter((c) => c.estado === "entregado").slice(0, 10);

  async function abrir(c: CotizacionVenta) {
    if (!window.confirm(`¿Abrir la orden de ${c.cliente_nombre} y enviarla a cocina ahora?`)) return;
    setAbriendo(c.id);
    const { data, error } = await supabase.rpc("abrir_orden_de_cotizacion", { p_id: c.id });
    setAbriendo(null);
    if (error) return avisar(mensajeError(error), "error");
    await recargarPOS();
    router.push(`/pos/pedido/${data}`);
  }

  const bonoDe = (c: CotizacionVenta) => vales[(c as CotizacionVenta & { bono_id: number | null }).bono_id ?? 0];

  return (
    <>
      {!pendientes.length && <Vacio titulo="No hay pedidos comerciales pendientes" texto="Se crean desde Cotizar al confirmar una cotización." />}
      <div className="grid gap-3 md:grid-cols-2">
        {pendientes.map((c) => {
          const vale = bonoDe(c);
          const hoy = c.fecha_entrega && new Date(c.fecha_entrega).toDateString() === new Date().toDateString();
          return (
            <Tarjeta key={c.id} className={hoy ? "border-oro" : ""}>
              <div className="flex justify-between gap-2">
                <div>
                  <p className="font-bold">
                    {c.cliente_nombre} {hoy && <Insignia color="oro">Entrega hoy</Insignia>}
                  </p>
                  <p className="text-sm text-humo">Entrega {fechaHora(c.fecha_entrega)}</p>
                </div>
                <p className="text-xl font-bold">{cop(c.subtotal)}</p>
              </div>
              <p className="mt-2 text-sm">{c.items.map((i) => `${i.cantidad} ${i.nombre}`).join(", ")}</p>
              {c.anticipo > 0 && (
                <p className="mt-2 rounded-xl bg-oro/10 p-2 text-sm">
                  Anticipo {cop(c.anticipo)}
                  {vale ? ` con el vale ${vale.codigo}. Úsalo como forma de pago al cobrar.` : ""}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <Boton tamano="sm" variante="secundario" onClick={() => imprimirHTML(htmlCotizacion(c, enc))}>
                  Imprimir
                </Boton>
                {vale && (
                  <Boton tamano="sm" variante="secundario" onClick={() => imprimirHTML(htmlBono(vale, enc))}>
                    Imprimir vale
                  </Boton>
                )}
                <Boton tamano="sm" variante="oro" cargando={abriendo === c.id} onClick={() => abrir(c)}>
                  Abrir orden y enviar a cocina
                </Boton>
              </div>
            </Tarjeta>
          );
        })}
      </div>
      {entregados.length > 0 && (
        <>
          <h2 className="mb-2 mt-8 text-sm font-bold uppercase tracking-widest text-humo">Entregados</h2>
          <ul className="divide-y divide-arena rounded-2xl border border-arena bg-white text-sm">
            {entregados.map((c) => (
              <li key={c.id} className="flex justify-between p-3">
                <span>
                  {c.cliente_nombre} · orden {c.pedido_id}
                </span>
                <span className="font-semibold">{cop(c.subtotal)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
