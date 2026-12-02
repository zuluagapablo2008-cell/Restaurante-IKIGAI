"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { BarrasHorizontales, Columnas, Indicador } from "@/components/dueno/graficas";
import { Cargando, Tarjeta } from "@/components/ui";
import { cop, fechaHora, hora, inicioDelDia, NOMBRE_CANAL } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";
import type { EnVivo, Reporte } from "@/lib/reporte";

export default function InicioDueno() {
  const { supabase, perfil } = usePersonal();
  const [vivo, setVivo] = useState<EnVivo | null>(null);
  const [hoy, setHoy] = useState<Reporte | null>(null);
  const [ayer, setAyer] = useState<Reporte | null>(null);

  const cargar = useCallback(async () => {
    const ini = inicioDelDia();
    const fin = inicioDelDia(new Date(), 1);
    const iniAyer = inicioDelDia(new Date(), -1);
    const [v, h, a] = await Promise.all([
      supabase.rpc("en_vivo"),
      supabase.rpc("reporte", { p_desde: ini.toISOString(), p_hasta: fin.toISOString() }),
      supabase.rpc("reporte", { p_desde: iniAyer.toISOString(), p_hasta: ini.toISOString() }),
    ]);
    setVivo(v.data as EnVivo);
    setHoy(h.data as Reporte);
    setAyer(a.data as Reporte);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["pedidos", "solicitudes", "cajas"], cargar);

  if (!vivo || !hoy) return <Cargando />;

  const r = hoy.resumen;
  const variacion = ayer && ayer.resumen.ventas ? Math.round(((r.ventas - ayer.resumen.ventas) / ayer.resumen.ventas) * 100) : null;
  const horas = Array.from({ length: 13 }, (_, i) => i + 11).map((h) => {
    const f = hoy.por_hora.find((x) => x.hora === h);
    return { etiqueta: `${h > 12 ? h - 12 : h}${h >= 12 ? "pm" : "am"}`, valor: f?.ventas ?? 0, detalle: `${f?.pedidos ?? 0} pedidos` };
  });
  const cajasConDiferencia = hoy.cajas.filter((c) => c.diferencia);
  const saludo = new Date().getHours() < 12 ? "Buenos días" : new Date().getHours() < 19 ? "Buenas tardes" : "Buenas noches";

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <p className="text-sm text-humo">{saludo}, {perfil.nombre.split(" ")[0]}</p>
      <h1 className="titulo mb-5 text-4xl">Hoy en Ikigai</h1>

      {(vivo.solicitudes_pendientes > 0 || cajasConDiferencia.length > 0) && (
        <div className="mb-5 space-y-2">
          {vivo.solicitudes_pendientes > 0 && (
            <Link href="/dueno/aprobaciones" className="flex items-center justify-between rounded-2xl bg-alerta px-4 py-3 text-white">
              <span className="font-semibold">
                {vivo.solicitudes_pendientes} anulación(es) o descuento(s) esperan tu aprobación
              </span>
              <span>Revisar →</span>
            </Link>
          )}
          {cajasConDiferencia.map((c) => (
            <div key={c.id} className="rounded-2xl border border-peligro/30 bg-peligro/5 px-4 py-3 text-sm text-peligro">
              Caja #{c.id} cerrada por {c.cerrada_por} con diferencia de <b>{cop(c.diferencia)}</b>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Indicador
          titulo="Ventas de hoy"
          valor={cop(r.ventas)}
          detalle={variacion === null ? "Sin ventas ayer para comparar" : `${variacion >= 0 ? "+" : ""}${variacion}% frente a ayer`}
        />
        <Indicador titulo="Pedidos" valor={String(r.pedidos)} detalle={`Ticket promedio ${cop(r.ticket_promedio)}`} />
        <Indicador titulo="Propinas" valor={cop(r.propinas)} detalle="Para repartir a meseros" />
        <Indicador titulo="En mesas ahora" valor={cop(vivo.valor_en_mesas)} detalle={`${vivo.mesas_ocupadas} de ${vivo.mesas_total} mesas ocupadas`} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Tarjeta className="lg:col-span-2">
          <h2 className="font-bold">Ventas por hora</h2>
          <p className="mb-4 text-xs text-humo">Hoy, por la hora en que se cobró cada cuenta</p>
          <Columnas datos={horas} formato={cop} />
        </Tarjeta>
        <Tarjeta>
          <h2 className="mb-3 font-bold">En vivo</h2>
          <ul className="space-y-3 text-sm">
            <li className="flex justify-between">
              <span className="text-humo">Cuentas abiertas</span>
              <b>{vivo.pedidos_abiertos}</b>
            </li>
            <li className="flex justify-between">
              <span className="text-humo">Pedidos app sin confirmar</span>
              <b className={vivo.pedidos_app_pendientes ? "text-alerta" : ""}>{vivo.pedidos_app_pendientes}</b>
            </li>
            <li className="flex justify-between">
              <span className="text-humo">Caja</span>
              <b>{vivo.caja ? `Abierta desde ${hora(vivo.caja.abierta_at)}` : "Cerrada"}</b>
            </li>
            {vivo.caja && (
              <>
                <li className="flex justify-between">
                  <span className="text-humo">Abrió</span>
                  <b>{vivo.caja.abierta_por}</b>
                </li>
                <li className="flex justify-between">
                  <span className="text-humo">Efectivo que debe haber</span>
                  <b>{cop(vivo.caja.efectivo)}</b>
                </li>
                <li className="flex justify-between">
                  <span className="text-humo">Recaudado en esta caja</span>
                  <b>{cop(vivo.caja.recaudado)}</b>
                </li>
              </>
            )}
          </ul>
        </Tarjeta>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Tarjeta>
          <h2 className="mb-3 font-bold">Lo más vendido hoy</h2>
          <BarrasHorizontales
            limite={6}
            formato={cop}
            datos={hoy.productos.map((p) => ({
              etiqueta: `${p.producto}${p.variante && p.variante !== "Entero" ? ` · ${p.variante}` : ""}`,
              valor: p.ventas,
              detalle: `${p.cantidad} unidades`,
            }))}
          />
        </Tarjeta>
        <Tarjeta>
          <h2 className="mb-3 font-bold">Por canal</h2>
          <BarrasHorizontales
            formato={cop}
            datos={hoy.por_canal.map((c) => ({ etiqueta: NOMBRE_CANAL[c.canal], valor: c.ventas, detalle: `${c.pedidos} pedidos` }))}
          />
        </Tarjeta>
        <Tarjeta>
          <h2 className="mb-3 font-bold">Meseros hoy</h2>
          <BarrasHorizontales
            formato={cop}
            datos={hoy.por_mesero.map((m) => ({ etiqueta: m.mesero, valor: m.ventas, detalle: `${m.pedidos} cuentas · propinas ${cop(m.propinas)}` }))}
          />
        </Tarjeta>
      </div>

      {hoy.anulaciones.length > 0 && (
        <Tarjeta className="mt-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold">Anulaciones de hoy</h2>
            <Link href="/dueno/reportes" className="text-sm font-semibold text-oro-oscuro">
              Ver reporte
            </Link>
          </div>
          <ul className="divide-y divide-arena text-sm">
            {hoy.anulaciones.slice(0, 6).map((a, i) => (
              <li key={i} className="flex justify-between gap-3 py-2">
                <span>
                  <b>{a.cantidad} × {a.producto}</b> · {a.mesa ?? NOMBRE_CANAL[a.canal]} · {a.motivo}
                  <span className="block text-xs text-humo">
                    {fechaHora(a.fecha)} · mesero {a.mesero ?? "?"} · aprobó {a.aprobado_por ?? "?"}
                    {a.ya_en_cocina ? " · ya estaba en cocina" : ""}
                  </span>
                </span>
                <span className="font-semibold">{cop(a.valor)}</span>
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}
    </div>
  );
}
