"use client";

import { useCallback, useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { Boton, Cargando, Insignia } from "@/components/ui";
import { cop, fechaHora, NOMBRE_METODO } from "@/lib/formato";
import type { Auditoria, MetodoPago } from "@/lib/tipos";

const ACCIONES: Record<string, { texto: string; color: "gris" | "oro" | "ok" | "alerta" | "peligro" }> = {
  abrir_pedido: { texto: "Abrió cuenta", color: "gris" },
  enviar_cocina: { texto: "Envió a cocina", color: "gris" },
  mover_mesa: { texto: "Cambió de mesa", color: "gris" },
  cambiar_estado: { texto: "Cambió estado", color: "gris" },
  reimprimir_comanda: { texto: "Reimprimió comanda", color: "alerta" },
  solicitar_anulacion_item: { texto: "Pidió anular producto", color: "alerta" },
  solicitar_anulacion_pedido: { texto: "Pidió anular cuenta", color: "alerta" },
  solicitar_descuento: { texto: "Pidió descuento", color: "alerta" },
  anular_pedido_vacio: { texto: "Cerró cuenta vacía", color: "gris" },
  aprobar_solicitud: { texto: "Aprobó", color: "peligro" },
  rechazar_solicitud: { texto: "Rechazó", color: "ok" },
  abrir_caja: { texto: "Abrió caja", color: "oro" },
  cerrar_caja: { texto: "Cerró caja", color: "oro" },
  cobrar: { texto: "Cobró", color: "ok" },
  pedido_app: { texto: "Pedido desde la app", color: "gris" },
  aceptar_pedido_app: { texto: "Aceptó pedido app", color: "gris" },
  rechazar_pedido_app: { texto: "Rechazó pedido app", color: "alerta" },
  cliente_cancela: { texto: "Cliente canceló", color: "gris" },
  crear_producto: { texto: "Creó producto", color: "oro" },
  cambiar_precio: { texto: "Cambió precio", color: "peligro" },
  disponibilidad_producto: { texto: "Cambió disponibilidad", color: "gris" },
  actualizar_personal: { texto: "Cambió personal", color: "peligro" },
  cambiar_clave_personal: { texto: "Cambió clave", color: "alerta" },
};

const FILTROS = [
  { id: "", texto: "Todo" },
  { id: "control", texto: "Anulaciones y descuentos" },
  { id: "caja", texto: "Caja y cobros" },
  { id: "carta", texto: "Precios y carta" },
  { id: "personal", texto: "Personal" },
];

const GRUPOS: Record<string, string[]> = {
  control: ["solicitar_anulacion_item", "solicitar_anulacion_pedido", "solicitar_descuento", "aprobar_solicitud", "rechazar_solicitud", "anular_pedido_vacio", "reimprimir_comanda"],
  caja: ["abrir_caja", "cerrar_caja", "cobrar"],
  carta: ["crear_producto", "cambiar_precio", "disponibilidad_producto"],
  personal: ["actualizar_personal"],
};

function describir(a: Auditoria) {
  const d = a.detalle as Record<string, unknown>;
  const n = (k: string) => (typeof d[k] === "number" ? cop(d[k] as number) : "");
  switch (a.accion) {
    case "enviar_cocina":
      return ((d.items as { cantidad: number; nombre: string }[]) ?? []).map((i) => `${i.cantidad} ${i.nombre}`).join(", ");
    case "solicitar_anulacion_item":
      return `${d.cantidad} × ${d.producto} · ${n("valor")} · ${d.motivo}${d.ya_en_cocina ? " · ya en cocina" : ""}`;
    case "solicitar_anulacion_pedido":
      return `Cuenta de ${n("valor")} · ${d.motivo}`;
    case "solicitar_descuento":
      return `${n("monto")} · ${d.motivo}`;
    case "aprobar_solicitud":
    case "rechazar_solicitud":
      return `${d.tipo === "descuento" ? "Descuento" : d.tipo === "anular_pedido" ? "Anular cuenta" : "Anular producto"} · ${d.motivo}${d.nota ? ` · nota: ${d.nota}` : ""}`;
    case "cobrar":
      return `${n("total")}${d.propina ? ` con propina ${n("propina")}` : ""} · ${((d.pagos as { metodo: MetodoPago; monto: number }[]) ?? [])
        .map((p) => `${NOMBRE_METODO[p.metodo]} ${cop(p.monto)}`)
        .join(" + ")}`;
    case "abrir_caja":
      return `Base ${n("base")}`;
    case "cerrar_caja":
      return `Esperado ${n("esperado")} · contado ${n("contado")} · diferencia ${n("diferencia")}`;
    case "cambiar_precio":
      return `${d.producto}: ${n("antes")} → ${n("despues")}`;
    case "disponibilidad_producto":
      return `${d.producto}: ${d.activo ? "visible" : "oculto"}${d.agotado ? " · agotado" : ""}`;
    case "mover_mesa":
      return `${d.desde} → ${d.hacia}`;
    case "abrir_pedido":
      return String(d.mesa ?? "");
    case "rechazar_pedido_app":
      return String(d.motivo ?? "");
    case "actualizar_personal": {
      const an = d.antes as Record<string, unknown>;
      const de = d.despues as Record<string, unknown>;
      return `${d.usuario}: ${an?.rol} → ${de?.rol}${an?.activo !== de?.activo ? (de?.activo ? " · activado" : " · desactivado") : ""}`;
    }
    case "crear_producto":
      return `${d.producto} · ${n("precio")}`;
    default:
      return "";
  }
}

export default function PaginaAuditoria() {
  const { supabase } = usePersonal();
  const [eventos, setEventos] = useState<Auditoria[]>([]);
  const [filtro, setFiltro] = useState("");
  const [pagina, setPagina] = useState(0);
  const [hayMas, setHayMas] = useState(false);
  const [cargando, setCargando] = useState(true);
  const TAM = 100;

  const cargar = useCallback(
    async (pag: number) => {
      setCargando(true);
      let q = supabase.from("auditoria").select("*").order("id", { ascending: false }).range(pag * TAM, pag * TAM + TAM);
      if (filtro) q = q.in("accion", GRUPOS[filtro]);
      const { data } = await q;
      const lista = (data as Auditoria[]) ?? [];
      setHayMas(lista.length > TAM);
      setEventos((prev) => (pag === 0 ? lista.slice(0, TAM) : [...prev, ...lista.slice(0, TAM)]));
      setCargando(false);
    },
    [supabase, filtro],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPagina(0);
    cargar(0);
  }, [cargar]);

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <h1 className="titulo text-4xl">Auditoría</h1>
      <p className="mb-4 text-sm text-humo">
        Registro de todo lo que pasa en el sistema. Nadie, ni siquiera tú, puede borrarlo o cambiarlo.
      </p>
      <div className="mb-4 flex flex-wrap gap-2">
        {FILTROS.map((f) => (
          <button
            key={f.id}
            onClick={() => setFiltro(f.id)}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${filtro === f.id ? "bg-tinta text-white" : "bg-white"}`}
          >
            {f.texto}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto rounded-2xl border border-arena bg-white">
        <table className="w-full text-sm">
          <thead className="bg-marmol text-left text-xs uppercase text-humo">
            <tr>
              <th className="px-4 py-2">Cuándo</th>
              <th className="px-4 py-2">Quién</th>
              <th className="px-4 py-2">Qué</th>
              <th className="px-4 py-2">Detalle</th>
              <th className="px-4 py-2">Pedido</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-arena">
            {eventos.map((a) => {
              const acc = ACCIONES[a.accion] ?? { texto: a.accion, color: "gris" as const };
              return (
                <tr key={a.id}>
                  <td className="whitespace-nowrap px-4 py-2">{fechaHora(a.created_at)}</td>
                  <td className="whitespace-nowrap px-4 py-2">
                    {a.actor_nombre || "Cliente"}
                    <span className="block text-xs text-humo">{a.actor_rol}</span>
                  </td>
                  <td className="px-4 py-2">
                    <Insignia color={acc.color}>{acc.texto}</Insignia>
                  </td>
                  <td className="px-4 py-2 text-humo">{describir(a)}</td>
                  <td className="px-4 py-2">{a.pedido_id ? `#${a.pedido_id}` : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {cargando && <Cargando />}
      </div>
      {hayMas && !cargando && (
        <Boton
          variante="secundario"
          className="mt-4 w-full"
          onClick={() => {
            setPagina(pagina + 1);
            cargar(pagina + 1);
          }}
        >
          Ver más
        </Boton>
      )}
    </div>
  );
}
