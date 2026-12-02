"use client";

import { useCallback, useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { AreaTexto, Boton, Campo, Cargando, Insignia, Interruptor, Modal, Selector } from "@/components/ui";
import { cop, DIAS_SEMANA } from "@/lib/formato";
import { useCarta } from "@/lib/hooks";
import { mensajeError } from "@/lib/supabase";
import type { Categoria, Producto, Promocion } from "@/lib/tipos";

type Edicion = Partial<Producto> & { id?: number };

export default function GestionCarta() {
  const { supabase } = usePersonal();
  const { categorias, productos, cargando, recargar } = useCarta(supabase, "mesa", true);
  const [vista, setVista] = useState<"productos" | "promociones">("productos");
  const [cat, setCat] = useState<number | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [editando, setEditando] = useState<Edicion | null>(null);
  const [editCat, setEditCat] = useState<Partial<Categoria> | null>(null);
  const [guardando, setGuardando] = useState(false);

  if (cargando) return <Cargando />;
  const catActual = cat ?? categorias[0]?.id;
  const lista = busqueda
    ? productos.filter((p) => p.nombre.toLowerCase().includes(busqueda.toLowerCase()))
    : productos.filter((p) => p.categoria_id === catActual);

  async function cambiar(p: Producto, cambios: Partial<Producto>) {
    const { error } = await supabase.from("productos").update(cambios).eq("id", p.id);
    if (error) return avisar(mensajeError(error), "error");
    recargar();
  }

  async function guardarProducto() {
    if (!editando) return;
    const datos = {
      nombre: editando.nombre?.trim(),
      descripcion: editando.descripcion?.trim() || null,
      precio: Number(editando.precio) || 0,
      precio_medio: editando.precio_medio ? Number(editando.precio_medio) : null,
      categoria_id: editando.categoria_id ?? catActual,
      etiquetas: editando.etiquetas ?? [],
      imagen_url: editando.imagen_url ?? null,
    };
    if (!datos.nombre || datos.precio <= 0) return avisar("Escribe el nombre y el precio", "error");
    setGuardando(true);
    const { error } = editando.id
      ? await supabase.from("productos").update(datos).eq("id", editando.id)
      : await supabase.from("productos").insert({ ...datos, orden: 999 });
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Producto guardado");
    setEditando(null);
    recargar();
  }

  async function subirFoto(archivo: File) {
    if (archivo.size > 5 * 1024 * 1024) return avisar("La foto debe pesar menos de 5 MB", "error");
    const ext = archivo.name.split(".").pop()?.toLowerCase() || "jpg";
    const ruta = `producto-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("productos").upload(ruta, archivo, { upsert: false, contentType: archivo.type });
    if (error) return avisar(mensajeError(error), "error");
    const { data } = supabase.storage.from("productos").getPublicUrl(ruta);
    setEditando((e) => (e ? { ...e, imagen_url: data.publicUrl } : e));
  }

  async function guardarCategoria() {
    if (!editCat?.nombre?.trim()) return;
    const datos = { nombre: editCat.nombre.trim(), descripcion: editCat.descripcion?.trim() || null };
    const { error } = editCat.id
      ? await supabase.from("categorias").update(datos).eq("id", editCat.id)
      : await supabase.from("categorias").insert({ ...datos, orden: categorias.length + 1 });
    if (error) return avisar(mensajeError(error), "error");
    setEditCat(null);
    recargar();
  }

  const etiquetas = editando?.etiquetas ?? [];
  const alternar = (e: string) =>
    setEditando((x) => (x ? { ...x, etiquetas: etiquetas.includes(e) ? etiquetas.filter((y) => y !== e) : [...etiquetas.filter((y) => !(e.startsWith("picante") && y.startsWith("picante"))), e] } : x));

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="titulo text-4xl">Carta</h1>
          <p className="text-sm text-humo">Los cambios se ven al instante en la app, el POS y los meseros. Cada cambio de precio queda en la auditoría.</p>
        </div>
        <div className="flex gap-1 rounded-xl bg-white p-1 text-sm font-semibold">
          <button onClick={() => setVista("productos")} className={`rounded-lg px-4 py-2 ${vista === "productos" ? "bg-tinta text-white" : ""}`}>
            Productos
          </button>
          <button onClick={() => setVista("promociones")} className={`rounded-lg px-4 py-2 ${vista === "promociones" ? "bg-tinta text-white" : ""}`}>
            Promociones
          </button>
        </div>
      </div>

      {vista === "promociones" ? (
        <Promociones categorias={categorias} productos={productos} />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <input
              type="search"
              placeholder="Buscar producto"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-arena bg-white px-3 py-2.5"
            />
            <Boton variante="oro" onClick={() => setEditando({ categoria_id: catActual, etiquetas: [] })}>
              + Producto
            </Boton>
          </div>
          {!busqueda && (
            <div className="sin-barra mb-4 flex gap-2 overflow-x-auto pb-1">
              {categorias.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setCat(c.id)}
                  onDoubleClick={() => setEditCat(c)}
                  className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${catActual === c.id ? "bg-tinta text-white" : "bg-white"} ${!c.activo ? "opacity-50" : ""}`}
                >
                  {c.nombre}
                </button>
              ))}
              <button onClick={() => setEditCat({})} className="whitespace-nowrap rounded-full border border-dashed border-humo px-4 py-2 text-sm">
                + Categoría
              </button>
            </div>
          )}
          {!busqueda && catActual && (
            <div className="mb-3 flex items-center gap-3 text-sm">
              <button className="font-semibold text-oro-oscuro" onClick={() => setEditCat(categorias.find((c) => c.id === catActual) ?? null)}>
                Editar categoría
              </button>
              <Interruptor
                activo={categorias.find((c) => c.id === catActual)?.activo ?? true}
                etiqueta="Visible"
                alCambiar={async (v) => {
                  await supabase.from("categorias").update({ activo: v }).eq("id", catActual);
                  recargar();
                }}
              />
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border border-arena bg-white">
            <table className="w-full text-sm">
              <thead className="bg-marmol text-left text-xs uppercase text-humo">
                <tr>
                  <th className="px-4 py-2">Producto</th>
                  <th className="px-4 py-2 text-right">Precio</th>
                  <th className="px-4 py-2 text-right">½ rollo</th>
                  <th className="px-4 py-2">Visible</th>
                  <th className="px-4 py-2">Agotado</th>
                  <th className="px-4 py-2">En app</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-arena">
                {lista.map((p) => (
                  <tr key={p.id} className={!p.activo ? "opacity-50" : ""}>
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-3">
                        {p.imagen_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.imagen_url} alt="" className="h-10 w-10 rounded-lg object-cover" />
                        ) : (
                          <div className="h-10 w-10 rounded-lg bg-marmol" />
                        )}
                        <div>
                          <p className="font-semibold">{p.nombre}</p>
                          <p className="line-clamp-1 max-w-xs text-xs text-humo">{p.descripcion}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2 text-right font-semibold">{cop(p.precio)}</td>
                    <td className="px-4 py-2 text-right">{p.precio_medio ? cop(p.precio_medio) : ""}</td>
                    <td className="px-4 py-2">
                      <Interruptor activo={p.activo} alCambiar={(v) => cambiar(p, { activo: v })} />
                    </td>
                    <td className="px-4 py-2">
                      <Interruptor activo={p.agotado} alCambiar={(v) => cambiar(p, { agotado: v })} />
                    </td>
                    <td className="px-4 py-2">
                      <Interruptor activo={p.en_app} alCambiar={(v) => cambiar(p, { en_app: v })} />
                    </td>
                    <td className="px-4 py-2 text-right">
                      <button className="font-semibold text-oro-oscuro" onClick={() => setEditando(p)}>
                        Editar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Modal abierto={!!editando} alCerrar={() => setEditando(null)} titulo={editando?.id ? "Editar producto" : "Nuevo producto"}>
        {editando && (
          <div className="space-y-3">
            <Campo etiqueta="Nombre" value={editando.nombre ?? ""} onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} />
            <AreaTexto etiqueta="Descripción" value={editando.descripcion ?? ""} onChange={(e) => setEditando({ ...editando, descripcion: e.target.value })} />
            <div className="grid grid-cols-2 gap-3">
              <Campo etiqueta="Precio" type="number" value={editando.precio ?? ""} onChange={(e) => setEditando({ ...editando, precio: Number(e.target.value) })} />
              <Campo
                etiqueta="Precio ½ rollo"
                type="number"
                ayuda="Vacío si no aplica"
                value={editando.precio_medio ?? ""}
                onChange={(e) => setEditando({ ...editando, precio_medio: e.target.value ? Number(e.target.value) : null })}
              />
            </div>
            <Selector
              etiqueta="Categoría"
              value={editando.categoria_id ?? catActual}
              onChange={(e) => setEditando({ ...editando, categoria_id: Number(e.target.value) })}
            >
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </Selector>
            <div>
              <span className="mb-1 block text-sm font-medium text-humo">Etiquetas</span>
              <div className="flex flex-wrap gap-2">
                {[
                  ["recomendado", "Recomendado"],
                  ["festival", "Festival"],
                  ["picante1", "Picante 1"],
                  ["picante2", "Picante 2"],
                  ["picante3", "Picante 3"],
                ].map(([id, t]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => alternar(id)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold ${etiquetas.includes(id) ? "bg-tinta text-white" : "bg-marmol"}`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="mb-1 block text-sm font-medium text-humo">Foto</span>
              <div className="flex items-center gap-3">
                {editando.imagen_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={editando.imagen_url} alt="" className="h-16 w-16 rounded-xl object-cover" />
                )}
                <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && subirFoto(e.target.files[0])} className="text-sm" />
              </div>
            </div>
            <Boton variante="oro" tamano="lg" className="w-full" cargando={guardando} onClick={guardarProducto}>
              Guardar
            </Boton>
          </div>
        )}
      </Modal>

      <Modal abierto={!!editCat} alCerrar={() => setEditCat(null)} titulo={editCat?.id ? "Editar categoría" : "Nueva categoría"}>
        {editCat && (
          <div className="space-y-3">
            <Campo etiqueta="Nombre" value={editCat.nombre ?? ""} onChange={(e) => setEditCat({ ...editCat, nombre: e.target.value })} />
            <Campo etiqueta="Descripción" value={editCat.descripcion ?? ""} onChange={(e) => setEditCat({ ...editCat, descripcion: e.target.value })} />
            <Boton variante="oro" className="w-full" onClick={guardarCategoria}>
              Guardar
            </Boton>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Promociones({ categorias, productos }: { categorias: Categoria[]; productos: Producto[] }) {
  const { supabase } = usePersonal();
  const [promos, setPromos] = useState<Promocion[]>([]);
  const [nueva, setNueva] = useState<Partial<Promocion> | null>(null);

  const cargar = useCallback(async () => {
    const { data } = await supabase.from("promociones").select("*").order("id", { ascending: false });
    setPromos((data as Promocion[]) ?? []);
  }, [supabase]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  async function guardar() {
    if (!nueva?.nombre || !nueva.porcentaje || (!nueva.producto_id && !nueva.categoria_id)) {
      return avisar("Completa el nombre, el porcentaje y a qué aplica", "error");
    }
    const { error } = await supabase.from("promociones").insert({
      nombre: nueva.nombre,
      descripcion: nueva.descripcion || null,
      porcentaje: nueva.porcentaje,
      producto_id: nueva.producto_id || null,
      categoria_id: nueva.producto_id ? null : nueva.categoria_id || null,
      dias: nueva.dias?.length ? nueva.dias : null,
      hora_inicio: nueva.hora_inicio || null,
      hora_fin: nueva.hora_fin || null,
      desde: nueva.desde || null,
      hasta: nueva.hasta || null,
      solo_app: !!nueva.solo_app,
    });
    if (error) return avisar(mensajeError(error), "error");
    avisar("Promoción creada");
    setNueva(null);
    cargar();
  }

  const destino = (p: Promocion) =>
    p.producto_id ? productos.find((x) => x.id === p.producto_id)?.nombre : `Toda la categoría ${categorias.find((c) => c.id === p.categoria_id)?.nombre}`;

  return (
    <div>
      <Boton variante="oro" className="mb-4" onClick={() => setNueva({ porcentaje: 10, dias: [] })}>
        + Nueva promoción
      </Boton>
      <div className="grid gap-3 md:grid-cols-2">
        {promos.map((p) => (
          <div key={p.id} className={`rounded-2xl border border-arena bg-white p-4 ${!p.activo ? "opacity-50" : ""}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold">{p.nombre}</p>
                <p className="text-sm text-humo">
                  {p.porcentaje}% en {destino(p)}
                </p>
              </div>
              <Interruptor
                activo={p.activo}
                alCambiar={async (v) => {
                  await supabase.from("promociones").update({ activo: v }).eq("id", p.id);
                  cargar();
                }}
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {p.dias?.length ? <Insignia>{p.dias.map((d) => DIAS_SEMANA[d === 0 ? 7 : d].slice(0, 3)).join(" ")}</Insignia> : <Insignia>Todos los días</Insignia>}
              {p.hora_inicio && <Insignia>{`${p.hora_inicio.slice(0, 5)} a ${p.hora_fin?.slice(0, 5) ?? ""}`}</Insignia>}
              {p.desde && <Insignia>{`Desde ${p.desde}`}</Insignia>}
              {p.hasta && <Insignia>{`Hasta ${p.hasta}`}</Insignia>}
              {p.solo_app && <Insignia color="oro">Solo app</Insignia>}
            </div>
          </div>
        ))}
        {!promos.length && <p className="text-sm text-humo">No hay promociones todavía.</p>}
      </div>

      <Modal abierto={!!nueva} alCerrar={() => setNueva(null)} titulo="Nueva promoción">
        {nueva && (
          <div className="space-y-3">
            <Campo etiqueta="Nombre" placeholder="Martes de rollos" value={nueva.nombre ?? ""} onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })} />
            <Campo
              etiqueta="Porcentaje de descuento"
              type="number"
              min={1}
              max={100}
              value={nueva.porcentaje ?? ""}
              onChange={(e) => setNueva({ ...nueva, porcentaje: Number(e.target.value) })}
            />
            <Selector
              etiqueta="Aplica a la categoría"
              value={nueva.categoria_id ?? ""}
              onChange={(e) => setNueva({ ...nueva, categoria_id: Number(e.target.value) || null, producto_id: null })}
            >
              <option value="">Elegir</option>
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </Selector>
            <Selector
              etiqueta="O solo a un producto"
              value={nueva.producto_id ?? ""}
              onChange={(e) => setNueva({ ...nueva, producto_id: Number(e.target.value) || null })}
            >
              <option value="">Toda la categoría</option>
              {productos
                .filter((p) => !nueva.categoria_id || p.categoria_id === nueva.categoria_id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
            </Selector>
            <div>
              <span className="mb-1 block text-sm font-medium text-humo">Días. Ninguno marcado es todos los días</span>
              <div className="flex flex-wrap gap-1">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                  const activo = nueva.dias?.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setNueva({ ...nueva, dias: activo ? nueva.dias!.filter((x) => x !== d) : [...(nueva.dias ?? []), d] })}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${activo ? "bg-tinta text-white" : "bg-marmol"}`}
                    >
                      {DIAS_SEMANA[d === 0 ? 7 : d].slice(0, 3)}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Campo etiqueta="Desde la hora" type="time" value={nueva.hora_inicio ?? ""} onChange={(e) => setNueva({ ...nueva, hora_inicio: e.target.value })} />
              <Campo etiqueta="Hasta la hora" type="time" value={nueva.hora_fin ?? ""} onChange={(e) => setNueva({ ...nueva, hora_fin: e.target.value })} />
              <Campo etiqueta="Desde la fecha" type="date" value={nueva.desde ?? ""} onChange={(e) => setNueva({ ...nueva, desde: e.target.value })} />
              <Campo etiqueta="Hasta la fecha" type="date" value={nueva.hasta ?? ""} onChange={(e) => setNueva({ ...nueva, hasta: e.target.value })} />
            </div>
            <Interruptor activo={!!nueva.solo_app} alCambiar={(v) => setNueva({ ...nueva, solo_app: v })} etiqueta="Solo para pedidos de la app" />
            <Boton variante="oro" tamano="lg" className="w-full" onClick={guardar}>
              Crear promoción
            </Boton>
          </div>
        )}
      </Modal>
    </div>
  );
}
