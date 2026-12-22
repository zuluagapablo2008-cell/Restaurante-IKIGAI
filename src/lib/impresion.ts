"use client";

// Impresión en la impresora térmica conectada al computador de caja.
// El navegador imprime en la impresora predeterminada. Para que salga sin
// ventana de confirmación, Chrome se abre con la opción --kiosk-printing
// (ver README).

import { cop, fechaCorta, fechaHora, hora, NOMBRE_CANAL, NOMBRE_METODO } from "./formato";
import type { Caja, Comanda, MetodoPago, Pedido, PedidoItem } from "./tipos";

const ANCHO_PAPEL = localAncho();

function localAncho() {
  if (typeof window === "undefined") return "80mm";
  return window.localStorage.getItem("ikigai-papel") === "58mm" ? "58mm" : "80mm";
}

function esc(texto: string | null | undefined) {
  return (texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function documento(cuerpo: string) {
  const ancho = ANCHO_PAPEL === "58mm" ? "48mm" : "72mm";
  return `<!doctype html><html><head><meta charset="utf-8"><title>Ikigai</title>
<style>
  @page { size: ${ANCHO_PAPEL} auto; margin: 0; }
  * { box-sizing: border-box; }
  body { width: ${ancho}; margin: 0 auto; padding: 2mm 0 6mm; font-family: "Courier New", monospace; font-size: 12px; color: #000; }
  .c { text-align: center; }
  .g { font-size: 18px; font-weight: bold; }
  .xg { font-size: 24px; font-weight: bold; }
  .b { font-weight: bold; }
  .linea { border-top: 1px dashed #000; margin: 4px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { vertical-align: top; padding: 1px 0; }
  td.n { text-align: right; white-space: nowrap; }
  .item { font-size: 16px; font-weight: bold; margin-top: 4px; }
  .nota { font-size: 14px; margin-left: 14px; }
  .inv { background: #000; color: #fff; padding: 2px 4px; }
  .qr svg { width: 34mm; height: 34mm; margin: 2mm auto; display: block; }
</style></head><body>${cuerpo}</body></html>`;
}

// La promoción y el descuento manual salen en líneas aparte
function lineasDescuento(p: Pedido) {
  if (!p.descuento) return "";
  const promo = Math.min(p.descuento_promo ?? 0, p.descuento);
  const manual = p.descuento - promo;
  return (
    (promo ? `<tr><td>Promoción ${esc(p.promo_detalle ?? "")}</td><td class="n">-${cop(promo)}</td></tr>` : "") +
    (manual ? `<tr><td>Descuento</td><td class="n">-${cop(manual)}</td></tr>` : "")
  );
}

function destino(d: Comanda["detalle"]) {
  if (d.canal === "mesa") return d.mesa ?? "Mesa";
  if (d.canal === "app") return d.tipo_entrega === "domicilio" ? "DOMICILIO APP" : "RECOGER APP";
  const ref = d.referencia_externa ? ` #${d.referencia_externa}` : "";
  return `${NOMBRE_CANAL[d.canal].toUpperCase()}${ref}`;
}

const TIEMPOS: [string, string][] = [
  ["entrada", "ENTRADA"],
  ["fuerte", "PLATO FUERTE"],
  ["postre", "POSTRE"],
  ["bebida", "BEBIDA"],
];

export function htmlComanda(c: Comanda, reimpresion = false) {
  const d = c.detalle;
  const anulacion = c.tipo === "anulacion";
  const linea = (i: Comanda["detalle"]["items"][number]) =>
    `<div class="item">${i.cantidad} x ${esc(i.nombre)}${i.variante && i.variante !== "Entero" ? ` (${esc(i.variante)})` : ""}</div>` +
    (i.notas ? `<div class="nota">» ${esc(i.notas)}</div>` : "");
  // Si el mesero marcó tiempos, la comanda sale agrupada como en el POS anterior
  const conTiempo = d.items.some((i) => i.tiempo);
  const items = conTiempo
    ? [...TIEMPOS, ["", "SIN TIEMPO"]]
        .map(([k, t]) => {
          const del = d.items.filter((i) => (i.tiempo ?? "") === k);
          return del.length ? `<div class="c b inv" style="margin-top:6px">${t}</div>${del.map(linea).join("")}` : "";
        })
        .join("")
    : d.items.map(linea).join("");
  return documento(`
    <div class="c b">IKIGAI · COCINA</div>
    ${anulacion ? `<div class="c xg inv">ANULAR</div>` : ""}
    ${reimpresion ? `<div class="c b">REIMPRESIÓN</div>` : ""}
    <div class="c xg">${esc(destino(d))}</div>
    <div class="c">Pedido ${d.pedido_id} · Comanda ${c.id}</div>
    <div class="c">${esc(d.fecha)} · ${esc(d.mesero)}${d.personas ? ` · # Per. ${d.personas}` : ""}</div>
    ${d.cliente ? `<div class="c">Cliente: ${esc(d.cliente)}</div>` : ""}
    <div class="linea"></div>
    ${items}
    ${d.notas_pedido && !anulacion ? `<div class="linea"></div><div class="b">Nota: ${esc(d.notas_pedido)}</div>` : ""}
    ${anulacion && d.motivo ? `<div class="linea"></div><div>Motivo: ${esc(d.motivo)}</div>` : ""}
    <div class="linea"></div>
    <div class="c" style="font-size:10px">Hora impresa ${hora(new Date())}</div>
  `);
}

function filasItems(items: PedidoItem[]) {
  const activos = items.filter((i) => i.estado !== "anulado");
  return activos
    .map(
      (i) =>
        `<tr><td>${i.cantidad} ${esc(i.nombre)}${i.variante && i.variante !== "Entero" ? ` ${esc(i.variante)}` : ""}${i.cortesia ? " · CORTESÍA" : ""}${
          i.cantidad > 1 && i.precio_unitario ? `<br><span style="font-size:10px">${i.cantidad} x ${cop(i.precio_unitario)}</span>` : ""
        }</td><td class="n">${cop(i.precio_unitario * i.cantidad)}</td></tr>`,
    )
    .join("");
}

// Datos que acompañan la precuenta y el comprobante
export interface DatosImpresion {
  enc?: Encabezado;
  mesero?: string;
  usuario?: string;
  cliente?: { nombre: string; documento?: string | null } | null;
  nombreMetodo?: (m: MetodoPago) => string;
  // Datos de la factura electrónica: número, resolución, CUFE y el QR ya dibujado en SVG
  factura?: {
    resolucion?: string | null;
    prefijo?: string | null;
    numero?: number | null;
    estado?: string | null;
    cufe?: string | null;
    qrSvg?: string | null;
  } | null;
  // prefactura: lo que se le entrega al cliente al pagar. factura: la
  // representación gráfica de la factura electrónica con CUFE y QR
  documento?: "prefactura" | "factura";
}

export function htmlPrecuenta(p: Pedido, items: PedidoItem[], mesa: string, propinaSugerida: number, d: DatosImpresion = {}) {
  const base = p.subtotal - p.descuento;
  const propina = Math.round((base * propinaSugerida) / 100);
  const aviso =
    d.enc?.texto_precuenta ||
    "Este documento no equivale a factura, pre factura, cuenta de cobro o similares. Por favor no olvide reclamar su factura luego de realizar su pago.";
  return documento(`
    <div class="c" style="font-size:10px">${esc(aviso)}</div>
    <div class="linea"></div>
    ${cabecera(d.enc)}
    <div class="linea"></div>
    <div class="c b">PRECUENTA</div>
    <table>
      <tr><td>Orden Nro</td><td class="n b">${p.id}</td></tr>
      <tr><td>Fecha</td><td class="n">${fechaHora(new Date())}</td></tr>
      ${d.mesero ? `<tr><td>Mesero</td><td class="n">${esc(d.mesero)}</td></tr>` : ""}
      <tr><td>Cliente</td><td class="n">${esc(d.cliente?.nombre ?? p.cliente_nombre ?? "Ocasional")}</td></tr>
      ${d.cliente?.documento ? `<tr><td>Identificación</td><td class="n">${esc(d.cliente.documento)}</td></tr>` : ""}
      <tr><td>Mesa</td><td class="n b">${esc(mesa)}</td></tr>
      ${p.personas ? `<tr><td># Personas</td><td class="n">${p.personas}</td></tr>` : ""}
    </table>
    <div class="linea"></div>
    <table>${filasItems(items)}</table>
    <div class="linea"></div>
    <table>
      <tr><td>Valor bruto</td><td class="n">${cop(p.subtotal)}</td></tr>
      ${lineasDescuento(p)}
      ${p.costo_domicilio ? `<tr><td>Domicilio</td><td class="n">${cop(p.costo_domicilio)}</td></tr>` : ""}
      <tr><td class="b">Total factura</td><td class="n b">${cop(base + p.costo_domicilio)}</td></tr>
      <tr><td>Propina sugerida ${propinaSugerida}%</td><td class="n">${cop(propina)}</td></tr>
      <tr><td class="g">TOTAL A PAGAR</td><td class="n g">${cop(base + p.costo_domicilio + propina)}</td></tr>
    </table>
    <div class="linea"></div>
    <div style="font-size:11px">¿Desea incluir el valor del servicio en la factura? SÍ ___ NO ___</div>
    <div class="c" style="font-size:10px">La propina es voluntaria y corresponde al ${propinaSugerida}% del consumo. Puede aceptarla, rechazarla o modificarla.</div>
    <div class="linea"></div>
    ${d.usuario ? `<div style="font-size:10px">Orden generada por: ${esc(d.usuario)}</div>` : ""}
  `);
}

export function htmlRecibo(
  p: Pedido,
  items: PedidoItem[],
  destinoTexto: string,
  pagos: { metodo: MetodoPago; monto: number }[],
  recibido?: number,
  d: DatosImpresion = {},
) {
  const efectivo = pagos.filter((x) => x.metodo === "efectivo").reduce((a, x) => a + x.monto, 0);
  const cambio = recibido && recibido > efectivo ? recibido - efectivo : 0;
  const nombre = (m: MetodoPago) => d.nombreMetodo?.(m) ?? NOMBRE_METODO[m] ?? m;
  const pre = d.documento === "prefactura";
  // Con Siigo el número real de la factura es el que pone Siigo
  const numeroFe = p.factura_numero
    ? d.factura?.numero
      ? `${d.factura.prefijo ?? ""}${d.factura.numero}`
      : `${p.factura_prefijo ?? ""}${p.factura_numero}`
    : "";
  const titulo = pre ? `PREFACTURA<br>Orden ${p.id}` : numeroFe ? `FACTURA ELECTRÓNICA DE VENTA<br>No. ${esc(numeroFe)}` : "COMPROBANTE DE PAGO";
  const pie = pre
    ? numeroFe
      ? `<div class="c" style="font-size:10px">Este documento no es la factura electrónica. ${
          d.factura?.cufe ? `La factura electrónica No. ${esc(numeroFe)} ya fue aceptada por la DIAN` : `La factura electrónica No. ${esc(numeroFe)} está en validación con la DIAN`
        }. La emite Siigo y le llega al correo si lo dio. Si la necesita impresa, pídala en caja.</div>`
      : `<div class="c" style="font-size:10px">Este documento no es factura electrónica.</div>`
    : !p.factura_numero
      ? `<div class="c" style="font-size:10px">Este comprobante no es factura electrónica.</div>`
      : d.factura?.cufe
        ? `<div class="linea"></div>
    ${d.factura.qrSvg ? `<div class="c qr">${d.factura.qrSvg}</div>` : ""}
    <div class="c" style="font-size:9px;word-break:break-all">CUFE ${esc(d.factura.cufe)}</div>
    <div class="c" style="font-size:10px">Representación gráfica de la factura electrónica de venta</div>`
        : `<div class="c" style="font-size:10px">Factura electrónica en validación con la DIAN. Se puede reimprimir con el CUFE y el QR desde Documentos DIAN.</div>`;
  return documento(`
    ${cabecera(d.enc)}
    <div class="linea"></div>
    <div class="c b">${titulo}</div>
    ${!pre && p.factura_numero && d.factura?.resolucion ? `<div class="c" style="font-size:10px">Resolución DIAN ${esc(d.factura.resolucion)}</div>` : ""}
    <table>
      <tr><td>Fecha</td><td class="n">${fechaHora(new Date())}</td></tr>
      <tr><td>Orden</td><td class="n">${p.id}</td></tr>
      <tr><td>Mesa</td><td class="n">${esc(destinoTexto)}</td></tr>
      ${d.mesero ? `<tr><td>Vendedor</td><td class="n">${esc(d.mesero)}</td></tr>` : ""}
      <tr><td>Cliente</td><td class="n">${esc(d.cliente?.nombre ?? (p.factura_numero ? "Consumidor final" : (p.cliente_nombre ?? "Ocasional")))}</td></tr>
      ${d.cliente?.documento ? `<tr><td>NIT o C.C.</td><td class="n">${esc(d.cliente.documento)}</td></tr>` : p.factura_numero ? `<tr><td>NIT o C.C.</td><td class="n">222222222222</td></tr>` : ""}
    </table>
    <div class="linea"></div>
    <table>${filasItems(items)}</table>
    <div class="linea"></div>
    <table>
      <tr><td>Valor bruto</td><td class="n">${cop(p.subtotal)}</td></tr>
      ${lineasDescuento(p)}
      ${p.costo_domicilio ? `<tr><td>Domicilio</td><td class="n">${cop(p.costo_domicilio)}</td></tr>` : ""}
      <tr><td>Total factura</td><td class="n">${cop(p.subtotal - p.descuento + p.costo_domicilio)}</td></tr>
      ${p.propina ? `<tr><td>Propina voluntaria</td><td class="n">${cop(p.propina)}</td></tr>` : ""}
      <tr><td class="g">TOTAL</td><td class="n g">${cop(p.total)}</td></tr>
      ${recibido ? `<tr><td>Recibe</td><td class="n">${cop(recibido)}</td></tr><tr><td>Cambio</td><td class="n">${cop(cambio)}</td></tr>` : ""}
    </table>
    <div class="linea"></div>
    <div class="b">Detalle de las formas de pago</div>
    <table>${pagos.map((x) => `<tr><td>${esc(nombre(x.metodo))}</td><td class="n">${cop(x.monto)}</td></tr>`).join("")}</table>
    <div class="linea"></div>
    <div class="c">${esc(d.enc?.texto_pie || "¡Gracias por su compra!")}</div>
    ${d.usuario ? `<div class="c" style="font-size:10px">Cajero: ${esc(d.usuario)}</div>` : ""}
    ${pie}
  `);
}

// Prefactura que sale con el domicilio o con el pedido para recoger, junto
// con la comanda. La factura electrónica la hace Siigo al cobrar
export function htmlFactura(
  p: Pedido,
  items: PedidoItem[],
  extra: { barrio?: string | null; negocio?: string; telefono?: string | null; direccionLocal?: string | null; borrador?: boolean },
) {
  const metodo = p.metodo_pago_previsto ? NOMBRE_METODO[p.metodo_pago_previsto] : "Por definir";
  const cambio = p.metodo_pago_previsto === "efectivo" && p.paga_con && p.paga_con > p.total ? p.paga_con - p.total : 0;
  const domicilioBase = p.costo_domicilio - (p.recargo_lluvia ?? 0);
  const km = p.distancia_km ? ` ${String(p.distancia_km).replace(".", ",")} km` : "";
  return documento(`
    ${extra.borrador ? `<div class="c b inv">VISTA PREVIA</div>` : ""}
    <div class="c g">IKIGAI</div>
    <div class="c">FUSION FOOD</div>
    ${extra.direccionLocal ? `<div class="c" style="font-size:10px">${esc(extra.direccionLocal)}</div>` : ""}
    ${extra.telefono ? `<div class="c" style="font-size:10px">Tel. ${esc(extra.telefono)}</div>` : ""}
    <div class="linea"></div>
    <div class="c b">PREFACTURA · PEDIDO ${p.id}</div>
    <div class="c">${p.tipo_entrega === "domicilio" ? "DOMICILIO" : "RECOGE EN EL LOCAL"}</div>
    <div class="c">${fechaHora(new Date())}</div>
    <div class="linea"></div>
    <div><span class="b">Cliente:</span> ${esc(p.cliente_nombre)}</div>
    ${p.cliente_telefono ? `<div><span class="b">Tel:</span> ${esc(p.cliente_telefono)}</div>` : ""}
    ${
      p.tipo_entrega === "domicilio"
        ? `${extra.barrio ? `<div><span class="b">Barrio:</span> ${esc(extra.barrio)}</div>` : ""}
    <div class="item">${esc(p.direccion)}</div>
    ${p.detalle_direccion ? `<div class="b">${esc(p.detalle_direccion)}</div>` : ""}
    ${p.referencia_direccion ? `<div>Indicaciones: ${esc(p.referencia_direccion)}</div>` : ""}`
        : ""
    }
    <div class="linea"></div>
    <table>${filasItems(items)}</table>
    <div class="linea"></div>
    <table>
      <tr><td>Subtotal</td><td class="n">${cop(p.subtotal)}</td></tr>
      ${lineasDescuento(p)}
      ${p.tipo_entrega === "domicilio" ? `<tr><td>Domicilio${km}</td><td class="n">${cop(domicilioBase)}</td></tr>` : ""}
      ${p.recargo_lluvia ? `<tr><td>Bono por lluvia</td><td class="n">${cop(p.recargo_lluvia)}</td></tr>` : ""}
      ${p.propina ? `<tr><td>Propina</td><td class="n">${cop(p.propina)}</td></tr>` : ""}
      <tr><td class="g">TOTAL</td><td class="n g">${cop(p.total)}</td></tr>
    </table>
    <div class="linea"></div>
    <div><span class="b">Pago:</span> ${esc(metodo)}${p.pagado ? " · PAGADO" : ""}</div>
    ${p.paga_con && p.metodo_pago_previsto === "efectivo" ? `<div><span class="b">Paga con:</span> ${cop(p.paga_con)}</div>` : ""}
    ${cambio ? `<div class="item">LLEVAR CAMBIO: ${cop(cambio)}</div>` : ""}
    ${p.notas ? `<div class="linea"></div><div class="b">Nota: ${esc(p.notas)}</div>` : ""}
    <div class="linea"></div>
    <div class="c">¡Gracias por pedir en Ikigai!</div>
    <div class="c" style="font-size:10px">Precios con impuesto al consumo incluido. Este documento no es la factura electrónica. ${
      p.pagado ? "La factura electrónica ya se hizo al pagar" : "La factura electrónica se hace al pagar"
    } y le llega al correo si lo dio.</div>
  `);
}

export function htmlCierreCaja(c: Caja, abiertaPor: string, cerradaPor: string) {
  const r = c.resumen;
  const metodos = r
    ? Object.entries(r.por_metodo)
        .map(([m, v]) => `<tr><td>${NOMBRE_METODO[m as MetodoPago] ?? m}</td><td class="n">${cop(v as number)}</td></tr>`)
        .join("")
    : "";
  const propinas = r?.propinas_por_mesero
    .map((x) => `<tr><td>${esc(x.mesero)}</td><td class="n">${cop(x.propina)}</td></tr>`)
    .join("");
  return documento(`
    <div class="c g">IKIGAI</div>
    <div class="c b">CIERRE DE CAJA #${c.id}</div>
    <div class="c">Abrió ${esc(abiertaPor)} · ${fechaHora(c.abierta_at)}</div>
    <div class="c">Cerró ${esc(cerradaPor)} · ${fechaHora(c.cerrada_at)}</div>
    <div class="linea"></div>
    <table>
      <tr><td>Pedidos</td><td class="n">${r?.pedidos ?? 0}</td></tr>
      <tr><td>Ventas</td><td class="n">${cop(r?.ventas)}</td></tr>
      <tr><td>Domicilios</td><td class="n">${cop(r?.domicilios)}</td></tr>
      <tr><td>Propinas</td><td class="n">${cop(r?.propinas)}</td></tr>
      <tr><td>Descuentos</td><td class="n">${cop(r?.descuentos)}</td></tr>
      <tr><td class="b">Recaudado</td><td class="n b">${cop(r?.total_recaudado)}</td></tr>
    </table>
    <div class="linea"></div>
    <div class="b">Por método de pago</div>
    <table>${metodos}</table>
    <div class="linea"></div>
    <table>
      <tr><td>Base inicial</td><td class="n">${cop(c.base_inicial)}</td></tr>
      <tr><td>Efectivo esperado</td><td class="n">${cop(c.efectivo_esperado)}</td></tr>
      <tr><td>Efectivo contado</td><td class="n">${cop(c.efectivo_contado)}</td></tr>
      <tr><td class="b">Diferencia</td><td class="n b">${cop(c.diferencia)}</td></tr>
    </table>
    <div class="linea"></div>
    <div class="b">Propinas por mesero</div>
    <table>${propinas ?? ""}</table>
    <div class="linea"></div>
    <table>
      <tr><td>Productos anulados</td><td class="n">${r?.items_anulados ?? 0}</td></tr>
      <tr><td>Valor anulado</td><td class="n">${cop(r?.valor_anulado)}</td></tr>
    </table>
    ${c.notas ? `<div class="linea"></div><div>Notas: ${esc(c.notas)}</div>` : ""}
    <br><br><div class="c">Firma ____________________</div>
  `);
}

// Imprime un documento en un iframe oculto y espera a que termine
export function imprimirHTML(html: string): Promise<void> {
  return new Promise((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);
    const fin = () => {
      setTimeout(() => {
        iframe.remove();
        resolve();
      }, 300);
    };
    const doc = iframe.contentDocument;
    if (!doc || !iframe.contentWindow) {
      iframe.remove();
      resolve();
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    const ventana = iframe.contentWindow;
    let terminado = false;
    const terminar = () => {
      if (terminado) return;
      terminado = true;
      fin();
    };
    ventana.addEventListener("afterprint", terminar);
    setTimeout(() => {
      ventana.focus();
      ventana.print();
      // Algunos navegadores no disparan afterprint en modo kiosco
      setTimeout(terminar, 1500);
    }, 150);
  });
}

// ---------------------------------------------------------------------
// Documentos de caja, bonos, cotizaciones e informe diario
// ---------------------------------------------------------------------
export interface Encabezado {
  nombre?: string;
  razon_social?: string;
  nit?: string;
  regimen?: string;
  direccion?: string;
  telefono?: string;
  ciudad?: string;
  texto_precuenta?: string;
  texto_encabezado?: string;
  texto_pie?: string;
}

function cabecera(e?: Encabezado) {
  return `
    <div class="c g">${esc(e?.nombre || "IKIGAI")}</div>
    ${e?.razon_social ? `<div class="c">${esc(e.razon_social)}</div>` : `<div class="c">FUSION FOOD</div>`}
    ${e?.nit ? `<div class="c">NIT ${esc(e.nit)}</div>` : ""}
    ${e?.direccion ? `<div class="c">${esc(e.direccion)}</div>` : ""}
    ${e?.telefono ? `<div class="c">Teléfono ${esc(e.telefono)}</div>` : ""}
    ${e?.ciudad ? `<div class="c">${esc(e.ciudad)}</div>` : ""}
    ${e?.regimen ? `<div class="c">${esc(e.regimen)}</div>` : ""}
    ${e?.texto_encabezado ? `<div class="c">${esc(e.texto_encabezado)}</div>` : ""}`;
}

// Cualquier informe en el rollo de la impresora de caja, vertical y angosto.
// Con pocas columnas sale como tabla. Con muchas, cada fila sale como un
// bloque con una línea por dato. Si trae sección, se agrupa por sección
export interface InformeRollo {
  titulo: string;
  lineas: string[];
  columnas: { clave: string; etiqueta: string; numero: boolean }[];
  filas: { celdas: Record<string, string>; resaltar?: boolean }[];
  totales?: Record<string, string> | null;
}

export function htmlInformeRollo(d: InformeRollo, e?: Encabezado) {
  const cols = d.columnas;
  const cab = `${cabecera(e)}
    <div class="linea"></div>
    <div class="c b">${esc(d.titulo.toUpperCase())}</div>
    ${d.lineas.map((l) => `<div class="c">${esc(l)}</div>`).join("")}
    <div class="linea"></div>`;
  let cuerpo = "";
  const conSeccion = cols[0]?.clave === "seccion";
  if (conSeccion) {
    let actual = "";
    const resto = cols.slice(1);
    for (const f of d.filas) {
      const sec = f.celdas.seccion ?? "";
      if (sec !== actual) {
        cuerpo += `${actual ? "</table>" : ""}<div class="b" style="margin-top:6px">${esc(sec.toUpperCase())}</div><table>`;
        actual = sec;
      }
      const [principal, ...valores] = resto;
      const derecha = valores.map((c) => f.celdas[c.clave]).filter(Boolean).join(" · ");
      cuerpo += `<tr${f.resaltar ? ' class="b"' : ""}><td>${esc(f.celdas[principal.clave])}</td><td class="n">${esc(derecha)}</td></tr>`;
    }
    if (actual) cuerpo += "</table>";
  } else if (cols.length <= 3) {
    cuerpo = `<table><tr>${cols.map((c) => `<td class="b${c.numero ? " n" : ""}">${esc(c.etiqueta)}</td>`).join("")}</tr>
      ${d.filas.map((f) => `<tr${f.resaltar ? ' class="b"' : ""}>${cols.map((c) => `<td${c.numero ? ' class="n"' : ""}>${esc(f.celdas[c.clave])}</td>`).join("")}</tr>`).join("")}
      </table>`;
  } else {
    const [primera, ...resto] = cols;
    cuerpo = d.filas
      .map(
        (f) => `<div class="b" style="margin-top:4px">${esc(f.celdas[primera.clave] || "")}</div><table>${resto
          .filter((c) => f.celdas[c.clave])
          .map((c) => `<tr><td>${esc(c.etiqueta)}</td><td class="n">${esc(f.celdas[c.clave])}</td></tr>`)
          .join("")}</table><div class="linea"></div>`,
      )
      .join("");
  }
  const tot = d.totales
    ? `<div class="linea"></div><div class="b">TOTALES</div><table>${cols
        .filter((c) => d.totales![c.clave])
        .map((c) => `<tr class="b"><td>${esc(c.etiqueta)}</td><td class="n">${esc(d.totales![c.clave])}</td></tr>`)
        .join("")}</table>`
    : "";
  return documento(`${cab}${cuerpo}${tot}<br><div class="c">${d.filas.length} filas</div>`);
}

export function htmlMovimiento(
  m: { tipo: string; numero: number; valor: number; forma_pago: string; descripcion: string | null; created_at: string; pedido_id: number | null; anulado?: boolean },
  concepto: string,
  tercero: string | null,
  usuario: string,
  e?: Encabezado,
) {
  const titulo = m.tipo === "ingreso" ? "COMPROBANTE DE INGRESO" : "COMPROBANTE DE EGRESO";
  return documento(`
    ${cabecera(e)}
    <div class="linea"></div>
    <div class="c b">${titulo}</div>
    <div class="c xg">${m.tipo === "ingreso" ? "I" : "E"}-${m.numero}</div>
    ${m.anulado ? `<div class="c inv">ANULADO</div>` : ""}
    <div class="c">${fechaHora(m.created_at)}</div>
    <div class="linea"></div>
    <table>
      <tr><td>Concepto</td><td class="n">${esc(concepto)}</td></tr>
      ${tercero ? `<tr><td>Tercero</td><td class="n">${esc(tercero)}</td></tr>` : ""}
      ${m.pedido_id ? `<tr><td>Orden</td><td class="n">${m.pedido_id}</td></tr>` : ""}
      <tr><td>Forma de pago</td><td class="n">${esc(NOMBRE_METODO[m.forma_pago as MetodoPago] ?? m.forma_pago)}</td></tr>
    </table>
    ${m.descripcion ? `<div>${esc(m.descripcion)}</div>` : ""}
    <div class="linea"></div>
    <div class="c xg">${cop(m.valor)}</div>
    <div class="linea"></div>
    <div>Registró: ${esc(usuario)}</div>
    <br><br><div>Recibí ____________________</div>
    <div>C.C. ____________________</div>
  `);
}

export function htmlBono(
  b: { codigo: string; tipo: string; valor_inicial: number; saldo: number; beneficiario: string | null; vence: string | null; notas: string | null; created_at: string },
  e?: Encabezado,
) {
  const titulo = b.tipo === "bono" ? "BONO DE REGALO" : "VALE PARA CONSUMO";
  return documento(`
    ${cabecera(e)}
    <div class="linea"></div>
    <div class="c b">${titulo}</div>
    <div class="c xg">${esc(b.codigo)}</div>
    <div class="linea"></div>
    ${b.beneficiario ? `<div class="c">Para ${esc(b.beneficiario)}</div>` : ""}
    <div class="c g">${cop(b.valor_inicial)}</div>
    ${b.saldo !== b.valor_inicial ? `<div class="c">Saldo disponible ${cop(b.saldo)}</div>` : ""}
    <div class="c">Emitido ${fechaHora(b.created_at)}</div>
    ${b.vence ? `<div class="c b">Válido hasta ${esc(b.vence)}</div>` : ""}
    ${b.notas ? `<div class="c">${esc(b.notas)}</div>` : ""}
    <div class="linea"></div>
    <div class="c" style="font-size:10px">Presenta este código al pagar. Se puede usar en varias visitas hasta agotar el saldo. No es canjeable por dinero.</div>
  `);
}

export function htmlCotizacion(
  c: { id: number; cliente_nombre: string; cliente_telefono: string | null; items: { nombre?: string; variante?: string | null; cantidad: number; precio?: number }[]; subtotal: number; validez_dias: number; notas: string | null; created_at: string; fecha_entrega?: string | null; anticipo?: number },
  e?: Encabezado,
) {
  const filas = c.items
    .map((i) => `<tr><td>${i.cantidad} x ${esc(i.nombre ?? "")}${i.variante ? ` (${esc(i.variante)})` : ""}</td><td class="n">${cop((i.precio ?? 0) * i.cantidad)}</td></tr>`)
    .join("");
  return documento(`
    ${cabecera(e)}
    <div class="linea"></div>
    <div class="c b">${c.fecha_entrega ? "PEDIDO COMERCIAL" : "COTIZACIÓN"} No. ${c.id}</div>
    <div class="c">${fechaHora(c.created_at)}</div>
    <div>Cliente: ${esc(c.cliente_nombre)}</div>
    ${c.cliente_telefono ? `<div>Teléfono: ${esc(c.cliente_telefono)}</div>` : ""}
    ${c.fecha_entrega ? `<div class="b">Entrega: ${fechaHora(c.fecha_entrega)}</div>` : ""}
    <div class="linea"></div>
    <table>${filas}</table>
    <div class="linea"></div>
    <table>
      <tr><td class="b">TOTAL</td><td class="n b">${cop(c.subtotal)}</td></tr>
      ${c.anticipo ? `<tr><td>Anticipo</td><td class="n">${cop(c.anticipo)}</td></tr><tr><td class="b">Saldo</td><td class="n b">${cop(c.subtotal - c.anticipo)}</td></tr>` : ""}
    </table>
    ${c.notas ? `<div class="linea"></div><div>${esc(c.notas)}</div>` : ""}
    <div class="linea"></div>
    <div class="c" style="font-size:10px">${c.fecha_entrega ? "Conserve este documento para reclamar su pedido." : `Precios con impuestos incluidos. Válida por ${c.validez_dias} días.`}</div>
  `);
}

// Comprobante de informe diario como el que pide la DIAN para la caja
export function htmlInformeDiario(
  c: Caja,
  fiscal: Record<string, unknown> | null,
  abiertaPor: string,
  cerradaPor: string,
  e?: Encabezado,
  extra?: { personas?: number; facturasPorMetodo?: Record<string, number> },
) {
  const r = c.resumen;
  const metodos = r
    ? Object.entries(r.por_metodo)
        .map(([m, v]) => {
          const declarado = c.declarado?.[m];
          const sistema = v as number;
          const cajero = m === "efectivo" ? c.efectivo_contado : declarado;
          const cant = extra?.facturasPorMetodo?.[m];
          return `<tr><td>${NOMBRE_METODO[m as MetodoPago] ?? m}${cant ? `<br><span style="font-size:10px">${cant} facturas</span>` : ""}</td><td class="n">${cop(sistema)}</td><td class="n">${cajero == null ? "" : cop(cajero)}</td></tr>`;
        })
        .join("")
    : "";
  const conteo = c.conteo_cierre
    ? Object.entries(c.conteo_cierre)
        .filter(([, n]) => n > 0)
        .sort((a, b) => Number(b[0]) - Number(a[0]))
        .map(([d, n]) => `<tr><td>${cop(Number(d))} x ${n}</td><td class="n">${cop(Number(d) * n)}</td></tr>`)
        .join("")
    : "";
  const movs = (r?.movimientos ?? [])
    .map((m) => `<tr><td>${m.tipo === "ingreso" ? "I" : "E"}-${m.numero} ${esc(m.concepto)}</td><td class="n">${m.tipo === "egreso" ? "-" : ""}${cop(m.valor)}</td></tr>`)
    .join("");
  const f = (k: string) => Number(fiscal?.[k] ?? 0);
  return documento(`
    ${cabecera(e)}
    <div class="linea"></div>
    <div class="c b">COMPROBANTE DE INFORME DIARIO</div>
    <div class="c b">ARQUEO No. ${c.id}</div>
    <div class="c">Apertura ${fechaHora(c.abierta_at)} · ${esc(abiertaPor)}</div>
    <div class="c">Cierre ${fechaHora(c.cerrada_at)} · ${esc(cerradaPor)}</div>
    <div class="linea"></div>
    <table>
      <tr><td>Factura inicial</td><td class="n">${esc(r?.factura_desde ?? "")}</td></tr>
      <tr><td>Factura final</td><td class="n">${esc(r?.factura_hasta ?? "")}</td></tr>
      <tr><td>Documentos</td><td class="n">${r?.facturas ?? r?.pedidos ?? 0}</td></tr>
      ${extra?.personas ? `<tr><td># Personas</td><td class="n">${extra.personas}</td></tr>` : ""}
    </table>
    <div class="linea"></div>
    <table>
      <tr><td>Venta bruta</td><td class="n">${cop(f("venta_bruta") || r?.ventas)}</td></tr>
      <tr><td>Descuentos</td><td class="n">${cop(r?.descuentos)}</td></tr>
      <tr><td>Base gravable</td><td class="n">${cop(f("base"))}</td></tr>
      <tr><td>Impuesto al consumo</td><td class="n">${cop(f("impuesto"))}</td></tr>
      <tr><td>Domicilios</td><td class="n">${cop(r?.domicilios)}</td></tr>
      <tr><td>Propinas</td><td class="n">${cop(r?.propinas)}</td></tr>
      <tr><td>Devoluciones</td><td class="n">${cop(r?.devoluciones)}</td></tr>
      <tr><td class="b">Total recaudado</td><td class="n b">${cop(r?.total_recaudado)}</td></tr>
    </table>
    <div class="linea"></div>
    <table>
      <tr><td class="b">Forma de pago</td><td class="n b">Sistema</td><td class="n b">Cajero</td></tr>
      ${metodos}
    </table>
    <div class="linea"></div>
    <table>
      <tr><td>Ingresos de caja</td><td class="n">${cop(r?.ingresos)}</td></tr>
      <tr><td>Egresos de caja</td><td class="n">-${cop(r?.egresos)}</td></tr>
      ${movs}
    </table>
    <div class="linea"></div>
    <table>
      <tr><td>Base inicial</td><td class="n">${cop(c.base_inicial)}</td></tr>
      <tr><td>Efectivo esperado</td><td class="n">${cop(c.efectivo_esperado)}</td></tr>
      <tr><td>Efectivo contado</td><td class="n">${cop(c.efectivo_contado)}</td></tr>
      <tr><td class="b">Diferencia</td><td class="n b">${cop(c.diferencia)}</td></tr>
    </table>
    ${conteo ? `<div class="linea"></div><div class="b">Conteo de efectivo</div><table>${conteo}</table>` : ""}
    <div class="linea"></div>
    <table>
      <tr><td>Productos anulados</td><td class="n">${r?.items_anulados ?? 0}</td></tr>
      <tr><td>Valor anulado</td><td class="n">${cop(r?.valor_anulado)}</td></tr>
      <tr><td>Cuentas que quedaron abiertas</td><td class="n">${r?.pedidos_abiertos ?? 0}</td></tr>
    </table>
    ${c.notas ? `<div class="linea"></div><div>Notas: ${esc(c.notas)}</div>` : ""}
    <br><br><div class="c">Firma cajero ____________________</div>
    <br><div class="c">Firma administrador ______________</div>
  `);
}

export function encabezadoDe(parametros: Record<string, Record<string, unknown>>): Encabezado {
  const f = parametros.facturacion ?? {};
  const t = (k: string) => (typeof f[k] === "string" ? (f[k] as string) : "");
  return {
    nombre: t("nombre_comercial") || "IKIGAI",
    razon_social: t("razon_social"),
    nit: t("nit"),
    regimen: t("regimen").startsWith("Por definir") ? "" : t("regimen"),
    direccion: t("direccion"),
    telefono: t("telefono"),
    ciudad: t("ciudad"),
    texto_precuenta: t("texto_precuenta"),
    texto_encabezado: t("texto_encabezado"),
    texto_pie: t("texto_pie"),
  };
}

// ---------------------------------------------------------------------
// Propinas: comprobante por persona y comprobante de liquidación
// ---------------------------------------------------------------------
export interface PartePropina {
  orden: number;
  hora: string;
  mesa: string | null;
  factura: string | null;
  propina: number;
  personas: number;
  minutos: number;
  parte: number;
  liquidado: string;
}

export function htmlPropinasPersona(
  persona: { nombre: string; cargo: string; horas?: number; turnos?: number },
  partes: PartePropina[],
  rango: string,
  e?: Encabezado,
) {
  const total = partes.reduce((a, x) => a + x.parte, 0);
  const filas = partes
    .map(
      (x) =>
        `<tr><td>${fechaCorta(x.hora)} ${hora(x.hora)} ${esc(x.mesa ?? "")} #${x.orden}<br><span style="font-size:10px">${cop(x.propina)} entre ${x.personas}</span></td><td class="n">${cop(x.parte)}</td></tr>`,
    )
    .join("");
  return documento(`
    ${cabecera(e)}
    <div class="linea"></div>
    <div class="c b">PROPINAS POR PERSONA</div>
    <div class="c g">${esc(persona.nombre)}</div>
    <div class="c">${esc(persona.cargo)}</div>
    <div class="c">${esc(rango)}</div>
    ${persona.horas != null ? `<div class="c">${persona.turnos ?? 0} turnos · ${String(persona.horas).replace(".", ",")} horas</div>` : ""}
    <div class="linea"></div>
    <table>${filas}</table>
    <div class="linea"></div>
    <table>
      <tr><td>Órdenes</td><td class="n">${partes.length}</td></tr>
      <tr><td>Ya pagado</td><td class="n">${cop(partes.filter((x) => x.liquidado === "Sí").reduce((a, x) => a + x.parte, 0))}</td></tr>
      <tr><td class="b">TOTAL</td><td class="n b">${cop(total)}</td></tr>
    </table>
    <div class="linea"></div>
    <div class="c" style="font-size:10px">Cada propina se reparte entre quienes marcaron presencia durante la orden.</div>
    <div class="c" style="font-size:10px">Impreso ${fechaHora(new Date())}</div>
  `);
}

export function htmlLiquidacionPropinas(
  l: { id: number; desde: string; hasta: string; total: number; ordenes: number; forma: string; liquido: string; anulada?: boolean },
  detalle: { nombre: string; cargo?: string; valor: number; ordenes: number; egreso?: number | null }[],
  e?: Encabezado,
) {
  const firmas = detalle
    .map(
      (d) => `
    <div class="linea"></div>
    <table><tr><td class="b">${esc(d.nombre)}</td><td class="n b">${cop(d.valor)}</td></tr>
    <tr><td>${d.ordenes} órdenes${d.egreso ? ` · Egreso E-${d.egreso}` : ""}</td><td></td></tr></table>
    <br><div>Recibí ____________________</div>`,
    )
    .join("");
  return documento(`
    ${cabecera(e)}
    <div class="linea"></div>
    <div class="c b">LIQUIDACIÓN DE PROPINAS</div>
    <div class="c xg">No. ${l.id}</div>
    ${l.anulada ? `<div class="c inv">ANULADA</div>` : ""}
    <div class="c">Del ${fechaHora(l.desde)}</div>
    <div class="c">al ${fechaHora(l.hasta)}</div>
    <div class="linea"></div>
    <table>
      <tr><td>Órdenes con propina</td><td class="n">${l.ordenes}</td></tr>
      <tr><td>Forma de pago</td><td class="n">${esc(l.forma)}</td></tr>
      <tr><td class="b">TOTAL</td><td class="n b">${cop(l.total)}</td></tr>
    </table>
    ${firmas}
    <div class="linea"></div>
    <div>Liquidó: ${esc(l.liquido)}</div>
    <div class="c" style="font-size:10px">Impreso ${fechaHora(new Date())}</div>
  `);
}

// ---------------------------------------------------------------------
// Cierre de un evento: resumen, productos, formas de pago y propinas
// ---------------------------------------------------------------------
export interface DatosInformeEvento {
  evento: { nombre: string; lugar: string | null; desde: string; hasta: string; meta_ventas: number | null };
  resumen: { ventas: number; pedidos: number; ticket: number; propinas: number; unidades: number; cortesias: number; descuentos: number };
  productos: { producto: string; variante: string; cantidad: number; ventas: number }[];
  pagos: { nombre: string; pagos: number; valor: number }[];
  propinas: { nombre: string; valor: number; ordenes: number }[];
}

export function htmlInformeEvento(d: DatosInformeEvento, e?: Encabezado) {
  const r = d.resumen;
  const fila = (a: string, b: string, neg = false) => `<tr><td${neg ? ' class="b"' : ""}>${a}</td><td class="n${neg ? " b" : ""}">${b}</td></tr>`;
  return documento(`
    ${cabecera(e)}
    <div class="linea"></div>
    <div class="c b">INFORME DE EVENTO</div>
    <div class="c g">${esc(d.evento.nombre)}</div>
    ${d.evento.lugar ? `<div class="c">${esc(d.evento.lugar)}</div>` : ""}
    <div class="c">${fechaCorta(d.evento.desde + "T12:00:00")} al ${fechaCorta(d.evento.hasta + "T12:00:00")}</div>
    <div class="linea"></div>
    <table>
      ${fila("Órdenes", String(r.pedidos))}
      ${fila("Unidades vendidas", String(r.unidades))}
      ${fila("Ticket promedio", cop(r.ticket))}
      ${r.descuentos ? fila("Descuentos", cop(r.descuentos)) : ""}
      ${r.cortesias ? fila("Cortesías", String(r.cortesias)) : ""}
      ${fila("Propinas", cop(r.propinas))}
      ${fila("VENTAS", cop(r.ventas), true)}
      ${d.evento.meta_ventas ? fila("Meta", `${cop(d.evento.meta_ventas)} · ${Math.round((100 * r.ventas) / d.evento.meta_ventas)}%`) : ""}
    </table>
    <div class="linea"></div>
    <div class="b">PRODUCTOS</div>
    <table>${d.productos.map((p) => fila(`${p.cantidad} ${esc(p.producto)}${p.variante ? ` ${esc(p.variante)}` : ""}`, cop(p.ventas))).join("")}</table>
    <div class="linea"></div>
    <div class="b">FORMAS DE PAGO</div>
    <table>${d.pagos.map((p) => fila(`${esc(p.nombre)} · ${p.pagos}`, cop(p.valor))).join("")}</table>
    ${
      d.propinas.length
        ? `<div class="linea"></div><div class="b">PROPINAS POR PERSONA</div>
    <table>${d.propinas.map((p) => fila(`${esc(p.nombre)} · ${p.ordenes} órd.`, cop(p.valor))).join("")}</table>`
        : ""
    }
    <div class="linea"></div>
    <div class="c" style="font-size:10px">Impreso ${fechaHora(new Date())}</div>
  `);
}
