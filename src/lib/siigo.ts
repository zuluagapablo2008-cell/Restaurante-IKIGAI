// Conector con Siigo, el proveedor tecnológico del restaurante. Siigo arma el
// XML, lo firma, lo manda a la DIAN y devuelve el CUFE. Nosotros le
// mandamos la venta con los códigos que el restaurante tiene creados en Siigo.
// Corre solo en el servidor: el usuario y la llave de API viven en variables
// de entorno y nunca llegan al navegador.
//
// Campos tomados del SDK oficial de Siigo, github.com/SiigoSAS/siigo_sdk_javascript

import { urlQR, type DocumentoNormalizado, type FuenteDian, type ResultadoEnvio } from "./dian";

type Fila = Record<string, unknown>;

export interface CredencialesSiigo {
  usuario?: string;
  llave?: string;
  partner?: string;
  url?: string;
}

// Lo que el restaurante configura en Parámetros, Facturación electrónica
export interface ConfigSiigo {
  documentoId: number;
  notaCreditoId: number | null;
  vendedorId: number | null;
  centroCostoId: number | null;
  codigoProducto: string;
  codigoPropina: string | null;
  numeracion: "siigo" | "ikigai";
  enviarCorreo: boolean;
}

const texto = (v: unknown) => (v == null ? "" : String(v));
const entero = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

export function configSiigo(c: Fila | null): ConfigSiigo {
  const v = c ?? {};
  return {
    documentoId: entero(v.siigo_documento_id) ?? 0,
    notaCreditoId: entero(v.siigo_nota_credito_id),
    vendedorId: entero(v.siigo_vendedor_id),
    centroCostoId: entero(v.siigo_centro_costo_id),
    codigoProducto: texto(v.siigo_codigo_producto).trim(),
    codigoPropina: texto(v.siigo_codigo_propina).trim() || null,
    numeracion: v.siigo_numeracion === "ikigai" ? "ikigai" : "siigo",
    enviarCorreo: v.siigo_enviar_correo !== false,
  };
}

// Marca que se escribe en las observaciones para encontrar la factura en
// Siigo si la respuesta se perdió y así no crearla dos veces
export const marcaSiigo = (documentoId: number) => `Ikigai-D${documentoId}`;

// ---------------------------------------------------------------------
// Armado del cuerpo que recibe Siigo
// ---------------------------------------------------------------------
export interface CuerpoSiigo {
  cuerpo: Fila;
  total: number;
  faltan: string[];
}

export function armarSiigo(f: FuenteDian, d: DocumentoNormalizado, cfg: ConfigSiigo): CuerpoSiigo {
  const faltan: string[] = [];
  const esNota = d.tipo === "nota_credito";
  const tipoDoc = esNota ? cfg.notaCreditoId : cfg.documentoId;
  if (!tipoDoc) faltan.push(esNota ? "ID del tipo de nota crédito de Siigo en Parámetros" : "ID del tipo de factura de Siigo en Parámetros");
  if (!cfg.codigoProducto) faltan.push("Código del producto de venta creado en Siigo, en Parámetros");
  const impuestoSiigo = entero((f.impuesto as Fila | null)?.siigo_id);
  if (f.impuesto && Number(f.impuesto.porcentaje) > 0 && !impuestoSiigo) faltan.push("ID de Siigo del impuesto en Tablas, Conceptos de impuesto");
  if (esNota && !f.referencia?.siigo_id) faltan.push("La factura de esta venta no se hizo en Siigo, la nota crédito se hace allá a mano");

  // Cada línea va con el precio antes del impuesto, como lo pide Siigo
  let total = 0;
  const items = d.lineas.map((l) => {
    const pct = l.impuestos[0]?.porcentaje ?? 0;
    const precio = l.cantidad ? r2(l.base / l.cantidad) : l.base;
    const neto = r2(precio * l.cantidad);
    total += r2(neto + neto * (pct / 100));
    return {
      code: cfg.codigoProducto,
      description: l.descripcion.slice(0, 100),
      quantity: l.cantidad,
      price: precio,
      discount: 0,
      ...(impuestoSiigo && pct > 0 ? { taxes: [{ id: impuestoSiigo }] } : {}),
    };
  });

  // La propina no es ingreso del restaurante. Si no hay producto de propina
  // en Siigo, queda por fuera de la factura y los pagos se ajustan
  const propina = esNota ? 0 : d.cargos.reduce((a, c) => a + c.valor, 0);
  if (propina > 0 && cfg.codigoPropina) {
    items.push({ code: cfg.codigoPropina, description: "Propina voluntaria", quantity: 1, price: propina, discount: 0 });
    total += propina;
  }
  total = r2(total);

  // Formas de pago con su ID de Siigo. La diferencia por propina o por
  // redondeo se descuenta del pago más grande
  const fuentePagos = esNota
    ? [{ metodo: texto(f.devolucion?.forma_reembolso) || "efectivo", monto: total, siigo_id: f.pagos.find((p) => p.siigo_id)?.siigo_id ?? null }]
    : f.pagos.map((p) => ({ metodo: p.metodo, monto: Number(p.monto), siigo_id: p.siigo_id ?? null }));
  const pagos = fuentePagos.map((p) => ({ id: entero(p.siigo_id), metodo: p.metodo, value: p.monto }));
  for (const p of pagos) if (!p.id) faltan.push(`ID de Siigo de la forma de pago ${p.metodo} en Tablas, Formas de pago`);
  const suma = pagos.reduce((a, p) => a + p.value, 0);
  if (pagos.length) {
    const mayor = pagos.reduce((a, p) => (p.value > a.value ? p : a), pagos[0]);
    mayor.value = r2(mayor.value - (suma - total));
    if (mayor.value < 0) faltan.push("Los pagos no alcanzan para el valor de la factura");
  }

  const a = d.adquirente;
  const cuerpo: Fila = {
    document: { id: tipoDoc },
    date: hoyBogota(),
    customer: { identification: a.documento, branch_office: 0 },
    ...(cfg.centroCostoId ? { cost_center: cfg.centroCostoId } : {}),
    ...(cfg.vendedorId ? { seller: cfg.vendedorId } : {}),
    observations: `${esNota ? "Devolución" : "Venta"} pedido ${d.pedido_id}. ${marcaSiigo(d.documento_id)}`,
    items,
    payments: pagos.map((p) => ({ id: p.id, value: p.value, due_date: hoyBogota() })),
    stamp: { send: true },
    mail: { send: cfg.enviarCorreo && !!a.correo },
  };
  if (esNota) {
    cuerpo.invoice = f.referencia?.siigo_id;
    cuerpo.reason = d.referencia?.concepto || "1";
  } else if (cfg.numeracion === "ikigai") {
    cuerpo.number = Number(d.numero);
  }
  return { cuerpo, total, faltan };
}

// Siigo no acepta facturas con fecha anterior a hoy
export function hoyBogota() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// Códigos DANE de los municipios del área metropolitana. Si la ciudad no
// está en la lista se usa Envigado
const MUNICIPIOS: Record<string, string> = {
  medellin: "05001",
  envigado: "05266",
  sabaneta: "05631",
  itagui: "05360",
  bello: "05088",
  "la estrella": "05380",
  caldas: "05129",
  copacabana: "05212",
  girardota: "05308",
  barbosa: "05079",
  rionegro: "05615",
};
export function codigoMunicipio(ciudad: string | null | undefined) {
  const c = (ciudad ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  return MUNICIPIOS[c] ?? "05266";
}

// Datos del cliente para crearlo en Siigo si no existe
export function clienteSiigo(d: DocumentoNormalizado): Fila {
  const a = d.adquirente;
  const empresa = a.tipo_documento === "31";
  const partes = a.nombre.trim().split(/\s+/);
  const nombre = empresa ? [a.nombre] : partes.length > 1 ? [partes.slice(0, -1).join(" "), partes[partes.length - 1]] : [a.nombre, "."];
  return {
    type: "Customer",
    person_type: empresa ? "Company" : "Person",
    id_type: a.tipo_documento || "13",
    identification: a.documento,
    ...(empresa && a.dv ? { check_digit: a.dv } : {}),
    name: nombre,
    branch_office: 0,
    vat_responsible: false,
    fiscal_responsibilities: [{ code: a.responsabilidad_fiscal || "R-99-PN" }],
    // Antioquia. Envigado si el cliente no dio ciudad o no está en la lista
    address: { address: a.direccion || "Envigado", city: { country_code: "Co", state_code: "05", city_code: codigoMunicipio(a.ciudad) } },
    phones: a.telefono ? [{ number: a.telefono.replace(/\D/g, "").slice(-10) }] : [],
    contacts: [{ first_name: nombre[0], last_name: nombre[1] ?? ".", email: a.correo || undefined }],
  };
}

// ---------------------------------------------------------------------
// Lectura de la respuesta de Siigo
// ---------------------------------------------------------------------
export function erroresSiigo(cuerpo: unknown): string {
  const c = (cuerpo ?? {}) as Fila;
  const lista = (c.Errors ?? c.errors) as Fila[] | undefined;
  if (Array.isArray(lista) && lista.length) {
    return lista.map((e) => [texto(e.Message ?? e.message), texto(e.Params ?? e.params)].filter(Boolean).join(" ")).join(". ");
  }
  return texto(c.Message ?? c.message);
}

// Convierte la factura que devuelve Siigo en el resultado que guarda el sistema
export function leerFacturaSiigo(cuerpo: Fila, ambiente: "1" | "2"): ResultadoEnvio {
  const stamp = (cuerpo.stamp ?? {}) as Fila;
  const estado = texto(stamp.status).toLowerCase();
  const cufe = texto(stamp.cufe ?? stamp.cude) || null;
  const nombre = texto(cuerpo.name);
  const numero = entero(cuerpo.number) ?? entero(nombre.split("-").pop());
  const prefijo = texto(cuerpo.prefix) || null;
  const base = { cufe, qr: cufe ? urlQR(cufe, ambiente) : null, respuesta: cuerpo, prefijo, numero };
  if (estado === "accepted" && cufe) {
    return { ...base, estado: "aceptado", mensaje: `Aceptada por la DIAN por medio de Siigo. ${nombre}`.trim() };
  }
  if (estado === "rejected") {
    const detalle = [texto(stamp.observations), texto(stamp.errors)].filter(Boolean).join(". ");
    return { ...base, estado: "rechazado", mensaje: `La DIAN la rechazó. ${detalle || "Revisa el documento en Siigo"}` };
  }
  return { ...base, estado: "enviado", mensaje: `Siigo creó ${nombre || "la factura"}, falta la respuesta de la DIAN. Se vuelve a consultar sola` };
}

// ---------------------------------------------------------------------
// Llamadas a la API
// ---------------------------------------------------------------------
let tokenGuardado: { valor: string; vence: number; usuario: string } | null = null;

export class ClienteSiigo {
  private base: string;
  constructor(
    private cred: CredencialesSiigo,
    private pedir: typeof fetch = fetch,
  ) {
    this.base = (cred.url || "https://api.siigo.com").replace(/\/+$/, "");
  }

  private async token() {
    const ahora = Date.now();
    if (tokenGuardado && tokenGuardado.usuario === this.cred.usuario && tokenGuardado.vence > ahora) return tokenGuardado.valor;
    const r = await this.pedir(`${this.base}/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Partner-Id": this.cred.partner || "IkigaiPOS" },
      body: JSON.stringify({ username: this.cred.usuario, access_key: this.cred.llave }),
    });
    const c = (await r.json().catch(() => ({}))) as Fila;
    if (!r.ok || !c.access_token) throw new ErrorSiigo(`Siigo no aceptó el usuario y la llave de API. ${erroresSiigo(c)}`.trim(), "error");
    const segundos = Number(c.expires_in) || 86400;
    tokenGuardado = { valor: texto(c.access_token), vence: ahora + (segundos - 300) * 1000, usuario: texto(this.cred.usuario) };
    return tokenGuardado.valor;
  }

  async llamar(metodo: "GET" | "POST", ruta: string, cuerpo?: unknown): Promise<{ status: number; cuerpo: Fila }> {
    const control = new AbortController();
    const espera = setTimeout(() => control.abort(), 25000);
    try {
      const r = await this.pedir(`${this.base}${ruta}`, {
        method: metodo,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${await this.token()}`,
          "Partner-Id": this.cred.partner || "IkigaiPOS",
        },
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
        signal: control.signal,
      });
      if (r.status === 401) tokenGuardado = null;
      return { status: r.status, cuerpo: (await r.json().catch(() => ({}))) as Fila };
    } catch (e) {
      if (e instanceof ErrorSiigo) throw e;
      const abortado = (e as Error).name === "AbortError";
      throw new ErrorSiigo(abortado ? "Siigo no respondió a tiempo" : `Sin conexión con Siigo: ${(e as Error).message}`, "error");
    } finally {
      clearTimeout(espera);
    }
  }
}

export class ErrorSiigo extends Error {
  constructor(
    mensaje: string,
    public estado: ResultadoEnvio["estado"],
  ) {
    super(mensaje);
  }
}

const clientesConocidos = new Set<string>();

async function asegurarCliente(api: ClienteSiigo, d: DocumentoNormalizado) {
  const id = d.adquirente.documento;
  if (clientesConocidos.has(id)) return;
  const busca = await api.llamar("GET", `/v1/customers?identification=${encodeURIComponent(id)}`);
  const resultados = (busca.cuerpo.results ?? []) as unknown[];
  if (busca.status === 200 && resultados.length) {
    clientesConocidos.add(id);
    return;
  }
  const crea = await api.llamar("POST", "/v1/customers", clienteSiigo(d));
  const msg = erroresSiigo(crea.cuerpo);
  if (crea.status >= 300 && !/exist/i.test(msg)) throw new ErrorSiigo(`No se pudo crear el cliente ${id} en Siigo. ${msg}`, "rechazado");
  clientesConocidos.add(id);
}

// Si la respuesta de un envío anterior se perdió, busca la factura por la
// marca de las observaciones para no crearla dos veces
async function buscarPorMarca(api: ClienteSiigo, ruta: string, tipoDoc: number, marca: string) {
  const hoy = hoyBogota();
  const r = await api.llamar("GET", `${ruta}?document_id=${tipoDoc}&date_start=${hoy}&date_end=${hoy}&page_size=100`);
  const lista = (r.cuerpo.results ?? []) as Fila[];
  return lista.find((x) => texto(x.observations).includes(marca)) ?? null;
}

export async function enviarASiigo(f: FuenteDian, d: DocumentoNormalizado, cred: CredencialesSiigo, pedir: typeof fetch = fetch): Promise<ResultadoEnvio> {
  const sin = (estado: ResultadoEnvio["estado"], mensaje: string, respuesta: unknown = null): ResultadoEnvio => ({ estado, cufe: null, qr: null, mensaje, respuesta });
  if (!cred.usuario || !cred.llave) return sin("error", "Falta configurar SIIGO_USUARIO y SIIGO_ACCESS_KEY en el servidor");

  const cfg = configSiigo(f.configuracion);
  const esNota = d.tipo === "nota_credito";
  const ruta = esNota ? "/v1/credit-notes" : "/v1/invoices";
  const api = new ClienteSiigo(cred, pedir);
  const anterior = (f.documento.respuesta ?? null) as Fila | null;

  try {
    // Ya existe en Siigo: solo se consulta, y si quedó en borrador se manda a la DIAN
    let existente: Fila | null = anterior && texto(anterior.id) ? anterior : null;
    const armado = armarSiigo(f, d, cfg);
    if (!existente && Number(f.documento.intentos ?? 1) > 1 && (esNota ? cfg.notaCreditoId : cfg.documentoId)) {
      existente = await buscarPorMarca(api, ruta, Number(esNota ? cfg.notaCreditoId : cfg.documentoId), marcaSiigo(d.documento_id));
    }
    if (existente) {
      const id = encodeURIComponent(texto(existente.id));
      let actual = await api.llamar("GET", `${ruta}/${id}`);
      const estado = texto((actual.cuerpo.stamp as Fila | undefined)?.status).toLowerCase();
      if (actual.status === 200 && (estado === "draft" || estado === "")) {
        await api.llamar("POST", `${ruta}/${id}/stamp`, {});
        actual = await api.llamar("GET", `${ruta}/${id}`);
      }
      if (actual.status !== 200) return { ...sin("enviado", `Siigo no devolvió la factura ${texto(existente.name)}. ${erroresSiigo(actual.cuerpo)}`.trim()), respuesta: existente };
      return leerFacturaSiigo(actual.cuerpo, d.ambiente);
    }

    if (armado.faltan.length) return sin("error", `Falta para Siigo: ${armado.faltan.join(", ")}`);
    await asegurarCliente(api, d);
    const r = await api.llamar("POST", ruta, armado.cuerpo);
    if (r.status === 201 || r.status === 200) return leerFacturaSiigo(r.cuerpo, d.ambiente);
    const msg = erroresSiigo(r.cuerpo) || `Respuesta ${r.status}`;
    if (r.status === 400 || r.status === 422) return sin("rechazado", `Siigo no aceptó el documento. ${msg}`, r.cuerpo);
    return sin("error", `Siigo respondió ${r.status}. ${msg}`, r.cuerpo);
  } catch (e) {
    if (e instanceof ErrorSiigo) return sin(e.estado, e.message, anterior);
    return sin("error", (e as Error).message, anterior);
  }
}
