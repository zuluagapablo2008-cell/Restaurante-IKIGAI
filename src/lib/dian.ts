// Facturación electrónica. Este archivo no depende del navegador ni del
// servidor: arma el documento con los datos de la venta, calcula el CUFE o
// CUDE y habla con el proveedor tecnológico. El envío real corre solo en el
// servidor, porque la llave del proveedor vive en variables de entorno.
//
// Enfoque: Ikigai no firma XML ni habla directo con la DIAN. Lo hace un
// proveedor tecnológico autorizado, Siigo, que recibe la venta, genera el
// XML UBL 2.1, lo firma, lo valida con la DIAN y devuelve el CUFE. El
// conector de Siigo está en siigo.ts. El adaptador http queda para otro proveedor.

import { enviarASiigo, type CredencialesSiigo } from "./siigo";

type Fila = Record<string, unknown>;

export type TipoDocumento = "pos_electronico" | "factura_electronica" | "nota_credito";

// Códigos de la DIAN para el tipo de documento
export const CODIGO_TIPO: Record<TipoDocumento, string> = {
  factura_electronica: "01",
  pos_electronico: "20",
  nota_credito: "91",
};

export const NOMBRE_DOCUMENTO: Record<TipoDocumento, string> = {
  factura_electronica: "Factura electrónica de venta",
  pos_electronico: "Documento equivalente POS electrónico",
  nota_credito: "Nota crédito",
};

export interface FuenteDian {
  documento: {
    id: number;
    tipo: TipoDocumento;
    prefijo: string | null;
    numero: number | null;
    ambiente: string | null;
    created_at: string;
    intentos?: number;
    respuesta?: unknown;
  };
  pedido: Fila & { id: number; subtotal: number; descuento: number; propina: number; costo_domicilio: number; total: number; created_at: string };
  items: { id: number; codigo: string | null; producto_id: number | null; nombre: string; variante: string | null; cantidad: number; precio_unitario: number }[];
  pagos: { metodo: string; monto: number; codigo_dian: string; siigo_id?: number | null }[];
  adquirente: Fila | null;
  resolucion: Fila | null;
  impuesto: { nombre: string; tipo: string; codigo_dian: string; porcentaje: number; siigo_id?: number | null } | null;
  devolucion: (Fila & { id: number; valor: number; motivo: string; items: { item_id: number; cantidad: number }[] }) | null;
  referencia: { prefijo: string | null; numero: number | null; cufe: string | null; fecha: string; siigo_id?: string | null } | null;
  emisor: Fila | null;
  configuracion: Fila | null;
}

export interface ImpuestoLinea {
  codigo: string;
  nombre: string;
  porcentaje: number;
  base: number;
  valor: number;
}

export interface DocumentoNormalizado {
  tipo: TipoDocumento;
  codigo_tipo: string;
  prefijo: string;
  numero: string;
  fecha: string;
  hora: string;
  ambiente: "1" | "2";
  moneda: "COP";
  emisor: { nit: string; dv: string; razon_social: string; nombre_comercial: string; regimen: string };
  adquirente: {
    tipo_documento: string;
    documento: string;
    dv: string | null;
    nombre: string;
    correo: string | null;
    telefono: string | null;
    direccion: string | null;
    ciudad: string | null;
    responsabilidad_fiscal: string;
  };
  resolucion: { numero: string; fecha: string; prefijo: string; desde: number; hasta: number; vigente_desde: string; vigente_hasta: string } | null;
  lineas: { numero: number; codigo: string; descripcion: string; cantidad: number; valor_unitario: number; base: number; impuestos: ImpuestoLinea[]; total: number }[];
  descuento_aplicado: number;
  // La propina es un ingreso para terceros, no hace parte de la base
  cargos: { concepto: string; valor: number }[];
  totales: { base: number; impuestos: ImpuestoLinea[]; total_impuestos: number; cargos: number; total: number };
  forma_pago: "1" | "2";
  pagos: { codigo_dian: string; metodo: string; valor: number }[];
  referencia: { prefijo: string; numero: string; cufe: string | null; fecha: string; concepto: string; motivo: string } | null;
  pedido_id: number;
  documento_id: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const texto = (v: unknown) => (v == null ? "" : String(v));

// Fecha y hora en Bogotá como las pide la DIAN
function partesFecha(iso: string) {
  const d = new Date(iso);
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const p = (t: string) => f.find((x) => x.type === t)?.value ?? "00";
  return { fecha: `${p("year")}-${p("month")}-${p("day")}`, hora: `${p("hour") === "24" ? "00" : p("hour")}:${p("minute")}:${p("second")}-05:00` };
}

// Dígito de verificación del NIT, algoritmo de la DIAN
export function digitoVerificacion(nit: string) {
  const pesos = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  const n = nit.replace(/\D/g, "").split("").reverse();
  if (!n.length) return "";
  const s = n.reduce((acc, c, i) => acc + Number(c) * pesos[i], 0) % 11;
  return String(s > 1 ? 11 - s : s);
}

export function armarDocumento(f: FuenteDian): DocumentoNormalizado {
  const { documento: doc, pedido } = f;
  const emisor = f.emisor ?? {};
  const config = f.configuracion ?? {};
  const imp = f.impuesto;
  const porcentaje = Number(imp?.porcentaje ?? 0);
  const esNota = doc.tipo === "nota_credito";

  // Los precios de la carta ya incluyen el impuesto. Se saca la base de cada línea
  let fuenteLineas: { codigo: string; descripcion: string; cantidad: number; total: number }[];
  let descuento = 0;
  if (esNota && f.devolucion) {
    const items = new Map(f.items.map((i) => [i.id, i]));
    const brutas = f.devolucion.items.map((x) => {
      const it = items.get(Number(x.item_id));
      return {
        codigo: texto(it?.codigo || it?.producto_id || x.item_id),
        descripcion: it ? `${it.nombre}${it.variante === "medio" ? " media" : ""}` : "Producto devuelto",
        cantidad: Number(x.cantidad),
        total: Number(x.cantidad) * Number(it?.precio_unitario ?? 0),
      };
    });
    const suma = brutas.reduce((a, b) => a + b.total, 0) || 1;
    const factor = Number(f.devolucion.valor) / suma;
    fuenteLineas = brutas.map((b) => ({ ...b, total: r2(b.total * factor) }));
  } else {
    const subtotal = Number(pedido.subtotal) || f.items.reduce((a, i) => a + i.cantidad * i.precio_unitario, 0);
    descuento = Number(pedido.descuento) || 0;
    const factor = subtotal > 0 ? (subtotal - descuento) / subtotal : 1;
    fuenteLineas = f.items.map((i) => ({
      codigo: texto(i.codigo || i.producto_id || i.id),
      descripcion: `${i.nombre}${i.variante === "medio" ? " media" : ""}`,
      cantidad: i.cantidad,
      total: r2(i.cantidad * i.precio_unitario * factor),
    }));
    if (Number(pedido.costo_domicilio) > 0) {
      fuenteLineas.push({ codigo: "DOMICILIO", descripcion: "Servicio de domicilio", cantidad: 1, total: Number(pedido.costo_domicilio) });
    }
  }

  const lineas = fuenteLineas.map((l, i) => {
    const base = r2(l.total / (1 + porcentaje / 100));
    const impuestos: ImpuestoLinea[] = imp
      ? [{ codigo: imp.codigo_dian, nombre: imp.nombre, porcentaje, base, valor: r2(l.total - base) }]
      : [];
    return {
      numero: i + 1,
      codigo: l.codigo,
      descripcion: l.descripcion,
      cantidad: l.cantidad,
      valor_unitario: l.cantidad ? r2(base / l.cantidad) : base,
      base,
      impuestos,
      total: l.total,
    };
  });

  const totalImp: Record<string, ImpuestoLinea> = {};
  for (const l of lineas) {
    for (const x of l.impuestos) {
      const k = `${x.codigo}-${x.porcentaje}`;
      totalImp[k] ??= { ...x, base: 0, valor: 0 };
      totalImp[k].base = r2(totalImp[k].base + x.base);
      totalImp[k].valor = r2(totalImp[k].valor + x.valor);
    }
  }
  const impuestos = Object.values(totalImp);
  const base = r2(lineas.reduce((a, l) => a + l.base, 0));
  const totalImpuestos = r2(impuestos.reduce((a, x) => a + x.valor, 0));
  const cargos = !esNota && Number(pedido.propina) > 0 ? [{ concepto: "Propina voluntaria", valor: Number(pedido.propina) }] : [];
  const totalCargos = cargos.reduce((a, c) => a + c.valor, 0);

  const a = f.adquirente ?? {};
  const res = f.resolucion;
  const { fecha, hora } = partesFecha(doc.created_at);
  const nit = texto(emisor.nit).replace(/\D/g, "");
  const pagos = esNota
    ? [{ codigo_dian: "ZZZ", metodo: texto(f.devolucion?.forma_reembolso), valor: Number(f.devolucion?.valor ?? 0) }]
    : f.pagos.map((p) => ({ codigo_dian: p.codigo_dian || "ZZZ", metodo: p.metodo, valor: p.monto }));

  return {
    tipo: doc.tipo,
    codigo_tipo: CODIGO_TIPO[doc.tipo],
    prefijo: texto(esNota ? "NC" : doc.prefijo),
    numero: texto(esNota ? doc.id : doc.numero),
    fecha,
    hora,
    ambiente: (doc.ambiente ?? config.ambiente) === "produccion" ? "1" : "2",
    moneda: "COP",
    emisor: {
      nit,
      dv: digitoVerificacion(nit),
      razon_social: texto(emisor.razon_social),
      nombre_comercial: texto(emisor.nombre_comercial),
      regimen: texto(emisor.regimen),
    },
    adquirente: {
      tipo_documento: texto(a.tipo_documento || "13"),
      documento: texto(a.documento || "222222222222"),
      dv: a.tipo_documento === "31" ? texto(a.dv) || digitoVerificacion(texto(a.documento)) : null,
      nombre: texto(a.nombre || "Consumidor final"),
      correo: (a.correo as string) || null,
      telefono: (a.telefono as string) || null,
      direccion: (a.direccion as string) || null,
      ciudad: (a.ciudad as string) || null,
      responsabilidad_fiscal: texto(a.responsabilidad_fiscal || "R-99-PN"),
    },
    resolucion: res
      ? {
          numero: texto(res.numero),
          fecha: texto(res.fecha),
          prefijo: texto(res.prefijo),
          desde: Number(res.desde),
          hasta: Number(res.hasta),
          vigente_desde: texto(res.vigente_desde),
          vigente_hasta: texto(res.vigente_hasta),
        }
      : null,
    lineas,
    descuento_aplicado: descuento,
    cargos,
    totales: { base, impuestos, total_impuestos: totalImpuestos, cargos: totalCargos, total: r2(base + totalImpuestos + totalCargos) },
    forma_pago: pagos.some((p) => p.metodo === "credito") ? "2" : "1",
    pagos,
    referencia:
      esNota && f.referencia
        ? {
            prefijo: texto(f.referencia.prefijo),
            numero: texto(f.referencia.numero),
            cufe: f.referencia.cufe,
            fecha: partesFecha(f.referencia.fecha).fecha,
            concepto: "1",
            motivo: texto(f.devolucion?.motivo),
          }
        : null,
    pedido_id: pedido.id,
    documento_id: doc.id,
  };
}

// Lo que falta para que el proveedor acepte el documento
export function validar(d: DocumentoNormalizado) {
  const faltan: string[] = [];
  if (d.emisor.nit.length < 6) faltan.push("NIT del restaurante en Parámetros, Facturación");
  if (!d.emisor.razon_social) faltan.push("Razón social en Parámetros, Facturación");
  if (d.tipo !== "nota_credito" && !d.resolucion) faltan.push("Resolución de numeración activa");
  if (d.tipo !== "nota_credito" && !d.numero) faltan.push("Número del documento");
  if (d.tipo === "nota_credito" && !d.referencia) faltan.push("Documento de la venta que se devuelve");
  if (!d.lineas.length) faltan.push("Productos del documento");
  if (d.lineas.length && !d.lineas[0].impuestos.length) faltan.push("Impuesto de la venta en Parámetros, Facturación");
  return faltan;
}

async function sha384(textoPlano: string) {
  const datos = new TextEncoder().encode(textoPlano);
  const hash = await globalThis.crypto.subtle.digest("SHA-384", datos);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

// CUFE para facturas y CUDE para POS y notas. Fórmula del anexo técnico:
// número, fecha, hora, valor sin impuestos, códigos y valores de IVA,
// consumo e ICA, total, NIT del emisor, documento del comprador, clave y ambiente
export async function calcularCufe(d: DocumentoNormalizado, clave: string) {
  const v = (n: number) => n.toFixed(2);
  const del = (codigo: string) => d.totales.impuestos.filter((x) => x.codigo === codigo).reduce((a, x) => a + x.valor, 0);
  const cadena = [
    `${d.prefijo}${d.numero}`,
    d.fecha,
    d.hora,
    v(d.totales.base),
    "01",
    v(del("01")),
    "04",
    v(del("04")),
    "03",
    v(del("03")),
    v(d.totales.total - d.totales.cargos),
    d.emisor.nit,
    d.adquirente.documento,
    clave,
    d.ambiente,
  ].join("");
  return sha384(cadena);
}

export function urlQR(cufe: string, ambiente: "1" | "2") {
  return `https://catalogo-vpfe${ambiente === "1" ? "" : "-hab"}.dian.gov.co/document/searchqr?documentkey=${cufe}`;
}

export interface ConfigEnvio {
  proveedor: "simulado" | "http" | "siigo";
  url?: string;
  token?: string;
  clave_tecnica?: string;
  siigo?: CredencialesSiigo;
}

export interface ResultadoEnvio {
  // enviado: el proveedor lo recibió y falta la respuesta de la DIAN
  estado: "aceptado" | "rechazado" | "error" | "enviado";
  cufe: string | null;
  qr: string | null;
  mensaje: string;
  respuesta: unknown;
  // Número que puso el proveedor, cuando él maneja la numeración
  prefijo?: string | null;
  numero?: number | null;
}

export async function enviarDocumento(d: DocumentoNormalizado, c: ConfigEnvio): Promise<ResultadoEnvio> {
  const faltan = validar(d);

  if (c.proveedor === "simulado") {
    const cufe = await calcularCufe(d, c.clave_tecnica || "IKIGAI-SIMULADO");
    return {
      estado: "aceptado",
      cufe,
      qr: urlQR(cufe, d.ambiente),
      mensaje: faltan.length
        ? `Simulado, no se envió a la DIAN. Para la conexión real falta: ${faltan.join(", ")}`
        : "Simulado, no se envió a la DIAN. Los datos están completos",
      respuesta: { simulado: true, documento: d },
    };
  }

  if (faltan.length) return { estado: "error", cufe: null, qr: null, mensaje: `Falta: ${faltan.join(", ")}`, respuesta: null };
  if (!c.url || !c.token) {
    return { estado: "error", cufe: null, qr: null, mensaje: "Falta configurar DIAN_PROVEEDOR_URL y DIAN_PROVEEDOR_TOKEN en el servidor", respuesta: null };
  }

  // Adaptador genérico. Cada proveedor publica su API; si sus campos no
  // coinciden con estos, se ajusta solo esta parte
  const control = new AbortController();
  const espera = setTimeout(() => control.abort(), 20000);
  try {
    const r = await fetch(c.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${c.token}`, "Idempotency-Key": `ikigai-${d.documento_id}` },
      body: JSON.stringify({ documento: d }),
      signal: control.signal,
    });
    const cuerpo = (await r.json().catch(() => ({}))) as Fila;
    const cufe = texto(cuerpo.cufe ?? cuerpo.cude ?? cuerpo.uuid) || null;
    const errores = cuerpo.errores ?? cuerpo.errors;
    const mensaje =
      texto(cuerpo.mensaje ?? cuerpo.message) || (Array.isArray(errores) ? errores.map(texto).join(". ") : "") || `Respuesta ${r.status}`;
    const estadoProv = texto(cuerpo.estado ?? cuerpo.status).toLowerCase();
    let estado: ResultadoEnvio["estado"];
    if (r.ok && cufe && !/rechaz|reject/.test(estadoProv)) estado = "aceptado";
    else if (r.status >= 400 && r.status < 500) estado = "rechazado";
    else if (/rechaz|reject/.test(estadoProv)) estado = "rechazado";
    else estado = "error";
    return { estado, cufe, qr: texto(cuerpo.qr ?? cuerpo.qr_url) || (cufe ? urlQR(cufe, d.ambiente) : null), mensaje, respuesta: cuerpo };
  } catch (e) {
    const abortado = (e as Error).name === "AbortError";
    return { estado: "error", cufe: null, qr: null, mensaje: abortado ? "El proveedor no respondió a tiempo" : `Sin conexión con el proveedor: ${(e as Error).message}`, respuesta: null };
  } finally {
    clearTimeout(espera);
  }
}

// Cómo leer y guardar en la base. El servidor lo hace con la llave de servicio
// y la demostración con su base local
export interface AccesoDian {
  tomar(limite: number): Promise<number[]>;
  datos(id: number): Promise<FuenteDian>;
  registrar(id: number, r: ResultadoEnvio): Promise<void>;
}

export interface ResumenEnvio {
  procesados: number;
  aceptados: number;
  rechazados: number;
  esperando: number;
  errores: number;
  detalle: { id: number; estado: string; mensaje: string }[];
}

export async function procesarPendientes(acceso: AccesoDian, entorno: Omit<ConfigEnvio, "proveedor">, limite = 20): Promise<ResumenEnvio> {
  const ids = await acceso.tomar(limite);
  const resumen: ResumenEnvio = { procesados: 0, aceptados: 0, rechazados: 0, esperando: 0, errores: 0, detalle: [] };
  for (const id of ids) {
    let r: ResultadoEnvio;
    try {
      const fuente = await acceso.datos(id);
      const prov = fuente.configuracion?.proveedor;
      const proveedor = prov === "http" || prov === "siigo" ? prov : "simulado";
      const documento = armarDocumento(fuente);
      r = proveedor === "siigo" ? await enviarASiigo(fuente, documento, entorno.siigo ?? {}) : await enviarDocumento(documento, { ...entorno, proveedor });
    } catch (e) {
      r = { estado: "error", cufe: null, qr: null, mensaje: (e as Error).message, respuesta: null };
    }
    await acceso.registrar(id, r);
    resumen.procesados++;
    if (r.estado === "aceptado") resumen.aceptados++;
    else if (r.estado === "rechazado") resumen.rechazados++;
    else if (r.estado === "enviado") resumen.esperando++;
    else resumen.errores++;
    resumen.detalle.push({ id, estado: r.estado, mensaje: r.mensaje });
  }
  return resumen;
}
