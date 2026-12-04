"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { avisar } from "@/components/avisos";
import { AccesoCliente } from "@/components/cliente/acceso-cliente";
import { BotonOtroPlato } from "@/components/cliente/carta";
import { MapaDireccion, SelectorBarrio, useCotizacion } from "@/components/cliente/entrega";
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
  const [detalle, setDetalle] = useState("");
  const [verBarrios, setVerBarrios] = useState(false);
  const [bonoLluvia, setBonoLluvia] = useState(false);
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
      if (g.detalle) setDetalle(g.detalle);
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

  const cot = useCotizacion({
    session,
    activo: entrega === "domicilio" && !!config?.calculo_distancia,
    direccion,
    zonaId,
  });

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
  const porDistancia = config.calculo_distancia;
  const costoBase = entrega !== "domicilio" ? 0 : porDistancia ? (cot.estado === "listo" ? cot.costo ?? 0 : 0) : zona?.costo ?? 0;
  const lluvia = entrega === "domicilio" && config.lluvia_activa && bonoLluvia ? config.recargo_lluvia : 0;
  const domicilio = costoBase + lluvia;
  const domicilioListo = entrega !== "domicilio" || (!!zona && (!porDistancia || cot.estado === "listo"));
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
    if (entrega === "domicilio" && !zona) return avisar("Elige tu barrio", "error");
    if (entrega === "domicilio" && direccion.trim().length < 5) return avisar("Escribe la dirección de entrega", "error");
    if (!domicilioListo) return avisar(cot.error ?? "Espera a que se calcule el domicilio", "error");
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
      p_detalle_direccion: entrega === "domicilio" ? detalle || null : null,
      p_cotizacion_id: entrega === "domicilio" && porDistancia ? cot.id ?? null : null,
      p_bono_lluvia: lluvia > 0,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    window.localStorage.setItem(CLAVE_DATOS, JSON.stringify({ direccion, referencia, detalle, zonaId }));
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
                  <div className="mt-5 space-y-5">
                    <div>
                      <span className="mb-1.5 block text-sm font-bold">
                        Barrio <span className="text-peligro">*</span>
                      </span>
                      {zona ? (
                        <div className="flex items-center justify-between gap-3 rounded-2xl border-2 border-oro bg-oro/5 px-4 py-3">
                          <span className="min-w-0">
                            <span className="block font-bold">{zona.nombre}</span>
                            <span className="text-sm text-humo">
                              {!porDistancia
                                ? `Domicilio ${cop(zona.costo)}`
                                : cot.estado === "listo"
                                  ? `Domicilio ${cop(cot.costo ?? 0)}`
                                  : "El domicilio se calcula con tu dirección"}
                            </span>
                          </span>
                          <button type="button" onClick={() => setVerBarrios(true)} className="shrink-0 text-sm font-semibold text-oro-oscuro underline">
                            Cambiar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setVerBarrios(true)}
                          className="flex w-full items-center justify-between rounded-2xl border-2 border-dashed border-arena px-4 py-3.5 text-left font-semibold text-humo hover:border-oro"
                        >
                          Elige tu barrio
                          <span className="text-xl">›</span>
                        </button>
                      )}
                    </div>

                    <div>
                      <span className="mb-1.5 block text-sm font-bold">
                        ¿A dónde lo llevamos? <span className="text-peligro">*</span>
                      </span>
                      <div className="space-y-2.5 rounded-2xl border border-arena p-3">
                        <Campo
                          aria-label="Dirección"
                          autoComplete="street-address"
                          value={direccion}
                          onChange={(e) => setDireccion(e.target.value)}
                          placeholder="Dirección. Ej. Calle 32B # 32C Sur-02"
                          maxLength={200}
                        />
                        <Campo
                          aria-label="Edificio, torre o apartamento"
                          value={detalle}
                          onChange={(e) => setDetalle(e.target.value)}
                          placeholder="Edificio, torre o apartamento. Opcional"
                          maxLength={200}
                        />
                        <Campo
                          aria-label="Indicaciones para el domiciliario"
                          value={referencia}
                          onChange={(e) => setReferencia(e.target.value)}
                          placeholder="Indicaciones para el domiciliario. Opcional"
                          maxLength={300}
                        />
                      </div>
                    </div>

                    <MapaDireccion
                      direccion={direccion}
                      ciudad={config.ciudad}
                      lat={cot.estado === "listo" || cot.estado === "error" ? cot.lat : undefined}
                      lng={cot.estado === "listo" || cot.estado === "error" ? cot.lng : undefined}
                    />

                    {porDistancia && (
                      <div
                        className={`rounded-2xl px-4 py-3 text-sm ${
                          cot.estado === "error" ? "bg-peligro/10 text-peligro" : cot.estado === "listo" ? "bg-ok/10 text-ok" : "bg-marmol text-humo"
                        }`}
                        aria-live="polite"
                      >
                        {cot.estado === "inactivo" && "Elige tu barrio y escribe la dirección para calcular el domicilio."}
                        {cot.estado === "calculando" && "Calculando la distancia desde el restaurante…"}
                        {cot.estado === "listo" && (
                          <span className="font-semibold">
                            {cot.porBarrio ? "Domicilio según tu barrio" : `Estás a ${String(cot.km).replace(".", ",")} km`} · {cop(cot.costo ?? 0)}
                            {cot.simulado && <span className="block text-xs font-normal text-humo">En la demostración la distancia es simulada.</span>}
                          </span>
                        )}
                        {cot.estado === "error" && cot.error}
                        {cot.estado === "no_disponible" && "No pudimos calcular el domicilio en este momento. Llámanos para confirmar."}
                      </div>
                    )}

                    {config.lluvia_activa && config.recargo_lluvia > 0 && (
                      <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-arena p-3">
                        <input type="checkbox" checked={bonoLluvia} onChange={(e) => setBonoLluvia(e.target.checked)} className="mt-1 h-5 w-5 accent-[#a8823f]" />
                        <span className="text-sm">
                          <span className="block font-semibold">Está lloviendo. Agregar bono de {cop(config.recargo_lluvia)} para el domiciliario</span>
                          <span className="text-humo">No es obligatorio.</span>
                        </span>
                      </label>
                    )}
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
          <div className="mt-3">
            <BotonOtroPlato alTocar={() => router.push("/")} />
          </div>
          <div className="mt-3 space-y-1 border-t border-arena pt-3 text-sm">
            <div className="flex justify-between">
              <span className="text-humo">Subtotal</span>
              <span>{cop(totalCarrito)}</span>
            </div>
            {entrega === "domicilio" && (
              <div className="flex justify-between">
                <span className="text-humo">Domicilio</span>
                <span>{domicilioListo ? cop(costoBase) : !zona ? "Elige barrio" : "Por calcular"}</span>
              </div>
            )}
            {lluvia > 0 && (
              <div className="flex justify-between">
                <span className="text-humo">Bono por lluvia</span>
                <span>{cop(lluvia)}</span>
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
            disabled={!session || !config.app_abierta || faltaMinimo || !domicilioListo}
            cargando={enviando}
            onClick={pedir}
          >
            {config.app_abierta ? `Hacer pedido · ${cop(total)}` : "Cerrado por ahora"}
          </Boton>
          <p className="mt-2 text-center text-xs text-humo">El restaurante confirmará tu pedido en unos minutos.</p>
        </aside>
        <SelectorBarrio
          abierto={verBarrios}
          alCerrar={() => setVerBarrios(false)}
          zonas={zonas}
          mostrarCosto={!config.calculo_distancia}
          alElegir={(z) => setZonaId(z.id)}
        />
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
