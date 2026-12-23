export type Rol = "cliente" | "mesero" | "cajero" | "admin" | "dueno";
export type Canal = "mesa" | "app" | "rappi" | "didi" | "llevar";
export type EstadoPedido = "pendiente" | "abierto" | "listo" | "en_camino" | "cerrado" | "anulado" | "rechazado";
export type EstadoItem = "activo" | "anulacion_pendiente" | "anulado";
export type MetodoPago = "efectivo" | "tarjeta" | "transferencia" | "nequi" | "wompi" | "rappi" | "didi" | "qr" | "credito" | "bono" | "retencion";
export type TipoEntrega = "mesa" | "domicilio" | "recoger";

export interface Perfil {
  id: string;
  nombre: string;
  apellido: string;
  rol: Rol;
  usuario: string | null;
  telefono: string | null;
  activo: boolean;
  created_at: string;
  acepto_terminos_at?: string | null;
  version_terminos?: string | null;
  acepta_promociones?: boolean;
}

export interface Configuracion {
  id: number;
  nombre_negocio: string;
  telefono: string | null;
  direccion: string | null;
  propina_sugerida: number;
  impuesto_consumo: number;
  app_abierta: boolean;
  mensaje_cerrado: string | null;
  domicilio_activo: boolean;
  recoger_activo: boolean;
  contraentrega_activo: boolean;
  wompi_activo: boolean;
  wompi_llave_publica: string | null;
  pedido_minimo: number;
  ciudad: string;
  ubicacion_lat: number | null;
  ubicacion_lng: number | null;
  calculo_distancia: boolean;
  domicilio_km_max: number;
  lluvia_activa: boolean;
  recargo_lluvia: number;
  frase_portada?: string;
  historia_titulo?: string;
  historia_texto?: string | null;
  horario?: string | null;
  instagram?: string | null;
  whatsapp?: string | null;
  fotos_lugar?: string[];
  razon_social?: string | null;
  nit?: string | null;
  correo_contacto?: string | null;
  version_terminos?: string;
}

export interface AvisoApp {
  id: number;
  titulo: string;
  texto: string | null;
  estilo: "franja" | "ventana";
  enlace_texto: string | null;
  enlace: string | null;
  dias: number[] | null;
  desde: string | null;
  hasta: string | null;
  activo: boolean;
  orden: number;
  created_at: string;
}

export interface TarifaDomicilio {
  hasta_km: number;
  costo: number;
}

export interface Categoria {
  id: number;
  evento_id?: number | null;
  nombre: string;
  descripcion: string | null;
  imagen_url: string | null;
  grupo: string | null;
  orden: number;
  activo: boolean;
}

export interface Producto {
  id: number;
  evento_id?: number | null;
  en_evento?: boolean;
  costo?: number | null;
  categoria_id: number;
  nombre: string;
  descripcion: string | null;
  precio: number;
  precio_medio: number | null;
  imagen_url: string | null;
  etiquetas: string[];
  activo: boolean;
  agotado: boolean;
  en_app: boolean;
  orden: number;
}

export interface Promocion {
  id: number;
  nombre: string;
  descripcion: string | null;
  tipo: "porcentaje" | "nxm";
  porcentaje: number | null;
  lleva: number | null;
  paga: number | null;
  cobra: "mas_caro" | "mas_barato";
  solo_enteros: boolean;
  canales: ("mesa" | "llevar" | "app")[] | null;
  producto_id: number | null;
  categoria_id: number | null;
  dias: number[] | null;
  hora_inicio: string | null;
  hora_fin: string | null;
  desde: string | null;
  hasta: string | null;
  solo_app: boolean;
  activo: boolean;
}

export interface Mesa {
  id: number;
  nombre: string;
  tipo: "mesa" | "rappi" | "didi" | "llevar";
  zona: string;
  orden: number;
  activo: boolean;
}

export interface ZonaDomicilio {
  id: number;
  nombre: string;
  costo: number;
  activo: boolean;
  orden: number;
}

export interface Pedido {
  id: number;
  canal: Canal;
  estado: EstadoPedido;
  tipo_entrega: TipoEntrega;
  mesa_id: number | null;
  mesero_id: string | null;
  cliente_id: string | null;
  cliente_nombre: string | null;
  cliente_telefono: string | null;
  direccion: string | null;
  referencia_direccion: string | null;
  detalle_direccion: string | null;
  zona_id: number | null;
  barrio?: string | null;
  revisar_direccion?: boolean;
  revisar_motivo?: string | null;
  costo_domicilio: number;
  recargo_lluvia: number;
  distancia_km: number | null;
  ubicacion_lat: number | null;
  ubicacion_lng: number | null;
  facturas_impresas: number;
  metodo_pago_previsto: MetodoPago | null;
  paga_con: number | null;
  referencia_externa: string | null;
  personas: number | null;
  notas: string | null;
  subtotal: number;
  descuento: number;
  descuento_promo?: number;
  promo_detalle?: string | null;
  descuento_motivo: string | null;
  propina: number;
  total: number;
  pagado: boolean;
  caja_id: number | null;
  motivo_anulacion: string | null;
  created_at: string;
  aceptado_at: string | null;
  listo_at: string | null;
  despachado_at: string | null;
  cerrado_at: string | null;
  anulado_at: string | null;
  cuenta_padre?: number | null;
  unido_a?: number | null;
  propina_liquidacion_id?: number | null;
  evento_id?: number | null;
  tercero_id?: number | null;
  factura_prefijo?: string | null;
  factura_numero?: number | null;
  devuelto?: number;
}

export interface PedidoItem {
  id: number;
  pedido_id: number;
  producto_id: number | null;
  comanda_id: number | null;
  nombre: string;
  variante: string | null;
  precio_unitario: number;
  precio_original: number;
  cantidad: number;
  notas: string | null;
  estado: EstadoItem;
  creado_por: string | null;
  created_at: string;
  motivo_anulacion: string | null;
  cortesia?: boolean;
  tiempo?: Tiempo | null;
}

export interface ItemComanda {
  nombre: string;
  variante: string | null;
  cantidad: number;
  notas: string | null;
  tiempo?: Tiempo | null;
}

export type Tiempo = "entrada" | "fuerte" | "postre" | "bebida";

export interface Comanda {
  id: number;
  pedido_id: number;
  tipo: "comanda" | "anulacion";
  detalle: {
    pedido_id: number;
    canal: Canal;
    tipo_entrega: TipoEntrega;
    mesa: string | null;
    mesero: string;
    cliente: string | null;
    referencia_externa: string | null;
    notas_pedido: string | null;
    personas?: number | null;
    fecha: string;
    motivo?: string;
    items: ItemComanda[];
  };
  created_at: string;
  impresa_at: string | null;
}

export interface Solicitud {
  id: number;
  tipo: "anular_item" | "anular_pedido" | "descuento" | "cortesia";
  estado: "pendiente" | "aprobada" | "rechazada";
  pedido_id: number;
  item_id: number | null;
  cantidad: number | null;
  monto: number | null;
  motivo: string;
  solicitado_por: string;
  created_at: string;
  resuelto_por: string | null;
  resuelto_at: string | null;
  nota_resolucion: string | null;
}

export interface Caja {
  id: number;
  estado: "abierta" | "cerrada";
  abierta_por: string;
  abierta_at: string;
  base_inicial: number;
  cerrada_por: string | null;
  cerrada_at: string | null;
  efectivo_esperado: number | null;
  efectivo_contado: number | null;
  diferencia: number | null;
  resumen: ResumenCaja | null;
  notas: string | null;
  conteo_apertura?: Record<string, number> | null;
  conteo_cierre?: Record<string, number> | null;
  declarado?: Record<string, number> | null;
}

export interface ResumenCaja {
  por_metodo: Partial<Record<MetodoPago, number>>;
  pedidos: number;
  ventas: number;
  domicilios: number;
  propinas: number;
  descuentos: number;
  total_recaudado: number;
  propinas_por_mesero: { mesero: string; propina: number; pedidos: number }[];
  items_anulados: number;
  valor_anulado: number;
  pedidos_abiertos: number;
  factura_desde?: string | null;
  factura_hasta?: string | null;
  facturas?: number;
  ingresos?: number;
  egresos?: number;
  ingresos_efectivo?: number;
  egresos_efectivo?: number;
  devoluciones?: number;
  movimientos?: { tipo: string; numero: number; concepto: string; valor: number; tercero: string | null; pedido_id: number | null; forma_pago?: string }[];
}

export interface Mensaje {
  id: number;
  pedido_id: number;
  autor_id: string | null;
  de_cliente: boolean;
  automatico?: boolean;
  texto: string;
  created_at: string;
  leido_at: string | null;
}

export interface Auditoria {
  id: number;
  actor_id: string | null;
  actor_nombre: string | null;
  actor_rol: string | null;
  accion: string;
  pedido_id: number | null;
  detalle: Record<string, unknown>;
  created_at: string;
}

// ---------------------------------------------------------------------
// Caja: tablas, documentos, bonos, presencia
// ---------------------------------------------------------------------
export interface FormaPago {
  codigo: MetodoPago;
  nombre: string;
  activo: boolean;
  orden: number;
  afecta_efectivo: boolean;
  pide_referencia: boolean;
  codigo_dian: string;
  canales: string[] | null;
}

export interface Tercero {
  id: number;
  tipo_persona: "natural" | "juridica";
  tipo_documento: string;
  documento: string;
  dv: string | null;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
  ciudad?: string | null;
  responsabilidad_fiscal?: string | null;
  clases: string[];
  cupo_credito: number;
  activo: boolean;
}

export interface ConceptoCaja {
  id: number;
  nombre: string;
  tipo: "ingreso" | "egreso";
  pide_pedido: boolean;
  pide_tercero: boolean;
  es_gasto: boolean;
  sistema: string | null;
  orden: number;
  activo: boolean;
}

export interface MovimientoCaja {
  id: number;
  caja_id: number;
  tipo: "ingreso" | "egreso";
  numero: number;
  concepto_id: number;
  tercero_id: number | null;
  pedido_id: number | null;
  banco_id: number | null;
  forma_pago: string;
  valor: number;
  descripcion: string | null;
  beneficiario?: string | null;
  anulado: boolean;
  motivo_anulacion: string | null;
  creado_por: string | null;
  created_at: string;
}

export interface Bono {
  id: number;
  codigo: string;
  tipo: "bono" | "vale";
  tercero_id: number | null;
  beneficiario: string | null;
  valor_inicial: number;
  saldo: number;
  vence: string | null;
  estado: "activo" | "agotado" | "anulado";
  notas: string | null;
  created_at: string;
}

export interface Devolucion {
  id: number;
  pedido_id: number;
  items: { item_id: number; nombre: string; cantidad: number; valor: number }[];
  valor: number;
  motivo: string;
  forma_reembolso: string;
  estado: "pendiente" | "aprobada" | "rechazada";
  solicitado_por: string;
  created_at: string;
  resuelto_por: string | null;
  nota: string | null;
}

export interface CotizacionVenta {
  id: number;
  tercero_id: number | null;
  cliente_nombre: string;
  cliente_telefono: string | null;
  items: { producto_id: number; nombre?: string; variante?: string | null; cantidad: number; precio?: number }[];
  subtotal: number;
  validez_dias: number;
  notas: string | null;
  estado: "cotizacion" | "pedido" | "entregado" | "anulado";
  fecha_entrega: string | null;
  anticipo: number;
  pedido_id: number | null;
  created_at: string;
}

export interface Trabajador {
  id: number;
  aprobado?: boolean;
  telefono?: string | null;
  documento?: string | null;
  creado_por?: string | null;
  created_at?: string;
  nombre: string;
  cargo: string;
  perfil_id: string | null;
  participa_propinas: boolean;
  peso: number;
  activo: boolean;
}

export interface Asistencia {
  id: number;
  trabajador_id: number;
  entrada_at: string;
  salida_at: string | null;
  salida_automatica: boolean;
  corregida: boolean;
  notas: string | null;
}

export type Parametros = Record<string, Record<string, unknown>>;

export interface Evento {
  id: number;
  nombre: string;
  descripcion: string | null;
  lugar: string | null;
  desde: string;
  hasta: string;
  estado: "preparacion" | "activo" | "cerrado";
  meta_ventas: number | null;
  categoria_id: number | null;
  creado_por: string | null;
  created_at: string;
  activado_at: string | null;
  cerrado_at: string | null;
}
