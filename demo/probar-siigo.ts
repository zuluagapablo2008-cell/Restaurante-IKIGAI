/* eslint-disable @typescript-eslint/no-explicit-any */
// Prueba del conector de Siigo contra un Siigo de mentira que responde con
// los mismos campos de la API real. No sale a internet
import { armarDocumento, type FuenteDian } from "../src/lib/dian";
import { armarSiigo, configSiigo, enviarASiigo } from "../src/lib/siigo";

let fallos = 0;
const revisar = (ok: boolean, texto: string) => {
  if (!ok) fallos++;
  console.log(ok ? "  ok" : "  FALLA", texto);
};

function fuente(extra: Partial<FuenteDian> = {}): FuenteDian {
  return {
    documento: { id: 41, tipo: "factura_electronica", prefijo: "FE", numero: 7005, ambiente: "pruebas", created_at: new Date().toISOString(), intentos: 1, respuesta: null },
    pedido: { id: 900, subtotal: 108000, descuento: 0, propina: 10800, costo_domicilio: 0, total: 118800, created_at: new Date().toISOString() },
    items: [
      { id: 1, codigo: null, producto_id: 10, nombre: "Dragon roll", variante: null, cantidad: 2, precio_unitario: 39000 },
      { id: 2, codigo: null, producto_id: 11, nombre: "Gyozas", variante: null, cantidad: 1, precio_unitario: 30000 },
    ],
    pagos: [
      { metodo: "efectivo", monto: 60000, codigo_dian: "10", siigo_id: 5636 },
      { metodo: "tarjeta", monto: 58800, codigo_dian: "48", siigo_id: 5637 },
    ],
    adquirente: { tipo_documento: "13", documento: "222222222222", nombre: "Consumidor final" },
    resolucion: { numero: "18764000000001", fecha: "2026-01-01", prefijo: "FE", desde: 1, hasta: 9999, vigente_desde: "2026-01-01", vigente_hasta: "2027-12-31" },
    impuesto: { nombre: "Impuesto al consumo 8%", tipo: "INC", codigo_dian: "04", porcentaje: 8, siigo_id: 7081 },
    devolucion: null,
    referencia: null,
    emisor: { nit: "901234567", razon_social: "Ikigai Fusion Food SAS", nombre_comercial: "Ikigai" },
    configuracion: { proveedor: "siigo", ambiente: "pruebas", siigo_documento_id: 24446, siigo_vendedor_id: 629, siigo_codigo_producto: "IKIGAI-VENTA" },
    ...extra,
  };
}

// Siigo de mentira
function siigoFalso(opciones: { estado?: string; fallaCrear?: boolean; existe?: boolean } = {}) {
  const llamadas: { metodo: string; ruta: string; cuerpo: any; headers: any }[] = [];
  const pedir = (async (url: string, init: any) => {
    const ruta = url.replace("https://api.siigo.com", "");
    const cuerpo = init.body ? JSON.parse(init.body) : null;
    llamadas.push({ metodo: init.method, ruta, cuerpo, headers: init.headers });
    const r = (status: number, json: unknown) => new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
    if (ruta === "/auth") return cuerpo.access_key === "llave-buena" ? r(200, { access_token: "tok-123", expires_in: 86400 }) : r(401, { Errors: [{ Message: "Invalid credentials" }] });
    if (ruta.startsWith("/v1/customers?")) return r(200, { results: opciones.existe === false ? [] : [{ id: "c1" }] });
    if (ruta === "/v1/customers") return r(201, { id: "c2" });
    if (ruta === "/v1/invoices" && init.method === "POST") {
      if (opciones.fallaCrear) return r(400, { Errors: [{ Code: "invalid_total_payments", Message: "The total payments must be equal to the total invoice", Params: ["payments"] }] });
      return r(201, {
        id: "a7f3-uuid",
        name: "FV-1-1523",
        number: 1523,
        prefix: "FV",
        total: 108000,
        stamp: { status: opciones.estado ?? "Accepted", cufe: opciones.estado === "Draft" ? null : "cufe-abc-123" },
      });
    }
    if (ruta.startsWith("/v1/invoices?")) return r(200, { results: [{ id: "perdida-uuid", name: "FV-1-1520", observations: "Venta pedido 900. Ikigai-D41" }] });
    if (ruta.startsWith("/v1/invoices/") && ruta.endsWith("/stamp")) return r(200, {});
    if (ruta.startsWith("/v1/invoices/")) return r(200, { id: ruta.split("/")[3], name: "FV-1-1520", number: 1520, prefix: "FV", stamp: { status: "Accepted", cufe: "cufe-recuperado" } });
    return r(404, { Errors: [{ Message: "No existe" }] });
  }) as unknown as typeof fetch;
  return { pedir, llamadas };
}

const cred = { usuario: "api@ikigai.co", llave: "llave-buena", partner: "IkigaiPOS" };

async function main() {
  console.log("Armado del cuerpo");
  const f = fuente();
  const d = armarDocumento(f);
  const a = armarSiigo(f, d, configSiigo(f.configuracion));
  const c = a.cuerpo as any;
  revisar(a.faltan.length === 0, `sin faltantes ${a.faltan.join(", ")}`);
  revisar(c.document.id === 24446 && c.customer.identification === "222222222222", "tipo de documento y consumidor final");
  revisar(c.items.length === 2 && c.items[0].code === "IKIGAI-VENTA" && c.items[0].taxes[0].id === 7081, "items con producto e impuesto de Siigo");
  revisar(c.items[0].description === "Dragon roll" && c.items[0].quantity === 2, "cada plato con su nombre");
  const sumaPagos = c.payments.reduce((x: number, p: any) => x + p.value, 0);
  console.log("  total factura", a.total, "pagos", sumaPagos, JSON.stringify(c.payments));
  revisar(Math.abs(a.total - 108000) < 1 && Math.abs(sumaPagos - a.total) < 0.001, "la propina queda por fuera y los pagos suman el total");
  revisar(c.stamp.send === true && c.number === undefined, "va a la DIAN y Siigo pone el número");
  revisar(c.observations.includes("Ikigai-D41"), "marca para no duplicar");

  const conPropina = fuente({ configuracion: { ...f.configuracion!, siigo_codigo_propina: "PROPINA", siigo_numeracion: "ikigai" } });
  const b = armarSiigo(conPropina, armarDocumento(conPropina), configSiigo(conPropina.configuracion)).cuerpo as any;
  revisar(b.items.length === 3 && b.items[2].code === "PROPINA" && !b.items[2].taxes && b.number === 7005, "propina como producto y número propio");

  const sinIds = fuente({ pagos: [{ metodo: "nequi", monto: 118800, codigo_dian: "47", siigo_id: null }], configuracion: { proveedor: "siigo" } });
  const faltan = armarSiigo(sinIds, armarDocumento(sinIds), configSiigo(sinIds.configuracion)).faltan;
  console.log("  faltan:", faltan.join(" | "));
  revisar(faltan.length === 3, "avisa lo que falta configurar");

  console.log("Envío aceptado");
  const s1 = siigoFalso();
  const r1 = await enviarASiigo(f, d, cred, s1.pedir);
  console.log("  ", r1.estado, r1.mensaje, r1.prefijo, r1.numero);
  revisar(r1.estado === "aceptado" && r1.cufe === "cufe-abc-123" && r1.numero === 1523 && r1.prefijo === "FV", "guarda CUFE y número de Siigo");
  revisar(s1.llamadas.every((x) => x.headers["Partner-Id"] === "IkigaiPOS"), "manda Partner-Id en cada llamada");
  revisar(s1.llamadas.some((x) => x.ruta === "/v1/invoices" && x.headers.Authorization === "Bearer tok-123"), "usa el token");

  console.log("Siigo la recibió pero la DIAN no ha respondido");
  const s2 = siigoFalso({ estado: "Draft" });
  const r2 = await enviarASiigo(f, d, cred, s2.pedir);
  revisar(r2.estado === "enviado" && (r2.respuesta as any).id === "a7f3-uuid", "queda enviada con el id de Siigo");
  const s3 = siigoFalso();
  const r3 = await enviarASiigo(fuente({ documento: { ...f.documento, intentos: 2, respuesta: r2.respuesta } }), d, cred, s3.pedir);
  revisar(!s3.llamadas.some((x) => x.ruta === "/v1/invoices" && x.metodo === "POST"), "al reintentar no crea otra factura");
  revisar(r3.estado === "aceptado", "al reintentar consulta y queda aceptada");

  console.log("Respuesta perdida");
  const s4 = siigoFalso();
  const r4 = await enviarASiigo(fuente({ documento: { ...f.documento, intentos: 2, respuesta: null } }), d, cred, s4.pedir);
  revisar(r4.estado === "aceptado" && r4.cufe === "cufe-recuperado" && !s4.llamadas.some((x) => x.ruta === "/v1/invoices" && x.metodo === "POST"), "la encuentra por la marca y no la duplica");

  console.log("Errores");
  const r5 = await enviarASiigo(f, d, cred, siigoFalso({ fallaCrear: true }).pedir);
  console.log("  ", r5.mensaje);
  revisar(r5.estado === "rechazado" && r5.mensaje.includes("total payments"), "muestra el error de Siigo");
  const r6 = await enviarASiigo(f, d, { ...cred, usuario: "otro", llave: "mala" }, siigoFalso().pedir);
  revisar(r6.estado === "error" && r6.mensaje.includes("no aceptó"), "credenciales malas");
  const r7 = await enviarASiigo(f, d, {}, siigoFalso().pedir);
  revisar(r7.estado === "error" && r7.mensaje.includes("SIIGO_USUARIO"), "sin credenciales en el servidor");

  console.log("Cliente con NIT que no está en Siigo");
  const s8 = siigoFalso({ existe: false });
  const conCliente = fuente({ adquirente: { tipo_documento: "31", documento: "900123456", nombre: "Empresa Ejemplo SAS", correo: "compras@ejemplo.co" } });
  await enviarASiigo(conCliente, armarDocumento(conCliente), cred, s8.pedir);
  const creado = s8.llamadas.find((x) => x.ruta === "/v1/customers");
  revisar(!!creado && creado.cuerpo.person_type === "Company" && creado.cuerpo.check_digit, "lo crea en Siigo antes de facturar");
  const fac = s8.llamadas.find((x) => x.ruta === "/v1/invoices");
  revisar(fac?.cuerpo.mail.send === true, "Siigo le manda la factura al correo");

  console.log("Nota crédito");
  const nota = fuente({
    documento: { ...f.documento, id: 42, tipo: "nota_credito", prefijo: null, numero: null },
    devolucion: { id: 1, valor: 39000, motivo: "Plato frío", items: [{ item_id: 1, cantidad: 1 }], forma_reembolso: "efectivo" } as any,
    referencia: { prefijo: "FV", numero: 1523, cufe: "cufe-abc-123", fecha: new Date().toISOString(), siigo_id: "a7f3-uuid" },
    configuracion: { ...f.configuracion!, siigo_nota_credito_id: 24447 },
  });
  const n = armarSiigo(nota, armarDocumento(nota), configSiigo(nota.configuracion));
  revisar(n.faltan.length === 0 && (n.cuerpo as any).invoice === "a7f3-uuid" && (n.cuerpo as any).document.id === 24447, "nota crédito contra la factura de Siigo");

  console.log(fallos ? `FALLOS: ${fallos}` : "TODO BIEN");
  if (fallos) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
