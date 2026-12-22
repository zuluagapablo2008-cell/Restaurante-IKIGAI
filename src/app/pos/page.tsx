"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { Boton, Campo, Cargando, Insignia, Modal } from "@/components/ui";
import { cop, duracion, minutosDesde, NOMBRE_CANAL } from "@/lib/formato";
import { useAhora } from "@/lib/hooks";
import { mensajeError } from "@/lib/supabase";
import type { Evento, Mesa, Pedido } from "@/lib/tipos";

const COLOR_PLATAFORMA: Record<string, string> = {
  rappi: "bg-[#ff441f] text-white",
  didi: "bg-[#fc4c02] text-white",
  llevar: "bg-carbon text-white",
};

export default function PaginaMesas() {
  const { supabase, perfil, puedeCobrar } = usePersonal();
  const { mesas, pedidos, solicitudes, personal, cargado, recargar } = useDatosPOS();
  const router = useRouter();
  const ahora = useAhora();
  const [abriendo, setAbriendo] = useState<Mesa | null>(null);
  const [personas, setPersonas] = useState(2);
  const [referencia, setReferencia] = useState("");
  const [cliente, setCliente] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [eventos, setEventos] = useState<Evento[]>([]);
  useEffect(() => {
    supabase
      .from("eventos")
      .select("*")
      .eq("estado", "activo")
      .then(({ data }) => setEventos((data as Evento[]) ?? []));
  }, [supabase, pedidos.length]);

  // Venta del evento: orden para llevar con el nombre del evento
  async function venderEvento(e: Evento) {
    const llevar = mesas.find((m) => m.tipo === "llevar");
    if (!llevar) return avisar("No existe la mesa Para llevar", "error");
    const { data, error } = await supabase.rpc("abrir_pedido", { p_mesa_id: llevar.id, p_personas: null, p_referencia: null, p_cliente_nombre: e.nombre });
    if (error) return avisar(mensajeError(error), "error");
    await recargar();
    router.push(`/pos/pedido/${data}`);
  }
  const [soloMias, setSoloMias] = useState(false);
  const [nuevaMesa, setNuevaMesa] = useState<{ nombre: string; zona: string; otraZona: string } | null>(null);
  const [guardandoMesa, setGuardandoMesa] = useState(false);

  if (!cargado) return <Cargando />;

  // Una mesa puede tener varias cuentas si se separó. Se entra por la principal
  const cuentasDeMesa = (m: Mesa) =>
    pedidos.filter((p) => p.mesa_id === m.id && p.canal === "mesa" && ["abierto", "listo"].includes(p.estado) && !p.pagado);
  const cuentaDeMesa = (m: Mesa) => {
    const todas = cuentasDeMesa(m);
    return todas.find((p) => !p.cuenta_padre) ?? todas[0];
  };
  const zonas = Array.from(new Set(mesas.filter((m) => m.tipo === "mesa").map((m) => m.zona)));
  const plataformas = mesas.filter((m) => m.tipo !== "mesa");
  const abiertosPlataforma = pedidos.filter((p) => ["rappi", "didi", "llevar"].includes(p.canal));
  const pendientesDe = (p: Pedido) => solicitudes.filter((s) => s.pedido_id === p.id).length;
  const ocupadas = mesas.filter((m) => m.tipo === "mesa" && cuentaDeMesa(m)).length;

  function abrirNuevaMesa(zona?: string) {
    const numeros = mesas.filter((m) => m.tipo === "mesa").map((m) => Number(m.nombre.replace(/\D/g, "")) || 0);
    setNuevaMesa({ nombre: `Mesa ${Math.max(0, ...numeros) + 1}`, zona: zona ?? zonas[0] ?? "Adentro", otraZona: "" });
  }

  async function guardarMesa() {
    if (!nuevaMesa) return;
    const zona = (nuevaMesa.zona === "__otra" ? nuevaMesa.otraZona : nuevaMesa.zona).trim();
    const nombreMesa = nuevaMesa.nombre.trim();
    if (nombreMesa.length < 1 || !zona) return avisar("Escribe el nombre de la mesa y la zona", "error");
    if (mesas.some((m) => m.nombre.toLowerCase() === nombreMesa.toLowerCase())) return avisar("Ya hay una mesa con ese nombre", "error");
    setGuardandoMesa(true);
    const orden = Math.max(0, ...mesas.filter((m) => m.tipo === "mesa").map((m) => m.orden)) + 1;
    const { error } = await supabase.from("mesas").insert({ nombre: nombreMesa, zona, tipo: "mesa", orden });
    setGuardandoMesa(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(`${nombreMesa} agregada en ${zona}`);
    setNuevaMesa(null);
    recargar();
  }

  async function abrir() {
    if (!abriendo) return;
    setEnviando(true);
    const { data, error } = await supabase.rpc("abrir_pedido", {
      p_mesa_id: abriendo.id,
      p_personas: abriendo.tipo === "mesa" ? personas : null,
      p_referencia: referencia || null,
      p_cliente_nombre: cliente || null,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    setAbriendo(null);
    setReferencia("");
    setCliente("");
    await recargar();
    router.push(`/pos/pedido/${data}`);
  }

  function tocarMesa(m: Mesa) {
    const cuenta = cuentaDeMesa(m);
    if (cuenta) router.push(`/pos/pedido/${cuenta.id}`);
    else {
      setPersonas(2);
      setAbriendo(m);
    }
  }

  return (
    <div className="mx-auto max-w-7xl p-3 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="titulo text-3xl">Mesas</h1>
          <p className="text-sm text-humo">
            {ocupadas} de {mesas.filter((m) => m.tipo === "mesa").length} ocupadas
          </p>
        </div>
        {puedeCobrar && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => abrirNuevaMesa()} className="rounded-xl bg-white px-3 py-2 text-sm font-semibold shadow-sm ring-1 ring-arena hover:ring-oro">
              + Agregar mesa
            </button>
            <Link href="/pos/eventos?nuevo=1" className="rounded-xl bg-white px-3 py-2 text-sm font-semibold text-oro-oscuro shadow-sm ring-1 ring-arena hover:ring-oro">
              + Crear nuevo evento
            </Link>
            <Link href="/pos/carta" className="rounded-xl bg-white px-3 py-2 text-sm font-semibold shadow-sm ring-1 ring-arena hover:ring-oro">
              Carta y productos
            </Link>
          </div>
        )}
        {perfil.rol === "mesero" && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={soloMias} onChange={(e) => setSoloMias(e.target.checked)} className="h-4 w-4 accent-oro" />
            Resaltar mis mesas
          </label>
        )}
      </div>

      {eventos.map((e) => (
        <div key={e.id} className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-tinta p-4 text-white">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-oro">Evento activo</p>
            <p className="titulo text-2xl">{e.nombre}</p>
            <p className="text-sm text-white/70">Sus productos salen primero en la carta. Cada venta con ellos cuenta para el evento.</p>
          </div>
          <div className="flex gap-2">
            {puedeCobrar && (
              <Link href={`/pos/eventos/${e.id}`} className="inline-flex items-center rounded-xl border border-white/30 px-4 py-2.5 text-sm font-semibold hover:bg-white/10">
                Ver ventas
              </Link>
            )}
            <Boton variante="oro" onClick={() => venderEvento(e)}>
              Vender en el evento
            </Boton>
          </div>
        </div>
      ))}

      {zonas.map((zona) => (
        <section key={zona} className="mb-6">
          <h2 className="mb-2 text-xs font-bold uppercase tracking-widest text-humo">{zona}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {mesas
              .filter((m) => m.tipo === "mesa" && m.zona === zona)
              .map((m) => {
                const c = cuentaDeMesa(m);
                const mia = c?.mesero_id === perfil.id;
                const tenue = soloMias && c && !mia;
                const todas = cuentasDeMesa(m);
                const pend = todas.reduce((a, x) => a + pendientesDe(x), 0);
                return (
                  <button
                    key={m.id}
                    onClick={() => tocarMesa(m)}
                    className={`relative flex aspect-[4/3] flex-col justify-between rounded-2xl border-2 p-3 text-left transition active:scale-[0.98] ${
                      c
                        ? c.estado === "listo"
                          ? "border-ok bg-ok/10"
                          : "border-oro bg-white shadow-sm"
                        : "border-dashed border-arena bg-white/50 hover:border-oro"
                    } ${tenue ? "opacity-40" : ""}`}
                  >
                    <div className="flex items-start justify-between">
                      <span className="titulo text-2xl">{m.nombre.replace("Mesa ", "")}</span>
                      {pend > 0 && <Insignia color="alerta">{pend} por aprobar</Insignia>}
                    </div>
                    {c ? (
                      <div>
                        <p className="text-lg font-bold">
                          {cop(todas.reduce((a, x) => a + x.subtotal - x.descuento, 0))}
                          {todas.length > 1 && <span className="ml-1 text-xs font-semibold text-oro-oscuro">{todas.length} cuentas</span>}
                        </p>
                        <p className="truncate text-xs text-humo">
                          {personal[c.mesero_id ?? ""]?.nombre ?? ""} · {duracion(minutosDesde(c.created_at, ahora))}
                          {c.personas ? ` · ${c.personas} p` : ""}
                        </p>
                      </div>
                    ) : (
                      <span className="text-sm text-humo">Libre</span>
                    )}
                  </button>
                );
              })}
            {puedeCobrar && (
              <button
                onClick={() => abrirNuevaMesa(zona)}
                className="flex aspect-[4/3] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-arena text-humo transition hover:border-oro hover:text-oro-oscuro"
              >
                <span className="text-3xl leading-none">+</span>
                <span className="text-sm font-semibold">Agregar mesa</span>
              </button>
            )}
          </div>
        </section>
      ))}

      <section className="mb-6">
        <h2 className="mb-2 text-xs font-bold uppercase tracking-widest text-humo">Plataformas y para llevar</h2>
        <div className="grid grid-cols-3 gap-3 sm:max-w-xl">
          {plataformas.map((m) => (
            <button
              key={m.id}
              onClick={() => setAbriendo(m)}
              className={`rounded-2xl p-4 text-left font-bold shadow-sm transition active:scale-[0.98] ${COLOR_PLATAFORMA[m.tipo]}`}
            >
              <span className="block text-lg">{m.nombre}</span>
              <span className="text-xs font-medium opacity-80">+ Nuevo pedido</span>
            </button>
          ))}
        </div>
        {abiertosPlataforma.length > 0 && (
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {abiertosPlataforma.map((p) => (
              <Link
                key={p.id}
                href={`/pos/pedido/${p.id}`}
                className="flex items-center justify-between rounded-2xl border border-arena bg-white p-3 hover:border-oro"
              >
                <div>
                  <p className="font-semibold">
                    {NOMBRE_CANAL[p.canal]} {p.referencia_externa ? `#${p.referencia_externa}` : ""}
                  </p>
                  <p className="text-xs text-humo">
                    {p.cliente_nombre ?? `Pedido ${p.id}`} · {duracion(minutosDesde(p.created_at, ahora))}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-bold">{cop(p.subtotal - p.descuento)}</p>
                  {p.estado === "listo" && <Insignia color="ok">Listo</Insignia>}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <Modal abierto={!!nuevaMesa} alCerrar={() => setNuevaMesa(null)} titulo="Agregar mesa">
        {nuevaMesa && (
          <div className="space-y-3">
            <Campo etiqueta="Nombre" value={nuevaMesa.nombre} onChange={(e) => setNuevaMesa({ ...nuevaMesa, nombre: e.target.value })} />
            <div>
              <span className="mb-1 block text-sm font-medium text-humo">Zona</span>
              <div className="flex flex-wrap gap-1.5">
                {[...zonas, "__otra"].map((z) => (
                  <button
                    key={z}
                    onClick={() => setNuevaMesa({ ...nuevaMesa, zona: z })}
                    className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${nuevaMesa.zona === z ? "bg-tinta text-white" : "bg-marmol hover:bg-arena"}`}
                  >
                    {z === "__otra" ? "+ Otra zona" : z}
                  </button>
                ))}
              </div>
            </div>
            {nuevaMesa.zona === "__otra" && (
              <Campo etiqueta="Nombre de la zona" placeholder="Ej. Terraza" value={nuevaMesa.otraZona} onChange={(e) => setNuevaMesa({ ...nuevaMesa, otraZona: e.target.value })} />
            )}
            <p className="text-xs text-humo">La mesa aparece de una vez en el mapa para todos los meseros.</p>
            <Boton variante="oro" tamano="lg" className="w-full" cargando={guardandoMesa} onClick={guardarMesa}>
              Agregar mesa
            </Boton>
          </div>
        )}
      </Modal>

      <Modal abierto={!!abriendo} alCerrar={() => setAbriendo(null)} titulo={abriendo?.tipo === "mesa" ? `Abrir ${abriendo?.nombre}` : `Nuevo pedido ${abriendo?.nombre}`}>
        {abriendo?.tipo === "mesa" ? (
          <div>
            <p className="mb-2 text-sm text-humo">¿Cuántas personas?</p>
            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <button
                  key={n}
                  onClick={() => setPersonas(n)}
                  className={`rounded-xl py-3 text-lg font-bold ${personas === n ? "bg-tinta text-white" : "bg-marmol"}`}
                >
                  {n}
                </button>
              ))}
            </div>
            <Campo
              className="mt-3"
              etiqueta="Otra cantidad"
              type="number"
              min={1}
              max={40}
              value={personas}
              onChange={(e) => setPersonas(Math.max(1, Number(e.target.value) || 1))}
            />
          </div>
        ) : (
          <div className="space-y-3">
            {abriendo?.tipo !== "llevar" && (
              <Campo
                etiqueta={`Código del pedido en ${abriendo?.nombre}`}
                placeholder="Ej. 4581"
                value={referencia}
                onChange={(e) => setReferencia(e.target.value)}
              />
            )}
            <Campo etiqueta="Nombre del cliente" value={cliente} onChange={(e) => setCliente(e.target.value)} />
          </div>
        )}
        <Boton variante="oro" tamano="lg" className="mt-5 w-full" cargando={enviando} onClick={abrir}>
          Abrir y tomar pedido
        </Boton>
      </Modal>
    </div>
  );
}
