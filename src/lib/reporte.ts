import type { Canal, MetodoPago, ResumenCaja } from "./tipos";

export interface Reporte {
  desde: string;
  hasta: string;
  resumen: {
    pedidos: number;
    ventas: number;
    impuesto_consumo: number;
    ventas_sin_impuesto: number;
    propinas: number;
    domicilios: number;
    descuentos: number;
    total_recaudado: number;
    ticket_promedio: number;
    personas: number;
    promedio_por_persona: number | null;
    minutos_promedio_mesa: number | null;
    minutos_promedio_aceptar_app: number | null;
    minutos_promedio_entrega_app: number | null;
  };
  por_dia: { fecha: string; pedidos: number; ventas: number; propinas: number }[];
  por_hora: { hora: number; pedidos: number; ventas: number }[];
  por_dia_semana: { dia: number; pedidos: number; ventas: number }[];
  por_canal: { canal: Canal; pedidos: number; ventas: number; ticket_promedio: number }[];
  por_metodo: { metodo: MetodoPago; pagos: number; monto: number }[];
  por_mesero: { mesero: string; pedidos: number; ventas: number; propinas: number; ticket_promedio: number }[];
  por_mesa: { mesa: string; pedidos: number; ventas: number; minutos_promedio: number }[];
  productos: { producto: string; variante: string | null; categoria: string | null; cantidad: number; ventas: number }[];
  por_categoria: { categoria: string; cantidad: number; ventas: number }[];
  anulaciones: {
    fecha: string;
    pedido_id: number;
    canal: Canal;
    mesa: string | null;
    producto: string;
    variante: string | null;
    cantidad: number;
    valor: number;
    motivo: string | null;
    ya_en_cocina: boolean;
    mesero: string | null;
    aprobado_por: string | null;
  }[];
  solicitudes_por_usuario: {
    usuario: string;
    total: number;
    aprobadas: number;
    rechazadas: number;
    pendientes: number;
    anulaciones: number;
    descuentos: number;
  }[];
  descuentos: { pedido_id: number; fecha: string; monto: number; motivo: string | null }[];
  cajas: {
    id: number;
    abierta_at: string;
    cerrada_at: string | null;
    abierta_por: string;
    cerrada_por: string | null;
    base: number;
    esperado: number | null;
    contado: number | null;
    diferencia: number | null;
    resumen: ResumenCaja | null;
    notas: string | null;
  }[];
  clientes_app: { cliente: string; telefono: string; pedidos: number; ventas: number }[];
  pedidos_app_perdidos: { rechazados: number; cancelados_cliente: number; valor: number };
}

export interface EnVivo {
  mesas_ocupadas: number;
  mesas_total: number;
  pedidos_abiertos: number;
  pedidos_app_pendientes: number;
  valor_en_mesas: number;
  solicitudes_pendientes: number;
  caja: { id: number; abierta_at: string; base: number; abierta_por: string; efectivo: number; recaudado: number } | null;
}
