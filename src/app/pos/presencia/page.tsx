"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { Dato, Encabezado } from "@/components/pos/menu-caja";
import { AreaTexto, Boton, Campo, Insignia, Interruptor, Modal, Selector, Tarjeta, Vacio } from "@/components/ui";
import { cop, duracion, hora, inicioDelDia, minutosDesde } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";
import { mensajeError } from "@/lib/supabase";
import type { Asistencia, Perfil, Trabajador } from "@/lib/tipos";

// Hora de Bogotá en el formato del campo datetime-local
function aCampo(iso: string | null) {
  if (!iso) return "";
  const d = new Date(new Date(iso).toLocaleString("en-US", { timeZone: "America/Bogota" }));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const deCampo = (v: string) => (v ? new Date(`${v}:00-05:00`).toISOString() : null);

type Resultado = { accion?: "entrada" | "salida"; nombre?: string; hora?: string; entrada?: string; error?: string };

export default function PaginaPresencia() {
  const { supabase, perfil, esAdmin, puedeCobrar } = usePersonal();
  const [trabajadores, setTrabajadores] = useState<Trabajador[]>([]);
  const [hoy, setHoy] = useState<Asistencia[]>([]);
  const [perfiles, setPerfiles] = useState<Perfil[]>([]);
  const [cargado, setCargado] = useState(false);
  const [marcando, setMarcando] = useState<Trabajador | null>(null);
  const [editando, setEditando] = useState<Trabajador | "nuevo" | null>(null);
  const [corrigiendo, setCorrigiendo] = useState<Asistencia | "nueva" | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());
  const [misPropinas, setMisPropinas] = useState<{ total: number; ordenes: number; pagado: number } | null>(null);

  const cargar = useCallback(async () => {
    const desde = inicioDelDia().toISOString();
    const [t, a, abiertas, p, mp] = await Promise.all([
      supabase.from("trabajadores").select("*").order("nombre"),
      supabase.from("asistencias").select("*").gte("entrada_at", desde),
      // Más las que siguen abiertas desde ayer
      supabase.from("asistencias").select("*").is("salida_at", null),
      esAdmin ? supabase.from("perfiles").select("*").neq("rol", "cliente").order("nombre") : Promise.resolve({ data: [] }),
      supabase.rpc("mis_propinas", { p_desde: desde, p_hasta: new Date(Date.now() + 60000).toISOString() }),
    ]);
    setMisPropinas((mp.data as { total: number; ordenes: number; pagado: number } | null) ?? null);
    const todas = new Map<number, Asistencia>();
    for (const x of [...((a.data as Asistencia[]) ?? []), ...((abiertas.data as Asistencia[]) ?? [])]) todas.set(x.id, x);
    setTrabajadores((t.data as Trabajador[]) ?? []);
    setHoy([...todas.values()].sort((x, y) => y.entrada_at.localeCompare(x.entrada_at)));
    setPerfiles((p.data as Perfil[]) ?? []);
    setCargado(true);
  }, [supabase, esAdmin]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
    const i = setInterval(() => setAhora(Date.now()), 60000);
    return () => clearInterval(i);
  }, [cargar]);
  useTiempoReal(supabase, ["asistencias", "pedidos"], cargar);

  const abiertas = useMemo(() => new Map(hoy.filter((a) => !a.salida_at).map((a) => [a.trabajador_id, a])), [hoy]);
  const activos = trabajadores.filter((t) => t.activo);
  const nombre = (id: number) => trabajadores.find((t) => t.id === id)?.nombre ?? "Trabajador";
  const presentes = activos.filter((t) => abiertas.has(t.id));
  const enPropina = presentes.filter((t) => t.participa_propinas);
  const yo = activos.find((t) => t.perfil_id === perfil.id);

  if (!cargado) return <div className="p-6 text-humo">Cargando presencia…</div>;

  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <Encabezado
        titulo="Presencia"
        texto="Cada persona marca su entrada al llegar y su salida al irse. La propina de cada orden se reparte entre quienes estuvieron mientras la orden estaba abierta."
      >
        {puedeCobrar && (<Link href="/pos/propinas" className="inline-flex rounded-xl border border-arena bg-white px-4 py-2.5 text-sm font-semibold hover:border-oro">
          Propinas del equipo
        </Link>)}
      </Encabezado>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Dato titulo="Adentro ahora" valor={presentes.length} oscuro />
        <Dato titulo="Reciben propina" valor={enPropina.length} />
        <Dato titulo="Equipo activo" valor={activos.length} />
        <Dato titulo="Marcaciones hoy" valor={hoy.length} />
      </div>

      {yo && (
        <Tarjeta className="mb-5 flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <p className="text-sm text-humo">Tu turno</p>
            <p className="text-lg font-bold">
              {abiertas.has(yo.id) ? `Adentro desde las ${hora(abiertas.get(yo.id)!.entrada_at)}` : "Todavía no has marcado entrada"}
            </p>
            {misPropinas && (
              <p className="mt-1 text-sm">
                Tus propinas de hoy <span className="font-bold text-oro-oscuro">{cop(misPropinas.total)}</span>
                <span className="text-humo">
                  {" "}
                  en {misPropinas.ordenes} órdenes{misPropinas.pagado ? `, ya te pagaron ${cop(misPropinas.pagado)}` : ""}
                </span>
              </p>
            )}
          </div>
          <Boton variante={abiertas.has(yo.id) ? "secundario" : "oro"} tamano="lg" onClick={() => setMarcando(yo)}>
            {abiertas.has(yo.id) ? "Marcar mi salida" : "Marcar mi entrada"}
          </Boton>
        </Tarjeta>
      )}

      <h2 className="mb-2 text-sm font-bold uppercase tracking-widest text-humo">Toca tu nombre para marcar</h2>
      {activos.length === 0 ? (
        <Vacio titulo="Aún no hay trabajadores" texto={esAdmin ? "Agrega al equipo abajo para que puedan marcar." : "Pide a administración que te agregue."} />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {activos.map((t) => {
            const a = abiertas.get(t.id);
            return (
              <button
                key={t.id}
                onClick={() => setMarcando(t)}
                className={`rounded-2xl border p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md ${
                  a ? "border-ok/40 bg-ok/5" : "border-arena bg-white"
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${a ? "bg-ok" : "bg-arena"}`} aria-hidden="true" />
                  <span className="font-bold">{t.nombre}</span>
                </span>
                <span className="mt-0.5 block text-xs text-humo">{t.cargo}</span>
                <span className={`mt-2 block text-sm font-semibold ${a ? "text-ok" : "text-humo"}`}>
                  {a ? `Adentro · ${duracion(minutosDesde(a.entrada_at, ahora))}` : "Afuera"}
                </span>
                {!t.participa_propinas && <span className="mt-1 block text-xs text-humo">No recibe propina</span>}
              </button>
            );
          })}
        </div>
      )}

      <div className="mb-2 mt-8 flex items-end justify-between gap-2">
        <h2 className="text-sm font-bold uppercase tracking-widest text-humo">Registro de hoy</h2>
        {esAdmin && (
          <Boton variante="fantasma" tamano="sm" onClick={() => setCorrigiendo("nueva")}>
            + Agregar turno olvidado
          </Boton>
        )}
      </div>
      {hoy.length === 0 ? (
        <Vacio titulo="Nadie ha marcado hoy" />
      ) : (
        <Tarjeta className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
              <tr>
                <th className="px-3 py-2">Persona</th>
                <th className="px-3 py-2">Entrada</th>
                <th className="px-3 py-2">Salida</th>
                <th className="px-3 py-2">Tiempo</th>
                <th className="px-3 py-2">Notas</th>
                {esAdmin && <th className="px-3 py-2" />}
              </tr>
            </thead>
            <tbody>
              {hoy.map((a) => {
                const fin = a.salida_at ? new Date(a.salida_at).getTime() : ahora;
                return (
                  <tr key={a.id} className="border-t border-arena/60">
                    <td className="px-3 py-2 font-semibold">{nombre(a.trabajador_id)}</td>
                    <td className="px-3 py-2">{hora(a.entrada_at)}</td>
                    <td className="px-3 py-2">{a.salida_at ? hora(a.salida_at) : <Insignia color="ok">Adentro</Insignia>}</td>
                    <td className="px-3 py-2">{duracion(Math.max(0, Math.floor((fin - new Date(a.entrada_at).getTime()) / 60000)))}</td>
                    <td className="px-3 py-2 text-xs text-humo">
                      {a.corregida && <Insignia color="alerta">Corregida</Insignia>} {a.salida_automatica && <Insignia>Salida automática</Insignia>}{" "}
                      {a.notas}
                    </td>
                    {esAdmin && (
                      <td className="px-3 py-2 text-right">
                        <button className="text-sm font-semibold text-oro-oscuro hover:underline" onClick={() => setCorrigiendo(a)}>
                          Corregir
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Tarjeta>
      )}

      {esAdmin && (
        <>
          <div className="mb-2 mt-8 flex items-end justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-widest text-humo">Equipo y peso en la propina</h2>
            <Boton variante="oro" tamano="sm" onClick={() => setEditando("nuevo")}>
              + Agregar trabajador
            </Boton>
          </div>
          <p className="mb-3 text-sm text-humo">
            El peso define cuánto recibe cada uno. Con peso 1 todos reciben igual. Con peso 0,5 recibe la mitad que alguien con peso 1.
          </p>
          <Tarjeta className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
                <tr>
                  <th className="px-3 py-2">Nombre</th>
                  <th className="px-3 py-2">Cargo</th>
                  <th className="px-3 py-2">Usuario del sistema</th>
                  <th className="px-3 py-2">Propina</th>
                  <th className="px-3 py-2">Estado</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {trabajadores.map((t) => {
                  const u = perfiles.find((p) => p.id === t.perfil_id);
                  return (
                    <tr key={t.id} className={`border-t border-arena/60 ${t.activo ? "" : "text-humo"}`}>
                      <td className="px-3 py-2 font-semibold">{t.nombre}</td>
                      <td className="px-3 py-2">{t.cargo}</td>
                      <td className="px-3 py-2">{u ? `${u.nombre} ${u.apellido}`.trim() : "Sin usuario"}</td>
                      <td className="px-3 py-2">{t.participa_propinas ? `Sí, peso ${Number(t.peso).toLocaleString("es-CO")}` : "No"}</td>
                      <td className="px-3 py-2">{t.activo ? <Insignia color="ok">Activo</Insignia> : <Insignia>Inactivo</Insignia>}</td>
                      <td className="px-3 py-2 text-right">
                        <button className="text-sm font-semibold text-oro-oscuro hover:underline" onClick={() => setEditando(t)}>
                          Editar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Tarjeta>
        </>
      )}

      <Marcar
        trabajador={marcando}
        adentro={!!(marcando && abiertas.has(marcando.id))}
        sinClave={!!marcando && marcando.perfil_id === perfil.id}
        alCerrar={() => setMarcando(null)}
        alMarcar={cargar}
      />
      {esAdmin && editando && (
        <EditarTrabajador
          trabajador={editando === "nuevo" ? null : editando}
          perfiles={perfiles}
          ocupados={new Set(trabajadores.filter((t) => t.perfil_id && (editando === "nuevo" || t.id !== editando.id)).map((t) => t.perfil_id!))}
          alCerrar={() => setEditando(null)}
          alGuardar={() => {
            setEditando(null);
            cargar();
          }}
        />
      )}
      {esAdmin && corrigiendo && (
        <CorregirAsistencia
          asistencia={corrigiendo === "nueva" ? null : corrigiendo}
          trabajadores={trabajadores}
          alCerrar={() => setCorrigiendo(null)}
          alGuardar={() => {
            setCorrigiendo(null);
            cargar();
          }}
        />
      )}
    </div>
  );
}

function Marcar({
  trabajador,
  adentro,
  sinClave,
  alCerrar,
  alMarcar,
}: {
  trabajador: Trabajador | null;
  adentro: boolean;
  sinClave: boolean;
  alCerrar: () => void;
  alMarcar: () => void;
}) {
  const { supabase } = usePersonal();
  const [clave, setClave] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setClave("");
    setResultado(null);
  }, [trabajador]);

  async function enviar() {
    if (!trabajador) return;
    setEnviando(true);
    const { data, error } = await supabase.rpc("marcar_asistencia", { p_trabajador_id: trabajador.id, p_clave: sinClave ? null : clave });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    const r = data as Resultado;
    if (r.error) {
      setClave("");
      return avisar(r.error, "error");
    }
    setResultado(r);
    alMarcar();
    setTimeout(alCerrar, 2500);
  }

  const tecla = (k: string) => {
    if (k === "borrar") return setClave((c) => c.slice(0, -1));
    setClave((c) => (c.length < 6 ? c + k : c));
  };

  return (
    <Modal abierto={!!trabajador} alCerrar={alCerrar} titulo={trabajador ? `${adentro ? "Salida" : "Entrada"} de ${trabajador.nombre}` : ""} ancho="max-w-sm">
      {resultado ? (
        <div className="py-6 text-center">
          <p className="text-5xl" aria-hidden="true">
            {resultado.accion === "entrada" ? "👋" : "🌙"}
          </p>
          <p className="mt-3 text-xl font-bold">
            {resultado.accion === "entrada" ? `Bienvenido ${resultado.nombre}` : `Hasta pronto ${resultado.nombre}`}
          </p>
          <p className="mt-1 text-humo">
            {resultado.accion === "entrada" ? "Entrada" : "Salida"} a las {hora(resultado.hora)}
            {resultado.entrada && ` · turno de ${duracion(Math.floor((new Date(resultado.hora!).getTime() - new Date(resultado.entrada).getTime()) / 60000))}`}
          </p>
        </div>
      ) : sinClave ? (
        <div>
          <p className="mb-4 text-sm text-humo">Estás en tu propia sesión, no necesitas clave.</p>
          <Boton variante={adentro ? "primario" : "oro"} tamano="lg" className="w-full" cargando={enviando} onClick={enviar}>
            {adentro ? "Confirmar mi salida" : "Confirmar mi entrada"}
          </Boton>
        </div>
      ) : (
        <div>
          <p className="mb-3 text-center text-sm text-humo">Escribe tu clave de presencia</p>
          <div className="mb-4 flex justify-center gap-2" aria-label={`${clave.length} números escritos`}>
            {Array.from({ length: Math.max(4, clave.length) }).map((_, i) => (
              <span key={i} className={`h-3.5 w-3.5 rounded-full ${i < clave.length ? "bg-tinta" : "bg-arena"}`} />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "borrar", "0"].map((k) => (
              <button
                key={k}
                onClick={() => tecla(k)}
                className="rounded-2xl bg-marmol py-4 text-xl font-bold transition hover:bg-arena active:scale-95"
                aria-label={k === "borrar" ? "Borrar" : k}
              >
                {k === "borrar" ? "⌫" : k}
              </button>
            ))}
            <button
              onClick={enviar}
              disabled={clave.length < 4 || enviando}
              className="rounded-2xl bg-tinta py-4 text-base font-bold text-white transition disabled:opacity-40"
            >
              {enviando ? "…" : "Listo"}
            </button>
          </div>
          <p className="mt-3 text-center text-xs text-humo">Tras 5 claves erradas se bloquea por 10 minutos.</p>
        </div>
      )}
    </Modal>
  );
}

function EditarTrabajador({
  trabajador,
  perfiles,
  ocupados,
  alCerrar,
  alGuardar,
}: {
  trabajador: Trabajador | null;
  perfiles: Perfil[];
  ocupados: Set<string>;
  alCerrar: () => void;
  alGuardar: () => void;
}) {
  const { supabase } = usePersonal();
  const [f, setF] = useState({
    nombre: trabajador?.nombre ?? "",
    cargo: trabajador?.cargo ?? "Mesero",
    perfil_id: trabajador?.perfil_id ?? "",
    participa: trabajador?.participa_propinas ?? true,
    peso: String(trabajador?.peso ?? 1),
    activo: trabajador?.activo ?? true,
    clave: "",
  });
  const [enviando, setEnviando] = useState(false);
  const nuevo = !trabajador;
  const claveValida = f.clave === "" ? !nuevo : /^\d{4,6}$/.test(f.clave);

  async function guardar() {
    setEnviando(true);
    const { error } = await supabase.rpc("guardar_trabajador", {
      p_id: trabajador?.id ?? null,
      p_nombre: f.nombre,
      p_cargo: f.cargo,
      p_perfil_id: f.perfil_id || null,
      p_participa: f.participa,
      p_peso: Number(f.peso.replace(",", ".")) || 1,
      p_activo: f.activo,
      p_clave: f.clave || null,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(nuevo ? "Trabajador agregado" : "Cambios guardados");
    alGuardar();
  }

  return (
    <Modal abierto alCerrar={alCerrar} titulo={nuevo ? "Nuevo trabajador" : `Editar a ${trabajador.nombre}`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta="Nombre" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
        <Selector etiqueta="Cargo" value={f.cargo} onChange={(e) => setF({ ...f, cargo: e.target.value })}>
          {["Mesero", "Cocina", "Sushiman", "Caja", "Barra", "Domiciliario", "Oficios varios", "Administración"].map((c) => (
            <option key={c}>{c}</option>
          ))}
          {!["Mesero", "Cocina", "Sushiman", "Caja", "Barra", "Domiciliario", "Oficios varios", "Administración"].includes(f.cargo) && <option>{f.cargo}</option>}
        </Selector>
        <Selector
          className="sm:col-span-2"
          etiqueta="Usuario del sistema, para marcar sin clave desde su sesión"
          value={f.perfil_id}
          onChange={(e) => setF({ ...f, perfil_id: e.target.value })}
        >
          <option value="">Sin usuario</option>
          {perfiles
            .filter((p) => !ocupados.has(p.id))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {`${p.nombre} ${p.apellido}`.trim()} · {p.rol}
              </option>
            ))}
        </Selector>
        <div className="flex items-center sm:col-span-2">
          <Interruptor activo={f.participa} alCambiar={(v) => setF({ ...f, participa: v })} etiqueta="Recibe parte de la propina" />
        </div>
        {f.participa && (
          <Campo
            etiqueta="Peso en el reparto"
            inputMode="decimal"
            ayuda="1 es una parte completa"
            value={f.peso}
            onChange={(e) => setF({ ...f, peso: e.target.value })}
          />
        )}
        <Campo
          etiqueta={nuevo ? "Clave de presencia" : "Nueva clave"}
          type="password"
          inputMode="numeric"
          autoComplete="new-password"
          ayuda={nuevo ? "De 4 a 6 números" : "Déjala vacía para no cambiarla"}
          value={f.clave}
          onChange={(e) => setF({ ...f, clave: e.target.value.replace(/\D/g, "").slice(0, 6) })}
        />
        {!nuevo && (
          <div className="flex items-center sm:col-span-2">
            <Interruptor activo={f.activo} alCambiar={(v) => setF({ ...f, activo: v })} etiqueta="Activo" />
          </div>
        )}
      </div>
      <Boton variante="oro" tamano="lg" className="mt-4 w-full" disabled={f.nombre.trim().length < 2 || !claveValida} cargando={enviando} onClick={guardar}>
        Guardar
      </Boton>
    </Modal>
  );
}

function CorregirAsistencia({
  asistencia,
  trabajadores,
  alCerrar,
  alGuardar,
}: {
  asistencia: Asistencia | null;
  trabajadores: Trabajador[];
  alCerrar: () => void;
  alGuardar: () => void;
}) {
  const { supabase } = usePersonal();
  const [f, setF] = useState({
    trabajador: String(asistencia?.trabajador_id ?? ""),
    entrada: aCampo(asistencia?.entrada_at ?? null),
    salida: aCampo(asistencia?.salida_at ?? null),
    motivo: "",
  });
  const [enviando, setEnviando] = useState(false);

  async function guardar() {
    setEnviando(true);
    const { error } = await supabase.rpc("corregir_asistencia", {
      p_id: asistencia?.id ?? null,
      p_trabajador_id: Number(f.trabajador),
      p_entrada: deCampo(f.entrada),
      p_salida: deCampo(f.salida),
      p_motivo: f.motivo,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Turno corregido");
    alGuardar();
  }

  return (
    <Modal abierto alCerrar={alCerrar} titulo={asistencia ? "Corregir turno" : "Agregar turno olvidado"}>
      <p className="mb-3 text-sm text-humo">La corrección queda marcada y en la auditoría con tu nombre. Cambia el reparto de propinas de ese rango.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Selector
          className="sm:col-span-2"
          etiqueta="Persona"
          value={f.trabajador}
          disabled={!!asistencia}
          onChange={(e) => setF({ ...f, trabajador: e.target.value })}
        >
          <option value="">Elige</option>
          {trabajadores.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nombre}
            </option>
          ))}
        </Selector>
        <Campo etiqueta="Entrada" type="datetime-local" value={f.entrada} onChange={(e) => setF({ ...f, entrada: e.target.value })} />
        <Campo
          etiqueta="Salida"
          type="datetime-local"
          ayuda="Vacía si sigue adentro"
          value={f.salida}
          onChange={(e) => setF({ ...f, salida: e.target.value })}
        />
        <AreaTexto className="sm:col-span-2" etiqueta="Motivo" value={f.motivo} onChange={(e) => setF({ ...f, motivo: e.target.value })} />
      </div>
      <Boton
        variante="oro"
        tamano="lg"
        className="mt-4 w-full"
        disabled={!f.trabajador || !f.entrada || f.motivo.trim().length < 4}
        cargando={enviando}
        onClick={guardar}
      >
        Guardar corrección
      </Boton>
    </Modal>
  );
}
