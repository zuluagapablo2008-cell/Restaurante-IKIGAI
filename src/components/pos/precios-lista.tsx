"use client";

import { useCallback, useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { Selector } from "@/components/ui";
import { cop } from "@/lib/formato";
import { mensajeError } from "@/lib/supabase";
import type { Producto } from "@/lib/tipos";

interface Lista {
  id: number;
  nombre: string;
  canal: string;
  ajuste_porcentaje: number;
  redondeo: number;
}
interface Propio {
  lista_id: number;
  producto_id: number;
  precio: number | null;
  precio_medio: number | null;
}

// Precio propio por plato en cada lista. Manda sobre el ajuste general
export function PreciosPorProducto() {
  const { supabase, puedeCobrar } = usePersonal();
  const [listas, setListas] = useState<Lista[]>([]);
  const [listaId, setListaId] = useState<number | null>(null);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [propios, setPropios] = useState<Record<number, Propio>>({});
  const [buscar, setBuscar] = useState("");

  const cargar = useCallback(async () => {
    const [l, p] = await Promise.all([
      supabase.from("listas_precios").select("*").eq("activo", true).order("nombre"),
      supabase.from("productos").select("*").eq("activo", true).order("nombre"),
    ]);
    const ls = (l.data as Lista[]) ?? [];
    setListas(ls);
    setProductos((p.data as Producto[]) ?? []);
    setListaId((x) => x ?? ls[0]?.id ?? null);
  }, [supabase]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  const cargarPropios = useCallback(async () => {
    if (!listaId) return;
    const { data } = await supabase.from("precios_lista").select("*").eq("lista_id", listaId);
    const m: Record<number, Propio> = {};
    for (const x of (data as Propio[]) ?? []) m[x.producto_id] = x;
    setPropios(m);
  }, [supabase, listaId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarPropios();
  }, [cargarPropios]);

  const lista = listas.find((l) => l.id === listaId);
  const ajustado = (base: number | null) => {
    if (base === null || !lista) return base;
    if (!Number(lista.ajuste_porcentaje)) return base;
    return Math.round((base * (1 + Number(lista.ajuste_porcentaje) / 100)) / lista.redondeo) * lista.redondeo;
  };

  async function guardar(producto: Producto, campo: "precio" | "precio_medio", texto: string) {
    if (!listaId) return;
    const valor = texto.trim() === "" ? null : Math.round(Number(texto));
    const actual = propios[producto.id];
    if ((actual?.[campo] ?? null) === valor) return;
    let r;
    if (actual) {
      const nuevo = { ...actual, [campo]: valor };
      r =
        nuevo.precio === null && nuevo.precio_medio === null
          ? await supabase.from("precios_lista").delete().eq("lista_id", listaId).eq("producto_id", producto.id)
          : await supabase.from("precios_lista").update({ [campo]: valor }).eq("lista_id", listaId).eq("producto_id", producto.id);
    } else if (valor !== null) {
      r = await supabase.from("precios_lista").insert({ lista_id: listaId, producto_id: producto.id, [campo]: valor });
    }
    if (r?.error) return avisar(mensajeError(r.error), "error");
    avisar(`Precio de ${producto.nombre} guardado`);
    cargarPropios();
  }

  if (!listas.length) return null;
  const t = buscar.trim().toLowerCase();
  const vista = productos.filter((p) => !t || p.nombre.toLowerCase().includes(t));
  return (
    <div className="mt-8">
      <h2 className="mb-1 text-sm font-bold uppercase tracking-widest text-humo">Precio propio por plato</h2>
      <p className="mb-3 text-sm text-humo">
        Si un plato tiene precio propio en la lista se usa ese. Si no, se aplica el ajuste de la lista sobre el precio de carta.
      </p>
      <div className="mb-3 flex flex-wrap gap-3">
        <Selector className="w-56" value={listaId ?? ""} onChange={(e) => setListaId(Number(e.target.value))}>
          {listas.map((l) => (
            <option key={l.id} value={l.id}>
              {l.nombre}
            </option>
          ))}
        </Selector>
        <input
          className="min-w-0 flex-1 rounded-xl border border-arena bg-white px-3 py-2.5"
          placeholder="Buscar plato"
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
        />
      </div>
      <div className="max-h-[60vh] overflow-auto rounded-2xl border border-arena bg-white">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-marmol text-left text-xs uppercase text-humo">
            <tr>
              <th className="p-3">Plato</th>
              <th className="p-3 text-right">Carta</th>
              <th className="p-3 text-right">Con ajuste</th>
              <th className="p-3 text-right">Precio propio</th>
              <th className="p-3 text-right">Media propia</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-arena">
            {vista.map((p) => (
              <tr key={`${listaId}-${p.id}`}>
                <td className="p-3">{p.nombre}</td>
                <td className="p-3 text-right">{cop(p.precio)}</td>
                <td className="p-3 text-right text-humo">{cop(ajustado(p.precio))}</td>
                <td className="p-2 text-right">
                  <input
                    type="number"
                    disabled={!puedeCobrar}
                    className="w-28 rounded-lg border border-arena px-2 py-1 text-right"
                    defaultValue={propios[p.id]?.precio ?? ""}
                    onBlur={(e) => guardar(p, "precio", e.target.value)}
                  />
                </td>
                <td className="p-2 text-right">
                  {p.precio_medio !== null && (
                    <input
                      type="number"
                      disabled={!puedeCobrar}
                      className="w-28 rounded-lg border border-arena px-2 py-1 text-right"
                      defaultValue={propios[p.id]?.precio_medio ?? ""}
                      onBlur={(e) => guardar(p, "precio_medio", e.target.value)}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
