"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { avisar } from "@/components/avisos";
import { Boton, Campo, Modal, Selector, Vacio } from "@/components/ui";
import { mensajeError } from "@/lib/supabase";
import type { Tercero } from "@/lib/tipos";

// Cuadro de un menú. Negro cuando se puede usar y gris cuando no
export interface OpcionMenu {
  clave: string;
  titulo: string;
  texto?: string;
  icono: string;
  href?: string;
  alPulsar?: () => void;
  activo?: boolean;
  motivo?: string;
  insignia?: number;
  // Punto de color en la esquina para clasificar la opción
  marca?: "oro" | "gris" | "alerta";
}

export function Mosaico({ opciones }: { opciones: OpcionMenu[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {opciones.map((o) => {
        const activo = o.activo !== false;
        const contenido = (
          <>
            <span
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl ${
                activo ? "bg-marmol" : "bg-arena/60 grayscale"
              }`}
              aria-hidden="true"
            >
              {o.icono}
            </span>
            <span className="min-w-0">
              <span className={`block font-bold leading-tight ${activo ? "text-tinta" : "text-humo/70"}`}>{o.titulo}</span>
              {(activo ? o.texto : o.motivo ?? o.texto) && (
                <span className={`mt-0.5 block text-xs leading-snug ${activo ? "text-humo" : "text-humo/60"}`}>
                  {activo ? o.texto : o.motivo ?? o.texto}
                </span>
              )}
            </span>
            {o.marca && (
              <span
                className={`absolute right-3 top-3 h-2.5 w-2.5 rounded-full ${o.marca === "oro" ? "bg-oro" : o.marca === "alerta" ? "bg-alerta" : "bg-arena"}`}
                aria-hidden="true"
              />
            )}
            {!!o.insignia && (
              <span className="latido absolute right-2 top-2 inline-flex min-w-6 items-center justify-center rounded-full bg-alerta px-1.5 text-xs font-bold text-white">
                {o.insignia}
              </span>
            )}
          </>
        );
        const clase = `relative flex items-center gap-3 rounded-2xl border p-3 text-left transition sm:flex-col sm:items-start sm:p-4 ${
          activo
            ? "border-arena bg-white shadow-sm hover:-translate-y-0.5 hover:border-oro hover:shadow-md"
            : "cursor-not-allowed border-dashed border-arena bg-white/50"
        }`;
        if (!activo) {
          return (
            <div key={o.clave} className={clase} aria-disabled="true" title={o.motivo}>
              {contenido}
            </div>
          );
        }
        if (o.href) {
          return (
            <Link key={o.clave} href={o.href} className={clase}>
              {contenido}
            </Link>
          );
        }
        return (
          <button key={o.clave} onClick={o.alPulsar} className={clase}>
            {contenido}
          </button>
        );
      })}
    </div>
  );
}

export function Encabezado({
  titulo,
  texto,
  volver,
  children,
}: {
  titulo: string;
  texto?: ReactNode;
  volver?: { href: string; texto: string };
  children?: ReactNode;
}) {
  return (
    <div className="mb-5">
      {volver && (
        <Link href={volver.href} className="mb-1 inline-flex items-center gap-1 text-sm font-semibold text-oro-oscuro hover:underline">
          ← {volver.texto}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="titulo text-3xl">{titulo}</h1>
          {texto && <p className="mt-1 max-w-2xl text-sm text-humo">{texto}</p>}
        </div>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
      </div>
    </div>
  );
}

export function SinPermiso({ texto = "Solo caja y administración pueden ver esta sección" }: { texto?: string }) {
  return (
    <div className="p-6">
      <Vacio titulo={texto} />
    </div>
  );
}

export function CajaCerrada({ accion }: { accion: string }) {
  return (
    <Vacio titulo="Primero hay que hacer la apertura de caja" texto={`Para ${accion} la caja debe estar abierta.`}>
      <Link href="/pos/caja" className="inline-flex rounded-xl bg-tinta px-4 py-2.5 text-sm font-semibold text-white">
        Ir a la apertura de caja
      </Link>
    </Vacio>
  );
}

export function Dato({ titulo, valor, alerta, oscuro }: { titulo: string; valor: ReactNode; alerta?: boolean; oscuro?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ${oscuro ? "bg-tinta text-white" : "bg-marmol"}`}>
      <p className={`text-xs ${oscuro ? "text-white/70" : "text-humo"}`}>{titulo}</p>
      <p className={`text-lg font-bold ${alerta ? "text-peligro" : ""}`}>{valor}</p>
    </div>
  );
}

// Busca un tercero por nombre o documento y deja crearlo en el momento
export function SelectorTercero({
  supabase,
  valor,
  alCambiar,
  etiqueta = "Tercero",
  clase,
  soloCredito,
}: {
  supabase: SupabaseClient;
  valor: Tercero | null;
  alCambiar: (t: Tercero | null) => void;
  etiqueta?: string;
  clase?: string;
  soloCredito?: boolean;
}) {
  const [texto, setTexto] = useState("");
  const [lista, setLista] = useState<Tercero[]>([]);
  const [nuevo, setNuevo] = useState(false);

  useEffect(() => {
    let vivo = true;
    supabase
      .from("terceros")
      .select("*")
      .eq("activo", true)
      .order("nombre")
      .then(({ data }) => vivo && setLista((data as Tercero[]) ?? []));
    return () => {
      vivo = false;
    };
  }, [supabase, nuevo]);

  const t = texto.trim().toLowerCase();
  const filtrados = lista
    .filter((x) => (!soloCredito || x.cupo_credito > 0) && (!clase || x.clases.includes(clase)))
    .filter((x) => !t || x.nombre.toLowerCase().includes(t) || x.documento.includes(t))
    .slice(0, 6);

  if (valor) {
    return (
      <div>
        <span className="mb-1 block text-sm font-medium text-humo">{etiqueta}</span>
        <div className="flex items-center justify-between gap-2 rounded-xl border border-oro bg-oro/5 px-3 py-2.5">
          <span>
            <span className="font-semibold">{valor.nombre}</span>
            <span className="ml-2 text-xs text-humo">{valor.documento}</span>
          </span>
          <button className="text-sm font-semibold text-oro-oscuro" onClick={() => alCambiar(null)}>
            Cambiar
          </button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <Campo etiqueta={etiqueta} placeholder="Nombre o documento" value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="mt-1 flex flex-wrap gap-1.5">
        {filtrados.map((x) => (
          <button key={x.id} onClick={() => alCambiar(x)} className="rounded-lg bg-marmol px-2.5 py-1.5 text-sm hover:bg-arena">
            {x.nombre}
            {x.cupo_credito > 0 && soloCredito && <span className="ml-1 text-xs text-humo">cupo</span>}
          </button>
        ))}
        <button onClick={() => setNuevo(true)} className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-oro-oscuro hover:bg-oro/10">
          + Crear tercero
        </button>
      </div>
      <NuevoTercero
        abierto={nuevo}
        supabase={supabase}
        nombreInicial={texto}
        clase={clase}
        alCerrar={() => setNuevo(false)}
        alCrear={(x) => {
          setNuevo(false);
          alCambiar(x);
        }}
      />
    </div>
  );
}

export const TIPOS_DOCUMENTO: Record<string, string> = {
  "13": "Cédula de ciudadanía",
  "31": "NIT",
  "22": "Cédula de extranjería",
  "41": "Pasaporte",
  "12": "Tarjeta de identidad",
  "47": "Permiso especial de permanencia",
};

function NuevoTercero({
  abierto,
  alCerrar,
  alCrear,
  supabase,
  nombreInicial,
  clase,
}: {
  abierto: boolean;
  alCerrar: () => void;
  alCrear: (t: Tercero) => void;
  supabase: SupabaseClient;
  nombreInicial: string;
  clase?: string;
}) {
  const [f, setF] = useState({ tipo_documento: "13", documento: "", nombre: "", telefono: "", correo: "" });
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (abierto) setF((x) => ({ ...x, nombre: /\d/.test(nombreInicial) ? "" : nombreInicial, documento: /^\d+$/.test(nombreInicial) ? nombreInicial : "" }));
  }, [abierto, nombreInicial]);

  async function guardar() {
    setEnviando(true);
    const { data, error } = await supabase
      .from("terceros")
      .insert({
        tipo_persona: f.tipo_documento === "31" ? "juridica" : "natural",
        tipo_documento: f.tipo_documento,
        documento: f.documento.trim(),
        nombre: f.nombre.trim(),
        telefono: f.telefono.trim() || null,
        correo: f.correo.trim() || null,
        clases: [clase ?? "Cliente"],
      })
      .select()
      .single();
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Tercero creado");
    alCrear(data as Tercero);
  }

  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo="Nuevo tercero">
      <div className="grid gap-3 sm:grid-cols-2">
        <Selector etiqueta="Tipo de documento" value={f.tipo_documento} onChange={(e) => setF({ ...f, tipo_documento: e.target.value })}>
          {Object.entries(TIPOS_DOCUMENTO).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Selector>
        <Campo etiqueta="Número" inputMode="numeric" value={f.documento} onChange={(e) => setF({ ...f, documento: e.target.value })} />
        <Campo className="sm:col-span-2" etiqueta="Nombre o razón social" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
        <Campo etiqueta="Teléfono" inputMode="tel" value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} />
        <Campo etiqueta="Correo para la factura" type="email" value={f.correo} onChange={(e) => setF({ ...f, correo: e.target.value })} />
      </div>
      <Boton
        variante="oro"
        tamano="lg"
        className="mt-4 w-full"
        disabled={f.documento.trim().length < 3 || f.nombre.trim().length < 2}
        cargando={enviando}
        onClick={guardar}
      >
        Guardar tercero
      </Boton>
    </Modal>
  );
}

// Campo de dinero con atajos
export function CampoValor({
  etiqueta,
  valor,
  alCambiar,
  atajos,
  ayuda,
}: {
  etiqueta: string;
  valor: number | "";
  alCambiar: (v: number | "") => void;
  atajos?: number[];
  ayuda?: string;
}) {
  return (
    <div>
      <Campo
        etiqueta={etiqueta}
        type="number"
        inputMode="numeric"
        min={0}
        value={valor}
        ayuda={ayuda}
        onChange={(e) => alCambiar(e.target.value === "" ? "" : Math.max(0, Math.round(Number(e.target.value))))}
      />
      {atajos && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {atajos.map((v) => (
            <button key={v} onClick={() => alCambiar(v)} className="rounded-lg bg-marmol px-2.5 py-1 text-xs font-semibold hover:bg-arena">
              {new Intl.NumberFormat("es-CO").format(v)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
