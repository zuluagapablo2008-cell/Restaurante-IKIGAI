"use client";

import { useCallback, useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { AreaTexto, Boton, Campo, Cargando, Interruptor, Tarjeta, Vacio } from "@/components/ui";
import { cop } from "@/lib/formato";
import { mensajeError } from "@/lib/supabase";
import type { Configuracion, Mesa, TarifaDomicilio, ZonaDomicilio } from "@/lib/tipos";

export default function Ajustes() {
  const { supabase, esDueno } = usePersonal();
  const [cfg, setCfg] = useState<Configuracion | null>(null);
  const [zonas, setZonas] = useState<ZonaDomicilio[]>([]);
  const [mesas, setMesas] = useState<Mesa[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [ubicando, setUbicando] = useState(false);
  const [nuevaZona, setNuevaZona] = useState({ nombre: "", costo: 0 });
  const [nuevaMesa, setNuevaMesa] = useState({ nombre: "", zona: "Adentro" });
  const [tarifas, setTarifas] = useState<TarifaDomicilio[]>([]);
  const [nuevaTarifa, setNuevaTarifa] = useState<{ km: number | ""; costo: number | "" }>({ km: "", costo: "" });

  const cargar = useCallback(async () => {
    const [c, z, m, t] = await Promise.all([
      supabase.from("configuracion").select("*").eq("id", 1).single(),
      supabase.from("zonas_domicilio").select("*").order("orden"),
      supabase.from("mesas").select("*").order("orden"),
      supabase.from("tarifas_domicilio").select("*").order("hasta_km"),
    ]);
    setTarifas((t.data as TarifaDomicilio[]) ?? []);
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

  // Guarda la dirección y la ciudad escritas y le pide a Google el punto exacto
  async function ubicarConGoogle() {
    if (!cfg) return;
    setUbicando(true);
    const g = await supabase.from("configuracion").update({ direccion: (cfg.direccion ?? "").trim(), ciudad: cfg.ciudad.trim() }).eq("id", 1);
    const token = (await supabase.auth.getSession()).data.session?.access_token;
    const r = g.error
      ? null
      : await fetch("/api/domicilio/ubicar-restaurante", { method: "POST", headers: { Authorization: `Bearer ${token}` } })
          .then((x) => x.json())
          .catch(() => ({ error: "Sin conexión" }));
    setUbicando(false);
    if (g.error) return avisar(mensajeError(g.error), "error");
    if (!r || r.error) return avisar(r?.error ?? "No se pudo ubicar", "error");
    avisar(r.aproximada ? `Ubicado de forma aproximada en ${r.direccion}. Revisa el punto` : `Ubicado en ${r.direccion}`);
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

      <Tarjeta>
        <h2 className="font-bold">Domicilio por distancia</h2>
        <p className="mb-3 text-sm text-humo">
          La app ubica la dirección del cliente en Google Maps, mide la ruta desde el restaurante y cobra según la tabla. Necesita la llave de Google en el servidor. Si Google no responde se cobra el valor del barrio.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo etiqueta="Ciudad" value={cfg.ciudad} onChange={(e) => set({ ciudad: e.target.value })} placeholder="Ciudad del restaurante" />
          <Campo
            etiqueta="Latitud del restaurante"
            type="number"
            step="any"
            value={cfg.ubicacion_lat ?? ""}
            onChange={(e) => set({ ubicacion_lat: e.target.value === "" ? null : Number(e.target.value) })}
          />
          <Campo
            etiqueta="Longitud del restaurante"
            type="number"
            step="any"
            value={cfg.ubicacion_lng ?? ""}
            onChange={(e) => set({ ubicacion_lng: e.target.value === "" ? null : Number(e.target.value) })}
          />
          <Campo etiqueta="Distancia máxima en km" type="number" step="0.1" value={cfg.domicilio_km_max} onChange={(e) => set({ domicilio_km_max: Number(e.target.value) || 0 })} />
          <Campo etiqueta="Bono por lluvia" type="number" value={cfg.recargo_lluvia} onChange={(e) => set({ recargo_lluvia: Number(e.target.value) || 0 })} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-marmol p-3 text-sm">
          <span className="min-w-0 flex-1">
            <span className="block text-xs text-humo">Restaurante</span>
            <span className="font-semibold">{[cfg.direccion, cfg.ciudad].filter(Boolean).join(", ") || "Escribe la dirección arriba"}</span>
            {cfg.ubicacion_lat && cfg.ubicacion_lng ? (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${cfg.ubicacion_lat},${cfg.ubicacion_lng}`}
                target="_blank"
                rel="noreferrer"
                className="block text-xs font-semibold text-oro-oscuro underline"
              >
                Revisar el punto en Google Maps
              </a>
            ) : null}
          </span>
          <Boton variante="secundario" cargando={ubicando} onClick={ubicarConGoogle}>
            Ubicar con Google
          </Boton>
        </div>
        <p className="mt-2 text-xs text-humo">
          Ubicar con Google toma la dirección del restaurante y llena la latitud y la longitud. Si el punto no queda exacto, abre Google Maps, haz clic
          derecho sobre el restaurante, copia los números y pégalos aquí.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Boton
            variante="oro"
            cargando={guardando}
            onClick={() =>
              guardar({
                ciudad: cfg.ciudad.trim(),
                ubicacion_lat: cfg.ubicacion_lat,
                ubicacion_lng: cfg.ubicacion_lng,
                domicilio_km_max: cfg.domicilio_km_max,
                recargo_lluvia: cfg.recargo_lluvia,
              })
            }
          >
            Guardar ubicación
          </Boton>
          <Interruptor
            activo={cfg.calculo_distancia}
            disabled={!cfg.ubicacion_lat || !cfg.ubicacion_lng}
            alCambiar={(v) => guardar({ calculo_distancia: v })}
            etiqueta="Cobrar el domicilio por distancia"
          />
          <Interruptor activo={cfg.lluvia_activa} alCambiar={(v) => guardar({ lluvia_activa: v })} etiqueta="Está lloviendo" />
        </div>

        <h3 className="mb-2 mt-5 text-sm font-bold">Tabla de precios</h3>
        <p className="mb-2 text-xs text-humo">Cada fila es el precio de un domicilio de hasta esa distancia. Cambia el valor y sal de la casilla para guardarlo.</p>
        <div className="grid max-h-80 gap-x-4 overflow-y-auto rounded-xl border border-arena p-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {tarifas.map((t) => (
            <div key={t.hasta_km} className="flex items-center gap-2 border-b border-arena/60 py-1">
              <span className="w-24 whitespace-nowrap text-humo">Hasta {String(t.hasta_km).replace(".", ",")} km</span>
              <input
                type="number"
                defaultValue={t.costo}
                aria-label={`Precio hasta ${t.hasta_km} km`}
                className="w-24 rounded-lg border border-arena px-2 py-1 text-right"
                onBlur={async (e) => {
                  const v = Number(e.target.value) || 0;
                  if (v === t.costo) return;
                  const { error } = await supabase.from("tarifas_domicilio").update({ costo: v }).eq("hasta_km", t.hasta_km);
                  if (error) return avisar(mensajeError(error), "error");
                  avisar(`Hasta ${t.hasta_km} km: ${cop(v)}`);
                  cargar();
                }}
              />
              <button
                className="ml-auto px-2 text-humo hover:text-peligro"
                aria-label={`Quitar ${t.hasta_km} km`}
                onClick={async () => {
                  const { error } = await supabase.from("tarifas_domicilio").delete().eq("hasta_km", t.hasta_km);
                  if (error) return avisar(mensajeError(error), "error");
                  cargar();
                }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="number"
            step="0.1"
            placeholder="Hasta km"
            value={nuevaTarifa.km}
            onChange={(e) => setNuevaTarifa({ ...nuevaTarifa, km: e.target.value === "" ? "" : Number(e.target.value) })}
            className="w-28 rounded-xl border border-arena px-3 py-2 text-sm"
          />
          <input
            type="number"
            placeholder="Precio"
            value={nuevaTarifa.costo}
            onChange={(e) => setNuevaTarifa({ ...nuevaTarifa, costo: e.target.value === "" ? "" : Number(e.target.value) })}
            className="w-28 rounded-xl border border-arena px-3 py-2 text-sm"
          />
          <Boton
            variante="primario"
            tamano="sm"
            onClick={async () => {
              if (nuevaTarifa.km === "" || nuevaTarifa.costo === "") return;
              const { error } = await supabase
                .from("tarifas_domicilio")
                .upsert({ hasta_km: Math.round(Number(nuevaTarifa.km) * 10) / 10, costo: nuevaTarifa.costo });
              if (error) return avisar(mensajeError(error), "error");
              setNuevaTarifa({ km: "", costo: "" });
              cargar();
            }}
          >
            Agregar o cambiar
          </Boton>
        </div>
      </Tarjeta>

      <div className="grid gap-4 lg:grid-cols-2">
        <Tarjeta>
          <h2 className="font-bold">Barrios</h2>
          <p className="mb-3 text-xs text-humo">
            El cliente elige su barrio antes de escribir la dirección. El valor de cada barrio solo se cobra si el cobro por distancia está apagado.
          </p>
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
            <input placeholder="Nuevo barrio" value={nuevaZona.nombre} onChange={(e) => setNuevaZona({ ...nuevaZona, nombre: e.target.value })} className="min-w-0 flex-1 rounded-xl border border-arena px-3 py-2 text-sm" />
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
