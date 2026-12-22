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
  paraFactura,
}: {
  supabase: SupabaseClient;
  valor: Tercero | null;
  alCambiar: (t: Tercero | null) => void;
  etiqueta?: string;
  clase?: string;
  soloCredito?: boolean;
  // Pide y revisa los datos que exige la factura electrónica
  paraFactura?: boolean;
}) {
  const [texto, setTexto] = useState("");
  const [lista, setLista] = useState<Tercero[]>([]);
  const [nuevo, setNuevo] = useState(false);
  const [editar, setEditar] = useState(false);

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
    const faltan = paraFactura ? faltanDatosFactura(valor) : [];
    return (
      <div>
        <span className="mb-1 block text-sm font-medium text-humo">{etiqueta}</span>
        <div className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${faltan.length ? "border-alerta bg-alerta/5" : "border-oro bg-oro/5"}`}>
          <span className="min-w-0">
            <span className="font-semibold">{valor.nombre}</span>
            <span className="ml-2 text-xs text-humo">
              {TIPOS_DOCUMENTO[valor.tipo_documento] ? `${TIPOS_DOCUMENTO[valor.tipo_documento].split(" ")[0]} ` : ""}
              {valor.documento}
              {valor.tipo_documento === "31" && valor.dv ? `-${valor.dv}` : ""}
            </span>
            {paraFactura && valor.correo && <span className="block truncate text-xs text-humo">Factura al correo {valor.correo}</span>}
          </span>
          <span className="flex shrink-0 gap-3">
            {paraFactura && (
              <button className="text-sm font-semibold text-oro-oscuro" onClick={() => setEditar(true)}>
                Editar datos
              </button>
            )}
            <button className="text-sm font-semibold text-oro-oscuro" onClick={() => alCambiar(null)}>
              Cambiar
            </button>
          </span>
        </div>
        {faltan.length > 0 && (
          <p className="mt-1 text-sm font-semibold text-alerta">
            Para la factura electrónica falta {faltan.join(", ")}.{" "}
            <button className="underline" onClick={() => setEditar(true)}>
              Completar
            </button>
          </p>
        )}
        <NuevoTercero
          abierto={editar}
          supabase={supabase}
          nombreInicial=""
          existente={valor}
          paraFactura={paraFactura}
          alCerrar={() => setEditar(false)}
          alCrear={(x) => {
            setEditar(false);
            alCambiar(x);
          }}
        />
      </div>
    );
  }
  return (
    <div>
      <Campo etiqueta={etiqueta} placeholder={paraFactura ? "Busca por cédula, NIT o nombre" : "Nombre o documento"} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div className="mt-1 flex flex-wrap gap-1.5">
        {filtrados.map((x) => (
          <button key={x.id} onClick={() => alCambiar(x)} className="rounded-lg bg-marmol px-2.5 py-1.5 text-sm hover:bg-arena">
            {x.nombre}
            {x.cupo_credito > 0 && soloCredito && <span className="ml-1 text-xs text-humo">cupo</span>}
          </button>
        ))}
        <button onClick={() => setNuevo(true)} className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-oro-oscuro hover:bg-oro/10">
          {paraFactura ? "+ Cliente nuevo" : "+ Crear tercero"}
        </button>
      </div>
      <NuevoTercero
        abierto={nuevo}
        supabase={supabase}
        nombreInicial={texto}
        clase={clase}
        paraFactura={paraFactura}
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

const RESPONSABILIDADES: [string, string][] = [
  ["R-99-PN", "No aplica, persona natural"],
  ["O-47", "Régimen simple"],
  ["O-13", "Gran contribuyente"],
  ["O-15", "Autorretenedor"],
  ["O-23", "Agente de retención IVA"],
];

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Lo que pide la DIAN para facturar a nombre de alguien que no es consumidor final
export function faltanDatosFactura(t: Pick<Tercero, "tipo_documento" | "documento" | "nombre" | "correo" | "telefono" | "direccion" | "ciudad">) {
  const f: string[] = [];
  if (!t.documento || t.documento.replace(/\D/g, "").length < 5) f.push("el número de documento");
  if (!t.nombre || t.nombre.trim().length < 3) f.push(t.tipo_documento === "31" ? "la razón social" : "el nombre completo");
  if (!t.correo || !CORREO.test(t.correo.trim())) f.push("el correo");
  if (!t.telefono || t.telefono.replace(/\D/g, "").length < 7) f.push("el teléfono");
  if (!t.direccion || t.direccion.trim().length < 5) f.push("la dirección");
  if (!t.ciudad || t.ciudad.trim().length < 3) f.push("la ciudad");
  return f;
}

// Dígito de verificación del NIT según la DIAN
export function digitoNit(nit: string) {
  const pesos = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  const d = nit.replace(/\D/g, "").split("").reverse();
  const s = d.reduce((a, x, i) => a + Number(x) * (pesos[i] ?? 0), 0) % 11;
  return String(s > 1 ? 11 - s : s);
}

function NuevoTercero({
  abierto,
  alCerrar,
  alCrear,
  supabase,
  nombreInicial,
  clase,
  existente,
  paraFactura,
}: {
  abierto: boolean;
  alCerrar: () => void;
  alCrear: (t: Tercero) => void;
  supabase: SupabaseClient;
  nombreInicial: string;
  clase?: string;
  existente?: Tercero;
  paraFactura?: boolean;
}) {
  const vacio = { tipo_documento: "13", documento: "", dv: "", nombre: "", telefono: "", correo: "", direccion: "", ciudad: "Envigado", responsabilidad_fiscal: "R-99-PN" };
  const [f, setF] = useState(vacio);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    if (!abierto) return;
    if (existente) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setF({
        tipo_documento: existente.tipo_documento,
        documento: existente.documento,
        dv: existente.dv ?? "",
        nombre: existente.nombre,
        telefono: existente.telefono ?? "",
        correo: existente.correo ?? "",
        direccion: existente.direccion ?? "",
        ciudad: existente.ciudad ?? "Envigado",
        responsabilidad_fiscal: existente.responsabilidad_fiscal ?? "R-99-PN",
      });
    } else {
      setF({ ...vacio, nombre: /\d/.test(nombreInicial) ? "" : nombreInicial, documento: /^\d+$/.test(nombreInicial) ? nombreInicial : "" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, nombreInicial, existente]);

  const esNit = f.tipo_documento === "31";
  const faltan = paraFactura ? faltanDatosFactura(f) : [];
  const basico = f.documento.trim().length >= 3 && f.nombre.trim().length >= 2;

  async function guardar() {
    setEnviando(true);
    const datos = {
      tipo_persona: esNit ? "juridica" : "natural",
      tipo_documento: f.tipo_documento,
      documento: f.documento.replace(/[^0-9A-Za-z]/g, ""),
      dv: esNit ? f.dv.trim() || digitoNit(f.documento) : null,
      nombre: f.nombre.trim(),
      telefono: f.telefono.trim() || null,
      correo: f.correo.trim().toLowerCase() || null,
      direccion: f.direccion.trim() || null,
      ciudad: f.ciudad.trim() || null,
      responsabilidad_fiscal: esNit ? f.responsabilidad_fiscal : "R-99-PN",
    };
    const q = existente
      ? supabase.from("terceros").update(datos).eq("id", existente.id)
      : supabase.from("terceros").insert({ ...datos, clases: [clase ?? "Cliente"] });
    const { data, error } = await q.select().single();
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(existente ? "Datos actualizados" : paraFactura ? "Cliente guardado" : "Tercero creado");
    alCrear(data as Tercero);
  }

  return (
    <Modal abierto={abierto} alCerrar={alCerrar} titulo={paraFactura ? "Datos para la factura electrónica" : existente ? "Editar tercero" : "Nuevo tercero"}>
      {paraFactura && <p className="mb-3 text-sm text-humo">La DIAN pide estos datos para que la factura salga a nombre del cliente y le llegue al correo.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Selector etiqueta="Tipo de documento" value={f.tipo_documento} onChange={(e) => setF({ ...f, tipo_documento: e.target.value })}>
          {Object.entries(TIPOS_DOCUMENTO).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Selector>
        <div className={esNit ? "grid grid-cols-[1fr_5rem] gap-2" : ""}>
          <Campo etiqueta={esNit ? "NIT sin dígito" : "Número"} inputMode="numeric" value={f.documento} onChange={(e) => setF({ ...f, documento: e.target.value, dv: "" })} />
          {esNit && (
            <Campo etiqueta="DV" inputMode="numeric" maxLength={1} placeholder={f.documento ? digitoNit(f.documento) : ""} value={f.dv} onChange={(e) => setF({ ...f, dv: e.target.value.replace(/\D/g, "") })} />
          )}
        </div>
        <Campo
          className="sm:col-span-2"
          etiqueta={esNit ? "Razón social como sale en el RUT" : "Nombres y apellidos"}
          value={f.nombre}
          onChange={(e) => setF({ ...f, nombre: e.target.value })}
        />
        <Campo etiqueta={paraFactura ? "Correo donde llega la factura" : "Correo para la factura"} type="email" value={f.correo} onChange={(e) => setF({ ...f, correo: e.target.value })} />
        <Campo etiqueta="Teléfono" inputMode="tel" value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} />
        {(paraFactura || existente) && (
          <>
            <Campo etiqueta="Dirección" value={f.direccion} onChange={(e) => setF({ ...f, direccion: e.target.value })} />
            <Campo etiqueta="Ciudad" value={f.ciudad} onChange={(e) => setF({ ...f, ciudad: e.target.value })} />
          </>
        )}
        {esNit && (paraFactura || existente) && (
          <Selector className="sm:col-span-2" etiqueta="Responsabilidad fiscal del RUT" value={f.responsabilidad_fiscal} onChange={(e) => setF({ ...f, responsabilidad_fiscal: e.target.value })}>
            {RESPONSABILIDADES.map(([k, v]) => (
              <option key={k} value={k}>
                {k} · {v}
              </option>
            ))}
          </Selector>
        )}
      </div>
      {paraFactura && faltan.length > 0 && <p className="mt-3 text-sm text-alerta">Falta {faltan.join(", ")}.</p>}
      <Boton variante="oro" tamano="lg" className="mt-4 w-full" disabled={!basico || faltan.length > 0} cargando={enviando} onClick={guardar}>
        {existente ? "Guardar datos" : paraFactura ? "Guardar cliente" : "Guardar tercero"}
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
