// Tablas principales de la caja. Cada una se edita con el mismo editor.
// "restaurante" explica si la tabla es propia de un restaurante o es de
// cualquier POS, y qué hay que confirmar con el dueño.

export type TipoCampo = "texto" | "numero" | "dinero" | "porcentaje" | "booleano" | "seleccion" | "etiquetas" | "relacion" | "fecha";

export interface CampoTabla {
  clave: string;
  etiqueta: string;
  tipo: TipoCampo;
  opciones?: [string, string][];
  // Para campos que eligen una fila de otra tabla
  relacion?: { tabla: string; valor: string; texto: string };
  requerido?: boolean;
  ayuda?: string;
  soloLectura?: boolean;
  soloCrear?: boolean;
  enLista?: boolean;
  porDefecto?: unknown;
}

export interface DefTabla {
  clave: string;
  tabla: string;
  titulo: string;
  texto: string;
  icono: string;
  pk: string;
  orden: string;
  filtro?: Record<string, string>;
  campos: CampoTabla[];
  crear?: boolean;
  // Caja también puede crear y cambiar. Por defecto solo administración
  cajaEdita?: boolean;
  restaurante: { tipo: "propia" | "general" | "fiscal"; nota: string };
}

const TIPOS_DOC: [string, string][] = [
  ["13", "Cédula de ciudadanía"],
  ["31", "NIT"],
  ["22", "Cédula de extranjería"],
  ["41", "Pasaporte"],
  ["12", "Tarjeta de identidad"],
  ["47", "Permiso especial de permanencia"],
];

const activo: CampoTabla = { clave: "activo", etiqueta: "Activo", tipo: "booleano", enLista: true, porDefecto: true };

export const TABLAS: DefTabla[] = [
  {
    clave: "terceros",
    tabla: "terceros",
    titulo: "Terceros",
    texto: "Clientes, proveedores, domiciliarios y socios con su documento",
    icono: "👥",
    pk: "id",
    orden: "nombre",
    cajaEdita: true,
    campos: [
      { clave: "tipo_documento", etiqueta: "Tipo de documento", tipo: "seleccion", opciones: TIPOS_DOC, porDefecto: "13", requerido: true },
      { clave: "documento", etiqueta: "Número de documento", tipo: "texto", requerido: true, enLista: true },
      { clave: "dv", etiqueta: "Dígito de verificación", tipo: "texto", ayuda: "Solo para NIT" },
      { clave: "nombre", etiqueta: "Nombre o razón social", tipo: "texto", requerido: true, enLista: true },
      { clave: "tipo_persona", etiqueta: "Tipo de persona", tipo: "seleccion", opciones: [["natural", "Natural"], ["juridica", "Jurídica"]], porDefecto: "natural" },
      { clave: "clases", etiqueta: "Clasificación", tipo: "etiquetas", relacion: { tabla: "clases_tercero", valor: "nombre", texto: "nombre" }, enLista: true, porDefecto: ["Cliente"] },
      { clave: "telefono", etiqueta: "Teléfono", tipo: "texto", enLista: true },
      { clave: "correo", etiqueta: "Correo para factura electrónica", tipo: "texto" },
      { clave: "direccion", etiqueta: "Dirección", tipo: "texto" },
      { clave: "ciudad", etiqueta: "Ciudad", tipo: "texto", porDefecto: "Envigado" },
      {
        clave: "responsabilidad_fiscal",
        etiqueta: "Responsabilidad fiscal",
        tipo: "seleccion",
        opciones: [["R-99-PN", "No aplica, persona natural"], ["O-13", "Gran contribuyente"], ["O-15", "Autorretenedor"], ["O-23", "Agente de retención IVA"], ["O-47", "Régimen simple"]],
        porDefecto: "R-99-PN",
      },
      { clave: "cupo_credito", etiqueta: "Cupo de crédito", tipo: "dinero", enLista: true, porDefecto: 0, ayuda: "0 significa que no compra a crédito" },
      { clave: "notas", etiqueta: "Notas", tipo: "texto" },
      activo,
    ],
    restaurante: {
      tipo: "general",
      nota: "Todo POS la tiene. En Ikigai sirve para facturas a nombre de empresas, créditos de consumo, proveedores de pescado e insumos y domiciliarios. Preguntar al dueño qué clientes tienen crédito y con qué cupo.",
    },
  },
  {
    clave: "clases-terceros",
    tabla: "clases_tercero",
    titulo: "Clasificar terceros",
    texto: "Grupos como cliente, proveedor, empleado o domiciliario",
    icono: "🏷️",
    pk: "id",
    orden: "nombre",
    campos: [{ clave: "nombre", etiqueta: "Nombre", tipo: "texto", requerido: true, enLista: true }, activo],
    restaurante: { tipo: "general", nota: "Agrega Domiciliario y Plataforma porque Ikigai les paga y les factura de forma distinta." },
  },
  {
    clave: "almacenes",
    tabla: "almacenes",
    titulo: "Almacenes",
    texto: "Lugares donde se guarda mercancía",
    icono: "🏬",
    pk: "id",
    orden: "nombre",
    campos: [
      { clave: "nombre", etiqueta: "Nombre", tipo: "texto", requerido: true, enLista: true },
      { clave: "direccion", etiqueta: "Dirección", tipo: "texto", enLista: true },
      { clave: "principal", etiqueta: "Principal", tipo: "booleano", enLista: true },
      activo,
    ],
    restaurante: {
      tipo: "general",
      nota: "Solo importa si se lleva inventario. Preguntar si hay bodega aparte, cuarto frío o un segundo punto de venta.",
    },
  },
  {
    clave: "unidades",
    tabla: "unidades_medida",
    titulo: "Unidades de medida",
    texto: "Unidad, porción, kilo, gramo, litro",
    icono: "⚖️",
    pk: "id",
    orden: "nombre",
    campos: [
      { clave: "nombre", etiqueta: "Nombre", tipo: "texto", requerido: true, enLista: true },
      { clave: "abreviatura", etiqueta: "Abreviatura", tipo: "texto", enLista: true },
      { clave: "codigo_dian", etiqueta: "Código DIAN", tipo: "texto", enLista: true, porDefecto: "94", ayuda: "94 es unidad. KGM kilo, GRM gramo, LTR litro" },
      activo,
    ],
    restaurante: { tipo: "fiscal", nota: "La factura electrónica exige una unidad por producto. Los platos van como unidad, código 94." },
  },
  {
    clave: "formas-pago",
    tabla: "formas_pago",
    titulo: "Formas de pago",
    texto: "Efectivo, datáfono, QR, transferencia, Rappi, DiDi, bonos y crédito",
    icono: "💳",
    pk: "codigo",
    orden: "orden",
    crear: false,
    campos: [
      { clave: "codigo", etiqueta: "Código interno", tipo: "texto", soloLectura: true, enLista: true },
      { clave: "nombre", etiqueta: "Nombre en caja y facturas", tipo: "texto", requerido: true, enLista: true },
      { clave: "codigo_dian", etiqueta: "Código DIAN", tipo: "seleccion", enLista: true, opciones: [["10", "10 Efectivo"], ["47", "47 Transferencia"], ["48", "48 Tarjeta crédito"], ["49", "49 Tarjeta débito"], ["71", "71 Bonos"], ["ZZZ", "ZZZ Otro"]] },
      { clave: "siigo_id", etiqueta: "ID en Siigo", tipo: "numero", ayuda: "El ID de esta forma de pago en Siigo, para la factura electrónica" },
      { clave: "pide_referencia", etiqueta: "Pide número de aprobación o código", tipo: "booleano", enLista: true },
      { clave: "orden", etiqueta: "Orden en pantalla", tipo: "numero" },
      { clave: "canales", etiqueta: "Solo en estos canales", tipo: "etiquetas", opciones: [["mesa", "Mesa"], ["llevar", "Para llevar"], ["app", "App"], ["rappi", "Rappi"], ["didi", "DiDi"]], ayuda: "Vacío es todos" },
      activo,
    ],
    restaurante: {
      tipo: "propia",
      nota: "En la foto del cierre aparecen EFECTIVO, DID, CODIGO QR, TRANSFER, DATAFONO, RAPPI y WEB. Confirmar con el dueño si DID es DiDi o débito y si el QR es de Bancolombia o Nequi.",
    },
  },
  {
    clave: "denominaciones",
    tabla: "denominaciones",
    titulo: "Denominaciones",
    texto: "Billetes y monedas para la apertura y el arqueo",
    icono: "🪙",
    pk: "valor",
    orden: "valor",
    campos: [
      { clave: "valor", etiqueta: "Valor", tipo: "dinero", requerido: true, enLista: true, soloCrear: true },
      { clave: "tipo", etiqueta: "Tipo", tipo: "seleccion", opciones: [["billete", "Billete"], ["moneda", "Moneda"]], enLista: true, porDefecto: "billete" },
      activo,
    ],
    restaurante: { tipo: "general", nota: "Billetes y monedas colombianos vigentes. Se puede desactivar la moneda de 50 si no la reciben." },
  },
  {
    clave: "bancos",
    tabla: "bancos",
    titulo: "Bancos",
    texto: "Cuentas donde llegan transferencias y consignaciones",
    icono: "🏦",
    pk: "id",
    orden: "nombre",
    campos: [
      { clave: "nombre", etiqueta: "Banco", tipo: "texto", requerido: true, enLista: true },
      { clave: "tipo_cuenta", etiqueta: "Tipo de cuenta", tipo: "seleccion", opciones: [["Ahorros", "Ahorros"], ["Corriente", "Corriente"], ["Billetera", "Billetera digital"]], enLista: true, porDefecto: "Ahorros" },
      { clave: "numero_cuenta", etiqueta: "Número de cuenta", tipo: "texto", enLista: true },
      activo,
    ],
    restaurante: { tipo: "general", nota: "Preguntar en qué cuentas reciben transferencias, QR y consignaciones para cuadrar el cierre." },
  },
  {
    clave: "tarjetas",
    tabla: "tarjetas",
    titulo: "Tarjetas de crédito",
    texto: "Franquicias del datáfono y su comisión",
    icono: "💳",
    pk: "id",
    orden: "nombre",
    campos: [
      { clave: "nombre", etiqueta: "Franquicia", tipo: "texto", requerido: true, enLista: true },
      { clave: "tipo", etiqueta: "Tipo", tipo: "seleccion", opciones: [["credito", "Crédito"], ["debito", "Débito"]], enLista: true, porDefecto: "credito" },
      { clave: "comision_porcentaje", etiqueta: "Comisión del datáfono", tipo: "porcentaje", enLista: true, porDefecto: 0 },
      activo,
    ],
    restaurante: { tipo: "general", nota: "El datáfono es Redeban. Preguntar la comisión por franquicia para calcular la utilidad real." },
  },
  {
    clave: "precios",
    tabla: "listas_precios",
    titulo: "Precios",
    texto: "Listas de precios por canal como Rappi y DiDi",
    icono: "🏷️",
    pk: "id",
    orden: "nombre",
    campos: [
      { clave: "nombre", etiqueta: "Nombre", tipo: "texto", requerido: true, enLista: true },
      { clave: "canal", etiqueta: "Canal", tipo: "seleccion", opciones: [["rappi", "Rappi"], ["didi", "DiDi"], ["app", "App propia"], ["llevar", "Para llevar"], ["mesa", "Mesa"]], enLista: true, requerido: true },
      { clave: "ajuste_porcentaje", etiqueta: "Ajuste sobre el precio de carta", tipo: "porcentaje", enLista: true, porDefecto: 0, ayuda: "20 sube todo un 20 por ciento" },
      { clave: "redondeo", etiqueta: "Redondear a", tipo: "dinero", enLista: true, porDefecto: 100 },
      activo,
    ],
    restaurante: {
      tipo: "propia",
      nota: "Rappi y DiDi cobran comisión y por eso los platos cuestan más allá. Preguntar al dueño el porcentaje o los precios exactos por plato.",
    },
  },
  {
    clave: "iva",
    tabla: "impuestos",
    titulo: "Tabla de IVA",
    texto: "Tarifas de IVA para productos que no son de restaurante",
    icono: "🧮",
    pk: "id",
    orden: "porcentaje",
    filtro: { tipo: "IVA" },
    campos: [
      { clave: "nombre", etiqueta: "Nombre", tipo: "texto", requerido: true, enLista: true },
      { clave: "tipo", etiqueta: "Tipo", tipo: "texto", soloLectura: true, porDefecto: "IVA" },
      { clave: "codigo_dian", etiqueta: "Código DIAN", tipo: "texto", porDefecto: "01", enLista: true },
      { clave: "porcentaje", etiqueta: "Tarifa", tipo: "porcentaje", enLista: true },
      activo,
    ],
    restaurante: {
      tipo: "fiscal",
      nota: "Los restaurantes no cobran IVA sino impuesto al consumo del 8 por ciento, o nada si no son responsables. El IVA solo aplicaría a mercancía como salsas embotelladas para llevar. Confirmar con el contador.",
    },
  },
  {
    clave: "estructura",
    tabla: "categorias",
    titulo: "Estructura de productos",
    texto: "Grupos y categorías de la carta y el área que prepara",
    icono: "🗂️",
    pk: "id",
    orden: "orden",
    campos: [
      { clave: "nombre", etiqueta: "Categoría", tipo: "texto", requerido: true, enLista: true },
      { clave: "grupo", etiqueta: "Grupo de la carta", tipo: "texto", enLista: true, ayuda: "Por ejemplo Rollos, Especialidades, Bebidas" },
      { clave: "area_id", etiqueta: "Área que la prepara", tipo: "relacion", relacion: { tabla: "areas_servicio", valor: "id", texto: "nombre" }, enLista: true },
      { clave: "orden", etiqueta: "Orden", tipo: "numero", enLista: true },
      activo,
    ],
    restaurante: { tipo: "propia", nota: "Sigue la carta impresa. Grupo es la sección grande y categoría la subsección." },
  },
  {
    clave: "productos",
    tabla: "productos",
    titulo: "Productos y servicios",
    texto: "Código, precio, media porción y costo de cada plato",
    icono: "🍱",
    pk: "id",
    orden: "nombre",
    campos: [
      { clave: "codigo", etiqueta: "Código", tipo: "texto", enLista: true },
      { clave: "nombre", etiqueta: "Nombre", tipo: "texto", requerido: true, enLista: true },
      { clave: "categoria_id", etiqueta: "Categoría", tipo: "relacion", relacion: { tabla: "categorias", valor: "id", texto: "nombre" }, requerido: true, enLista: true },
      { clave: "precio", etiqueta: "Precio de carta", tipo: "dinero", requerido: true, enLista: true },
      { clave: "precio_medio", etiqueta: "Precio media porción", tipo: "dinero" },
      { clave: "costo", etiqueta: "Costo", tipo: "dinero", enLista: true, ayuda: "Solo administración. Alimenta la utilidad por producto" },
      { clave: "descripcion", etiqueta: "Descripción", tipo: "texto" },
      activo,
    ],
    restaurante: { tipo: "propia", nota: "Pedir al dueño el costo de cada plato o la receta con cantidades para calcular la utilidad." },
  },
  {
    clave: "areas",
    tabla: "areas_servicio",
    titulo: "Áreas de servicio",
    texto: "Cocina y barra con su impresora de comandas",
    icono: "👨‍🍳",
    pk: "id",
    orden: "nombre",
    campos: [
      { clave: "nombre", etiqueta: "Área", tipo: "texto", requerido: true, enLista: true },
      { clave: "impresora", etiqueta: "Impresora", tipo: "texto", enLista: true },
      activo,
    ],
    restaurante: {
      tipo: "propia",
      nota: "Hoy todas las comandas salen en la impresora 3nStar de caja. Preguntar si quieren otra impresora en barra para bebidas.",
    },
  },
  {
    clave: "menu",
    tabla: "productos",
    titulo: "Menú de productos",
    texto: "Qué platos se ven en la app y en qué orden",
    icono: "📖",
    pk: "id",
    orden: "orden",
    crear: false,
    campos: [
      { clave: "nombre", etiqueta: "Plato", tipo: "texto", soloLectura: true, enLista: true },
      { clave: "categoria_id", etiqueta: "Categoría", tipo: "relacion", relacion: { tabla: "categorias", valor: "id", texto: "nombre" }, enLista: true, soloLectura: true },
      { clave: "orden", etiqueta: "Orden", tipo: "numero", enLista: true },
      { clave: "en_app", etiqueta: "Se ve en la app", tipo: "booleano", enLista: true },
      { clave: "agotado", etiqueta: "Agotado", tipo: "booleano", enLista: true },
      { clave: "etiquetas", etiqueta: "Etiquetas", tipo: "etiquetas", opciones: [["nuevo", "Nuevo"], ["picante", "Picante"], ["vegetariano", "Vegetariano"], ["recomendado", "Recomendado"]] },
      activo,
    ],
    restaurante: { tipo: "propia", nota: "Preguntar si tienen combos o menú del día con precio especial para crearlos como productos." },
  },
  {
    clave: "preparaciones",
    tabla: "tipos_preparacion",
    titulo: "Tipo de preparación",
    texto: "Notas rápidas para cocina como sin queso crema o salsa aparte",
    icono: "🥢",
    pk: "id",
    orden: "orden",
    campos: [
      { clave: "nombre", etiqueta: "Nota", tipo: "texto", requerido: true, enLista: true },
      { clave: "orden", etiqueta: "Orden", tipo: "numero", enLista: true },
      activo,
    ],
    restaurante: { tipo: "propia", nota: "Preguntar a cocina cuáles son las peticiones más comunes para tenerlas en un toque." },
  },
  {
    clave: "conceptos-caja",
    tabla: "conceptos_caja",
    titulo: "Concepto de caja",
    texto: "Motivos de ingresos y egresos de efectivo",
    icono: "📒",
    pk: "id",
    orden: "orden",
    campos: [
      { clave: "nombre", etiqueta: "Concepto", tipo: "texto", requerido: true, enLista: true },
      { clave: "tipo", etiqueta: "Tipo", tipo: "seleccion", opciones: [["egreso", "Egreso"], ["ingreso", "Ingreso"]], enLista: true, soloCrear: true, porDefecto: "egreso" },
      { clave: "pide_pedido", etiqueta: "Pide la orden relacionada", tipo: "booleano", enLista: true },
      { clave: "pide_tercero", etiqueta: "Pide el tercero", tipo: "booleano", enLista: true },
      { clave: "es_gasto", etiqueta: "Cuenta como gasto en pérdidas y ganancias", tipo: "booleano", porDefecto: true },
      { clave: "sistema", etiqueta: "Uso del sistema", tipo: "texto", soloLectura: true },
      { clave: "orden", etiqueta: "Orden", tipo: "numero" },
      activo,
    ],
    restaurante: { tipo: "propia", nota: "Pago a domiciliario siempre pide la orden, como en las fotos de egresos a PROVEEDORES VARIOS." },
  },
  {
    clave: "impuestos",
    tabla: "impuestos",
    titulo: "Conceptos de impuesto",
    texto: "Impuesto al consumo, ultraprocesados y demás",
    icono: "🏛️",
    pk: "id",
    orden: "tipo",
    campos: [
      { clave: "nombre", etiqueta: "Nombre", tipo: "texto", requerido: true, enLista: true },
      { clave: "tipo", etiqueta: "Tipo", tipo: "seleccion", opciones: [["INC", "Impuesto al consumo"], ["IVA", "IVA"], ["ICUI", "Ultraprocesados"], ["IBUA", "Bebidas azucaradas"], ["OTRO", "Otro"]], enLista: true },
      { clave: "codigo_dian", etiqueta: "Código DIAN", tipo: "texto", enLista: true },
      { clave: "porcentaje", etiqueta: "Tarifa", tipo: "porcentaje", enLista: true },
      { clave: "siigo_id", etiqueta: "ID en Siigo", tipo: "numero", ayuda: "El ID de este impuesto en Siigo, para la factura electrónica" },
      activo,
    ],
    restaurante: {
      tipo: "fiscal",
      nota: "La factura vieja dice exento de IVA y no muestra impuesto al consumo. Puede ser que Ikigai sea no responsable por ingresos menores a 3.500 UVT o que esté en régimen simple. Confirmar con el contador.",
    },
  },
  {
    clave: "retenciones",
    tabla: "retenciones",
    titulo: "Tablas de retención",
    texto: "Retenciones que aplican las empresas al pagar",
    icono: "📉",
    pk: "id",
    orden: "tipo",
    campos: [
      { clave: "nombre", etiqueta: "Concepto", tipo: "texto", requerido: true, enLista: true },
      { clave: "tipo", etiqueta: "Tipo", tipo: "seleccion", opciones: [["ReteFuente", "Retención en la fuente"], ["ReteIVA", "Retención de IVA"], ["ReteICA", "Retención de ICA"]], enLista: true },
      { clave: "porcentaje", etiqueta: "Tarifa", tipo: "porcentaje", enLista: true },
      { clave: "base_minima", etiqueta: "Base mínima", tipo: "dinero", enLista: true },
      activo,
    ],
    restaurante: {
      tipo: "fiscal",
      nota: "Solo pasa cuando una empresa grande paga un evento y descuenta retención. Se registra como forma de pago Retención con el certificado.",
    },
  },
];

export const TIPO_TABLA: Record<DefTabla["restaurante"]["tipo"], { texto: string; color: "oro" | "gris" | "alerta" }> = {
  propia: { texto: "Propia del restaurante", color: "oro" },
  general: { texto: "De cualquier negocio", color: "gris" },
  fiscal: { texto: "Fiscal, confirmar con contador", color: "alerta" },
};
