"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { Boton, Campo, Insignia, Interruptor, Modal, Selector, Vacio } from "@/components/ui";
import { cop } from "@/lib/formato";
import { mensajeError } from "@/lib/supabase";
import type { CampoTabla, DefTabla } from "@/lib/tablas";

type Fila = Record<string, unknown>;

export function EditorTabla({ def }: { def: DefTabla }) {
  const { supabase, puedeCobrar } = usePersonal();
  const [filas, setFilas] = useState<Fila[]>([]);
  const [relaciones, setRelaciones] = useState<Record<string, Fila[]>>({});
  const [buscar, setBuscar] = useState("");
  const [verInactivos, setVerInactivos] = useState(false);
  const [editando, setEditando] = useState<Fila | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const puedeEditar = puedeCobrar || !!def.cajaEdita;

  const cargar = useCallback(async () => {
    let q = supabase.from(def.tabla).select("*").order(def.orden);
    for (const [k, v] of Object.entries(def.filtro ?? {})) q = q.eq(k, v);
    const { data, error } = await q;
    if (error) avisar(mensajeError(error), "error");
    setFilas((data as Fila[]) ?? []);
    const rel: Record<string, Fila[]> = {};
    for (const c of def.campos) {
      if (c.relacion && !rel[c.relacion.tabla]) {
        const r = await supabase.from(c.relacion.tabla).select("*").order(c.relacion.texto);
        rel[c.relacion.tabla] = (r.data as Fila[]) ?? [];
      }
    }
    setRelaciones(rel);
  }, [supabase, def]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  const enLista = def.campos.filter((c) => c.enLista);
  const tieneActivo = def.campos.some((c) => c.clave === "activo");
  const t = buscar.trim().toLowerCase();
  const vista = useMemo(
    () =>
      filas
        .filter((f) => verInactivos || !tieneActivo || f.activo !== false)
        .filter((f) => !t || enLista.some((c) => String(f[c.clave] ?? "").toLowerCase().includes(t))),
    [filas, verInactivos, tieneActivo, t, enLista],
  );

  function textoCelda(c: CampoTabla, v: unknown) {
    if (v === null || v === undefined || v === "") return "";
    if (c.tipo === "dinero") return cop(Number(v));
    if (c.tipo === "porcentaje") return `${Number(v)}%`;
    if (c.tipo === "booleano") return v ? "Sí" : "No";
    if (c.tipo === "seleccion") return c.opciones?.find(([k]) => k === v)?.[1] ?? String(v);
    if (c.tipo === "relacion" && c.relacion) {
      const r = relaciones[c.relacion.tabla]?.find((x) => String(x[c.relacion!.valor]) === String(v));
      return r ? String(r[c.relacion.texto]) : String(v);
    }
    if (Array.isArray(v)) return v.join(", ");
    return String(v);
  }

  function abrirNuevo() {
    const f: Fila = {};
    for (const c of def.campos) if (c.porDefecto !== undefined) f[c.clave] = c.porDefecto;
    for (const [k, v] of Object.entries(def.filtro ?? {})) f[k] = v;
    setEditando(f);
    setNuevo(true);
  }

  async function guardar() {
    if (!editando) return;
    const datos: Fila = {};
    for (const c of def.campos) {
      if (c.soloLectura && !(nuevo && c.porDefecto !== undefined)) continue;
      if (c.soloCrear && !nuevo) continue;
      if (c.clave === "costo" && !puedeCobrar) continue;
      let v = editando[c.clave];
      if (["numero", "dinero", "porcentaje"].includes(c.tipo)) v = v === "" || v === undefined || v === null ? null : Number(v);
      if (c.tipo === "relacion") v = v === "" || v === undefined ? null : Number(v);
      if (c.tipo === "texto" && typeof v === "string") v = v.trim() === "" ? null : v.trim();
      if (c.requerido && (v === null || v === undefined || v === "")) return avisar(`Falta ${c.etiqueta.toLowerCase()}`, "error");
      if (v !== undefined) datos[c.clave] = v;
    }
    for (const [k, v] of Object.entries(def.filtro ?? {})) datos[k] = v;
    setEnviando(true);
    const r = nuevo
      ? await supabase.from(def.tabla).insert(datos)
      : await supabase.from(def.tabla).update(datos).eq(def.pk, editando[def.pk]);
    setEnviando(false);
    if (r.error) return avisar(mensajeError(r.error), "error");
    avisar(nuevo ? "Creado" : "Cambios guardados");
    setEditando(null);
    setNuevo(false);
    cargar();
  }

  async function cambiarActivo(f: Fila) {
    const { error } = await supabase.from(def.tabla).update({ activo: !f.activo }).eq(def.pk, f[def.pk]);
    if (error) return avisar(mensajeError(error), "error");
    cargar();
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input
          className="min-w-0 flex-1 rounded-xl border border-arena bg-white px-3 py-2.5"
          placeholder="Buscar"
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
        />
        {tieneActivo && <Interruptor activo={verInactivos} alCambiar={setVerInactivos} etiqueta="Ver inactivos" />}
        {puedeEditar && def.crear !== false && (
          <Boton variante="oro" onClick={abrirNuevo}>
            + Nuevo
          </Boton>
        )}
      </div>
      {!puedeEditar && <p className="mb-3 text-xs text-humo">Solo administración cambia esta tabla. Caja la consulta.</p>}
      {!vista.length ? (
        <Vacio titulo="Sin registros" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-arena bg-white">
          <table className="w-full text-sm">
            <thead className="bg-marmol text-left text-xs uppercase text-humo">
              <tr>
                {enLista.map((c) => (
                  <th key={c.clave} className={`p-3 ${["dinero", "porcentaje", "numero"].includes(c.tipo) ? "text-right" : ""}`}>
                    {c.etiqueta}
                  </th>
                ))}
                {puedeEditar && <th className="p-3" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-arena">
              {vista.map((f) => (
                <tr key={String(f[def.pk])} className={f.activo === false ? "text-humo" : ""}>
                  {enLista.map((c) => (
                    <td key={c.clave} className={`p-3 ${["dinero", "porcentaje", "numero"].includes(c.tipo) ? "text-right" : ""}`}>
                      {c.clave === "activo" ? (
                        puedeEditar ? (
                          <Interruptor activo={f.activo !== false} alCambiar={() => cambiarActivo(f)} />
                        ) : (
                          <Insignia color={f.activo === false ? "gris" : "ok"}>{f.activo === false ? "Inactivo" : "Activo"}</Insignia>
                        )
                      ) : (
                        textoCelda(c, f[c.clave])
                      )}
                    </td>
                  ))}
                  {puedeEditar && (
                    <td className="p-3 text-right">
                      <button
                        className="text-xs font-semibold text-oro-oscuro"
                        onClick={() => {
                          setEditando({ ...f });
                          setNuevo(false);
                        }}
                      >
                        Editar
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal abierto={!!editando} alCerrar={() => setEditando(null)} titulo={nuevo ? `Nuevo en ${def.titulo.toLowerCase()}` : "Editar"} ancho="max-w-2xl">
        {editando && (
          <div className="grid gap-3 sm:grid-cols-2">
            {def.campos
              .filter((c) => c.clave !== "activo" || !nuevo)
              .map((c) => (
                <CampoEditor
                  key={c.clave}
                  campo={c}
                  valor={editando[c.clave]}
                  bloqueado={(!!c.soloLectura || (!!c.soloCrear && !nuevo)) || (c.clave === "costo" && !puedeCobrar)}
                  opcionesRelacion={c.relacion ? relaciones[c.relacion.tabla] : undefined}
                  alCambiar={(v) => setEditando((e) => ({ ...e!, [c.clave]: v }))}
                />
              ))}
            <Boton variante="oro" tamano="lg" className="sm:col-span-2" cargando={enviando} onClick={guardar}>
              Guardar
            </Boton>
          </div>
        )}
      </Modal>
    </>
  );
}

function CampoEditor({
  campo: c,
  valor,
  bloqueado,
  opcionesRelacion,
  alCambiar,
}: {
  campo: CampoTabla;
  valor: unknown;
  bloqueado: boolean;
  opcionesRelacion?: Fila[];
  alCambiar: (v: unknown) => void;
}) {
  if (c.tipo === "booleano") {
    return (
      <div className="flex items-center rounded-xl bg-marmol px-3 py-2.5">
        <Interruptor activo={!!valor} alCambiar={alCambiar} etiqueta={c.etiqueta} disabled={bloqueado} />
      </div>
    );
  }
  if (c.tipo === "seleccion") {
    return (
      <Selector etiqueta={c.etiqueta} value={String(valor ?? "")} disabled={bloqueado} onChange={(e) => alCambiar(e.target.value)}>
        <option value="">Elige</option>
        {c.opciones?.map(([k, t]) => (
          <option key={k} value={k}>
            {t}
          </option>
        ))}
      </Selector>
    );
  }
  if (c.tipo === "relacion" && c.relacion) {
    return (
      <Selector etiqueta={c.etiqueta} value={String(valor ?? "")} disabled={bloqueado} onChange={(e) => alCambiar(e.target.value)}>
        <option value="">Elige</option>
        {opcionesRelacion?.map((o) => (
          <option key={String(o[c.relacion!.valor])} value={String(o[c.relacion!.valor])}>
            {String(o[c.relacion!.texto])}
          </option>
        ))}
      </Selector>
    );
  }
  if (c.tipo === "etiquetas") {
    const lista = Array.isArray(valor) ? (valor as string[]) : [];
    const opciones: [string, string][] = c.opciones ?? (opcionesRelacion ?? []).map((o) => [String(o[c.relacion!.valor]), String(o[c.relacion!.texto])]);
    return (
      <div className="sm:col-span-2">
        <span className="mb-1 block text-sm font-medium text-humo">{c.etiqueta}</span>
        <div className="flex flex-wrap gap-1.5">
          {opciones.map(([k, t]) => {
            const on = lista.includes(k);
            return (
              <button
                key={k}
                type="button"
                disabled={bloqueado}
                onClick={() => alCambiar(on ? lista.filter((x) => x !== k) : [...lista, k])}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${on ? "bg-tinta text-white" : "bg-marmol hover:bg-arena"}`}
              >
                {t}
              </button>
            );
          })}
        </div>
        {c.ayuda && <span className="mt-1 block text-xs text-humo">{c.ayuda}</span>}
      </div>
    );
  }
  const numerico = ["numero", "dinero", "porcentaje"].includes(c.tipo);
  return (
    <Campo
      etiqueta={c.etiqueta + (c.tipo === "porcentaje" ? " en %" : "")}
      type={numerico ? "number" : c.tipo === "fecha" ? "date" : "text"}
      inputMode={numerico ? "decimal" : undefined}
      step={c.tipo === "porcentaje" ? "0.01" : undefined}
      value={valor === null || valor === undefined ? "" : String(valor)}
      disabled={bloqueado}
      ayuda={c.ayuda}
      onChange={(e) => alCambiar(e.target.value)}
    />
  );
}
