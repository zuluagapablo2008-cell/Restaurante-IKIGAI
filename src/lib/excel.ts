"use client";

import { DIAS_SEMANA, NOMBRE_CANAL, NOMBRE_METODO, ZONA_HORARIA } from "./formato";
import type { Reporte } from "./reporte";
import type { Pedido } from "./tipos";

type Fila = Record<string, string | number | null | undefined>;

function fecha(f: string | null | undefined) {
  if (!f) return "";
  return new Date(f).toLocaleString("es-CO", { timeZone: ZONA_HORARIA });
}

export async function descargarExcel(
  r: Reporte,
  pedidos: (Pedido & { mesa?: string; mesero?: string })[],
  nombreArchivo: string,
) {
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  libro.creator = "Ikigai";
  libro.created = new Date();

  function hoja(nombre: string, filas: Fila[], moneda: string[] = []) {
    const h = libro.addWorksheet(nombre);
    if (!filas.length) {
      h.addRow(["Sin datos en este rango"]);
      return;
    }
    const columnas = Object.keys(filas[0]);
    h.columns = columnas.map((c) => ({
      header: c,
      key: c,
      width: Math.min(45, Math.max(12, c.length + 2, ...filas.map((f) => String(f[c] ?? "").length + 2))),
    }));
    filas.forEach((f) => h.addRow(f));
    const enc = h.getRow(1);
    enc.font = { bold: true, color: { argb: "FFFFFFFF" } };
    enc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF141414" } };
    h.views = [{ state: "frozen", ySplit: 1 }];
    for (const c of moneda) {
      const col = h.getColumn(c);
      col.numFmt = '"$"#,##0';
    }
  }

  const s = r.resumen;
  hoja(
    "Resumen",
    [
      { Indicador: "Desde", Valor: fecha(r.desde) },
      { Indicador: "Hasta", Valor: fecha(r.hasta) },
      { Indicador: "Pedidos cobrados", Valor: s.pedidos },
      { Indicador: "Ventas", Valor: s.ventas },
      { Indicador: "Ventas sin impuesto al consumo", Valor: s.ventas_sin_impuesto },
      { Indicador: "Impuesto al consumo", Valor: s.impuesto_consumo },
      { Indicador: "Propinas", Valor: s.propinas },
      { Indicador: "Domicilios", Valor: s.domicilios },
      { Indicador: "Descuentos", Valor: s.descuentos },
      { Indicador: "Total recaudado", Valor: s.total_recaudado },
      { Indicador: "Ticket promedio", Valor: s.ticket_promedio },
      { Indicador: "Personas atendidas", Valor: s.personas },
      { Indicador: "Promedio por persona", Valor: s.promedio_por_persona },
      { Indicador: "Minutos promedio en mesa", Valor: s.minutos_promedio_mesa },
      { Indicador: "Minutos promedio para aceptar pedido app", Valor: s.minutos_promedio_aceptar_app },
      { Indicador: "Minutos promedio de entrega app", Valor: s.minutos_promedio_entrega_app },
      { Indicador: "Pedidos app rechazados", Valor: r.pedidos_app_perdidos.rechazados },
      { Indicador: "Pedidos app cancelados por el cliente", Valor: r.pedidos_app_perdidos.cancelados_cliente },
    ],
  );
  hoja("Por día", r.por_dia.map((d) => ({ Fecha: d.fecha, Pedidos: d.pedidos, Ventas: d.ventas, Propinas: d.propinas })), ["Ventas", "Propinas"]);
  hoja("Por hora", r.por_hora.map((d) => ({ Hora: `${d.hora}:00`, Pedidos: d.pedidos, Ventas: d.ventas })), ["Ventas"]);
  hoja("Día de la semana", r.por_dia_semana.map((d) => ({ Día: DIAS_SEMANA[d.dia], Pedidos: d.pedidos, Ventas: d.ventas })), ["Ventas"]);
  hoja(
    "Canales",
    r.por_canal.map((d) => ({ Canal: NOMBRE_CANAL[d.canal], Pedidos: d.pedidos, Ventas: d.ventas, "Ticket promedio": d.ticket_promedio })),
    ["Ventas", "Ticket promedio"],
  );
  hoja("Métodos de pago", r.por_metodo.map((d) => ({ Método: NOMBRE_METODO[d.metodo], Pagos: d.pagos, Monto: d.monto })), ["Monto"]);
  hoja(
    "Meseros",
    r.por_mesero.map((d) => ({ Mesero: d.mesero, Cuentas: d.pedidos, Ventas: d.ventas, Propinas: d.propinas, "Ticket promedio": d.ticket_promedio })),
    ["Ventas", "Propinas", "Ticket promedio"],
  );
  hoja("Mesas", r.por_mesa.map((d) => ({ Mesa: d.mesa, Cuentas: d.pedidos, Ventas: d.ventas, "Minutos promedio": d.minutos_promedio })), ["Ventas"]);
  hoja(
    "Productos",
    r.productos.map((d) => ({ Producto: d.producto, Variante: d.variante ?? "", Categoría: d.categoria ?? "", Cantidad: d.cantidad, Ventas: d.ventas })),
    ["Ventas"],
  );
  hoja("Categorías", r.por_categoria.map((d) => ({ Categoría: d.categoria, Cantidad: d.cantidad, Ventas: d.ventas })), ["Ventas"]);
  hoja(
    "Anulaciones",
    r.anulaciones.map((a) => ({
      Fecha: fecha(a.fecha),
      Pedido: a.pedido_id,
      Dónde: a.mesa ?? NOMBRE_CANAL[a.canal],
      Producto: a.producto,
      Variante: a.variante ?? "",
      Cantidad: a.cantidad,
      Valor: a.valor,
      Motivo: a.motivo ?? "",
      "Ya en cocina": a.ya_en_cocina ? "Sí" : "No",
      Mesero: a.mesero ?? "",
      "Aprobó": a.aprobado_por ?? "",
    })),
    ["Valor"],
  );
  hoja(
    "Solicitudes por usuario",
    r.solicitudes_por_usuario.map((d) => ({
      Usuario: d.usuario,
      Total: d.total,
      Aprobadas: d.aprobadas,
      Rechazadas: d.rechazadas,
      Pendientes: d.pendientes,
      Anulaciones: d.anulaciones,
      Descuentos: d.descuentos,
    })),
  );
  hoja("Descuentos", r.descuentos.map((d) => ({ Pedido: d.pedido_id, Fecha: fecha(d.fecha), Monto: d.monto, Motivo: d.motivo ?? "" })), ["Monto"]);
  hoja(
    "Cierres de caja",
    r.cajas.map((c) => ({
      Caja: c.id,
      Abrió: c.abierta_por,
      Apertura: fecha(c.abierta_at),
      Cerró: c.cerrada_por ?? "",
      Cierre: fecha(c.cerrada_at),
      Base: c.base,
      "Efectivo esperado": c.esperado,
      "Efectivo contado": c.contado,
      Diferencia: c.diferencia,
      Recaudado: c.resumen?.total_recaudado,
      Notas: c.notas ?? "",
    })),
    ["Base", "Efectivo esperado", "Efectivo contado", "Diferencia", "Recaudado"],
  );
  hoja("Clientes app", r.clientes_app.map((c) => ({ Cliente: c.cliente, Teléfono: c.telefono, Pedidos: c.pedidos, Ventas: c.ventas })), ["Ventas"]);
  hoja(
    "Pedidos",
    pedidos.map((p) => ({
      Pedido: p.id,
      Canal: NOMBRE_CANAL[p.canal],
      Dónde: p.mesa ?? p.referencia_externa ?? "",
      Mesero: p.mesero ?? "",
      Cliente: p.cliente_nombre ?? "",
      Abierto: fecha(p.created_at),
      Cobrado: fecha(p.cerrado_at),
      Subtotal: p.subtotal,
      Descuento: p.descuento,
      Domicilio: p.costo_domicilio,
      Propina: p.propina,
      Total: p.total,
    })),
    ["Subtotal", "Descuento", "Domicilio", "Propina", "Total"],
  );

  const buffer = await libro.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreArchivo;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Libro sencillo con una hoja por tabla. Las columnas en dinero llevan formato
export async function descargarHojas(nombreArchivo: string, hojas: { nombre: string; filas: Fila[]; moneda?: string[] }[]) {
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  libro.creator = "Ikigai";
  libro.created = new Date();
  for (const { nombre, filas, moneda = [] } of hojas) {
    const h = libro.addWorksheet(nombre.slice(0, 31));
    if (!filas.length) {
      h.addRow(["Sin datos"]);
      continue;
    }
    const columnas = Object.keys(filas[0]);
    h.columns = columnas.map((c) => ({
      header: c,
      key: c,
      width: Math.min(45, Math.max(12, c.length + 2, ...filas.map((f) => String(f[c] ?? "").length + 2))),
    }));
    filas.forEach((f) => h.addRow(f));
    const enc = h.getRow(1);
    enc.font = { bold: true, color: { argb: "FFFFFFFF" } };
    enc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF141414" } };
    h.views = [{ state: "frozen", ySplit: 1 }];
    for (const c of moneda) if (columnas.includes(c)) h.getColumn(c).numFmt = '"$"#,##0';
  }
  const buffer = await libro.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreArchivo;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
