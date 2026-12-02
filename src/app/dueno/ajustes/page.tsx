"use client";

import { useCallback, useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { AreaTexto, Boton, Campo, Cargando, Interruptor, Tarjeta, Vacio } from "@/components/ui";
import { cop } from "@/lib/formato";
import { mensajeError } from "@/lib/supabase";
import type { Configuracion, Mesa, ZonaDomicilio } from "@/lib/tipos";

export default function Ajustes() {
  const { supabase, esDueno } = usePersonal();
  const [cfg, setCfg] = useState<Configuracion | null>(null);
  const [zonas, setZonas] = useState<ZonaDomicilio[]>([]);
  const [mesas, setMesas] = useState<Mesa[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [nuevaZona, setNuevaZona] = useState({ nombre: "", costo: 0 });
  const [nuevaMesa, setNuevaMesa] = useState({ nombre: "", zona: "Adentro" });

  const cargar = useCallback(async () => {
    const [c, z, m] = await Promise.all([
      supabase.from("configuracion").select("*").eq("id", 1).single(),
      supabase.from("zonas_domicilio").select("*").order("orden"),
      supabase.from("mesas").select("*").order("orden"),
    ]);
    setCfg(c.data as Configuracion);
    setZonas((z.data as ZonaDomicilio[]) ?? []);
    setMesas((m.data as Mesa[]) ?? []);
  }, [supabase]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  if (!esDueno) return <div className="p-6"><Vacio titulo="Solo el dueño puede cambiar los ajustes" /></div>;
  if (!cfg) return <Cargando />;

  async function guardar(cambios: Partial<Configuracion>) {
    setGuardando(true);
    const { error } = await supabase.from("configuracion").update({ ...cambios, updated_at: new Date().toISOString() }).eq("id", 1);
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Guardado");
    cargar();
  }

  const set = (c: Partial<Configuracion>) => setCfg((x) => (x ? { ...x, ...c } : x));

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
      <h1 className="titulo text-4xl">Ajustes</h1>

      <Tarjeta>
        <h2 className="mb-3 font-bold">App de domicilios</h2>
        <div className="space-y-3">
          <Interruptor activo={cfg.app_abierta} alCambiar={(v) => guardar({ app_abierta: v })} etiqueta="Recibiendo pedidos por la app" />
          <Interruptor activo={cfg.domicilio_activo} alCambiar={(v) => guardar({ domicilio_activo: v })} etiqueta="Domicilios" />
          <Interruptor activo={cfg.recoger_activo} alCambiar={(v) => guardar({ recoger_activo: v })} etiqueta="Recoger en el restaurante" />
          <Interruptor activo={cfg.contraentrega_activo} alCambiar={(v) => guardar({ contraentrega_activo: v })} etiqueta="Pago contraentrega" />
          <div className="rounded-xl bg-marmol p-3">
            <Interruptor activo={cfg.wompi_activo} disabled={!cfg.wompi_llave_publica} alCambiar={(v) => guardar({ wompi_activo: v })} etiqueta="Pago en línea con Wompi" />
            <p className="mt-1 text-xs text-humo">Se activa cuando conectemos la cuenta de Wompi del restaurante.</p>
          </div>
          <AreaTexto etiqueta="Mensaje cuando la app está cerrada" value={cfg.mensaje_cerrado ?? ""} onChange={(e) => set({ mensaje_cerrado: e.target.value })} />
          <Campo etiqueta="Pedido mínimo" type="number" value={cfg.pedido_minimo} onChange={(e) => set({ pedido_minimo: Number(e.target.value) || 0 })} />
        </div>
      </Tarjeta>

      <Tarjeta>
        <h2 className="mb-3 font-bold">Restaurante</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Nombre" value={cfg.nombre_negocio} onChange={(e) => set({ nombre_negocio: e.target.value })} />
          <Campo etiqueta="Teléfono" value={cfg.telefono ?? ""} onChange={(e) => set({ telefono: e.target.value })} />
          <Campo className="sm:col-span-2" etiqueta="Dirección" value={cfg.direccion ?? ""} onChange={(e) => set({ direccion: e.target.value })} />
          <Campo etiqueta="Propina sugerida %" type="number" value={cfg.propina_sugerida} onChange={(e) => set({ propina_sugerida: Number(e.target.value) || 0 })} />
          <Campo etiqueta="Impuesto al consumo %" type="number" value={cfg.impuesto_consumo} onChange={(e) => set({ impuesto_consumo: Number(e.target.value) || 0 })} />
        </div>
        <Boton
          variante="oro"
          className="mt-4"
          cargando={guardando}
          onClick={() =>
            guardar({
              nombre_negocio: cfg.nombre_negocio,
              telefono: cfg.telefono,
              direccion: cfg.direccion,
              propina_sugerida: cfg.propina_sugerida,
              impuesto_consumo: cfg.impuesto_consumo,
              mensaje_cerrado: cfg.mensaje_cerrado,
              pedido_minimo: cfg.pedido_minimo,
            })
          }
        >
          Guardar cambios
        </Boton>
      </Tarjeta>

      <div className="grid gap-4 lg:grid-cols-2">
        <Tarjeta>
          <h2 className="mb-3 font-bold">Zonas de domicilio</h2>
          <ul className="divide-y divide-arena text-sm">
            {zonas.map((z) => (
              <li key={z.id} className="flex items-center gap-2 py-2">
                <span className={`flex-1 ${!z.activo ? "text-humo line-through" : ""}`}>{z.nombre}</span>
                <input
                  type="number"
                  defaultValue={z.costo}
                  className="w-24 rounded-lg border border-arena px-2 py-1 text-right"
                  onBlur={async (e) => {
                    if (Number(e.target.value) === z.costo) return;
                    await supabase.from("zonas_domicilio").update({ costo: Number(e.target.value) || 0 }).eq("id", z.id);
                    avisar(`${z.nombre}: ${cop(Number(e.target.value))}`);
                  }}
                />
                <Interruptor
                  activo={z.activo}
                  alCambiar={async (v) => {
                    await supabase.from("zonas_domicilio").update({ activo: v }).eq("id", z.id);
                    cargar();
                  }}
                />
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <input placeholder="Nueva zona" value={nuevaZona.nombre} onChange={(e) => setNuevaZona({ ...nuevaZona, nombre: e.target.value })} className="min-w-0 flex-1 rounded-xl border border-arena px-3 py-2 text-sm" />
            <input type="number" placeholder="Costo" value={nuevaZona.costo || ""} onChange={(e) => setNuevaZona({ ...nuevaZona, costo: Number(e.target.value) })} className="w-24 rounded-xl border border-arena px-3 py-2 text-sm" />
            <Boton
              variante="primario"
              tamano="sm"
              onClick={async () => {
                if (!nuevaZona.nombre.trim()) return;
                const { error } = await supabase.from("zonas_domicilio").insert({ nombre: nuevaZona.nombre.trim(), costo: nuevaZona.costo, orden: zonas.length + 1 });
                if (error) return avisar(mensajeError(error), "error");
                setNuevaZona({ nombre: "", costo: 0 });
                cargar();
              }}
            >
              Agregar
            </Boton>
          </div>
        </Tarjeta>

        <Tarjeta>
          <h2 className="mb-3 font-bold">Mesas</h2>
          <ul className="divide-y divide-arena text-sm">
            {mesas.map((m) => (
              <li key={m.id} className="flex items-center gap-2 py-2">
                <span className={`flex-1 ${!m.activo ? "text-humo line-through" : ""}`}>{m.nombre}</span>
                <span className="text-xs text-humo">{m.zona}</span>
                <Interruptor
                  activo={m.activo}
                  alCambiar={async (v) => {
                    await supabase.from("mesas").update({ activo: v }).eq("id", m.id);
                    cargar();
                  }}
                />
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <input placeholder="Mesa 13" value={nuevaMesa.nombre} onChange={(e) => setNuevaMesa({ ...nuevaMesa, nombre: e.target.value })} className="min-w-0 flex-1 rounded-xl border border-arena px-3 py-2 text-sm" />
            <select value={nuevaMesa.zona} onChange={(e) => setNuevaMesa({ ...nuevaMesa, zona: e.target.value })} className="rounded-xl border border-arena bg-white px-2 py-2 text-sm">
              <option>Adentro</option>
              <option>Afuera</option>
            </select>
            <Boton
              variante="primario"
              tamano="sm"
              onClick={async () => {
                if (!nuevaMesa.nombre.trim()) return;
                const orden = Math.max(0, ...mesas.filter((m) => m.tipo === "mesa").map((m) => m.orden)) + 1;
                const { error } = await supabase.from("mesas").insert({ nombre: nuevaMesa.nombre.trim(), zona: nuevaMesa.zona, tipo: "mesa", orden });
                if (error) return avisar(mensajeError(error), "error");
                setNuevaMesa({ nombre: "", zona: "Adentro" });
                cargar();
              }}
            >
              Agregar
            </Boton>
          </div>
        </Tarjeta>
      </div>
    </div>
  );
}
