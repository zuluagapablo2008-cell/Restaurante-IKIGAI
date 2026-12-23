"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { armarGrupos } from "@/components/cliente/carta";
import { AreaTexto, Boton, Campo, Cargando, Insignia, Interruptor, Modal, Tarjeta, Vacio } from "@/components/ui";
import { useCarta } from "@/lib/hooks";
import { mensajeError } from "@/lib/supabase";
import type { AvisoApp } from "@/lib/tipos";

const DIAS = ["D", "L", "M", "X", "J", "V", "S"];
const NOMBRE_DIA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

type Borrador = Omit<AvisoApp, "id" | "created_at"> & { id?: number };

const NUEVO: Borrador = {
  titulo: "",
  texto: "",
  estilo: "franja",
  enlace_texto: "",
  enlace: null,
  dias: [],
  desde: null,
  hasta: null,
  activo: true,
  orden: 0,
};

function cuando(a: Pick<AvisoApp, "dias" | "desde" | "hasta">) {
  const partes: string[] = [];
  if (a.dias?.length) partes.push(a.dias.length === 7 ? "Todos los días" : `Los ${a.dias.map((d) => NOMBRE_DIA[d]).join(", ")}`);
  else partes.push("Todos los días");
  if (a.desde && a.hasta) partes.push(`del ${a.desde} al ${a.hasta}`);
  else if (a.desde) partes.push(`desde el ${a.desde}`);
  else if (a.hasta) partes.push(`hasta el ${a.hasta}`);
  return partes.join(" ");
}

export default function AvisosDeLaApp() {
  const { supabase } = usePersonal();
  const [avisos, setAvisos] = useState<AvisoApp[] | null>(null);
  const [editando, setEditando] = useState<Borrador | null>(null);
  const [guardando, setGuardando] = useState(false);
  const { categorias, productos, promos } = useCarta(supabase, "app");
  const grupos = useMemo(() => armarGrupos(categorias, productos, promos), [categorias, productos, promos]);

  const cargar = useCallback(async () => {
    const { data } = await supabase.from("avisos_app").select("*").order("activo", { ascending: false }).order("orden").order("id", { ascending: false });
    setAvisos((data as AvisoApp[]) ?? []);
  }, [supabase]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  async function guardar() {
    if (!editando) return;
    if (editando.titulo.trim().length < 2) return avisar("Escribe el título del aviso", "error");
    if (editando.desde && editando.hasta && editando.hasta < editando.desde) return avisar("La fecha final va después de la inicial", "error");
    setGuardando(true);
    const datos = {
      titulo: editando.titulo.trim(),
      texto: editando.texto?.trim() || null,
      estilo: editando.estilo,
      enlace: editando.enlace || null,
      enlace_texto: editando.enlace ? editando.enlace_texto?.trim() || null : null,
      dias: editando.dias?.length ? [...editando.dias].sort() : null,
      desde: editando.desde || null,
      hasta: editando.hasta || null,
      activo: editando.activo,
      orden: editando.orden,
    };
    const { error } = editando.id
      ? await supabase.from("avisos_app").update(datos).eq("id", editando.id)
      : await supabase.from("avisos_app").insert(datos);
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(editando.id ? "Aviso actualizado" : "Aviso creado");
    setEditando(null);
    cargar();
  }

  async function cambiarActivo(a: AvisoApp, activo: boolean) {
    const { error } = await supabase.from("avisos_app").update({ activo }).eq("id", a.id);
    if (error) return avisar(mensajeError(error), "error");
    cargar();
  }

  async function borrar(a: AvisoApp) {
    if (!window.confirm(`¿Borrar el aviso "${a.titulo}"?`)) return;
    const { error } = await supabase.from("avisos_app").delete().eq("id", a.id);
    if (error) return avisar(mensajeError(error), "error");
    setEditando(null);
    cargar();
  }

  if (!avisos) return <Cargando />;

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="titulo text-4xl">Avisos de la app</h1>
          <p className="text-sm text-humo">Salen de primeros en la app del cliente. Las promociones como el 2x1 del martes se muestran solas el día que aplican.</p>
        </div>
        <Boton variante="oro" onClick={() => setEditando({ ...NUEVO })}>
          + Nuevo aviso
        </Boton>
      </div>

      {avisos.length === 0 ? (
        <Vacio titulo="Todavía no hay avisos" texto="Por ejemplo: Hoy abrimos hasta la medianoche, o Nuevo rollo de temporada." />
      ) : (
        <div className="space-y-2">
          {avisos.map((a) => (
            <Tarjeta key={a.id} className={a.activo ? "" : "opacity-60"}>
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold">{a.titulo}</p>
                    <Insignia color={a.estilo === "ventana" ? "negro" : "oro"}>{a.estilo === "ventana" ? "Ventana al entrar" : "Franja arriba"}</Insignia>
                  </div>
                  {a.texto && <p className="mt-0.5 text-sm text-humo">{a.texto}</p>}
                  <p className="mt-1 text-xs text-humo">{cuando(a)}</p>
                </div>
                <Interruptor activo={a.activo} alCambiar={(v) => cambiarActivo(a, v)} etiqueta="Activo" />
                <Boton variante="secundario" tamano="sm" onClick={() => setEditando({ ...a, dias: a.dias ?? [] })}>
                  Editar
                </Boton>
              </div>
            </Tarjeta>
          ))}
        </div>
      )}

      <Modal abierto={!!editando} alCerrar={() => setEditando(null)} titulo={editando?.id ? "Editar aviso" : "Nuevo aviso"}>
        {editando && (
          <div className="space-y-4">
            <div>
              <span className="mb-1 block text-sm font-medium text-humo">¿Cómo se muestra?</span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["franja", "Franja arriba", "Queda visible arriba de la portada"],
                    ["ventana", "Ventana al entrar", "Sale una vez al día al abrir la app"],
                  ] as const
                ).map(([v, t, d]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setEditando({ ...editando, estilo: v })}
                    className={`rounded-2xl border-2 p-3 text-left ${editando.estilo === v ? "border-oro bg-oro/5" : "border-arena"}`}
                  >
                    <span className="block text-sm font-semibold">{t}</span>
                    <span className="text-xs text-humo">{d}</span>
                  </button>
                ))}
              </div>
            </div>
            <Campo etiqueta="Título" maxLength={70} value={editando.titulo} onChange={(e) => setEditando({ ...editando, titulo: e.target.value })} placeholder="Ej. Hoy abrimos hasta la medianoche" />
            <AreaTexto etiqueta="Texto. Opcional" maxLength={240} value={editando.texto ?? ""} onChange={(e) => setEditando({ ...editando, texto: e.target.value })} />

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-humo">Botón que lleva a. Opcional</span>
                <select
                  value={editando.enlace ?? ""}
                  onChange={(e) => {
                    const g = grupos.find((x) => `/carta/${x.slug}` === e.target.value);
                    setEditando({ ...editando, enlace: e.target.value || null, enlace_texto: editando.enlace_texto || (g ? `Ver ${g.nombre.toLowerCase()}` : "") });
                  }}
                  className="w-full rounded-xl border border-arena bg-white px-3 py-2.5 text-base"
                >
                  <option value="">Sin botón</option>
                  <option value="/">La carta</option>
                  {grupos.map((g) => (
                    <option key={g.slug} value={`/carta/${g.slug}`}>
                      {g.nombre}
                    </option>
                  ))}
                </select>
              </label>
              {editando.enlace && (
                <Campo etiqueta="Texto del botón" maxLength={30} value={editando.enlace_texto ?? ""} onChange={(e) => setEditando({ ...editando, enlace_texto: e.target.value })} />
              )}
            </div>

            <div>
              <span className="mb-1 block text-sm font-medium text-humo">Días. Sin marcar es todos los días</span>
              <div className="flex gap-1.5">
                {DIAS.map((d, i) => {
                  const on = editando.dias?.includes(i);
                  return (
                    <button
                      key={i}
                      type="button"
                      aria-pressed={on}
                      aria-label={NOMBRE_DIA[i]}
                      onClick={() => setEditando({ ...editando, dias: on ? editando.dias!.filter((x) => x !== i) : [...(editando.dias ?? []), i] })}
                      className={`h-10 w-10 rounded-full text-sm font-bold ${on ? "bg-tinta text-white" : "bg-marmol text-carbon"}`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Campo etiqueta="Desde. Opcional" type="date" value={editando.desde ?? ""} onChange={(e) => setEditando({ ...editando, desde: e.target.value || null })} />
              <Campo etiqueta="Hasta. Opcional" type="date" value={editando.hasta ?? ""} onChange={(e) => setEditando({ ...editando, hasta: e.target.value || null })} />
            </div>
            <Interruptor activo={editando.activo} alCambiar={(v) => setEditando({ ...editando, activo: v })} etiqueta="Activo" />

            <div>
              <span className="mb-1 block text-sm font-medium text-humo">Así se ve</span>
              {editando.estilo === "franja" ? (
                <div className="fondo-dorado flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm text-white">
                  <span className="min-w-0 flex-1">
                    <b>{editando.titulo || "Título del aviso"}</b>
                    {editando.texto && <span className="opacity-90"> · {editando.texto}</span>}
                  </span>
                  {editando.enlace && <span className="rounded-full bg-tinta px-3 py-1 text-xs font-bold text-oro-claro">{editando.enlace_texto || "Ver"}</span>}
                </div>
              ) : (
                <div className="rounded-2xl bg-tinta px-5 py-6 text-center text-white">
                  <p className="text-2xl font-bold">{editando.titulo || "Título del aviso"}</p>
                  {editando.texto && <p className="mt-2 text-sm text-white/80">{editando.texto}</p>}
                  {editando.enlace && <p className="fondo-dorado mt-4 rounded-xl py-2.5 text-sm font-bold">{editando.enlace_texto || "Ver"}</p>}
                </div>
              )}
            </div>

            <div className="flex flex-wrap justify-between gap-2 pt-2">
              {editando.id ? (
                <Boton variante="peligro" onClick={() => borrar(editando as AvisoApp)}>
                  Borrar
                </Boton>
              ) : (
                <span />
              )}
              <Boton variante="oro" cargando={guardando} onClick={guardar}>
                Guardar aviso
              </Boton>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
