"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { BarrasHorizontales, Columnas, Indicador } from "@/components/dueno/graficas";
import { Boton, Cargando, Insignia, Tarjeta } from "@/components/ui";
import { cop, DIAS_SEMANA, desdeFechaISO, duracion, fechaCorta, fechaHora, fechaISO, inicioDelDia, NOMBRE_CANAL, NOMBRE_METODO } from "@/lib/formato";
import { descargarExcel } from "@/lib/excel";
import type { Reporte } from "@/lib/reporte";
import type { Mesa, Pedido, Perfil } from "@/lib/tipos";

type Rango = "hoy" | "ayer" | "7" | "30" | "mes" | "mes_pasado" | "otro";

function calcularRango(r: Rango, desde: string, hasta: string): [Date, Date] {
  const hoy = inicioDelDia();
  const manana = inicioDelDia(new Date(), 1);
  switch (r) {
    case "hoy":
      return [hoy, manana];
    case "ayer":
      return [inicioDelDia(new Date(), -1), hoy];
    case "7":
      return [inicioDelDia(new Date(), -6), manana];
    case "30":
      return [inicioDelDia(new Date(), -29), manana];
    case "mes": {
      const iso = fechaISO(new Date());
      return [desdeFechaISO(`${iso.slice(0, 7)}-01`), manana];
    }
    case "mes_pasado": {
      const iso = fechaISO(new Date());
      const [y, m] = iso.split("-").map(Number);
      const py = m === 1 ? y - 1 : y;
      const pm = m === 1 ? 12 : m - 1;
      return [desdeFechaISO(`${py}-${String(pm).padStart(2, "0")}-01`), desdeFechaISO(`${iso.slice(0, 7)}-01`)];
    }
    default: {
      const d = desdeFechaISO(desde);
      const h = desdeFechaISO(hasta);
      h.setDate(h.getDate() + 1);
      return [d, h];
    }
  }
}

const RANGOS: { id: Rango; texto: string }[] = [
  { id: "hoy", texto: "Hoy" },
  { id: "ayer", texto: "Ayer" },
  { id: "7", texto: "7 días" },
  { id: "30", texto: "30 días" },
  { id: "mes", texto: "Este mes" },
  { id: "mes_pasado", texto: "Mes pasado" },
  { id: "otro", texto: "Elegir fechas" },
];

export default function Reportes() {
  const { supabase } = usePersonal();
  const [rango, setRango] = useState<Rango>("7");
  const [desde, setDesde] = useState(() => fechaISO(inicioDelDia(new Date(), -6)));
  const [hasta, setHasta] = useState(() => fechaISO(new Date()));
  const [r, setR] = useState<Reporte | null>(null);
  const [cargando, setCargando] = useState(true);
  const [exportando, setExportando] = useState(false);
  const [verTodosProductos, setVerTodosProductos] = useState(false);

  const [ini, fin] = useMemo(() => calcularRango(rango, desde, hasta), [rango, desde, hasta]);

  const cargar = useCallback(async () => {
    setCargando(true);
    const { data, error } = await supabase.rpc("reporte", { p_desde: ini.toISOString(), p_hasta: fin.toISOString() });
    if (error) avisar(error.message, "error");
    setR(data as Reporte);
    setCargando(false);
  }, [supabase, ini, fin]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  async function exportar() {
    if (!r) return;
    setExportando(true);
    const [p, m, pe] = await Promise.all([
      supabase.from("pedidos").select("*").eq("estado", "cerrado").gte("cerrado_at", ini.toISOString()).lt("cerrado_at", fin.toISOString()).order("cerrado_at").limit(10000),
      supabase.from("mesas").select("*"),
      supabase.from("perfiles").select("*").neq("rol", "cliente"),
    ]);
    const mesas = Object.fromEntries(((m.data as Mesa[]) ?? []).map((x) => [x.id, x.nombre]));
    const personas = Object.fromEntries(((pe.data as Perfil[]) ?? []).map((x) => [x.id, x.nombre]));
    const pedidos = ((p.data as Pedido[]) ?? []).map((x) => ({ ...x, mesa: mesas[x.mesa_id ?? 0], mesero: personas[x.mesero_id ?? ""] }));
    await descargarExcel(r, pedidos, `ikigai-reporte-${fechaISO(ini)}-a-${fechaISO(new Date(fin.getTime() - 1))}.xlsx`);
    setExportando(false);
  }

  const diasSemana = r
    ? [1, 2, 3, 4, 5, 6, 7].map((d) => {
        const f = r.por_dia_semana.find((x) => x.dia === d);
        return { etiqueta: DIAS_SEMANA[d].slice(0, 3), valor: f?.ventas ?? 0, detalle: `${f?.pedidos ?? 0} pedidos` };
      })
    : [];
  const horas = r
    ? Array.from({ length: 24 }, (_, h) => h)
        .filter((h) => h >= 10 || r.por_hora.some((x) => x.hora === h))
        .map((h) => {
          const f = r.por_hora.find((x) => x.hora === h);
          return { etiqueta: `${h}h`, valor: f?.ventas ?? 0, detalle: `${f?.pedidos ?? 0} pedidos` };
        })
    : [];
  const productosOrdenados = r ? [...r.productos].sort((a, b) => b.ventas - a.ventas) : [];

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="titulo text-4xl">Reportes</h1>
          <p className="text-sm text-humo">
            Del {fechaCorta(ini)} al {fechaCorta(new Date(fin.getTime() - 1))}. Las ventas cuentan el día en que se cobró la cuenta.
          </p>
        </div>
        <Boton variante="oro" cargando={exportando} disabled={!r} onClick={exportar}>
          Descargar Excel
        </Boton>
      </div>

      <div className="sin-barra mb-5 flex flex-wrap items-center gap-2">
        {RANGOS.map((x) => (
          <button
            key={x.id}
            onClick={() => setRango(x.id)}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${rango === x.id ? "bg-tinta text-white" : "bg-white text-carbon"}`}
          >
            {x.texto}
          </button>
        ))}
        {rango === "otro" && (
          <div className="flex items-center gap-2">
            <input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} className="rounded-xl border border-arena bg-white px-3 py-2 text-sm" />
            <span className="text-sm text-humo">a</span>
            <input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} className="rounded-xl border border-arena bg-white px-3 py-2 text-sm" />
          </div>
        )}
      </div>

      {cargando || !r ? (
        <Cargando />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Indicador titulo="Ventas" valor={cop(r.resumen.ventas)} detalle={`${r.resumen.pedidos} pedidos cobrados`} />
            <Indicador titulo="Ticket promedio" valor={cop(r.resumen.ticket_promedio)} detalle={r.resumen.promedio_por_persona ? `${cop(r.resumen.promedio_por_persona)} por persona` : undefined} />
            <Indicador titulo="Propinas" valor={cop(r.resumen.propinas)} />
            <Indicador titulo="Total recaudado" valor={cop(r.resumen.total_recaudado)} detalle="Ventas, domicilios y propinas" />
            <Indicador titulo="Impuesto al consumo" valor={cop(r.resumen.impuesto_consumo)} detalle={`Base ${cop(r.resumen.ventas_sin_impuesto)}`} />
            <Indicador titulo="Descuentos" valor={cop(r.resumen.descuentos)} detalle={`${r.descuentos.length} pedidos`} />
            <Indicador
              titulo="Anulado"
              valor={cop(r.anulaciones.reduce((a, x) => a + x.valor, 0))}
              detalle={`${r.anulaciones.length} productos anulados`}
              alerta={r.anulaciones.length > 0}
            />
            <Indicador
              titulo="Tiempo en mesa"
              valor={r.resumen.minutos_promedio_mesa ? duracion(r.resumen.minutos_promedio_mesa) : "Sin datos"}
              detalle={r.resumen.personas ? `${r.resumen.personas} personas atendidas` : undefined}
            />
          </div>

          <Tarjeta>
            <h2 className="font-bold">Ventas por día</h2>
            <p className="mb-4 text-xs text-humo">Pasa el cursor sobre una barra para ver el detalle</p>
            <Columnas
              datos={r.por_dia.map((d) => ({ etiqueta: fechaCorta(d.fecha), valor: d.ventas, detalle: `${d.pedidos} pedidos · propinas ${cop(d.propinas)}` }))}
              formato={cop}
            />
          </Tarjeta>

          <div className="grid gap-4 lg:grid-cols-2">
            <Tarjeta>
              <h2 className="mb-4 font-bold">Horas más fuertes</h2>
              <Columnas datos={horas} formato={cop} alto={170} />
            </Tarjeta>
            <Tarjeta>
              <h2 className="mb-4 font-bold">Días de la semana</h2>
              <Columnas datos={diasSemana} formato={cop} alto={170} />
            </Tarjeta>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Tarjeta>
              <h2 className="mb-3 font-bold">Canales</h2>
              <BarrasHorizontales
                formato={cop}
                datos={r.por_canal.map((c) => ({ etiqueta: NOMBRE_CANAL[c.canal], valor: c.ventas, detalle: `${c.pedidos} pedidos · ticket ${cop(c.ticket_promedio)}` }))}
              />
            </Tarjeta>
            <Tarjeta>
              <h2 className="mb-3 font-bold">Métodos de pago</h2>
              <BarrasHorizontales formato={cop} datos={r.por_metodo.map((m) => ({ etiqueta: NOMBRE_METODO[m.metodo], valor: m.monto, detalle: `${m.pagos} pagos` }))} />
            </Tarjeta>
            <Tarjeta>
              <h2 className="mb-3 font-bold">Categorías</h2>
              <BarrasHorizontales formato={cop} datos={r.por_categoria.map((c) => ({ etiqueta: c.categoria, valor: c.ventas, detalle: `${c.cantidad} unidades` }))} />
            </Tarjeta>
          </div>

          <Tabla
            titulo="Productos"
            subtitulo={`${productosOrdenados.length} productos vendidos`}
            columnas={["Producto", "Categoría", "Unidades", "Ventas"]}
            filas={(verTodosProductos ? productosOrdenados : productosOrdenados.slice(0, 15)).map((p) => [
              `${p.producto}${p.variante && p.variante !== "Entero" ? ` · ${p.variante}` : ""}`,
              p.categoria ?? "",
              p.cantidad,
              cop(p.ventas),
            ])}
            pie={
              productosOrdenados.length > 15 && (
                <button className="text-sm font-semibold text-oro-oscuro" onClick={() => setVerTodosProductos((v) => !v)}>
                  {verTodosProductos ? "Ver solo los 15 primeros" : `Ver los ${productosOrdenados.length}, incluidos los que menos se venden`}
                </button>
              )
            }
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <Tabla
              titulo="Meseros"
              columnas={["Mesero", "Cuentas", "Ventas", "Propinas"]}
              filas={r.por_mesero.map((m) => [m.mesero, m.pedidos, cop(m.ventas), cop(m.propinas)])}
            />
            <Tabla
              titulo="Mesas"
              columnas={["Mesa", "Cuentas", "Ventas", "Tiempo promedio"]}
              filas={r.por_mesa.map((m) => [m.mesa, m.pedidos, cop(m.ventas), duracion(m.minutos_promedio ?? 0)])}
            />
          </div>

          <Tabla
            titulo="Control de anulaciones"
            subtitulo="Cada producto anulado, quién lo pidió y quién lo aprobó"
            columnas={["Fecha", "Dónde", "Producto", "Valor", "Motivo", "Mesero", "Aprobó"]}
            filas={r.anulaciones.map((a) => [
              fechaHora(a.fecha),
              a.mesa ?? NOMBRE_CANAL[a.canal],
              `${a.cantidad} × ${a.producto}${a.ya_en_cocina ? " · en cocina" : ""}`,
              cop(a.valor),
              a.motivo ?? "",
              a.mesero ?? "",
              a.aprobado_por ?? "",
            ])}
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <Tabla
              titulo="Solicitudes por persona"
              subtitulo="Quién pide más anulaciones y descuentos"
              columnas={["Persona", "Total", "Aprobadas", "Rechazadas", "Descuentos"]}
              filas={r.solicitudes_por_usuario.map((s) => [s.usuario, s.total, s.aprobadas, s.rechazadas, s.descuentos])}
            />
            <Tabla
              titulo="Cierres de caja"
              columnas={["Caja", "Cerró", "Recaudado", "Diferencia"]}
              filas={r.cajas.map((c) => [
                `#${c.id} · ${fechaCorta(c.abierta_at)}`,
                c.cerrada_por ?? "Abierta",
                cop(c.resumen?.total_recaudado),
                c.diferencia === null ? "" : <span className={c.diferencia ? "font-semibold text-peligro" : "text-ok"}>{cop(c.diferencia)}</span>,
              ])}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Tabla
              titulo="Mejores clientes de la app"
              columnas={["Cliente", "Teléfono", "Pedidos", "Ventas"]}
              filas={r.clientes_app.slice(0, 15).map((c) => [c.cliente, c.telefono, c.pedidos, cop(c.ventas)])}
            />
            <Tarjeta>
              <h2 className="mb-3 font-bold">App de domicilios</h2>
              <ul className="space-y-2 text-sm">
                <li className="flex justify-between">
                  <span className="text-humo">Minutos promedio para aceptar</span>
                  <b>{r.resumen.minutos_promedio_aceptar_app ?? "Sin datos"}</b>
                </li>
                <li className="flex justify-between">
                  <span className="text-humo">Minutos promedio hasta entregar</span>
                  <b>{r.resumen.minutos_promedio_entrega_app ?? "Sin datos"}</b>
                </li>
                <li className="flex justify-between">
                  <span className="text-humo">Pedidos rechazados</span>
                  <b>{r.pedidos_app_perdidos.rechazados}</b>
                </li>
                <li className="flex justify-between">
                  <span className="text-humo">Cancelados por el cliente</span>
                  <b>{r.pedidos_app_perdidos.cancelados_cliente}</b>
                </li>
                <li className="flex justify-between">
                  <span className="text-humo">Valor de pedidos perdidos</span>
                  <b>{cop(r.pedidos_app_perdidos.valor)}</b>
                </li>
                <li className="flex justify-between">
                  <span className="text-humo">Cobrado en domicilios</span>
                  <b>{cop(r.resumen.domicilios)}</b>
                </li>
              </ul>
              {r.pedidos_app_perdidos.rechazados > 0 && (
                <div className="mt-3">
                  <Insignia color="alerta">Revisa por qué se están rechazando pedidos</Insignia>
                </div>
              )}
            </Tarjeta>
          </div>
        </div>
      )}
    </div>
  );
}

function Tabla({
  titulo,
  subtitulo,
  columnas,
  filas,
  pie,
}: {
  titulo: string;
  subtitulo?: string;
  columnas: string[];
  filas: ReactNode[][];
  pie?: ReactNode;
}) {
  return (
    <Tarjeta className="overflow-hidden p-0">
      <div className="p-4 pb-2">
        <h2 className="font-bold">{titulo}</h2>
        {subtitulo && <p className="text-xs text-humo">{subtitulo}</p>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-marmol text-left text-xs uppercase text-humo">
            <tr>
              {columnas.map((c) => (
                <th key={c} className="whitespace-nowrap px-4 py-2">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-arena">
            {filas.map((f, i) => (
              <tr key={i}>
                {f.map((c, j) => (
                  <td key={j} className="px-4 py-2">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
            {!filas.length && (
              <tr>
                <td colSpan={columnas.length} className="px-4 py-6 text-center text-humo">
                  Sin datos en este rango
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {pie && <div className="border-t border-arena p-3 text-center">{pie}</div>}
    </Tarjeta>
  );
}
