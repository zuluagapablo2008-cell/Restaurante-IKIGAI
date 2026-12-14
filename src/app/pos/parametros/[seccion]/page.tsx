"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { EditorTabla } from "@/components/pos/editor-tabla";
import { Encabezado, SinPermiso } from "@/components/pos/menu-caja";
import { AreaTexto, Boton, Campo, Interruptor, Selector, Tarjeta } from "@/components/ui";
import { RESOLUCIONES, SECCIONES } from "@/lib/parametros";
import { mensajeError } from "@/lib/supabase";

export default function PaginaSeccion() {
  const { seccion } = useParams<{ seccion: string }>();
  const { supabase, puedeCobrar, esAdmin } = usePersonal();
  const { parametros, recargar } = useDatosPOS();
  const def = SECCIONES.find((s) => s.clave === seccion);
  const [valores, setValores] = useState<Record<string, unknown>>({});
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (def) setValores({ ...(parametros[def.clave] ?? {}) });
  }, [def, parametros]);

  if (!puedeCobrar) return <SinPermiso texto="Solo caja cambia los parámetros" />;
  const volver = { href: "/pos/parametros", texto: "Parámetros" };

  if (seccion === "resoluciones") {
    return (
      <div className="mx-auto max-w-6xl p-3 sm:p-5">
        <Encabezado titulo={RESOLUCIONES.titulo} texto={RESOLUCIONES.restaurante.nota} volver={volver} />
        <EditorTabla def={RESOLUCIONES} />
      </div>
    );
  }
  if (!def) return <SinPermiso texto="Esta sección no existe" />;

  async function guardar() {
    if (!def) return;
    setEnviando(true);
    const { error } = await supabase.from("parametros").update({ valores }).eq("seccion", def.clave);
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Parámetros guardados");
    recargar();
  }

  const poner = (k: string, v: unknown) => setValores((x) => ({ ...x, [k]: v }));

  return (
    <div className="mx-auto max-w-4xl p-3 sm:p-5">
      <Encabezado titulo={def.titulo} texto={def.texto} volver={volver}>
        {def.clave === "facturacion_electronica" && (
          <Link href="/pos/dian" className="inline-flex rounded-xl bg-tinta px-4 py-2.5 text-sm font-semibold text-white">
            Ver documentos enviados
          </Link>
        )}
      </Encabezado>
      <div className="grid gap-4 md:grid-cols-3">
        <Tarjeta className="md:col-span-2">
          <div className="space-y-4">
            {def.campos.map((c) => {
              const v = valores[c.clave];
              const bloqueado = !!c.soloAdmin && !esAdmin;
              const nota = bloqueado ? "Solo lo cambia un administrador o el dueño" : c.ayuda;
              if (c.tipo === "booleano") {
                return (
                  <div key={c.clave} className="rounded-xl bg-marmol p-3">
                    <Interruptor activo={!!v} alCambiar={(x) => poner(c.clave, x)} etiqueta={c.etiqueta} disabled={bloqueado} />
                    {nota && <p className="mt-1 text-xs text-humo">{nota}</p>}
                  </div>
                );
              }
              if (c.tipo === "seleccion") {
                return (
                  <Selector key={c.clave} etiqueta={c.etiqueta} value={String(v ?? "")} onChange={(e) => poner(c.clave, e.target.value)}>
                    {c.opciones?.map(([k, t]) => (
                      <option key={k} value={k}>
                        {t}
                      </option>
                    ))}
                  </Selector>
                );
              }
              if (c.tipo === "textoLargo") {
                return <AreaTexto key={c.clave} etiqueta={c.etiqueta} value={String(v ?? "")} onChange={(e) => poner(c.clave, e.target.value)} />;
              }
              const numero = c.tipo === "numero" || c.tipo === "dinero";
              return (
                <Campo
                  key={c.clave}
                  etiqueta={c.etiqueta}
                  type={numero ? "number" : "text"}
                  value={v === null || v === undefined ? "" : String(v)}
                  ayuda={nota}
                  disabled={bloqueado}
                  onChange={(e) => poner(c.clave, numero ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value)}
                />
              );
            })}
            <Boton variante="oro" tamano="lg" className="w-full" cargando={enviando} onClick={guardar}>
              Guardar
            </Boton>
          </div>
        </Tarjeta>
        {def.preguntas && (
          <Tarjeta className="h-fit border-oro bg-oro/5">
            <p className="mb-2 font-bold">Para confirmar con el dueño</p>
            <ul className="list-disc space-y-1.5 pl-5 text-sm">
              {def.preguntas.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Tarjeta>
        )}
      </div>
    </div>
  );
}
