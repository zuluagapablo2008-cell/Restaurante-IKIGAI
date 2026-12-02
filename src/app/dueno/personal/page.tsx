"use client";

import { useCallback, useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { Boton, Campo, Insignia, Interruptor, Modal, Selector, Vacio } from "@/components/ui";
import { NOMBRE_ROL } from "@/lib/formato";
import { mensajeError } from "@/lib/supabase";
import type { Perfil, Rol } from "@/lib/tipos";

const ROLES: { id: Rol; texto: string }[] = [
  { id: "mesero", texto: "Mesero · toma pedidos y pide anulaciones" },
  { id: "cajero", texto: "Cajero · además cobra, abre y cierra caja" },
  { id: "admin", texto: "Administrador · además aprueba anulaciones y ve reportes" },
  { id: "dueno", texto: "Dueño · acceso total" },
];

export default function Personal() {
  const { supabase, perfil, esDueno } = usePersonal();
  const [lista, setLista] = useState<Perfil[]>([]);
  const [nuevo, setNuevo] = useState<{ usuario: string; nombre: string; clave: string; rol: Rol } | null>(null);
  const [clave, setClave] = useState<{ p: Perfil; clave: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    const { data } = await supabase.from("perfiles").select("*").neq("rol", "cliente").order("nombre");
    setLista((data as Perfil[]) ?? []);
  }, [supabase]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  if (!esDueno) return <div className="p-6"><Vacio titulo="Solo el dueño puede gestionar el personal" /></div>;

  async function llamar(metodo: "POST" | "PATCH", cuerpo: object) {
    const { data } = await supabase.auth.getSession();
    const r = await fetch("/api/personal", {
      method: metodo,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` },
      body: JSON.stringify(cuerpo),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? "Error");
    return j;
  }

  async function crear() {
    if (!nuevo) return;
    setEnviando(true);
    try {
      await llamar("POST", nuevo);
      avisar(`Usuario ${nuevo.usuario} creado`);
      setNuevo(null);
      cargar();
    } catch (e) {
      avisar(mensajeError(e), "error");
    }
    setEnviando(false);
  }

  async function actualizar(p: Perfil, cambios: Partial<Perfil>) {
    const { error } = await supabase.rpc("actualizar_personal", {
      p_id: p.id,
      p_nombre: cambios.nombre ?? p.nombre,
      p_rol: cambios.rol ?? p.rol,
      p_activo: cambios.activo ?? p.activo,
    });
    if (error) return avisar(mensajeError(error), "error");
    avisar("Actualizado");
    cargar();
  }

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="titulo text-4xl">Personal</h1>
          <p className="text-sm text-humo">Cada persona entra con su propio usuario y clave, así todo queda registrado a su nombre.</p>
        </div>
        <Boton variante="oro" onClick={() => setNuevo({ usuario: "", nombre: "", clave: "", rol: "mesero" })}>
          + Agregar persona
        </Boton>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-arena bg-white">
        <table className="w-full text-sm">
          <thead className="bg-marmol text-left text-xs uppercase text-humo">
            <tr>
              <th className="px-4 py-2">Nombre</th>
              <th className="px-4 py-2">Usuario</th>
              <th className="px-4 py-2">Rol</th>
              <th className="px-4 py-2">Activo</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-arena">
            {lista.map((p) => (
              <tr key={p.id} className={!p.activo ? "opacity-50" : ""}>
                <td className="px-4 py-2 font-semibold">
                  {p.nombre} {p.id === perfil.id && <Insignia color="oro">Tú</Insignia>}
                </td>
                <td className="px-4 py-2">{p.usuario}</td>
                <td className="px-4 py-2">
                  <select
                    value={p.rol}
                    disabled={p.id === perfil.id}
                    onChange={(e) => actualizar(p, { rol: e.target.value as Rol })}
                    className="rounded-lg border border-arena bg-white px-2 py-1"
                  >
                    {ROLES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {NOMBRE_ROL[r.id]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-2">
                  <Interruptor activo={p.activo} disabled={p.id === perfil.id} alCambiar={(v) => actualizar(p, { activo: v })} />
                </td>
                <td className="px-4 py-2 text-right">
                  <button className="font-semibold text-oro-oscuro" onClick={() => setClave({ p, clave: "" })}>
                    Cambiar clave
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-humo">
        Si alguien deja de trabajar en el restaurante, desactívalo. Su historial se conserva en la auditoría y los reportes.
      </p>

      <Modal abierto={!!nuevo} alCerrar={() => setNuevo(null)} titulo="Agregar persona">
        {nuevo && (
          <div className="space-y-3">
            <Campo etiqueta="Nombre" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
            <Campo
              etiqueta="Usuario para entrar"
              autoCapitalize="none"
              placeholder="laura"
              value={nuevo.usuario}
              onChange={(e) => setNuevo({ ...nuevo, usuario: e.target.value.toLowerCase().replace(/\s/g, "") })}
            />
            <Campo etiqueta="Clave" type="text" ayuda="Mínimo 6 caracteres. Entrégasela en persona." value={nuevo.clave} onChange={(e) => setNuevo({ ...nuevo, clave: e.target.value })} />
            <Selector etiqueta="Rol" value={nuevo.rol} onChange={(e) => setNuevo({ ...nuevo, rol: e.target.value as Rol })}>
              {ROLES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.texto}
                </option>
              ))}
            </Selector>
            <Boton variante="oro" tamano="lg" className="w-full" cargando={enviando} onClick={crear}>
              Crear usuario
            </Boton>
          </div>
        )}
      </Modal>

      <Modal abierto={!!clave} alCerrar={() => setClave(null)} titulo={`Nueva clave para ${clave?.p.nombre ?? ""}`}>
        {clave && (
          <div className="space-y-3">
            <Campo etiqueta="Nueva clave" type="text" value={clave.clave} onChange={(e) => setClave({ ...clave, clave: e.target.value })} />
            <Boton
              variante="oro"
              className="w-full"
              cargando={enviando}
              onClick={async () => {
                setEnviando(true);
                try {
                  await llamar("PATCH", { id: clave.p.id, clave: clave.clave });
                  avisar("Clave cambiada");
                  setClave(null);
                } catch (e) {
                  avisar(mensajeError(e), "error");
                }
                setEnviando(false);
              }}
            >
              Guardar clave
            </Boton>
          </div>
        )}
      </Modal>
    </div>
  );
}
