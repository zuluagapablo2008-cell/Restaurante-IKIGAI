"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { avisar } from "@/components/avisos";
import { AccesoCliente } from "@/components/cliente/acceso-cliente";
import { BotonBebida, BotonOtroPlato, BotonPostre, useIrABebidas, useIrAPostres } from "@/components/cliente/carta";
import { PestanasDeslizantes } from "@/components/cliente/detalles";
import { MapaDireccion, useCotizacion } from "@/components/cliente/entrega";
import { useCliente } from "@/components/cliente/proveedor";
import { AreaTexto, Campo, Cargando, Vacio } from "@/components/ui";
import { cop } from "@/lib/formato";
import { mensajeError } from "@/lib/supabase";
import type { MetodoPago } from "@/lib/tipos";

const CLAVE_DATOS = "ikigai-datos-entrega";

export default function Pedir() {
  const { supabase, session, perfil, cargandoSesion, carrito, totalCarrito, vaciar, config, cambiarCantidad, entrega: elegida, elegirEntrega } =
    useCliente();
  const router = useRouter();
  const irABebidas = useIrABebidas();
  const irAPostres = useIrAPostres();
  const entrega: "domicilio" | "recoger" =
    config && !config.domicilio_activo && config.recoger_activo ? "recoger" : config && !config.recoger_activo ? "domicilio" : (elegida ?? "domicilio");
  const setEntrega = elegirEntrega;
  const [barrio, setBarrio] = useState("");
  const [telefono, setTelefono] = useState("");
  const [direccion, setDireccion] = useState("");
  const [referencia, setReferencia] = useState("");
  const [detalle, setDetalle] = useState("");
  const [bonoLluvia, setBonoLluvia] = useState(false);
  const [metodo, setMetodo] = useState<MetodoPago>("efectivo");
  const [pagaCon, setPagaCon] = useState<number | "">("");
  const [notas, setNotas] = useState("");
  const [fase, setFase] = useState<"listo" | "enviando" | "hecho">("listo");

  useEffect(() => {
    try {
      const g = JSON.parse(window.localStorage.getItem(CLAVE_DATOS) ?? "{}");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (g.direccion) setDireccion(g.direccion);
      if (g.referencia) setReferencia(g.referencia);
      if (g.detalle) setDetalle(g.detalle);
      if (g.barrio) setBarrio(g.barrio);
    } catch {
      // sin datos guardados
    }
  }, []);

  useEffect(() => {
    if (!perfil) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTelefono((t) => t || perfil.telefono || "");
  }, [perfil]);

  const cot = useCotizacion({
    session,
    activo: entrega === "domicilio",
    direccion,
    barrio,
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
  // El domicilio se cobra siempre por los km de la ruta. El barrio es solo información
  const costoBase = entrega === "domicilio" && cot.estado === "listo" ? (cot.costo ?? 0) : 0;
  const lluvia = entrega === "domicilio" && config.lluvia_activa && bonoLluvia ? config.recargo_lluvia : 0;
  const domicilio = costoBase + lluvia;
  const domicilioListo = entrega !== "domicilio" || cot.estado === "listo";
  const total = totalCarrito + domicilio;
  const faltaMinimo = config.pedido_minimo > totalCarrito;
  const metodos: { id: MetodoPago; texto: string; detalle: string; activo: boolean }[] = [
    { id: "efectivo", texto: "Efectivo", detalle: "Pagas al recibir", activo: config.contraentrega_activo },
    { id: "transferencia", texto: "Transferencia", detalle: "Al recibir", activo: config.contraentrega_activo },
    { id: "wompi", texto: "Pago en línea", detalle: config.wompi_activo ? "Wompi" : "Muy pronto", activo: config.wompi_activo },
  ];

  async function pedir() {
    if (!session) return;
    if (entrega === "domicilio" && direccion.trim().length < 5) return avisar("Escribe la dirección de entrega", "error");
    if (entrega === "domicilio" && barrio.trim().length < 2) return avisar("Escribe tu barrio", "error");
    if (!domicilioListo) return avisar(cot.error ?? "Espera a que se calcule el domicilio", "error");
    if (!celularValido(telefono)) return avisar("Escribe tu celular para avisarte del pedido", "error");
    setFase("enviando");
    const { data, error } = await supabase.rpc("crear_pedido_app", {
      p_items: carrito.map((l) => ({ producto_id: l.producto_id, variante: l.variante, cantidad: l.cantidad, notas: l.notas || null })),
      p_tipo_entrega: entrega,
      p_nombre: nombreCompleto,
      p_telefono: telefono,
      p_metodo_pago: metodo,
      p_zona_id: null,
      p_direccion: entrega === "domicilio" ? direccion : null,
      p_referencia: entrega === "domicilio" ? referencia : null,
      p_paga_con: metodo === "efectivo" && pagaCon ? pagaCon : null,
      p_notas: notas || null,
      p_detalle_direccion: entrega === "domicilio" ? detalle || null : null,
      p_cotizacion_id: entrega === "domicilio" ? (cot.id ?? null) : null,
      p_bono_lluvia: lluvia > 0,
      p_barrio: entrega === "domicilio" ? barrio.trim() : null,
    });
    if (error) {
      setFase("listo");
      return avisar(mensajeError(error), "error");
    }
    window.localStorage.setItem(CLAVE_DATOS, JSON.stringify({ direccion, referencia, detalle, barrio }));
    // El botón muestra el check un momento antes de pasar al seguimiento
    setFase("hecho");
    await new Promise((r) => setTimeout(r, 750));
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
                <PestanasDeslizantes
                  className="grid grid-cols-2 rounded-full bg-marmol p-1 [&>button]:py-2.5"
                  opciones={[
                    ...(config.domicilio_activo ? [{ valor: "domicilio" as const, texto: "Domicilio" }] : []),
                    ...(config.recoger_activo ? [{ valor: "recoger" as const, texto: "Recoger en el local" }] : []),
                  ]}
                  activa={entrega}
                  alElegir={setEntrega}
                />
                {entrega === "domicilio" && (
                  <div className="mt-5 space-y-5">
                    <div>
                      <span className="mb-1.5 block text-sm font-bold">
                        ¿A dónde lo llevamos? <span className="text-peligro">*</span>
                      </span>
                      <div className="space-y-2.5 rounded-2xl border border-arena p-3">
                        <Campo
                          aria-label="Dirección"
                          autoComplete="street-address"
                          valido={direccionValida(direccion)}
                          value={direccion}
                          onChange={(e) => setDireccion(e.target.value)}
                          placeholder="Dirección. Ej. Calle 32B # 32C Sur-02"
                          maxLength={200}
                        />
                        <Campo
                          aria-label="Barrio"
                          valido={barrio.trim().length >= 3}
                          value={barrio}
                          onChange={(e) => setBarrio(e.target.value)}
                          placeholder="Barrio. Ej. Zúñiga"
                          maxLength={80}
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

                    <div
                      className={`rounded-2xl px-4 py-3 text-sm ${
                        cot.estado === "error"
                          ? "bg-peligro/10 text-peligro"
                          : cot.estado === "listo" && cot.revisar
                            ? "bg-alerta/15 text-carbon"
                            : cot.estado === "listo"
                              ? "bg-ok/10 text-ok"
                              : "bg-marmol text-humo"
                      }`}
                      aria-live="polite"
                    >
                      {cot.estado === "inactivo" && "Escribe la dirección para calcular el domicilio."}
                      {cot.estado === "calculando" && "Calculando la ruta desde el restaurante…"}
                      {cot.estado === "listo" && (
                        <span className="font-semibold">
                          {cot.km !== undefined && cot.km !== null ? `Estás a ${String(cot.km).replace(".", ",")} km · ` : "Domicilio · "}
                          {cop(cot.costo ?? 0)}
                          {cot.revisar && cot.aviso && <span className="mt-1 block font-normal">{cot.aviso}</span>}
                          {cot.simulado && <span className="block text-xs font-normal text-humo">En la demostración la distancia es simulada.</span>}
                        </span>
                      )}
                      {cot.estado === "error" && cot.error}
                      {cot.estado === "no_disponible" && "No pudimos calcular el domicilio en este momento. Llámanos para confirmar."}
                    </div>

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
                  <Campo
                    etiqueta="Celular"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    valido={celularValido(telefono)}
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value)}
                  />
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
                <span className="nombre-plato min-w-0 flex-1 text-base">
                  {l.nombre}
                  {l.variante === "medio" ? " · ½" : ""}
                  {l.notas && <span className="block text-xs font-normal text-humo [font-family:var(--font-cuerpo-cliente)]">{l.notas}</span>}
                </span>
                <span className="font-semibold">{cop(l.precio * l.cantidad)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 space-y-2">
            <BotonOtroPlato alTocar={() => router.push("/")} />
            <BotonBebida alTocar={irABebidas} />
            <BotonPostre alTocar={irAPostres} />
          </div>
          <div className="mt-3 space-y-1 border-t border-arena pt-3 text-sm">
            <div className="flex justify-between">
              <span className="text-humo">Subtotal</span>
              <span>{cop(totalCarrito)}</span>
            </div>
            {entrega === "domicilio" && (
              <div className="flex justify-between">
                <span className="text-humo">Domicilio</span>
                <span>{domicilioListo ? cop(costoBase) : "Por calcular"}</span>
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
          <BotonPedir
            fase={fase}
            disabled={!session || !config.app_abierta || faltaMinimo || !domicilioListo}
            onClick={pedir}
            texto={config.app_abierta ? `Hacer pedido · ${cop(total)}` : "Cerrado por ahora"}
          />
          <p className="mt-2 text-center text-xs text-humo">El restaurante confirmará tu pedido en unos minutos.</p>
        </aside>
      </div>
    </div>
  );
}

// Dirección con número de placa, como Calle 32B # 32C Sur-02
function direccionValida(d: string) {
  return d.trim().length >= 8 && /\d/.test(d) && /(#|n[oº°.]|\d+\s*-\s*\d+)/i.test(d);
}

function celularValido(t: string) {
  const n = t.replace(/\D/g, "").replace(/^57(?=3\d{9}$)/, "");
  return /^3\d{9}$/.test(n) || /^60\d{8}$/.test(n);
}

// El botón pasa a una barra de progreso mientras se envía y termina en un check
function BotonPedir({ fase, disabled, onClick, texto }: { fase: "listo" | "enviando" | "hecho"; disabled: boolean; onClick: () => void; texto: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || fase !== "listo"}
      aria-live="polite"
      className={`relative mt-4 flex h-14 w-full items-center justify-center overflow-hidden rounded-2xl font-bold text-white shadow-lg transition-colors duration-300 disabled:cursor-not-allowed ${
        fase === "hecho" ? "bg-ok" : fase === "enviando" ? "bg-tinta" : "fondo-dorado disabled:opacity-50"
      }`}
    >
      {fase === "enviando" && <span className="fondo-dorado progreso-pedido absolute inset-y-0 left-0" aria-hidden="true" />}
      <span className="relative flex items-center gap-2">
        {fase === "listo" && texto}
        {fase === "enviando" && "Enviando tu pedido…"}
        {fase === "hecho" && (
          <>
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path className="check-animado" d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
            ¡Pedido enviado!
          </>
        )}
      </span>
    </button>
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
