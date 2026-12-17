// Parámetros de la caja por sección. Se guardan en la tabla parametros
// como un objeto por sección. Los cambia caja y quedan en la auditoría.
import type { DefTabla } from "./tablas";

export interface CampoParametro {
  clave: string;
  etiqueta: string;
  tipo: "texto" | "textoLargo" | "numero" | "dinero" | "booleano" | "seleccion";
  opciones?: [string, string][];
  ayuda?: string;
  // Controles sobre la misma caja: solo los cambia un administrador o el dueño
  soloAdmin?: boolean;
}

export interface SeccionParametros {
  clave: string;
  titulo: string;
  texto: string;
  icono: string;
  campos: CampoParametro[];
  preguntas?: string[];
}

export const RESOLUCIONES: DefTabla = {
  clave: "resoluciones",
  tabla: "resoluciones",
  titulo: "Resolución de facturación",
  texto: "Numeración autorizada por la DIAN",
  icono: "📜",
  pk: "id",
  orden: "created_at",
  campos: [
    {
      clave: "tipo",
      etiqueta: "Tipo de documento",
      tipo: "seleccion",
      opciones: [
        ["factura_electronica", "Factura electrónica de venta"],
        ["contingencia", "Contingencia"],
        ["pos_electronico", "POS electrónico, solo histórico"],
        ["pos_papel", "POS en papel, solo histórico"],
      ],
      porDefecto: "factura_electronica",
      enLista: true,
    },
    { clave: "numero", etiqueta: "Número de resolución", tipo: "texto", requerido: true, enLista: true },
    { clave: "fecha", etiqueta: "Fecha de la resolución", tipo: "fecha", requerido: true },
    { clave: "prefijo", etiqueta: "Prefijo", tipo: "texto", enLista: true, porDefecto: "" },
    { clave: "desde", etiqueta: "Desde el número", tipo: "numero", requerido: true, enLista: true },
    { clave: "hasta", etiqueta: "Hasta el número", tipo: "numero", requerido: true, enLista: true },
    { clave: "siguiente", etiqueta: "Siguiente número a usar", tipo: "numero", requerido: true, enLista: true, ayuda: "Si ya se usaron números en el POS viejo, escribe el siguiente libre" },
    { clave: "vigente_desde", etiqueta: "Vigente desde", tipo: "fecha", requerido: true },
    { clave: "vigente_hasta", etiqueta: "Vigente hasta", tipo: "fecha", requerido: true, enLista: true },
    { clave: "activa", etiqueta: "Es la que se usa ahora", tipo: "booleano", enLista: true },
    { clave: "notas", etiqueta: "Notas", tipo: "texto" },
  ],
  restaurante: {
    tipo: "fiscal",
    nota: "Copia los datos exactos de la resolución que entregó la DIAN o el proveedor tecnológico. Solo una puede estar activa. Cuando se acaba el rango o la vigencia, el sistema no deja facturar y avisa.",
  },
};

export const SECCIONES: SeccionParametros[] = [
  {
    clave: "facturacion",
    titulo: "Parámetros de facturación",
    texto: "Datos del negocio que salen en facturas y comprobantes",
    icono: "🧾",
    campos: [
      { clave: "razon_social", etiqueta: "Razón social o nombre del titular", tipo: "texto" },
      { clave: "nit", etiqueta: "NIT con dígito de verificación", tipo: "texto" },
      { clave: "nombre_comercial", etiqueta: "Nombre comercial", tipo: "texto" },
      { clave: "regimen", etiqueta: "Régimen y responsabilidades", tipo: "texto", ayuda: "Por ejemplo No responsable de IVA o Régimen simple de tributación" },
      { clave: "direccion", etiqueta: "Dirección del local", tipo: "texto" },
      { clave: "telefono", etiqueta: "Teléfono", tipo: "texto" },
      { clave: "ciudad", etiqueta: "Ciudad", tipo: "texto" },
      { clave: "texto_encabezado", etiqueta: "Otro texto bajo el encabezado", tipo: "textoLargo", ayuda: "Por ejemplo la resolución o el correo" },
      { clave: "texto_pie", etiqueta: "Texto al pie", tipo: "textoLargo" },
      { clave: "texto_precuenta", etiqueta: "Texto de la precuenta", tipo: "textoLargo" },
      { clave: "imprimir_al_cobrar", etiqueta: "Imprimir el comprobante automáticamente al cobrar", tipo: "booleano" },
    ],
    preguntas: ["Razón social y NIT exactos como aparecen en el RUT", "¿Son responsables de impuesto al consumo o del régimen simple?"],
  },
  {
    clave: "ordenes",
    titulo: "Órdenes de servicio",
    texto: "Reglas para abrir y atender mesas",
    icono: "📋",
    campos: [
      { clave: "bloquear_sin_caja", etiqueta: "No dejar abrir mesas si la caja está cerrada", tipo: "booleano" },
      { clave: "exigir_personas", etiqueta: "Pedir número de personas al abrir mesa", tipo: "booleano" },
      { clave: "minutos_alerta_mesa", etiqueta: "Minutos para marcar una mesa como demorada", tipo: "numero" },
      {
        clave: "cortesias_activas",
        etiqueta: "Permitir cortesías en las órdenes",
        tipo: "booleano",
        soloAdmin: true,
        ayuda: "Apagadas para evitar fraudes. Si se prenden, caja las aplica sin que nadie las revise.",
      },
    ],
    preguntas: ["¿Los meseros pueden abrir mesas antes de que caja haga la apertura?"],
  },
  {
    clave: "propinas",
    titulo: "Propinas",
    texto: "Cómo se reparte la propina entre el equipo presente",
    icono: "🫶",
    campos: [
      {
        clave: "modo",
        etiqueta: "Entre quiénes se reparte cada propina",
        tipo: "seleccion",
        opciones: [
          ["durante", "Entre todos los que estuvieron mientras la orden estaba abierta"],
          ["proporcional", "Igual, pero según los minutos que cada uno estuvo durante la orden"],
          ["cobro", "Solo entre los que estaban al momento de cobrar"],
        ],
        ayuda: "Todos marcan entrada y salida en Presencia. El peso de cada persona se cambia en Presencia",
      },
      {
        clave: "minutos_minimos",
        etiqueta: "Minutos mínimos durante la orden para entrar al reparto",
        tipo: "numero",
        ayuda: "0 cuenta a cualquiera que haya estado aunque sea un momento",
      },
    ],
    preguntas: [
      "¿La propina se reparte entre todos los que estuvieron durante la orden o solo los que estaban al cobrar?",
      "¿Cocina participa igual que los meseros o con otro peso?",
      "¿Cada cuánto se pagan las propinas y en efectivo o por transferencia?",
    ],
  },
  {
    clave: "domicilios",
    titulo: "Domicilios",
    texto: "Pago al domiciliario y tiempos",
    icono: "🛵",
    campos: [
      {
        clave: "pago_domiciliario",
        etiqueta: "Cuánto se le paga al domiciliario",
        tipo: "seleccion",
        opciones: [
          ["igual_al_cobrado", "Lo mismo que se le cobra al cliente"],
          ["tarifa_fija", "Una tarifa fija por domicilio"],
          ["manual", "Lo escribe caja cada vez"],
        ],
      },
      { clave: "tarifa_fija", etiqueta: "Tarifa fija por domicilio", tipo: "dinero" },
      { clave: "tiempo_estimado_min", etiqueta: "Tiempo estimado de entrega en minutos", tipo: "numero" },
    ],
    preguntas: ["¿Los domiciliarios son propios, de una empresa o por aplicación?", "¿Se les paga por domicilio o por turno?"],
  },
  {
    clave: "documentos_caja",
    titulo: "Documentos de caja",
    texto: "Controles de egresos, cierre y comprobantes",
    icono: "📂",
    campos: [
      { clave: "tope_egreso_cajero", etiqueta: "Egreso máximo que registra caja sin administrador", tipo: "dinero", soloAdmin: true },
      { clave: "cierre_ciego", etiqueta: "Cierre ciego, caja no ve el efectivo esperado", tipo: "booleano", soloAdmin: true },
      { clave: "imprimir_comprobante", etiqueta: "Imprimir comprobante de cada ingreso y egreso", tipo: "booleano" },
    ],
  },
  {
    clave: "facturacion_electronica",
    titulo: "Facturación electrónica",
    texto: "Toda venta sale como factura electrónica de venta, con los datos del cliente o a consumidor final. Se envía a la DIAN por medio de Siigo, el proveedor tecnológico. El usuario y la llave de API de Siigo van en el servidor, no aquí",
    icono: "🏛️",
    campos: [
      { clave: "activa", etiqueta: "Enviar documentos a la DIAN", tipo: "booleano", ayuda: "Actívalo solo cuando el proveedor esté configurado y probado" },
      {
        clave: "proveedor",
        etiqueta: "Proveedor tecnológico",
        tipo: "seleccion",
        opciones: [
          ["simulado", "Simulado para pruebas"],
          ["siigo", "Siigo"],
          ["http", "Otro proveedor con API"],
        ],
      },
      { clave: "ambiente", etiqueta: "Ambiente", tipo: "seleccion", opciones: [["pruebas", "Habilitación y pruebas"], ["produccion", "Producción"]] },
      { clave: "correo_copia", etiqueta: "Correo que recibe copia de cada documento", tipo: "texto" },
      {
        clave: "siigo_documento_id",
        etiqueta: "Siigo: ID del tipo de documento de factura",
        tipo: "numero",
        ayuda: "El tipo FV de factura electrónica creado en Siigo con la resolución de la DIAN",
      },
      { clave: "siigo_nota_credito_id", etiqueta: "Siigo: ID del tipo de documento de nota crédito", tipo: "numero" },
      { clave: "siigo_vendedor_id", etiqueta: "Siigo: ID del vendedor", tipo: "numero", ayuda: "El usuario de Siigo que figura como vendedor" },
      { clave: "siigo_centro_costo_id", etiqueta: "Siigo: ID del centro de costo", tipo: "numero", ayuda: "Solo si el tipo de factura lo exige" },
      {
        clave: "siigo_codigo_producto",
        etiqueta: "Siigo: código del producto de venta",
        tipo: "texto",
        ayuda: "Un solo producto creado en Siigo, con el impuesto al consumo. Cada plato sale con su nombre en la factura",
      },
      {
        clave: "siigo_codigo_propina",
        etiqueta: "Siigo: código del producto de propina",
        tipo: "texto",
        ayuda: "Vacío deja la propina por fuera de la factura, que es lo usual. Confirmar con el contador",
      },
      {
        clave: "siigo_numeracion",
        etiqueta: "Siigo: quién pone el número de la factura",
        tipo: "seleccion",
        opciones: [
          ["siigo", "Siigo, con su consecutivo"],
          ["ikigai", "Este sistema, si el tipo de documento de Siigo es de numeración manual"],
        ],
      },
      { clave: "siigo_enviar_correo", etiqueta: "Siigo manda la factura al correo del cliente", tipo: "booleano" },
    ],
    preguntas: [
      "¿Ya tienen la resolución de factura electrónica de la DIAN con su prefijo y rango?",
      "¿Ya registraron a Siigo como proveedor tecnológico en el portal de la DIAN?",
      "¿El plan de Siigo trae credenciales de API y cuántos documentos al mes incluye?",
      "¿La propina va por fuera de la factura electrónica o como un producto sin impuesto?",
    ],
  },
  {
    clave: "tienda_virtual",
    titulo: "Tienda virtual",
    texto: "La app de pedidos de clientes y sus puntos",
    icono: "📱",
    campos: [
      { clave: "puntos_por_mil", etiqueta: "Puntos por cada mil pesos de compra", tipo: "numero" },
      { clave: "tiempo_preparacion_min", etiqueta: "Tiempo de preparación que ve el cliente", tipo: "numero" },
    ],
    preguntas: ["¿Quieren un programa de puntos y qué se gana con ellos?"],
  },
];
