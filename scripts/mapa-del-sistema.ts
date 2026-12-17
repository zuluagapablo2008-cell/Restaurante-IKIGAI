// Genera docs/mapa-del-sistema.xlsx: cómo funciona y se conecta todo.
// Las hojas de tablas, informes y parámetros salen de las mismas
// definiciones que usa la app, así que siempre están al día.
// Uso: npm run mapa
import ExcelJS from "exceljs";
import fs from "node:fs";
import { ESENCIALES, INFORMES } from "../src/lib/informes";
import { RESOLUCIONES, SECCIONES } from "../src/lib/parametros";
import { TABLAS } from "../src/lib/tablas";

const NEGRO = "FF111111";
const ORO = "FFB08D57";
const MARMOL = "FFF5F2EC";

const libro = new ExcelJS.Workbook();
libro.creator = "Ikigai";
libro.created = new Date();

type Fila = (string | number | boolean | null | undefined)[];

function hoja(nombre: string, titulo: string, texto: string, columnas: [string, number][], filas: Fila[]) {
  const h = libro.addWorksheet(nombre, { views: [{ state: "frozen", ySplit: 4 }] });
  h.getCell("A1").value = titulo;
  h.getCell("A1").font = { bold: true, size: 16, color: { argb: NEGRO } };
  h.getCell("A2").value = texto;
  h.getCell("A2").font = { italic: true, color: { argb: "FF666666" } };
  h.getCell(`${String.fromCharCode(64 + columnas.length)}1`).value = { text: "← Volver al inicio", hyperlink: "#'Inicio'!A1" };
  h.getCell(`${String.fromCharCode(64 + columnas.length)}1`).font = { color: { argb: ORO }, underline: true };
  columnas.forEach(([t, ancho], i) => {
    const c = h.getRow(4).getCell(i + 1);
    c.value = t;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NEGRO } };
    c.alignment = { vertical: "middle" };
    h.getColumn(i + 1).width = ancho;
  });
  h.getRow(4).height = 22;
  filas.forEach((f, i) => {
    const r = h.getRow(5 + i);
    f.forEach((v, j) => {
      r.getCell(j + 1).value = typeof v === "boolean" ? (v ? "Sí" : "No") : (v ?? "");
      r.getCell(j + 1).alignment = { wrapText: true, vertical: "top" };
    });
    if (i % 2) r.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: MARMOL } }));
  });
  h.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + filas.length, column: columnas.length } };
  return h;
}

// ---------------------------------------------------------------------
const HOJAS: [string, string][] = [
  ["Apps y pantallas", "Las tres apps, cada pantalla, quién la usa y qué hace"],
  ["Flujo de una venta", "De la apertura de caja al informe diario, paso por paso"],
  ["Transacciones", "Los 18 cuadros del menú de caja y con qué se conectan"],
  ["Tablas principales", "Catálogos del sistema y cuáles son propios del restaurante"],
  ["Parámetros", "Ajustes del negocio por sección"],
  ["Informes", "Los informes con su grupo y quién los puede ver"],
  ["Propinas", "Cómo se reparte la propina entre los presentes y cómo se paga"],
  ["Eventos", "Ferias como Sushi Master con productos propios e informes aparte"],
  ["DIAN", "Cómo sale una factura electrónica y qué falta para activarla"],
  ["Controles", "Controles contra robo y errores"],
  ["Preguntas al dueño", "Lo que falta definir para dejar el sistema exacto"],
];

const inicio = libro.addWorksheet("Inicio");
inicio.getColumn(1).width = 4;
inicio.getColumn(2).width = 34;
inicio.getColumn(3).width = 80;
inicio.getCell("B2").value = "IKIGAI · Mapa del sistema";
inicio.getCell("B2").font = { bold: true, size: 20 };
inicio.getCell("B3").value = "App del cliente, POS de caja y meseros, y app del dueño sobre una sola base de datos";
inicio.getCell("B3").font = { italic: true, color: { argb: "FF666666" } };
HOJAS.forEach(([n, t], i) => {
  const r = inicio.getRow(5 + i);
  r.getCell(2).value = { text: n, hyperlink: `#'${n}'!A1` };
  r.getCell(2).font = { color: { argb: ORO }, underline: true, bold: true };
  r.getCell(3).value = t;
});
const nota = inicio.getRow(6 + HOJAS.length);
nota.getCell(2).value = "Cómo se conecta";
nota.getCell(2).font = { bold: true };
nota.getCell(3).value =
  "Todo vive en Supabase. Cada acción de dinero es una función de la base de datos que revisa el rol, deja auditoría y actualiza la caja abierta. Las pantallas solo muestran y piden. Por eso un mesero no puede cobrar, un cajero no puede borrar un egreso y nadie puede cambiar una factura ya emitida.";
nota.getCell(3).alignment = { wrapText: true, vertical: "top" };
nota.height = 75;

// ---------------------------------------------------------------------
hoja(
  "Apps y pantallas",
  "Apps y pantallas",
  "Ruta es la dirección dentro de la app. Roles: mesero, cajero, admin y dueño",
  [["App", 14], ["Pantalla", 26], ["Ruta", 30], ["Quién", 22], ["Qué hace", 70]],
  [
    ["Cliente", "Carta", "/", "Cliente", "Carta por secciones con fotos y promociones vigentes"],
    ["Cliente", "Pedir", "/pedir", "Cliente", "Carrito con Agregar otro plato y Agregar bebida, dirección, barrio escrito, domicilio por los km de la ruta más corta y forma de pago sin datáfono"],
    ["Cliente", "Seguimiento", "/pedido/id", "Cliente", "Estado del pedido en tiempo real y chat con el restaurante"],
    ["POS", "Mesas", "/pos", "Todos", "Mapa de mesas, abrir cuenta, enviar comandas a cocina"],
    ["POS", "Pedido", "/pos/pedido/id", "Todos", "Platos con tiempo de servicio, notas de preparación, anulaciones con aprobación, separar y unir cuentas, cambio de mesa, personas y cobro. Cortesías solo si administración las prende"],
    ["POS", "Domicilios", "/pos/domicilios", "Caja y admin", "Cobrar y enviar a cocina con comanda y prefactura, o paga al recibir. Listo, salió y entregado. Aviso Revisar bien la dirección cuando Google la deja en duda"],
    ["POS", "Transacciones", "/pos/transacciones", "Caja y admin", "Menú de caja. Con la caja cerrada solo se puede hacer la apertura"],
    ["POS", "Caja", "/pos/caja", "Caja y admin", "Apertura y cierre con conteo de billetes, cierre ciego e historial"],
    ["POS", "Informes", "/pos/informes", "Caja y admin", "Los informes principales al frente y los demás en Más informes. Fechas, filtros, gráfica, impresión y Excel"],
    ["POS", "Eventos", "/pos/eventos", "Caja y admin", "Ferias con sus productos. Caja crea, edita, activa y cierra sin esperar a los dueños. Informes de cada evento"],
    ["POS", "Documentos DIAN", "/pos/dian", "Caja y admin", "Cola de facturación electrónica, estados, CUFE y reintentos"],
    ["POS", "Carta", "/pos/carta", "Caja y admin", "Nuevo producto, nueva categoría, precios, costos, fotos y agotados del día"],
    ["POS", "Tablas", "/pos/tablas", "Caja y admin", "Terceros, formas de pago, impuestos, conceptos de caja y demás catálogos"],
    ["POS", "Parámetros", "/pos/parametros", "Caja y admin", "Resoluciones, facturación, órdenes, domicilios, documentos y DIAN"],
    ["POS", "Presencia", "/pos/presencia", "Todos", "Entrada y salida con clave. Caja agrega y edita personas con su propina y peso. Propina de hoy por persona, registro por día y salida olvidada"],
    ["POS", "Propinas del equipo", "/pos/propinas", "Caja y admin", "Cuánto le toca a cada persona por orden, lo pagado y lo pendiente. Liquidar, imprimir y anular liquidaciones"],
    ["POS", "Aprobar", "/pos/solicitudes", "Caja y admin", "Caja aprueba descuentos y cortesías de los meseros. Anulaciones y devoluciones solo admin y dueño"],
    ["Dueño", "Inicio", "/dueno", "Dueño", "Ventas en vivo, caja abierta y alertas"],
    ["Dueño", "Reportes", "/dueno/reportes", "Dueño", "Ventas por día, canal y plato"],
    ["Dueño", "Aprobaciones", "/dueno/aprobaciones", "Dueño", "Aprobar desde el celular"],
    ["Dueño", "Auditoría", "/dueno/auditoria", "Dueño", "Todo lo que hizo cada persona, con hora"],
    ["Dueño", "Personal", "/dueno/personal", "Dueño", "Crear usuarios y cambiar claves"],
    ["Dueño", "Ajustes", "/dueno/ajustes", "Dueño", "Horario, tarifas de domicilio y promociones"],
  ],
);

hoja(
  "Flujo de una venta",
  "Flujo de una venta",
  "Lo que pasa en el sistema en cada paso y dónde queda registrado",
  [["Paso", 6], ["Quién", 14], ["Acción", 34], ["Qué registra el sistema", 60], ["Dónde se ve", 34]],
  [
    [1, "Caja", "Apertura de caja", "Base contada por billetes. Se habilitan las demás transacciones", "Caja, Informe diario"],
    [2, "Todos", "Marcar entrada en Presencia", "Hora de entrada de cada persona", "Presencia, informe de asistencia"],
    [3, "Mesero", "Abrir mesa y enviar a cocina", "Orden con mesero, personas y comandas impresas", "Mesas, Órdenes de servicio"],
    [4, "Mesero", "Pedir anulación o descuento", "Solicitud pendiente. Caja aprueba descuentos y cortesías. Las anulaciones solo admin o dueño", "Aprobar, Auditoría"],
    [5, "Caja", "Cobrar", "Número de factura de la resolución, pagos por forma, propina y cliente si pide factura a su nombre", "Facturar, Formas de pago"],
    [6, "Sistema", "Reparto de propina", "La propina se divide solo entre quienes estuvieron presentes durante la orden, según su peso", "Propinas del equipo, Propinas por persona"],
    [7, "Sistema", "Documento electrónico", "Si la facturación electrónica está activa, queda en cola y el servidor lo envía", "Documentos DIAN"],
    [8, "Caja", "Egreso ligado a la orden", "Pago al domiciliario u otro gasto con consecutivo, tercero y orden", "Documentos de caja, Ingresos y egresos"],
    [9, "Caja", "Devolución", "Solicitud que admin aprueba. Reembolso en efectivo, otro medio o vale. Nota crédito si aplica", "Devoluciones"],
    [10, "Caja", "Traslado de efectivo", "Salida a caja fuerte o banco que baja el efectivo esperado", "Documentos de caja"],
    [11, "Caja", "Cierre de caja", "Conteo por billetes y valor declarado por forma de pago. Diferencia contra el sistema", "Caja, Cierres de caja"],
    [12, "Sistema", "Salida automática", "Al cerrar caja se marca la salida de quien siguiera adentro", "Presencia"],
    [13, "Admin", "Informe diario", "Resumen fiscal del día con rango de facturas, personas, impuestos y formas de pago con cantidad de facturas", "Informe fiscal DIAN"],
    [14, "Admin", "Liquidar propinas", "Cierra el periodo, crea un egreso por persona si se paga de la caja e imprime el recibo con firma de cada uno", "Propinas del equipo, Liquidaciones de propinas"],
  ],
);

hoja(
  "Transacciones",
  "Transacciones",
  "Negro cuando se puede usar, gris cuando no. Todo menos la apertura necesita la caja abierta",
  [["Cuadro", 32], ["Necesita caja abierta", 12], ["Qué hace", 56], ["Se conecta con", 44]],
  [
    ["Apertura de caja", "No", "Base inicial por billetes. Solo activa con la caja cerrada", "Cierre, Informe diario"],
    ["Facturar", "Sí", "Cuentas abiertas listas para cobrar", "Órdenes, Formas de pago, DIAN"],
    ["Factura rápida", "Sí", "Venta de mostrador sin mesa", "Facturar"],
    ["Documentos de caja", "Sí", "Lista de ingresos y egresos con consecutivo. Anular solo admin con motivo", "Ingresos y egresos, Cierre"],
    ["Egresos e ingresos de caja", "Sí", "Gasto o ingreso con concepto, tercero y orden. Tope para el cajero", "Órdenes, Terceros, Reparto de propinas"],
    ["Órdenes de servicio", "Sí", "Todas las órdenes del día con filtros", "Mesas, Facturar"],
    ["Pedidos comerciales", "Sí", "Encargos con fecha de entrega y anticipo", "Cotizar, Vales"],
    ["Domicilios", "Sí", "Pedidos de la app por aceptar", "App del cliente"],
    ["Devoluciones", "Sí", "Devolver productos de una factura con aprobación", "Aprobar, Vales, DIAN nota crédito"],
    ["Transferencia de efectivo", "Sí", "Sacar efectivo a caja fuerte o banco", "Cierre"],
    ["Cierre de caja", "Sí", "Arqueo y cierre", "Informe diario, Presencia"],
    ["Cotizar productos y servicios", "Sí", "Cotización imprimible que se convierte en pedido comercial", "Pedidos comerciales"],
    ["Producción y descomposición", "Sí", "Por definir con el dueño. Explica qué es y qué falta", "Inventario"],
    ["Mesas y barras", "Sí", "Mapa de mesas", "Órdenes"],
    ["Vales y consignaciones", "Sí", "Consumo pagado por adelantado", "Formas de pago, Bonos"],
    ["Créditos de consumo", "Sí", "Cartera por cliente, estado de cuenta y abonos", "Terceros, Ingresos"],
    ["Bonos", "Sí", "Bonos de regalo con código único", "Formas de pago"],
    ["Registro de seriales", "Sí", "Por definir con el dueño", ""],
  ],
);

const tablas = [RESOLUCIONES, ...TABLAS];
hoja(
  "Tablas principales",
  "Tablas principales",
  "Propia: la llena el restaurante. General: viene lista. Fiscal: la define el contador",
  [["Tabla", 28], ["Tipo", 10], ["Para qué sirve", 44], ["Qué debe revisar el restaurante", 70], ["Edita caja", 10]],
  tablas.map((t) => [
    t.titulo,
    t.restaurante.tipo === "propia" ? "Propia" : t.restaurante.tipo === "fiscal" ? "Fiscal" : "General",
    t.texto,
    t.restaurante.nota,
    !!t.cajaEdita,
  ]),
);

hoja(
  "Parámetros",
  "Parámetros",
  "Los cambia caja o administración. Cada cambio queda en la auditoría",
  [["Sección", 26], ["Ajuste", 40], ["Ayuda", 60], ["Pregunta para el dueño", 50]],
  SECCIONES.flatMap((s) =>
    s.campos.map((c, i) => [i === 0 ? s.titulo : "", c.etiqueta, c.ayuda ?? "", i === 0 ? (s.preguntas ?? []).join(". ") : ""]),
  ),
);

hoja(
  "Informes",
  "Informes",
  "Todos tienen rango de fechas, filtros, totales, impresión y Excel con cancelaciones, venta acumulada y formas de pago",
  [["Grupo", 12], ["Informe", 32], ["Qué muestra", 60], ["Principal", 10], ["Solo admin", 10], ["Columnas", 60]],
  [...INFORMES]
    .sort((a, b) => Number(ESENCIALES.has(b.clave)) - Number(ESENCIALES.has(a.clave)))
    .map((i) => [i.grupo, i.titulo, i.texto, ESENCIALES.has(i.clave), !!i.soloAdmin, i.columnas.map((c) => c.etiqueta).join(", ")]),
);

hoja(
  "Propinas",
  "Propinas",
  "Se ajusta en Parámetros, sección Propinas. Todo sale de las entradas y salidas de Presencia",
  [["Tema", 26], ["Cómo funciona", 100]],
  [
    ["Regla por defecto", "Durante la orden. Cada propina se reparte entre las personas que marcaron presencia en algún momento entre que se abrió la orden y se cobró"],
    ["Ejemplo", "Mesa abierta a las 7:00 y cobrada a las 8:00 con 30.000 de propina. Ana salió a las 7:20, Beto y Carla estuvieron todo el tiempo, Diego entró a las 8:30. Se reparte entre Ana, Beto y Carla, 10.000 a cada uno. Diego no recibe"],
    ["Regla al cobrar", "Solo cuentan quienes estaban adentro en el momento exacto del cobro"],
    ["Regla proporcional", "Cuentan los presentes durante la orden, pero recibe más quien estuvo más minutos en ella"],
    ["Peso", "Cada trabajador tiene un peso en Tablas. Peso 2 recibe el doble que peso 1. Peso 0 no recibe"],
    ["Minutos mínimos", "Se puede exigir un mínimo de minutos dentro de la orden para contar"],
    ["Redondeo", "Las partes siempre suman exactamente la propina. Los pesos que sobran van a quien tiene la fracción más grande"],
    ["Sin nadie marcado", "Si en una orden no había nadie con presencia, la propina queda aparte como sin repartir y sale en alerta"],
    ["Pantalla Propinas del equipo", "Por persona con turnos, horas, órdenes, valor por hora, pagado y pendiente. Por orden con quiénes estaban y cuánto le tocó a cada uno"],
    ["Liquidar", "Caja elige el periodo y la forma de pago. Si es de la caja, crea un egreso por persona. Si es por nómina, no mueve la caja. Una orden ya liquidada no se vuelve a pagar"],
    ["Anular liquidación", "Solo admin y con motivo, mientras la caja de esos egresos siga abierta"],
    ["Cada trabajador", "En Presencia ve sus propinas de hoy. Se le puede imprimir su detalle orden por orden"],
    ["Personas nuevas", "Caja las agrega con nombre, cargo, celular, cédula, clave, propina y peso. Marcan y reciben propina desde el primer turno"],
    ["Informes", "Reparto de propinas, Detalle de propinas, Propinas por persona, Propinas por día y Liquidaciones de propinas"],
  ],
);

hoja(
  "Eventos",
  "Eventos",
  "Para ferias como Sushi Master donde se venden pocos productos propios",
  [["Paso", 6], ["Qué pasa", 30], ["Detalle", 90]],
  [
    [1, "Crear", "Caja crea el evento desde Eventos, Mesas o Carta con Crear nuevo evento, con nombre, en qué consiste, lugar, fechas, meta de ventas y sus productos con precio y costo. Hay un atajo para solo, con Coca-Cola y con cerveza"],
    [2, "En preparación", "Los productos existen pero no salen en caja"],
    [3, "Activar", "Los productos salen primero en la carta de caja y en Mesas aparece el aviso con Vender en el evento. No salen en la app de domicilios"],
    [4, "Vender", "Toda orden con un producto del evento queda marcada con él, sea para llevar, mesa o plataforma. Las propinas se reparten igual que siempre, según presencia"],
    [5, "Informes", "Cada evento tiene resumen, avance de la meta, por producto, por día, por hora, formas de pago, vendedores, propinas y órdenes, con impresión y Excel"],
    [6, "Informes generales", "Las ventas del evento también suman en los informes de siempre y en Ventas por evento"],
    [7, "Cerrar", "No deja cerrar con órdenes sin cobrar. Los productos se esconden y el informe queda guardado. Se puede reabrir"],
  ],
);

hoja(
  "DIAN",
  "Facturación electrónica",
  "El restaurante no firma XML. Lo hace Siigo, el proveedor tecnológico autorizado por la DIAN",
  [["Paso", 6], ["Qué pasa", 50], ["Detalle", 80]],
  [
    [1, "Cobro", "Al cobrar, la venta queda lista para la factura electrónica. En domicilio el cobro va antes de cocinar"],
    [2, "Cola", "Si la facturación electrónica está activa, la base crea el documento pendiente. Igual con cada devolución aprobada, como nota crédito"],
    [3, "Envío", "La caja pide al servidor que envíe. El servidor arma el documento con productos, base, impuesto al consumo, propina aparte, pagos con código DIAN y comprador"],
    [4, "Siigo", "El servidor manda la venta a la API de Siigo. Siigo genera el XML, lo firma, lo envía a la DIAN y devuelve su número, el CUFE y el estado. Si el cliente dio correo, Siigo le manda la factura"],
    [5, "Respuesta", "Queda aceptado, rechazado, con error o enviado si la DIAN no ha respondido. Los enviados se consultan solos a los 10 minutos. Nunca se crea la misma factura dos veces en Siigo"],
    [6, "Seguridad", "El usuario y la llave de API de Siigo viven solo en el servidor en SIIGO_USUARIO y SIIGO_ACCESS_KEY. Nunca en el navegador ni en la base"],
    [7, "Modo simulado", "Mientras no haya proveedor, calcula un CUFE de prueba con la fórmula oficial y dice qué falta. Nada llega a la DIAN"],
    [8, "Solo factura electrónica", "Toda venta sale como factura electrónica de venta. Si el cliente da sus datos va a su nombre, si no a consumidor final 222222222222. No se usa el POS electrónico y la base no deja activar una resolución de POS"],
    [9, "Reimprimir", "Desde Documentos DIAN y desde la pantalla del cobro se imprime la factura con su CUFE y su QR"],
    [10, "Tres documentos", "Comanda para cocina, prefactura para el cliente y factura electrónica. Domicilio: al cobrar salen comanda y prefactura. Mesa: comanda al enviar, al pagar prefactura y factura electrónica"],
    [11, "Códigos de Siigo", "En Parámetros los ID del tipo de factura, nota crédito y vendedor, y el código del producto de venta. En Tablas el ID de Siigo de cada forma de pago y del impuesto"],
    ["", "Falta para activar", "NIT y razón social, responsabilidad fiscal, resolución de factura electrónica, credenciales de API de Siigo, los ID de Siigo y pruebas de habilitación"],
  ],
);

hoja(
  "Controles",
  "Controles contra robo y errores",
  "Pedido de Daniel: confirmaciones y controles en todo lo que mueve dinero",
  [["Control", 34], ["Cómo funciona", 80]],
  [
    ["Reglas en la base de datos", "Cada acción de dinero pasa por una función que revisa el rol. Saltarse la pantalla no sirve"],
    ["El restaurante vive solo", "Caja maneja carta, eventos, personas, descuentos, tablas, parámetros y propinas. Con los dueños quedan las anulaciones y prender las cortesías"],
    ["Cierre ciego", "El cajero cuenta sin ver cuánto debería haber. La diferencia queda registrada. Solo un administrador o el dueño lo apaga"],
    ["Conteo por billetes", "Apertura y cierre se cuentan por denominación"],
    ["Tope de egresos", "Un cajero no puede sacar más del tope configurado en Parámetros sin un administrador. Caja no puede cambiar su propio tope"],
    ["Anulaciones solo con los dueños", "Anular productos u órdenes ya enviadas lo aprueba solo admin o dueño. Queda quién, cuándo y por qué"],
    ["Cortesías y descuentos", "Cortesías apagadas para evitar fraudes, solo administración las prende. Descuentos: caja los aplica y aprueba los de los meseros. Todo sale en informes con valor, motivo y quién"],
    ["Unir y separar cuentas", "Quedan en la auditoría y en el informe de cambios de cuenta. Una cuenta unida queda cerrada con la referencia a la otra"],
    ["Liquidación de propinas", "No se borra. Una orden ya pagada no se paga dos veces. Anular pide motivo y solo admin"],
        ["Eventos", "Caja crea, edita, activa y cierra. Un producto quitado no se borra para no perder sus ventas"],
    ["Documentos con consecutivo", "Cada ingreso y egreso tiene número. No se borra, se anula con motivo y solo admin"],
    ["Devoluciones con aprobación", "Admin aprueba antes de devolver dinero"],
    ["Bonos con código único", "Solo se anula un bono que no se ha usado"],
    ["Facturas inmutables", "Una factura emitida no cambia. Se corrige con devolución y nota crédito"],
    ["Presencia con clave", "Clave guardada cifrada, bloqueo tras 5 intentos y correcciones con motivo"],
    ["Utilidad solo admin", "Caja pone el costo de los platos. Los informes de utilidad y pérdidas y ganancias solo los ve administración"],
    ["Auditoría", "Todo queda con persona y hora, y el dueño lo ve desde el celular"],
  ],
);

const preguntas: Fila[] = [
  ["Fiscal", "¿Son responsables del impuesto al consumo del 8 por ciento o están en el régimen simple? Lo confirma el contador"],
  ["Fiscal", "NIT con dígito de verificación y razón social exactos como aparecen en el RUT"],
  ["Fiscal", "Datos de la resolución de facturación: número, prefijo, rango, vigencia y tipo"],
  ["Fiscal", "¿El plan de Siigo trae credenciales de API? ¿Cuántos documentos al mes incluye?"],
  ["Fiscal", "¿La propina va por fuera de la factura electrónica o como un producto sin impuesto? Lo confirma el contador"],
  ["Fiscal", "Los domicilios que pagan al recibir, ¿se cobran en la puerta o siempre antes de cocinar?"],
  ["Fiscal", "El domicilio cobrado, ¿lleva impuesto al consumo o va como ingreso aparte?"],
  ["Ventas", "Precios en Rappi y DiDi: ¿los mismos de la carta o con recargo? ¿De cuánto?"],
  ["Ventas", "En las fotos aparece DID. ¿Es DiDi o tarjeta débito?"],
  ["Ventas", "¿Hay combos que deban descontar inventario de cada componente?"],
  ["Equipo", "¿Cocina recibe propina? ¿Con el mismo peso que los meseros?"],
  ["Propinas", "¿Reparten entre todos los presentes durante la orden, solo los del momento del cobro o según los minutos de cada uno?"],
  ["Propinas", "¿Cada cuánto se liquidan las propinas? ¿Se pagan en efectivo de la caja o con la nómina?"],
  ["Ventas", "¿Hay un tope de cortesías por día o por mesero?"],
  ["Eventos", "En los eventos, ¿la caja es la misma del restaurante o llevan una caja aparte con su propia base?"],
  ["Eventos", "¿Quienes van al evento comparten la propina con los que se quedan en el restaurante, o cada grupo aparte?"],
  ["Facturación", "NIT, razón social y régimen para el encabezado de precuenta y recibo"],
  ["Equipo", "¿Los meseros pueden abrir mesa antes de la apertura de caja?"],
  ["Control", "Caja ya aplica descuentos sin los dueños. ¿Quieren un tope por día, o que pasado cierto valor lo apruebe un dueño?"],
  ["Domicilios", "¿Hasta cuántos km llevan domicilio? Más allá el pedido entra con aviso de revisar la dirección"],
  ["Caja", "¿Hay más de una caja abierta al mismo tiempo?"],
  ["Caja", "Tope de egresos que el cajero puede hacer solo. Hoy está en 200.000"],
  ["Caja", "¿Se mantiene el cierre ciego?"],
  ["Clientes", "Clientes con crédito y el cupo de cada uno"],
  ["Equipos", "¿Hay impresora de barra aparte de la de cocina y caja?"],
  ["Inventario", "¿Quieren controlar inventario de insumos y producción? Define Producción y descomposición"],
  ["Inventario", "¿Venden algo con serial? Si no, se oculta Registro de seriales"],
];
hoja("Preguntas al dueño", "Preguntas al dueño", "Respuestas para dejar el sistema exacto", [["Tema", 14], ["Pregunta", 100], ["Respuesta", 50]], preguntas);

fs.mkdirSync("docs", { recursive: true });
await libro.xlsx.writeFile("docs/mapa-del-sistema.xlsx");
console.log("docs/mapa-del-sistema.xlsx listo");
