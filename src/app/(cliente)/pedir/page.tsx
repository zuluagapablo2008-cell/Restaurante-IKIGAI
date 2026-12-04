"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { avisar } from "@/components/avisos";
import { AccesoCliente } from "@/components/cliente/acceso-cliente";
import { useCliente } from "@/components/cliente/proveedor";
import { AreaTexto, Boton, Campo, Cargando, Vacio } from "@/components/ui";
import { cop } from "@/lib/formato";
import { mensajeError } from "@/lib/supabase";
import type { MetodoPago, ZonaDomicilio } from "@/lib/tipos";

const CLAVE_DATOS = "ikigai-datos-entrega";

export default function Pedir() {
  const { supabase, session, perfil, cargandoSesion, carrito, totalCarrito, vaciar, config, cambiarCantidad, entrega: elegida, elegirEntrega } =
    useCliente();
  const router = useRouter();
  const [zonas, setZonas] = useState<ZonaDomicilio[]>([]);
  const entrega: "domicilio" | "recoger" =
    config && !config.domicilio_activo && config.recoger_activo ? "recoger" : config && !config.recoger_activo ? "domicilio" : (elegida ?? "domicilio");
  const setEntrega = elegirEntrega;
  const [zonaId, setZonaId] = useState<number | null>(null);
  const [telefono, setTelefono] = useState("");
  const [direccion, setDireccion] = useState("");
  const [referencia, setReferencia] = useState("");
  const [metodo, setMetodo] = useState<MetodoPago>("efectivo");
  const [pagaCon, setPagaCon] = useState<number | "">("");
  const [notas, setNotas] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    supabase
      .from("zonas_domicilio")
      .select("*")
      .eq("activo", true)
      .order("orden")
      .then(({ data }) => setZonas((data as ZonaDomicilio[]) ?? []));
    try {
      const g = JSON.parse(window.localStorage.getItem(CLAVE_DATOS) ?? "{}");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (g.direccion) setDireccion(g.direccion);
      if (g.referencia) setReferencia(g.referencia);
      if (g.zonaId) setZonaId(g.zonaId);
    } catch {
      // sin datos guardados
    }
  }, [supabase]);

  useEffect(() => {
    if (!perfil) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTelefono((t) => t || perfil.telefono || "");
  }, [perfil]);

  if (cargandoSesion || !config) return <Cargando />;

  if (!carrito.length) {
    return (
      <div className="mx-auto max-w-lg px-4 py-10">
        <Vacio titulo="Tu pedido está vacío" texto="Agrega algo de la carta para continuar.">
          <Link href="/" className="font-semibold text-oro-oscuro">
            Ver la carta
          </Link>
        </Vacio>
      </div>
    );
  }

  const nombreCompleto = `${perfil?.nombre ?? ""} ${perfil?.apellido ?? ""}`.trim();
  const zona = zonas.find((z) => z.id === zonaId);
  const domicilio = entrega === "domicilio" ? zona?.costo ?? 0 : 0;
  const total = totalCarrito + domicilio;
  const faltaMinimo = config.pedido_minimo > totalCarrito;
  const metodos: { id: MetodoPago; texto: string; detalle: string; activo: boolean }[] = [
    { id: "efectivo", texto: "Efectivo", detalle: "Pagas al recibir", activo: config.contraentrega_activo },
    { id: "tarjeta", texto: "Datáfono", detalle: "Tarjeta al recibir", activo: config.contraentrega_activo },
    { id: "transferencia", texto: "Transferencia", detalle: "Al recibir", activo: config.contraentrega_activo },
    { id: "wompi", texto: "Pago en línea", detalle: config.wompi_activo ? "Wompi" : "Muy pronto", activo: config.wompi_activo },
  ];

  async function pedir() {
    if (!session) return;
    if (entrega === "domicilio" && !zona) return avisar("Elige tu zona de entrega", "error");
    if (entrega === "domicilio" && direccion.trim().length < 5) return avisar("Escribe la dirección de entrega", "error");
    setEnviando(true);
    const { data, error } = await supabase.rpc("crear_pedido_app", {
      p_items: carrito.map((l) => ({ producto_id: l.producto_id, variante: l.variante, cantidad: l.cantidad, notas: l.notas || null })),
      p_tipo_entrega: entrega,
      p_nombre: nombreCompleto,
      p_telefono: telefono,
      p_metodo_pago: metodo,
      p_zona_id: entrega === "domicilio" ? zonaId : null,
      p_direccion: entrega === "domicilio" ? direccion : null,
      p_referencia: entrega === "domicilio" ? referencia : null,
      p_paga_con: metodo === "efectivo" && pagaCon ? pagaCon : null,
      p_notas: notas || null,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    window.localStorage.setItem(CLAVE_DATOS, JSON.stringify({ direccion, referencia, zonaId }));
    vaciar();
    router.replace(`/pedido/${data}`);
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <h1 className="titulo mb-5 text-4xl">Finalizar pedido</h1>
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          {!session ? (
            <AccesoCliente />
          ) : (
            <>
              <section className="rounded-3xl border border-arena bg-white p-5">
                <h2 className="mb-3 font-bold">¿Cómo lo quieres?</h2>
                <div className="grid grid-cols-2 gap-2">
                  {config.domicilio_activo && (
                    <Opcion activo={entrega === "domicilio"} onClick={() => setEntrega("domicilio")} titulo="Domicilio" texto="Te lo llevamos" />
                  )}
                  {config.recoger_activo && (
                    <Opcion activo={entrega === "recoger"} onClick={() => setEntrega("recoger")} titulo="Recoger" texto="Pasas por el local" />
                  )}
                </div>
                {entrega === "domicilio" && (
                  <div className="mt-4 space-y-3">
                    <div>
                      <span className="mb-1 block text-sm font-medium text-humo">Zona de entrega</span>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {zonas.map((z) => (
                          <button
                            key={z.id}
                            onClick={() => setZonaId(z.id)}
                            className={`flex justify-between rounded-xl border-2 px-3 py-2.5 text-left text-sm ${zonaId === z.id ? "border-oro bg-oro/5" : "border-arena"}`}
                          >
                            <span className="font-semibold">{z.nombre}</span>
                            <span>{cop(z.costo)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <Campo etiqueta="Dirección" autoComplete="street-address" value={direccion} onChange={(e) => setDireccion(e.target.value)} placeholder="Calle 10 # 43-25 apto 501" />
                    <Campo etiqueta="Barrio, unidad o indicaciones" value={referencia} onChange={(e) => setReferencia(e.target.value)} />
                  </div>
                )}
                {entrega === "recoger" && config.direccion && (
                  <p className="mt-3 rounded-xl bg-marmol p-3 text-sm">Recoges en {config.direccion}</p>
                )}
              </section>

              <section className="rounded-3xl border border-arena bg-white p-5">
                <h2 className="mb-3 font-bold">Tus datos</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <span className="mb-1 block text-sm font-medium text-humo">Pedido a nombre de</span>
                    <p className="rounded-xl bg-marmol px-3 py-2.5 font-semibold">{nombreCompleto}</p>
                  </div>
                  <Campo etiqueta="Celular" type="tel" inputMode="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
                </div>
              </section>

              <section className="rounded-3xl border border-arena bg-white p-5">
                <h2 className="mb-3 font-bold">¿Cómo pagas?</h2>
                <div className="grid grid-cols-2 gap-2">
                  {metodos.map((m) => (
                    <Opcion
                      key={m.id}
                      activo={metodo === m.id}
                      disabled={!m.activo}
                      onClick={() => setMetodo(m.id)}
                      titulo={m.texto}
                      texto={m.detalle}
                    />
                  ))}
                </div>
                {metodo === "efectivo" && (
                  <Campo
                    className="mt-3"
                    etiqueta="¿Con cuánto pagas? Para llevar el cambio"
                    type="number"
                    inputMode="numeric"
                    value={pagaCon}
                    onChange={(e) => setPagaCon(e.target.value === "" ? "" : Number(e.target.value))}
                  />
                )}
                <AreaTexto
                  className="mt-3"
                  etiqueta="Notas para el restaurante"
                  placeholder="Alergias, indicaciones de entrega, salsas extra"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                />
              </section>
            </>
          )}
        </div>

        <aside className="h-fit rounded-3xl border border-arena bg-white p-5 lg:sticky lg:top-20">
          <h2 className="mb-3 font-bold">Resumen</h2>
          <ul className="divide-y divide-arena text-sm">
            {carrito.map((l) => (
              <li key={l.clave} className="flex items-center gap-2 py-2">
                <div className="flex items-center rounded-full bg-marmol text-sm">
                  <button className="h-7 w-7" onClick={() => cambiarCantidad(l.clave, l.cantidad - 1)} aria-label="Menos">
                    −
                  </button>
                  <span className="w-4 text-center font-bold">{l.cantidad}</span>
                  <button className="h-7 w-7" onClick={() => cambiarCantidad(l.clave, l.cantidad + 1)} aria-label="Más">
                    +
                  </button>
                </div>
                <span className="min-w-0 flex-1">
                  {l.nombre}
                  {l.variante === "medio" ? " · ½" : ""}
                  {l.notas && <span className="block text-xs text-humo">{l.notas}</span>}
                </span>
                <span className="font-semibold">{cop(l.precio * l.cantidad)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 space-y-1 border-t border-arena pt-3 text-sm">
            <div className="flex justify-between">
              <span className="text-humo">Subtotal</span>
              <span>{cop(totalCarrito)}</span>
            </div>
            {entrega === "domicilio" && (
              <div className="flex justify-between">
                <span className="text-humo">Domicilio</span>
                <span>{zona ? cop(zona.costo) : "Elige zona"}</span>
              </div>
            )}
            <div className="flex justify-between pt-1 text-xl font-bold">
              <span>Total</span>
              <span>{cop(total)}</span>
            </div>
          </div>
          {faltaMinimo && <p className="mt-2 text-sm text-peligro">El pedido mínimo es de {cop(config.pedido_minimo)}</p>}
          <Boton
            variante="oro"
            tamano="lg"
            className="mt-4 w-full"
            disabled={!session || !config.app_abierta || faltaMinimo}
            cargando={enviando}
            onClick={pedir}
          >
            {config.app_abierta ? `Hacer pedido · ${cop(total)}` : "Cerrado por ahora"}
          </Boton>
          <p className="mt-2 text-center text-xs text-humo">El restaurante confirmará tu pedido en unos minutos.</p>
        </aside>
      </div>
    </div>
  );
}

function Opcion({
  activo,
  onClick,
  titulo,
  texto,
  disabled,
}: {
  activo: boolean;
  onClick: () => void;
  titulo: string;
  texto: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`rounded-2xl border-2 p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${activo ? "border-oro bg-oro/5" : "border-arena"}`}
    >
      <span className="block font-semibold">{titulo}</span>
      <span className="text-xs text-humo">{texto}</span>
    </button>
  );
}
