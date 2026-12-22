"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { armarGrupos, Etiquetas, FotoPlato } from "@/components/cliente/carta";
import { AreaTexto, Boton, Campo, Cargando, Insignia, Interruptor, Modal, Selector, Vacio } from "@/components/ui";
import { cop, DIAS_SEMANA } from "@/lib/formato";
import { precioConPromo, useCarta } from "@/lib/hooks";
import { mensajeError } from "@/lib/supabase";
import type { Categoria, Producto, Promocion } from "@/lib/tipos";

type Edicion = Partial<Producto> & { id?: number };

// La carta desde caja: se ve como la del cliente y cada plato se apaga o se
// prende con un toque. Los cambios llegan al instante a la app y a las mesas.
export default function CartaCaja() {
  const { supabase, puedeCobrar } = usePersonal();
  const { categorias, productos, promos, cargando, recargar } = useCarta(supabase, "mesa", true);
  const [vista, setVista] = useState<"productos" | "promociones">("productos");
  const [grupoSlug, setGrupoSlug] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [editando, setEditando] = useState<Edicion | null>(null);
  const [editCat, setEditCat] = useState<Partial<Categoria> | null>(null);
  const [guardando, setGuardando] = useState(false);
  const grupos = useMemo(() => armarGrupos(categorias, productos, promos, true), [categorias, productos, promos]);

  if (!puedeCobrar) {
    return (
      <div className="p-6">
        <Vacio titulo="La carta la maneja caja" texto="Pídele a caja que marque los platos agotados." />
      </div>
    );
  }
  if (cargando) return <Cargando />;

  const grupo = grupos.find((g) => g.slug === grupoSlug);
  const agotados = productos.filter((p) => p.agotado && p.activo);
  const texto = busqueda.trim().toLowerCase();
  const encontrados = texto ? productos.filter((p) => p.nombre.toLowerCase().includes(texto)) : [];

  async function cambiar(p: Producto, cambios: Partial<Producto>, aviso?: string) {
    const { error } = await supabase.from("productos").update(cambios).eq("id", p.id);
    if (error) return avisar(mensajeError(error), "error");
    if (aviso) avisar(aviso);
    recargar();
  }

  const alternarAgotado = (p: Producto) =>
    cambiar(p, { agotado: !p.agotado }, p.agotado ? `${p.nombre} vuelve a estar disponible` : `${p.nombre} quedó agotado`);

  async function guardarProducto() {
    if (!editando) return;
    const datos = {
      nombre: editando.nombre?.trim(),
      descripcion: editando.descripcion?.trim() || null,
      precio: Number(editando.precio) || 0,
      precio_medio: editando.precio_medio ? Number(editando.precio_medio) : null,
      categoria_id: editando.categoria_id,
      costo: editando.costo != null && String(editando.costo) !== "" ? Number(editando.costo) : null,
      etiquetas: editando.etiquetas ?? [],
      imagen_url: editando.imagen_url ?? null,
    };
    if (!datos.nombre || datos.precio <= 0) return avisar("Escribe el nombre y el precio", "error");
    if (!datos.categoria_id) return avisar("Elige en qué categoría va", "error");
    setGuardando(true);
    const { error } = editando.id
      ? await supabase.from("productos").update(datos).eq("id", editando.id)
      : await supabase.from("productos").insert({ ...datos, orden: 999 });
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(editando.id ? "Plato guardado" : `${datos.nombre} ya está en la carta`);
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
    const datos = { nombre: editCat.nombre.trim(), descripcion: editCat.descripcion?.trim() || null, grupo: editCat.grupo?.trim() || null };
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

  const tarjeta = (p: Producto) => (
    <PlatoCaja key={p.id} p={p} promo={promos[p.id]} alAgotar={alternarAgotado} alCambiar={cambiar} alEditar={setEditando} />
  );

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="titulo text-4xl">Carta</h1>
          <p className="text-sm text-humo">Toca Disponible para marcar un plato agotado. La app y las mesas lo ven al instante. Los cambios de precio quedan en la auditoría.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Boton variante="oro" onClick={() => setEditando({ categoria_id: grupo?.categorias[0]?.id, etiquetas: [] })}>
            + Nuevo producto
          </Boton>
          <Boton variante="secundario" onClick={() => setEditCat({})}>
            + Nueva categoría
          </Boton>
          <Link href="/pos/eventos?nuevo=1" className="rounded-xl px-3 py-2 text-sm font-semibold text-oro-oscuro hover:bg-white">
            + Crear nuevo evento
          </Link>
        </div>
      </div>
      <div className="mb-4 flex justify-end">
        <div className="flex gap-1 rounded-xl bg-white p-1 text-sm font-semibold">
          <button onClick={() => setVista("productos")} className={`rounded-lg px-4 py-2 ${vista === "productos" ? "bg-tinta text-white" : ""}`}>
            Platos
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
          <input
            type="search"
            placeholder="Buscar un plato"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="mb-4 w-full rounded-xl border border-arena bg-white px-3 py-2.5"
          />

          {texto ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {encontrados.map(tarjeta)}
              {!encontrados.length && <p className="text-sm text-humo">No hay platos con ese nombre.</p>}
            </div>
          ) : !grupo ? (
            <>
              {agotados.length > 0 && (
                <div className="mb-5 rounded-2xl bg-peligro/5 p-3 ring-1 ring-peligro/20">
                  <p className="mb-2 text-sm font-bold text-peligro">Agotados ahora · {agotados.length}</p>
                  <div className="flex flex-wrap gap-2">
                    {agotados.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => alternarAgotado(p)}
                        className="rounded-full bg-white px-3 py-1.5 text-sm font-semibold ring-1 ring-peligro/30 hover:ring-ok"
                        title="Tocar para volver a ofrecerlo"
                      >
                        {p.nombre} <span className="text-ok">· Activar</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {grupos.map((g) => {
                  const ids = new Set(g.categorias.map((c) => c.id));
                  const delGrupo = productos.filter((p) => ids.has(p.categoria_id));
                  const sinStock = delGrupo.filter((p) => p.agotado && p.activo).length;
                  return (
                    <button
                      key={g.slug}
                      onClick={() => setGrupoSlug(g.slug)}
                      className="group relative flex flex-col overflow-hidden rounded-3xl bg-white p-2 text-left shadow-sm ring-1 ring-arena transition hover:-translate-y-0.5 hover:shadow-md"
                    >
                      <FotoPlato src={g.imagen} alt="" className="aspect-[4/3] w-full rounded-2xl" />
                      <span className="px-1 pb-1 pt-3 text-center font-bold leading-tight">{g.nombre}</span>
                      <span className="pb-2 text-center text-xs text-humo">
                        {delGrupo.length} platos{sinStock ? ` · ${sinStock} agotados` : ""}
                      </span>
                      {sinStock > 0 && <span className="absolute left-3 top-3 rounded-full bg-peligro px-2 py-0.5 text-xs font-bold text-white">{sinStock}</span>}
                    </button>
                  );
                })}
                <button
                  onClick={() => setEditCat({})}
                  className="flex min-h-40 items-center justify-center rounded-3xl border-2 border-dashed border-arena text-sm font-semibold text-humo hover:border-oro hover:text-oro-oscuro"
                >
                  + Nueva categoría
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="mb-2 flex items-center gap-3">
                <button
                  onClick={() => setGrupoSlug(null)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-xl shadow-sm ring-1 ring-arena"
                  aria-label="Volver a la carta"
                >
                  ‹
                </button>
                <h2 className="titulo min-w-0 flex-1 truncate text-3xl">{grupo.nombre}</h2>
              </div>
              {grupo.categorias.map((c) => {
                const lista = productos.filter((p) => p.categoria_id === c.id);
                return (
                  <section key={c.id} className={`pt-5 ${!c.activo ? "opacity-60" : ""}`}>
                    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                      <h3 className="text-xl font-bold">{c.nombre}</h3>
                      <button className="text-sm font-semibold text-oro-oscuro" onClick={() => setEditCat(c)}>
                        Editar categoría
                      </button>
                      <Interruptor
                        activo={c.activo}
                        etiqueta="Visible"
                        alCambiar={async (v) => {
                          const { error } = await supabase.from("categorias").update({ activo: v }).eq("id", c.id);
                          if (error) return avisar(mensajeError(error), "error");
                          recargar();
                        }}
                      />
                      <Boton variante="secundario" className="ml-auto" onClick={() => setEditando({ categoria_id: c.id, etiquetas: [] })}>
                        + Producto aquí
                      </Boton>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{lista.map(tarjeta)}</div>
                    {!lista.length && <p className="text-sm text-humo">Esta categoría todavía no tiene platos.</p>}
                  </section>
                );
              })}
            </>
          )}
        </>
      )}

      <Modal abierto={!!editando} alCerrar={() => setEditando(null)} titulo={editando?.id ? "Editar plato" : "Nuevo producto"}>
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
            <Campo
              etiqueta="Costo"
              type="number"
              inputMode="numeric"
              ayuda="Opcional. Lo que cuesta hacerlo, para ver la utilidad"
              value={editando.costo ?? ""}
              onChange={(e) => setEditando({ ...editando, costo: e.target.value === "" ? null : Number(e.target.value) })}
            />
            <Selector
              etiqueta="Categoría"
              value={editando.categoria_id ?? ""}
              onChange={(e) => setEditando({ ...editando, categoria_id: Number(e.target.value) || undefined })}
            >
              <option value="">Elige la categoría</option>
              {categorias.filter((c) => !c.evento_id || c.id === editando.categoria_id).map((c) => (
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
            <Campo
              etiqueta="Grupo en la carta"
              list="grupos-carta"
              value={editCat.grupo ?? ""}
              onChange={(e) => setEditCat({ ...editCat, grupo: e.target.value })}
              ayuda="La tarjeta de la portada donde aparece. Vacío para que tenga su propia tarjeta"
            />
            <datalist id="grupos-carta">
              {[...new Set(categorias.map((c) => c.grupo).filter(Boolean))].map((g) => (
                <option key={g} value={g!} />
              ))}
            </datalist>
            <Boton variante="oro" className="w-full" onClick={guardarCategoria}>
              Guardar
            </Boton>
          </div>
        )}
      </Modal>
    </div>
  );
}

// Plato como lo ve el cliente, con los controles de caja
function PlatoCaja({
  p,
  promo,
  alAgotar,
  alCambiar,
  alEditar,
}: {
  p: Producto;
  promo?: number;
  alAgotar: (p: Producto) => void;
  alCambiar: (p: Producto, cambios: Partial<Producto>) => void;
  alEditar: (p: Producto) => void;
}) {
  return (
    <article className={`flex flex-col rounded-3xl bg-white p-4 shadow-sm ring-1 ${p.agotado ? "ring-2 ring-peligro/50" : "ring-arena"} ${!p.activo ? "opacity-50" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <h4 className="font-bold uppercase leading-tight tracking-wide">{p.nombre}</h4>
        <span className="shrink-0 text-right text-sm">
          <span className="block font-bold text-oro-oscuro">{cop(precioConPromo(p.precio, promo))}</span>
          {p.precio_medio ? <span className="block text-xs text-humo">½ {cop(precioConPromo(p.precio_medio, promo))}</span> : null}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {promo ? <span className="rounded-full bg-ok px-2 py-0.5 text-[0.65rem] font-bold text-white">-{promo}%</span> : null}
        <Etiquetas p={p} />
      </div>
      {p.descripcion && <p className="mt-1.5 line-clamp-3 text-sm leading-snug text-humo">{p.descripcion}</p>}
      <button
        onClick={() => alAgotar(p)}
        className={`mt-3 rounded-xl py-2.5 text-sm font-bold transition active:scale-[0.98] ${
          p.agotado ? "bg-peligro text-white" : "bg-ok/10 text-ok ring-1 ring-ok/30 hover:bg-ok/20"
        }`}
      >
        {p.agotado ? "Agotado · tocar para activar" : "Disponible"}
      </button>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <Interruptor activo={p.en_app} alCambiar={(v) => alCambiar(p, { en_app: v })} etiqueta="En la app" />
        <Interruptor activo={p.activo} alCambiar={(v) => alCambiar(p, { activo: v })} etiqueta="En la carta" />
        <button className="ml-auto font-semibold text-oro-oscuro" onClick={() => alEditar(p)}>
          Editar
        </button>
      </div>
    </article>
  );
}

type CanalPromo = "mesa" | "llevar" | "app";
const CANALES_PROMO: [CanalPromo, string][] = [
  ["mesa", "Salón"],
  ["llevar", "Para llevar"],
  ["app", "App"],
];
const ORDEN_DIAS = [1, 2, 3, 4, 5, 6, 0];
const nombreDia = (d: number) => DIAS_SEMANA[d === 0 ? 7 : d];

function listaDias(dias: number[] | null | undefined) {
  if (!dias?.length || dias.length === 7) return "Todos los días";
  const n = ORDEN_DIAS.filter((d) => dias.includes(d)).map((d) => nombreDia(d).toLowerCase());
  return `Los ${n.length > 1 ? `${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}` : n[0]}`;
}

// Productos a los que aplica, del más caro al más barato
function productosDe(p: Partial<Promocion>, productos: Producto[]) {
  return productos
    .filter((x) => x.activo && (p.producto_id ? x.id === p.producto_id : p.categoria_id ? x.categoria_id === p.categoria_id : false))
    .sort((a, b) => b.precio - a.precio);
}

// Ejemplo con productos reales de lo que paga el cliente
function ejemploPromo(p: Partial<Promocion>, productos: Producto[]) {
  const lista = productosDe(p, productos);
  if (!lista.length) return null;
  if (p.tipo === "porcentaje") {
    const x = lista[0];
    const pct = p.porcentaje ?? 0;
    return `${x.nombre} de ${cop(x.precio)} queda en ${cop(precioConPromo(x.precio, pct))}.`;
  }
  const lleva = p.lleva ?? 2;
  const paga = p.paga ?? 1;
  // Productos de precios distintos para que se vea cuál sale gratis
  const distintos = lista.filter((x, i) => i === 0 || x.precio !== lista[i - 1].precio);
  const elegidos = Array.from({ length: lleva }, (_, i) => distintos[Math.round((i * (distintos.length - 1)) / Math.max(1, lleva - 1))] ?? lista[0]);
  const orden = [...elegidos].sort((a, b) => (p.cobra === "mas_barato" ? a.precio - b.precio : b.precio - a.precio));
  const cobrados = orden.slice(0, paga);
  const gratis = orden.slice(paga);
  const total = elegidos.reduce((s, x) => s + x.precio, 0);
  const pagaValor = cobrados.reduce((s, x) => s + x.precio, 0);
  return `Si piden ${elegidos.map((x) => `${x.nombre} de ${cop(x.precio)}`).join(" y ")}, se cobra ${cobrados.map((x) => cop(x.precio)).join(" más ")} y sale gratis ${gratis
    .map((x) => x.nombre)
    .join(" y ")}. Paga ${cop(pagaValor)} en vez de ${cop(total)}.`;
}

function describirPromo(p: Partial<Promocion>, categorias: Categoria[], productos: Producto[]) {
  const cat = categorias.find((c) => c.id === p.categoria_id)?.nombre;
  const destino = p.producto_id ? productos.find((x) => x.id === p.producto_id)?.nombre ?? "un producto" : cat ? `toda la categoría ${cat}` : "la categoría que elijas";
  const n = p.paga ?? 1;
  const cobra = p.cobra === "mas_barato" ? (n > 1 ? `Se cobran los ${n} más baratos` : "Se cobra el más barato") : n > 1 ? `Se cobran los ${n} más caros` : "Se cobra el más caro";
  const que =
    p.tipo === "nxm"
      ? `lleva ${p.lleva} y paga ${p.paga} en ${destino}. ${cobra}${p.solo_enteros ? ", solo rollos enteros" : ""}`
      : `${p.porcentaje}% de descuento en ${destino}`;
  const horas = p.hora_inicio ? ` de ${p.hora_inicio.slice(0, 5)} a ${p.hora_fin?.slice(0, 5) || "cierre"}` : "";
  const canales = (p.canales?.length ? p.canales : CANALES_PROMO.map(([c]) => c)).map((c) => CANALES_PROMO.find(([k]) => k === c)?.[1].toLowerCase()).join(", ");
  return `${listaDias(p.dias)}${horas}: ${que}. En ${canales}.`;
}

function nombreSugerido(p: Partial<Promocion>, categorias: Categoria[], productos: Producto[]) {
  const destino = p.producto_id ? productos.find((x) => x.id === p.producto_id)?.nombre : categorias.find((c) => c.id === p.categoria_id)?.nombre;
  const dias = p.dias?.length && p.dias.length < 7 ? `${ORDEN_DIAS.filter((d) => p.dias!.includes(d)).map(nombreDia).join(" y ")} ` : "";
  const oferta = p.tipo === "nxm" ? `${p.lleva}x${p.paga}` : `${p.porcentaje ?? ""}%`;
  return `${dias}${oferta}${destino ? ` en ${destino.toLowerCase()}` : ""}`.trim();
}

const NUEVA: Partial<Promocion> = { tipo: "nxm", lleva: 2, paga: 1, cobra: "mas_caro", solo_enteros: true, porcentaje: 10, dias: [], canales: ["mesa", "llevar", "app"] };

function Promociones({ categorias, productos }: { categorias: Categoria[]; productos: Producto[] }) {
  const { supabase } = usePersonal();
  const [promos, setPromos] = useState<Promocion[]>([]);
  const [nueva, setNueva] = useState<Partial<Promocion> | null>(null);
  const [nombreTocado, setNombreTocado] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    const { data } = await supabase.from("promociones").select("*").order("id", { ascending: false });
    setPromos((data as Promocion[]) ?? []);
  }, [supabase]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  function cambiar(c: Partial<Promocion>) {
    setNueva((n) => {
      const x = { ...n, ...c };
      return nombreTocado ? x : { ...x, nombre: nombreSugerido(x, categorias, productos) };
    });
  }

  function abrir(p?: Promocion) {
    setNombreTocado(!!p);
    setNueva(p ? { ...p, dias: p.dias ?? [], canales: p.canales ?? ["mesa", "llevar", "app"] } : { ...NUEVA });
  }

  const errores = (() => {
    if (!nueva) return [];
    const e: string[] = [];
    if (!nueva.categoria_id && !nueva.producto_id) e.push("elige en qué productos aplica");
    if (nueva.tipo === "nxm" && !(nueva.lleva && nueva.paga && nueva.lleva >= 2 && nueva.paga >= 1 && nueva.paga < nueva.lleva)) e.push("el cliente debe pagar menos de lo que lleva");
    if (nueva.tipo === "porcentaje" && !(nueva.porcentaje && nueva.porcentaje >= 1 && nueva.porcentaje <= 100)) e.push("el porcentaje va de 1 a 100");
    if (!nueva.canales?.length) e.push("marca al menos un canal");
    if (!nueva.nombre?.trim()) e.push("ponle un nombre");
    return e;
  })();

  async function guardar() {
    if (!nueva || errores.length) return;
    setGuardando(true);
    const esNxm = nueva.tipo === "nxm";
    const datos = {
      nombre: nueva.nombre!.trim(),
      descripcion: describirPromo(nueva, categorias, productos),
      tipo: nueva.tipo,
      porcentaje: esNxm ? null : nueva.porcentaje,
      lleva: esNxm ? nueva.lleva : null,
      paga: esNxm ? nueva.paga : null,
      cobra: nueva.cobra ?? "mas_caro",
      solo_enteros: esNxm ? !!nueva.solo_enteros : false,
      producto_id: nueva.producto_id || null,
      categoria_id: nueva.producto_id ? productos.find((x) => x.id === nueva.producto_id)?.categoria_id ?? null : nueva.categoria_id || null,
      dias: nueva.dias?.length && nueva.dias.length < 7 ? nueva.dias : null,
      hora_inicio: nueva.hora_inicio || null,
      hora_fin: nueva.hora_fin || null,
      desde: nueva.desde || null,
      hasta: nueva.hasta || null,
      canales: nueva.canales?.length === 3 ? null : nueva.canales,
      solo_app: false,
    };
    const { error } = nueva.id ? await supabase.from("promociones").update(datos).eq("id", nueva.id) : await supabase.from("promociones").insert(datos);
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(nueva.id ? "Promoción actualizada" : "Promoción creada");
    setNueva(null);
    cargar();
  }

  const ejemplo = nueva ? ejemploPromo(nueva, productos) : null;
  const chip = (activo: boolean) => `rounded-xl px-3 py-2 text-sm font-semibold transition ${activo ? "bg-tinta text-white" : "bg-marmol hover:bg-arena"}`;

  return (
    <div>
      <Boton variante="oro" className="mb-4" onClick={() => abrir()}>
        + Nueva promoción
      </Boton>
      <p className="mb-4 max-w-2xl text-sm text-humo">
        Las promociones se aplican solas en la cuenta. El mesero solo agrega los productos y la caja ve la línea de la promoción con lo que se descontó.
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {promos.map((p) => (
          <div key={p.id} className={`rounded-2xl border border-arena bg-white p-4 ${!p.activo ? "opacity-50" : ""}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-ok px-2 py-0.5 text-sm font-bold text-white">{p.tipo === "nxm" ? `${p.lleva}x${p.paga}` : `-${p.porcentaje}%`}</span>
                  <p className="truncate font-bold">{p.nombre}</p>
                </div>
                <p className="mt-1 text-sm text-humo">{describirPromo(p, categorias, productos)}</p>
              </div>
              <Interruptor
                activo={p.activo}
                alCambiar={async (v) => {
                  await supabase.from("promociones").update({ activo: v }).eq("id", p.id);
                  cargar();
                }}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1">
              {p.desde && <Insignia>{`Desde ${p.desde}`}</Insignia>}
              {p.hasta && <Insignia>{`Hasta ${p.hasta}`}</Insignia>}
              <button className="ml-auto text-sm font-semibold text-oro-oscuro" onClick={() => abrir(p)}>
                Editar
              </button>
            </div>
          </div>
        ))}
        {!promos.length && <p className="text-sm text-humo">No hay promociones todavía.</p>}
      </div>

      <Modal abierto={!!nueva} alCerrar={() => setNueva(null)} titulo={nueva?.id ? "Editar promoción" : "Nueva promoción"}>
        {nueva && (
          <div className="space-y-5">
            <section>
              <p className="mb-2 text-sm font-bold">1. ¿Qué tipo de promoción?</p>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["nxm", "Lleva y paga menos", "2x1, 3x2 y parecidas"],
                    ["porcentaje", "Descuento en porcentaje", "Ej. 20% menos"],
                  ] as const
                ).map(([t, titulo, texto]) => (
                  <button
                    key={t}
                    onClick={() => cambiar({ tipo: t })}
                    className={`rounded-2xl border-2 p-3 text-left transition ${nueva.tipo === t ? "border-oro bg-oro/10" : "border-arena hover:border-oro"}`}
                  >
                    <span className="block font-bold">{titulo}</span>
                    <span className="text-xs text-humo">{texto}</span>
                  </button>
                ))}
              </div>
            </section>

            {nueva.tipo === "nxm" ? (
              <section className="space-y-3">
                <p className="text-sm font-bold">2. ¿Cuántos lleva y cuántos paga?</p>
                <div className="flex flex-wrap gap-2">
                  {[
                    [2, 1],
                    [3, 2],
                    [4, 3],
                  ].map(([l, pg]) => (
                    <button key={l} className={chip(nueva.lleva === l && nueva.paga === pg)} onClick={() => cambiar({ lleva: l, paga: pg })}>
                      {l}x{pg}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Campo etiqueta="Lleva" type="number" min={2} max={10} value={nueva.lleva ?? ""} onChange={(e) => cambiar({ lleva: Number(e.target.value) || null })} />
                  <Campo etiqueta="Paga" type="number" min={1} max={9} value={nueva.paga ?? ""} onChange={(e) => cambiar({ paga: Number(e.target.value) || null })} />
                </div>
                <p className="text-sm font-bold">¿Cuál se cobra cuando los productos tienen distinto precio?</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ["mas_caro", "El más caro", "Recomendado. Sale gratis el más barato"],
                      ["mas_barato", "El más barato", "Sale gratis el más caro"],
                    ] as const
                  ).map(([c, titulo, texto]) => (
                    <button
                      key={c}
                      onClick={() => cambiar({ cobra: c })}
                      className={`rounded-2xl border-2 p-3 text-left transition ${nueva.cobra === c ? "border-oro bg-oro/10" : "border-arena hover:border-oro"}`}
                    >
                      <span className="block font-bold">{titulo}</span>
                      <span className="text-xs text-humo">{texto}</span>
                    </button>
                  ))}
                </div>
                <Interruptor activo={!!nueva.solo_enteros} alCambiar={(v) => cambiar({ solo_enteros: v })} etiqueta="Solo rollos enteros, los medios rollos no cuentan" />
              </section>
            ) : (
              <section className="space-y-2">
                <p className="text-sm font-bold">2. ¿Cuánto descuento?</p>
                <div className="flex flex-wrap gap-2">
                  {[10, 15, 20, 30, 50].map((v) => (
                    <button key={v} className={chip(nueva.porcentaje === v)} onClick={() => cambiar({ porcentaje: v })}>
                      {v}%
                    </button>
                  ))}
                </div>
                <Campo etiqueta="Otro porcentaje" type="number" min={1} max={100} value={nueva.porcentaje ?? ""} onChange={(e) => cambiar({ porcentaje: Number(e.target.value) || null })} />
              </section>
            )}

            <section className="space-y-3">
              <p className="text-sm font-bold">3. ¿En qué productos?</p>
              <Selector etiqueta="Categoría" value={nueva.categoria_id ?? ""} onChange={(e) => cambiar({ categoria_id: Number(e.target.value) || null, producto_id: null })}>
                <option value="">Elegir</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </Selector>
              <Selector etiqueta="Solo un producto de esa categoría" value={nueva.producto_id ?? ""} onChange={(e) => cambiar({ producto_id: Number(e.target.value) || null })}>
                <option value="">Toda la categoría</option>
                {productos
                  .filter((p) => !nueva.categoria_id || p.categoria_id === nueva.categoria_id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
              </Selector>
              {nueva.tipo === "nxm" && !nueva.producto_id && nueva.categoria_id && (
                <p className="text-xs text-humo">Se pueden mezclar platos de la categoría. Por ejemplo un Dragon roll con un California.</p>
              )}
            </section>

            <section className="space-y-3">
              <p className="text-sm font-bold">4. ¿Cuándo?</p>
              <div className="flex flex-wrap gap-1.5">
                <button className={chip(!nueva.dias?.length)} onClick={() => cambiar({ dias: [] })}>
                  Todos los días
                </button>
                {ORDEN_DIAS.map((d) => {
                  const activo = !!nueva.dias?.includes(d);
                  return (
                    <button key={d} className={chip(activo)} onClick={() => cambiar({ dias: activo ? nueva.dias!.filter((x) => x !== d) : [...(nueva.dias ?? []), d] })}>
                      {nombreDia(d).slice(0, 3)}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Campo etiqueta="Desde la hora, opcional" type="time" value={nueva.hora_inicio ?? ""} onChange={(e) => cambiar({ hora_inicio: e.target.value })} />
                <Campo etiqueta="Hasta la hora, opcional" type="time" value={nueva.hora_fin ?? ""} onChange={(e) => cambiar({ hora_fin: e.target.value })} />
                <Campo etiqueta="Empieza el día, opcional" type="date" value={nueva.desde ?? ""} onChange={(e) => cambiar({ desde: e.target.value })} />
                <Campo etiqueta="Termina el día, opcional" type="date" value={nueva.hasta ?? ""} onChange={(e) => cambiar({ hasta: e.target.value })} />
              </div>
            </section>

            <section className="space-y-2">
              <p className="text-sm font-bold">5. ¿Dónde aplica?</p>
              <div className="flex flex-wrap gap-1.5">
                {CANALES_PROMO.map(([c, t]) => {
                  const activo = !!nueva.canales?.includes(c);
                  return (
                    <button key={c} className={chip(activo)} onClick={() => cambiar({ canales: activo ? nueva.canales!.filter((x) => x !== c) : [...(nueva.canales ?? []), c] })}>
                      {t}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-humo">Rappi y DiDi nunca llevan promoción porque el precio lo pone la plataforma.</p>
            </section>

            <Campo
              etiqueta="Nombre que sale en la cuenta"
              value={nueva.nombre ?? ""}
              onChange={(e) => {
                setNombreTocado(true);
                setNueva({ ...nueva, nombre: e.target.value });
              }}
            />

            <div className="rounded-2xl bg-tinta p-4 text-white">
              <p className="text-xs font-bold uppercase tracking-widest text-oro">Así queda</p>
              <p className="mt-1 font-semibold">{describirPromo(nueva, categorias, productos)}</p>
              {ejemplo && <p className="mt-2 text-sm text-white/80">Ejemplo: {ejemplo}</p>}
            </div>

            {errores.length > 0 && <p className="text-sm text-alerta">Falta: {errores.join(", ")}.</p>}
            <Boton variante="oro" tamano="lg" className="w-full" disabled={errores.length > 0} cargando={guardando} onClick={guardar}>
              {nueva.id ? "Guardar cambios" : "Crear promoción"}
            </Boton>
          </div>
        )}
      </Modal>
    </div>
  );
}
