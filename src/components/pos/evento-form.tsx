"use client";

import { useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { AreaTexto, Boton, Campo, Modal } from "@/components/ui";
import { cop, fechaCorta } from "@/lib/formato";
import { mensajeError } from "@/lib/supabase";
import type { Evento, Producto } from "@/lib/tipos";

export const ESTADO_EVENTO: Record<Evento["estado"], string> = {
  preparacion: "En preparación",
  activo: "Activo",
  cerrado: "Cerrado",
};

export const fechasEvento = (e: Evento) =>
  e.desde === e.hasta ? fechaCorta(`${e.desde}T12:00:00`) : `${fechaCorta(`${e.desde}T12:00:00`)} al ${fechaCorta(`${e.hasta}T12:00:00`)}`;

interface Linea {
  clave: string;
  id: number | null;
  nombre: string;
  descripcion: string;
  precio: string;
  costo: string;
}

const hoyISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
let n = 0;
const nueva = (nombre = ""): Linea => ({ clave: `l${++n}`, id: null, nombre, descripcion: "", precio: "", costo: "" });

// Crear o editar un evento con sus productos. Lo hace caja sin esperar a los dueños
export function FormularioEvento({
  evento,
  productos,
  alCerrar,
  alGuardar,
}: {
  evento: Evento | null;
  productos: Producto[];
  alCerrar: () => void;
  alGuardar: (id: number) => void;
}) {
  const { supabase } = usePersonal();
  const [f, setF] = useState({
    nombre: evento?.nombre ?? "",
    descripcion: evento?.descripcion ?? "",
    lugar: evento?.lugar ?? "",
    desde: evento?.desde ?? hoyISO(),
    hasta: evento?.hasta ?? hoyISO(),
    meta: evento?.meta_ventas ? String(evento.meta_ventas) : "",
  });
  const [lineas, setLineas] = useState<Linea[]>(() =>
    productos.filter((p) => p.en_evento !== false).length
      ? productos
          .filter((p) => p.en_evento !== false)
          .map((p) => ({
            clave: `p${p.id}`,
            id: p.id,
            nombre: p.nombre,
            descripcion: p.descripcion ?? "",
            precio: String(p.precio),
            costo: p.costo != null ? String(p.costo) : "",
          }))
      : [nueva()],
  );
  const [enviando, setEnviando] = useState(false);

  const cambiar = (clave: string, campo: keyof Linea, valor: string) =>
    setLineas((l) => l.map((x) => (x.clave === clave ? { ...x, [campo]: valor } : x)));
  const validas = lineas.filter((l) => l.nombre.trim().length >= 2 && l.precio !== "");
  const incompletas = lineas.some((l) => (l.nombre.trim() || l.precio) && !(l.nombre.trim().length >= 2 && l.precio !== ""));

  // Atajo para la feria típica: el plato solo, con gaseosa y con cerveza
  function plantilla() {
    const base = f.nombre.trim() || "Plato del evento";
    setLineas([nueva(`${base}`), nueva(`${base} con Coca-Cola`), nueva(`${base} con cerveza`)]);
  }

  async function guardar() {
    setEnviando(true);
    const { data, error } = await supabase.rpc("guardar_evento", {
      p_id: evento?.id ?? null,
      p_nombre: f.nombre,
      p_descripcion: f.descripcion || null,
      p_lugar: f.lugar || null,
      p_desde: f.desde,
      p_hasta: f.hasta,
      p_meta: Number(f.meta) || 0,
      p_productos: validas.map((l) => ({
        id: l.id,
        nombre: l.nombre,
        descripcion: l.descripcion || null,
        precio: Number(l.precio) || 0,
        costo: l.costo === "" ? null : Number(l.costo),
        en_evento: true,
      })),
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(evento ? "Evento guardado" : "Evento creado. Actívalo cuando empiece para que sus productos salgan en caja");
    alGuardar(data as number);
  }

  return (
    <Modal abierto alCerrar={alCerrar} titulo={evento ? `Editar ${evento.nombre}` : "Crear nuevo evento"} ancho="max-w-3xl">
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta="Nombre del evento" placeholder="Sushi Master 2026" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
        <Campo etiqueta="Lugar" placeholder="Plaza Mayor, Medellín" value={f.lugar} onChange={(e) => setF({ ...f, lugar: e.target.value })} />
        <AreaTexto
          className="sm:col-span-2"
          etiqueta="En qué consiste"
          placeholder="Feria de sushi con stand propio. Se vende el rollo del evento solo o en combo"
          value={f.descripcion}
          onChange={(e) => setF({ ...f, descripcion: e.target.value })}
        />
        <Campo etiqueta="Desde" type="date" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} />
        <Campo etiqueta="Hasta" type="date" value={f.hasta} onChange={(e) => setF({ ...f, hasta: e.target.value })} />
        <Campo
          etiqueta="Meta de ventas"
          type="number"
          inputMode="numeric"
          ayuda="Opcional. Se muestra el avance en el informe"
          value={f.meta}
          onChange={(e) => setF({ ...f, meta: e.target.value })}
        />
      </div>

      <div className="mb-2 mt-5 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-bold">Productos del evento</p>
          <p className="text-xs text-humo">Solo salen en caja mientras el evento está activo. No aparecen en la app de domicilios.</p>
        </div>
        <Boton variante="fantasma" tamano="sm" onClick={plantilla}>
          Usar solo, con Coca-Cola y con cerveza
        </Boton>
      </div>
      <ul className="space-y-2">
        {lineas.map((l) => (
          <li key={l.clave} className="grid grid-cols-12 items-end gap-2 rounded-xl bg-marmol p-2">
            <Campo className="col-span-12 sm:col-span-5" etiqueta="Producto" value={l.nombre} onChange={(e) => cambiar(l.clave, "nombre", e.target.value)} />
            <Campo
              className="col-span-5 sm:col-span-3"
              etiqueta="Precio"
              type="number"
              inputMode="numeric"
              value={l.precio}
              onChange={(e) => cambiar(l.clave, "precio", e.target.value)}
            />
            <Campo
              className="col-span-5 sm:col-span-3"
              etiqueta="Costo"
              type="number"
              inputMode="numeric"
              value={l.costo}
              onChange={(e) => cambiar(l.clave, "costo", e.target.value)}
            />
            <button
              className="col-span-2 pb-2.5 text-sm font-semibold text-peligro sm:col-span-1"
              aria-label={`Quitar ${l.nombre}`}
              onClick={() => setLineas((x) => (x.length > 1 ? x.filter((y) => y.clave !== l.clave) : [nueva()]))}
            >
              Quitar
            </button>
            <Campo
              className="col-span-12"
              etiqueta="Descripción para la comanda"
              placeholder="Opcional"
              value={l.descripcion}
              onChange={(e) => cambiar(l.clave, "descripcion", e.target.value)}
            />
          </li>
        ))}
      </ul>
      <Boton variante="secundario" tamano="sm" className="mt-2" onClick={() => setLineas((x) => [...x, nueva()])}>
        + Agregar producto
      </Boton>
      {evento && <p className="mt-2 text-xs text-humo">Un producto que quites sale del evento pero sus ventas siguen en los informes.</p>}

      <Boton
        variante="oro"
        tamano="lg"
        className="mt-5 w-full"
        disabled={f.nombre.trim().length < 2 || !f.desde || !f.hasta || f.hasta < f.desde || incompletas}
        cargando={enviando}
        onClick={guardar}
      >
        {evento ? "Guardar cambios" : "Crear evento"}
        {validas.length ? ` · ${validas.length} productos desde ${cop(Math.min(...validas.map((l) => Number(l.precio) || 0)))}` : ""}
      </Boton>
    </Modal>
  );
}
