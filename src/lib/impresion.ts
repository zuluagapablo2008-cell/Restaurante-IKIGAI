"use client";

// Impresión en la impresora térmica conectada al computador de caja.
// El navegador imprime en la impresora predeterminada. Para que salga sin
// ventana de confirmación, Chrome se abre con la opción --kiosk-printing
// (ver README).

import { cop, fechaHora, NOMBRE_CANAL, NOMBRE_METODO } from "./formato";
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
</style></head><body>${cuerpo}</body></html>`;
}

function destino(d: Comanda["detalle"]) {
  if (d.canal === "mesa") return d.mesa ?? "Mesa";
  if (d.canal === "app") return d.tipo_entrega === "domicilio" ? "DOMICILIO APP" : "RECOGER APP";
  const ref = d.referencia_externa ? ` #${d.referencia_externa}` : "";
  return `${NOMBRE_CANAL[d.canal].toUpperCase()}${ref}`;
}

export function htmlComanda(c: Comanda, reimpresion = false) {
  const d = c.detalle;
  const anulacion = c.tipo === "anulacion";
  const items = d.items
    .map(
      (i) =>
        `<div class="item">${i.cantidad} x ${esc(i.nombre)}${i.variante && i.variante !== "Entero" ? ` (${esc(i.variante)})` : ""}</div>` +
        (i.notas ? `<div class="nota">» ${esc(i.notas)}</div>` : ""),
    )
    .join("");
  return documento(`
    <div class="c b">IKIGAI · COCINA</div>
    ${anulacion ? `<div class="c xg inv">ANULAR</div>` : ""}
    ${reimpresion ? `<div class="c b">REIMPRESIÓN</div>` : ""}
    <div class="c xg">${esc(destino(d))}</div>
    <div class="c">Pedido ${d.pedido_id} · Comanda ${c.id}</div>
    <div class="c">${esc(d.fecha)} · ${esc(d.mesero)}</div>
    ${d.cliente ? `<div class="c">Cliente: ${esc(d.cliente)}</div>` : ""}
    <div class="linea"></div>
    ${items}
    ${d.notas_pedido && !anulacion ? `<div class="linea"></div><div class="b">Nota: ${esc(d.notas_pedido)}</div>` : ""}
    ${anulacion && d.motivo ? `<div class="linea"></div><div>Motivo: ${esc(d.motivo)}</div>` : ""}
    <div class="linea"></div>
  `);
}

function filasItems(items: PedidoItem[]) {
  const activos = items.filter((i) => i.estado !== "anulado");
  return activos
    .map(
      (i) =>
        `<tr><td>${i.cantidad} ${esc(i.nombre)}${i.variante && i.variante !== "Entero" ? ` ${esc(i.variante)}` : ""}</td><td class="n">${cop(i.precio_unitario * i.cantidad)}</td></tr>`,
    )
    .join("");
}

export function htmlPrecuenta(p: Pedido, items: PedidoItem[], mesa: string, propinaSugerida: number) {
  const base = p.subtotal - p.descuento;
  const propina = Math.round((base * propinaSugerida) / 100);
  return documento(`
    <div class="c g">IKIGAI</div>
    <div class="c">FUSION FOOD</div>
    <div class="c b">PRECUENTA · NO ES FACTURA</div>
    <div class="c">${esc(mesa)} · Pedido ${p.id}</div>
    <div class="c">${fechaHora(new Date())}</div>
    <div class="linea"></div>
    <table>${filasItems(items)}</table>
    <div class="linea"></div>
    <table>
      <tr><td>Subtotal</td><td class="n">${cop(p.subtotal)}</td></tr>
      ${p.descuento ? `<tr><td>Descuento</td><td class="n">-${cop(p.descuento)}</td></tr>` : ""}
      ${p.costo_domicilio ? `<tr><td>Domicilio</td><td class="n">${cop(p.costo_domicilio)}</td></tr>` : ""}
      <tr><td class="b">Total</td><td class="n b">${cop(base + p.costo_domicilio)}</td></tr>
      <tr><td>Propina sugerida ${propinaSugerida}%</td><td class="n">${cop(propina)}</td></tr>
      <tr><td class="b">Total con propina</td><td class="n b">${cop(base + p.costo_domicilio + propina)}</td></tr>
    </table>
    <div class="linea"></div>
    <div class="c" style="font-size:10px">La propina es sugerida y corresponde al ${propinaSugerida}% del valor de la cuenta. Puede ser aceptada, rechazada o modificada por usted.</div>
    <div class="c" style="font-size:10px">Precios con impuesto al consumo incluido.</div>
  `);
}

export function htmlRecibo(
  p: Pedido,
  items: PedidoItem[],
  destinoTexto: string,
  pagos: { metodo: MetodoPago; monto: number }[],
  recibido?: number,
) {
  const efectivo = pagos.filter((x) => x.metodo === "efectivo").reduce((a, x) => a + x.monto, 0);
  const cambio = recibido && recibido > efectivo ? recibido - efectivo : 0;
  return documento(`
    <div class="c g">IKIGAI</div>
    <div class="c">FUSION FOOD</div>
    <div class="c b">${p.factura_numero ? `DOCUMENTO EQUIVALENTE POS No. ${esc(p.factura_prefijo ?? "")}${p.factura_numero}` : "COMPROBANTE DE PAGO"}</div>
    <div class="c">${esc(destinoTexto)} · Pedido ${p.id}</div>
    <div class="c">${fechaHora(new Date())}</div>
    <div class="linea"></div>
    <table>${filasItems(items)}</table>
    <div class="linea"></div>
    <table>
      <tr><td>Subtotal</td><td class="n">${cop(p.subtotal)}</td></tr>
      ${p.descuento ? `<tr><td>Descuento</td><td class="n">-${cop(p.descuento)}</td></tr>` : ""}
      ${p.costo_domicilio ? `<tr><td>Domicilio</td><td class="n">${cop(p.costo_domicilio)}</td></tr>` : ""}
      ${p.propina ? `<tr><td>Propina</td><td class="n">${cop(p.propina)}</td></tr>` : ""}
      <tr><td class="b">TOTAL</td><td class="n b">${cop(p.total)}</td></tr>
      ${pagos.map((x) => `<tr><td>${NOMBRE_METODO[x.metodo]}</td><td class="n">${cop(x.monto)}</td></tr>`).join("")}
      ${recibido ? `<tr><td>Recibido</td><td class="n">${cop(recibido)}</td></tr><tr><td>Cambio</td><td class="n">${cop(cambio)}</td></tr>` : ""}
    </table>
    <div class="linea"></div>
    <div class="c">¡Gracias por visitarnos!</div>
    <div class="c" style="font-size:10px">${p.factura_numero ? "Representación impresa. El documento electrónico se envía a la DIAN cuando la facturación electrónica está activa." : "Este comprobante no es factura electrónica."}</div>
  `);
}

// Factura que sale con el domicilio o con el pedido para recoger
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
    <div class="c b">FACTURA · PEDIDO ${p.id}</div>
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
      ${p.descuento ? `<tr><td>Descuento</td><td class="n">-${cop(p.descuento)}</td></tr>` : ""}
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
    <div class="c" style="font-size:10px">Precios con impuesto al consumo incluido. Este documento no es factura electrónica.</div>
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
  texto_encabezado?: string;
  texto_pie?: string;
}

function cabecera(e?: Encabezado) {
  return `
    <div class="c g">${esc(e?.nombre || "IKIGAI")}</div>
    ${e?.razon_social ? `<div class="c">${esc(e.razon_social)}</div>` : `<div class="c">FUSION FOOD</div>`}
    ${e?.nit ? `<div class="c">NIT ${esc(e.nit)}</div>` : ""}
    ${e?.regimen ? `<div class="c">${esc(e.regimen)}</div>` : ""}
    ${e?.texto_encabezado ? `<div class="c">${esc(e.texto_encabezado)}</div>` : ""}`;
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
) {
  const r = c.resumen;
  const metodos = r
    ? Object.entries(r.por_metodo)
        .map(([m, v]) => {
          const declarado = c.declarado?.[m];
          const sistema = v as number;
          const cajero = m === "efectivo" ? c.efectivo_contado : declarado;
          return `<tr><td>${NOMBRE_METODO[m as MetodoPago] ?? m}</td><td class="n">${cop(sistema)}</td><td class="n">${cajero == null ? "" : cop(cajero)}</td></tr>`;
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
    texto_encabezado: t("texto_encabezado"),
    texto_pie: t("texto_pie"),
  };
}
