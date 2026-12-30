"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useState } from "react";
import { avisar } from "@/components/avisos";
import { AreaTexto, Boton, Campo, Tarjeta } from "@/components/ui";
import { mensajeError } from "@/lib/supabase";
import type { Configuracion } from "@/lib/tipos";

// Lo que se ve en la portada de la app del cliente, debajo de la carta
export function PortadaApp({
  cfg,
  set,
  guardar,
  guardando,
  supabase,
}: {
  cfg: Configuracion;
  set: (c: Partial<Configuracion>) => void;
  guardar: (c: Partial<Configuracion>) => Promise<void>;
  guardando: boolean;
  supabase: SupabaseClient;
}) {
  const [subiendo, setSubiendo] = useState(false);
  const fotos = cfg.fotos_lugar ?? [];
  const frase = (cfg.frase_portada ?? "").trim();
  const corte = frase.lastIndexOf(" ");

  async function subir(archivos: FileList) {
    const lista = [...archivos].slice(0, 12 - fotos.length);
    if (!lista.length) return avisar("Máximo 12 fotos", "error");
    setSubiendo(true);
    const nuevas: string[] = [];
    for (const a of lista) {
      if (a.size > 5 * 1024 * 1024) {
        avisar(`${a.name} pesa más de 5 MB`, "error");
        continue;
      }
      const ext = a.name.split(".").pop()?.toLowerCase() || "jpg";
      const ruta = `lugar-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
      const { error } = await supabase.storage.from("productos").upload(ruta, a, { upsert: false, contentType: a.type });
      if (error) {
        avisar(mensajeError(error), "error");
        continue;
      }
      nuevas.push(supabase.storage.from("productos").getPublicUrl(ruta).data.publicUrl);
    }
    setSubiendo(false);
    if (nuevas.length) await guardar({ fotos_lugar: [...fotos, ...nuevas] });
  }

  return (
    <Tarjeta>
      <h2 className="font-bold">Portada de la app</h2>
      <p className="mb-3 text-sm text-humo">Lo que ve el cliente al entrar. La carta y el domicilio van primero, y debajo la historia, las fotos del lugar y cómo llegar.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Campo etiqueta="Frase de bienvenida" maxLength={60} value={cfg.frase_portada ?? ""} onChange={(e) => set({ frase_portada: e.target.value })} />
          {frase && (
            <p className="mt-2 rounded-xl bg-tinta px-4 py-3 text-lg font-semibold">
              <span className="text-white">{corte > 0 ? frase.slice(0, corte) + " " : ""}</span>
              <span className="dorado">{corte > 0 ? frase.slice(corte + 1) : frase}</span>
            </p>
          )}
          <p className="mt-1 text-xs text-humo">Sale en blanco y la última palabra en dorado.</p>
        </div>
        <Campo etiqueta="Título de la sección" maxLength={60} value={cfg.historia_titulo ?? ""} onChange={(e) => set({ historia_titulo: e.target.value })} />
        <Campo etiqueta="Instagram" placeholder="@ikigaifusionfood" value={cfg.instagram ?? ""} onChange={(e) => set({ instagram: e.target.value })} />
        <AreaTexto
          className="sm:col-span-2"
          etiqueta="Texto de Quiénes somos"
          maxLength={1500}
          rows={5}
          value={cfg.historia_texto ?? ""}
          onChange={(e) => set({ historia_texto: e.target.value })}
        />
        <AreaTexto
          etiqueta="Horario"
          rows={3}
          placeholder={"Martes a domingo de 12 m a 10 pm\nLunes cerrado"}
          value={cfg.horario ?? ""}
          onChange={(e) => set({ horario: e.target.value })}
        />
        <Campo etiqueta="WhatsApp" type="tel" inputMode="tel" placeholder="3001234567" value={cfg.whatsapp ?? ""} onChange={(e) => set({ whatsapp: e.target.value })} />
        <div className="sm:col-span-2 mt-2">
          <h3 className="text-sm font-bold">Datos legales</h3>
          <p className="text-xs text-humo">Salen en los términos y condiciones y en la política de privacidad, como responsable de los datos de los clientes.</p>
        </div>
        <Campo etiqueta="Razón social del RUT" maxLength={120} value={cfg.razon_social ?? ""} onChange={(e) => set({ razon_social: e.target.value })} />
        <Campo etiqueta="NIT con dígito de verificación" placeholder="900123456-7" maxLength={20} value={cfg.nit ?? ""} onChange={(e) => set({ nit: e.target.value })} />
        <Campo
          className="sm:col-span-2"
          etiqueta="Correo para clientes y datos personales"
          type="email"
          maxLength={120}
          value={cfg.correo_contacto ?? ""}
          onChange={(e) => set({ correo_contacto: e.target.value })}
        />
      </div>
      <Boton
        variante="oro"
        className="mt-4"
        cargando={guardando}
        onClick={() =>
          guardar({
            frase_portada: frase || "Lo extraordinario está en el detalle",
            historia_titulo: cfg.historia_titulo?.trim() || "Quiénes somos",
            historia_texto: cfg.historia_texto?.trim() || null,
            horario: cfg.horario?.trim() || null,
            instagram: cfg.instagram?.trim() || null,
            whatsapp: cfg.whatsapp?.trim() || null,
            razon_social: cfg.razon_social?.trim() || null,
            nit: cfg.nit?.trim() || null,
            correo_contacto: cfg.correo_contacto?.trim() || null,
          })
        }
      >
        Guardar portada
      </Boton>

      <div className="mt-6">
        <h3 className="text-sm font-bold">Fotos del lugar</h3>
        <p className="mb-2 text-xs text-humo">Hasta 12. Mientras no haya fotos se muestran las de la carta.</p>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {fotos.map((f, i) => (
            <div key={f + i} className="group relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={f} alt="" className="aspect-square w-full rounded-xl object-cover" />
              <div className="absolute inset-x-1 bottom-1 flex justify-between gap-1">
                <button
                  type="button"
                  disabled={i === 0}
                  onClick={() => guardar({ fotos_lugar: fotos.map((x, j) => (j === i - 1 ? f : j === i ? fotos[i - 1] : x)) })}
                  className="rounded-lg bg-white/90 px-2 text-sm disabled:opacity-30"
                  aria-label="Mover a la izquierda"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => guardar({ fotos_lugar: fotos.filter((_, j) => j !== i) })}
                  className="rounded-lg bg-white/90 px-2 text-xs font-bold text-peligro"
                >
                  Quitar
                </button>
              </div>
            </div>
          ))}
          {fotos.length < 12 && (
            <label className="flex aspect-square cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-arena text-center text-xs text-humo hover:border-oro">
              <span className="text-2xl">{subiendo ? "…" : "+"}</span>
              {subiendo ? "Subiendo" : "Agregar fotos"}
              <input type="file" accept="image/*" multiple className="hidden" disabled={subiendo} onChange={(e) => e.target.files && subir(e.target.files)} />
            </label>
          )}
        </div>
      </div>
    </Tarjeta>
  );
}
