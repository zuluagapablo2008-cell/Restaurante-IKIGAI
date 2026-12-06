"use client";

// Libro de Excel de un informe. Además de la hoja del informe trae tres
// hojas conectadas: cancelaciones, venta acumulada y formas de pago, y un
// resumen con fórmulas que leen de esas hojas. El índice tiene vínculos a
// cada hoja y cada hoja tiene un vínculo de regreso.
import type { Columna, DefInforme } from "./informes";
import { ZONA_HORARIA } from "./formato";

type Fila = Record<string, unknown>;

export interface DatosLibro {
  def: DefInforme;
  filas: Fila[];
  cancelaciones: Fila[];
  acumulado: Fila[];
  formasPago: Fila[];
  desde: Date;
  hasta: Date;
  filtros: string[];
  usuario: string;
}

const NEGRO = "FF141414";
const ORO = "FFB8912F";
const MONEDA = '"$"#,##0';

function aFecha(v: unknown, conHora: boolean) {
  if (!v) return null;
  const d = new Date(String(v).length === 10 ? `${v}T12:00:00-05:00` : String(v));
  if (Number.isNaN(d.getTime())) return null;
  // Excel no tiene zona horaria: se guarda la hora de Colombia
  const local = new Date(d.toLocaleString("en-US", { timeZone: ZONA_HORARIA }));
  return conHora ? local : new Date(local.getFullYear(), local.getMonth(), local.getDate());
}

function valorCelda(col: Columna, v: unknown) {
  if (v === null || v === undefined) return null;
  if (col.tipo === "$" || col.tipo === "n" || col.tipo === "%") return typeof v === "number" ? v : Number(v);
  if (col.tipo === "f") return aFecha(v, false);
  if (col.tipo === "fh") return aFecha(v, true);
  if (col.tipo === "h") return `${v}:00`;
  if (typeof v === "boolean") return v ? "Sí" : "No";
  return String(v);
}

function letra(n: number) {
  let s = "";
  let x = n;
  while (x > 0) {
    const m = (x - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

function nombreHoja(t: string) {
  return t.replace(/[\\/?*[\]:]/g, "").slice(0, 31);
}

export async function descargarLibroInforme(d: DatosLibro) {
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  libro.creator = "Ikigai";
  libro.created = new Date();

  const hojaInforme = nombreHoja(d.def.titulo);
  const HOJAS = {
    indice: "Índice",
    resumen: "Resumen",
    informe: hojaInforme === "Cancelaciones" || hojaInforme === "Ventas acumulado" || hojaInforme === "Ventas por formas de pago" ? `${hojaInforme.slice(0, 26)} det` : hojaInforme,
    cancelaciones: "Cancelaciones",
    acumulado: "Venta acumulada",
    formas: "Formas de pago",
  };
  const ref = (hoja: string) => `'${hoja}'`;
  const vinculo = (hoja: string, texto: string) => ({ text: texto, hyperlink: `#${ref(hoja)}!A1` });

  const indice = libro.addWorksheet(HOJAS.indice, { properties: { tabColor: { argb: ORO } } });
  const resumen = libro.addWorksheet(HOJAS.resumen, { properties: { tabColor: { argb: ORO } } });

  // Hoja con tabla, fila de totales con fórmulas y vínculo de regreso
  function hojaTabla(nombre: string, columnas: Columna[], filas: Fila[], formulas?: (fila: number, col: Columna, idx: Record<string, string>) => string | null) {
    const h = libro.addWorksheet(nombre);
    h.getCell("A1").value = vinculo(HOJAS.indice, "← Volver al índice");
    h.getCell("A1").font = { color: { argb: ORO }, underline: true, bold: true };
    h.getCell("A2").value = nombre;
    h.getCell("A2").font = { bold: true, size: 14 };
    const inicio = 4;
    const idx: Record<string, string> = {};
    columnas.forEach((c, i) => (idx[c.clave] = letra(i + 1)));
    const enc = h.getRow(inicio);
    columnas.forEach((c, i) => {
      const cel = enc.getCell(i + 1);
      cel.value = c.etiqueta;
      cel.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NEGRO } };
      cel.alignment = { vertical: "middle", wrapText: true };
    });
    filas.forEach((f, j) => {
      const r = h.getRow(inicio + 1 + j);
      columnas.forEach((c, i) => {
        const formula = formulas?.(inicio + 1 + j, c, idx);
        const cel = r.getCell(i + 1);
        if (formula) cel.value = { formula, result: f[c.clave] as number };
        else cel.value = valorCelda(c, f[c.clave]) as never;
      });
      if (f.resaltar) r.font = { bold: true };
    });
    const ultima = inicio + filas.length;
    if (filas.length) {
      const tot = h.getRow(ultima + 1);
      tot.getCell(1).value = "TOTAL";
      columnas.forEach((c, i) => {
        if (c.suma && i > 0) tot.getCell(i + 1).value = { formula: `SUBTOTAL(109,${letra(i + 1)}${inicio + 1}:${letra(i + 1)}${ultima})` };
      });
      tot.font = { bold: true };
      tot.border = { top: { style: "thin" } };
      h.autoFilter = { from: { row: inicio, column: 1 }, to: { row: ultima, column: columnas.length } };
    } else {
      h.getCell(`A${inicio + 1}`).value = "Sin datos en este rango";
    }
    columnas.forEach((c, i) => {
      const col = h.getColumn(i + 1);
      if (c.tipo === "$") col.numFmt = MONEDA;
      if (c.tipo === "%") col.numFmt = '0.0"%"';
      if (c.tipo === "f") col.numFmt = "dd/mm/yyyy";
      if (c.tipo === "fh") col.numFmt = "dd/mm/yyyy hh:mm";
      const largo = Math.max(c.etiqueta.length, ...filas.slice(0, 200).map((f) => String(f[c.clave] ?? "").length));
      col.width = Math.min(48, Math.max(10, largo + 3));
    });
    h.views = [{ state: "frozen", ySplit: inicio }];
    return { hoja: h, inicio, ultima, idx };
  }

  // 1. El informe pedido
  const inf = hojaTabla(HOJAS.informe, d.def.columnas, d.filas);

  // 2. Cancelaciones
  const colCanc: Columna[] = [
    { clave: "fecha", etiqueta: "Fecha", tipo: "fh" },
    { clave: "tipo", etiqueta: "Tipo", tipo: "t" },
    { clave: "orden", etiqueta: "Orden", tipo: "n" },
    { clave: "mesa", etiqueta: "Mesa", tipo: "t" },
    { clave: "producto", etiqueta: "Producto", tipo: "t" },
    { clave: "cantidad", etiqueta: "Cantidad", tipo: "n", suma: true },
    { clave: "valor", etiqueta: "Valor", tipo: "$", suma: true },
    { clave: "motivo", etiqueta: "Motivo", tipo: "t" },
    { clave: "ya_en_cocina", etiqueta: "Ya en cocina", tipo: "t" },
    { clave: "mesero", etiqueta: "Mesero", tipo: "t" },
    { clave: "aprobo", etiqueta: "Aprobó", tipo: "t" },
  ];
  const canc = hojaTabla(HOJAS.cancelaciones, colCanc, d.cancelaciones);

  // 3. Venta acumulada con el acumulado calculado por fórmula
  const colAcu: Columna[] = [
    { clave: "fecha", etiqueta: "Fecha", tipo: "f" },
    { clave: "ordenes", etiqueta: "Órdenes", tipo: "n", suma: true },
    { clave: "ventas", etiqueta: "Ventas", tipo: "$", suma: true },
    { clave: "acumulado", etiqueta: "Acumulado", tipo: "$" },
    { clave: "propinas", etiqueta: "Propinas", tipo: "$", suma: true },
    { clave: "domicilios", etiqueta: "Domicilios", tipo: "$", suma: true },
    { clave: "recaudado", etiqueta: "Recaudado", tipo: "$", suma: true },
  ];
  const acu = hojaTabla(HOJAS.acumulado, colAcu, d.acumulado, (fila, c, idx) => {
    if (c.clave !== "acumulado") return null;
    return fila === 5 ? `${idx.ventas}${fila}` : `${idx.acumulado}${fila - 1}+${idx.ventas}${fila}`;
  });

  // 4. Formas de pago con la participación por fórmula
  const colFor: Columna[] = [
    { clave: "forma_pago", etiqueta: "Forma de pago", tipo: "t" },
    { clave: "codigo_dian", etiqueta: "Código DIAN", tipo: "t" },
    { clave: "pagos", etiqueta: "Pagos", tipo: "n", suma: true },
    { clave: "monto", etiqueta: "Monto", tipo: "$", suma: true },
    { clave: "participacion", etiqueta: "Participación", tipo: "%" },
  ];
  const ultimaFormas = 4 + d.formasPago.length;
  const formas = hojaTabla(HOJAS.formas, colFor, d.formasPago, (fila, c, idx) => {
    if (c.clave !== "participacion") return null;
    return `IFERROR(${idx.monto}${fila}*100/SUM($${idx.monto}$5:$${idx.monto}$${ultimaFormas}),0)`;
  });

  // Resumen: indicadores que leen las otras hojas
  const rango = (h: { idx: Record<string, string>; inicio: number; ultima: number }, hoja: string, clave: string) =>
    `${ref(hoja)}!$${h.idx[clave]}$${h.inicio + 1}:$${h.idx[clave]}$${Math.max(h.ultima, h.inicio + 1)}`;
  resumen.getCell("A1").value = vinculo(HOJAS.indice, "← Volver al índice");
  resumen.getCell("A1").font = { color: { argb: ORO }, underline: true, bold: true };
  resumen.getCell("A2").value = "Resumen conectado";
  resumen.getCell("A2").font = { bold: true, size: 14 };
  const filasResumen: [string, string, string][] = [
    ["Ventas del periodo", `SUM(${rango(acu, HOJAS.acumulado, "ventas")})`, MONEDA],
    ["Órdenes", `SUM(${rango(acu, HOJAS.acumulado, "ordenes")})`, "#,##0"],
    ["Ticket promedio", "IFERROR(B5/B6,0)", MONEDA],
    ["Propinas", `SUM(${rango(acu, HOJAS.acumulado, "propinas")})`, MONEDA],
    ["Domicilios", `SUM(${rango(acu, HOJAS.acumulado, "domicilios")})`, MONEDA],
    ["Recaudado", `SUM(${rango(acu, HOJAS.acumulado, "recaudado")})`, MONEDA],
    ["Recibido por formas de pago", `SUM(${rango(formas, HOJAS.formas, "monto")})`, MONEDA],
    ["Diferencia recaudado contra formas de pago", "B10-B11", MONEDA],
    ["Efectivo", `SUMIF(${rango(formas, HOJAS.formas, "forma_pago")},"Efectivo",${rango(formas, HOJAS.formas, "monto")})`, MONEDA],
    ["Pagos electrónicos y plataformas", "B11-B13", MONEDA],
    ["Valor cancelado", `SUM(${rango(canc, HOJAS.cancelaciones, "valor")})`, MONEDA],
    ["Platos cancelados", `SUM(${rango(canc, HOJAS.cancelaciones, "cantidad")})`, "#,##0"],
    ["Cancelado sobre ventas", "IFERROR(B15/B5,0)", "0.0%"],
    ["Cancelaciones ya preparadas en cocina", `COUNTIF(${rango(canc, HOJAS.cancelaciones, "ya_en_cocina")},"Sí")`, "#,##0"],
  ];
  resumen.getRow(4).values = ["Indicador", "Valor", "Viene de"];
  resumen.getRow(4).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ["A4", "B4", "C4"].forEach((k) => (resumen.getCell(k).fill = { type: "pattern", pattern: "solid", fgColor: { argb: NEGRO } }));
  const origen = (f: string) => (f.includes(HOJAS.acumulado) ? HOJAS.acumulado : f.includes(HOJAS.formas) ? HOJAS.formas : f.includes(HOJAS.cancelaciones) ? HOJAS.cancelaciones : "");
  filasResumen.forEach(([t, f, fmt], i) => {
    const r = resumen.getRow(5 + i);
    r.getCell(1).value = t;
    r.getCell(2).value = { formula: f };
    r.getCell(2).numFmt = fmt;
    const o = origen(f);
    if (o) r.getCell(3).value = vinculo(o, o);
  });
  resumen.getColumn(1).width = 44;
  resumen.getColumn(2).width = 18;
  resumen.getColumn(3).width = 20;

  // Índice
  indice.getCell("A1").value = "IKIGAI · " + d.def.titulo;
  indice.getCell("A1").font = { bold: true, size: 16 };
  const f = (x: Date) => x.toLocaleString("es-CO", { timeZone: ZONA_HORARIA });
  const meta: [string, string][] = [
    ["Desde", d.def.sinFechas ? "No aplica" : f(d.desde)],
    ["Hasta", d.def.sinFechas ? "No aplica" : f(d.hasta)],
    ["Filtros", d.filtros.length ? d.filtros.join(" · ") : "Ninguno"],
    ["Generado por", d.usuario],
    ["Generado", f(new Date())],
  ];
  meta.forEach(([k, v], i) => {
    indice.getCell(`A${3 + i}`).value = k;
    indice.getCell(`A${3 + i}`).font = { bold: true };
    indice.getCell(`B${3 + i}`).value = v;
  });
  const hojas: [string, string, number][] = [
    [HOJAS.resumen, "Indicadores con fórmulas que leen las demás hojas", filasResumen.length],
    [HOJAS.informe, d.def.texto, d.filas.length],
    [HOJAS.cancelaciones, "Platos y órdenes anulados en el mismo rango", d.cancelaciones.length],
    [HOJAS.acumulado, "Ventas por día con acumulado por fórmula", d.acumulado.length],
    [HOJAS.formas, "Recaudo por forma de pago con participación por fórmula", d.formasPago.length],
  ];
  indice.getRow(10).values = ["Hoja", "Qué tiene", "Filas"];
  indice.getRow(10).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ["A10", "B10", "C10"].forEach((k) => (indice.getCell(k).fill = { type: "pattern", pattern: "solid", fgColor: { argb: NEGRO } }));
  hojas.forEach(([h, t, n], i) => {
    const r = indice.getRow(11 + i);
    r.getCell(1).value = vinculo(h, h);
    r.getCell(1).font = { color: { argb: ORO }, underline: true, bold: true };
    r.getCell(2).value = t;
    r.getCell(3).value = n;
  });
  indice.getColumn(1).width = 28;
  indice.getColumn(2).width = 60;
  indice.getColumn(3).width = 10;
  void inf;

  const buffer = await libro.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const dia = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: ZONA_HORARIA });
  a.href = url;
  a.download = `ikigai-${d.def.clave}-${d.def.sinFechas ? dia(new Date()) : `${dia(d.desde)}-a-${dia(d.hasta)}`}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
