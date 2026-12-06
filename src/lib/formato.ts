import type { Canal, EstadoPedido, MetodoPago, Rol } from "./tipos";

const pesos = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});

export function cop(valor: number | null | undefined) {
  return pesos.format(valor ?? 0).replace(/\s/g, "");
}

export const ZONA_HORARIA = "America/Bogota";

export function hora(fecha: string | Date | null | undefined) {
  if (!fecha) return "";
  return new Date(fecha).toLocaleTimeString("es-CO", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: ZONA_HORARIA,
  });
}

export function fechaHora(fecha: string | Date | null | undefined) {
  if (!fecha) return "";
  return new Date(fecha).toLocaleString("es-CO", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: ZONA_HORARIA,
  });
}

export function fechaCorta(fecha: string | Date) {
  const d = typeof fecha === "string" && fecha.length === 10 ? new Date(`${fecha}T12:00:00`) : new Date(fecha);
  return d.toLocaleDateString("es-CO", { day: "numeric", month: "short", timeZone: ZONA_HORARIA });
}

export function minutosDesde(fecha: string | null | undefined, ahora = Date.now()) {
  if (!fecha) return 0;
  return Math.max(0, Math.floor((ahora - new Date(fecha).getTime()) / 60000));
}

export function duracion(minutos: number) {
  if (minutos < 60) return `${minutos} min`;
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export const NOMBRE_CANAL: Record<Canal, string> = {
  mesa: "Mesa",
  app: "App",
  rappi: "Rappi",
  didi: "DiDi",
  llevar: "Para llevar",
};

export const NOMBRE_METODO: Record<MetodoPago, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  nequi: "Nequi",
  wompi: "Wompi en línea",
  rappi: "Rappi",
  didi: "DiDi",
  qr: "Código QR",
  credito: "Crédito",
  bono: "Bono o vale",
  retencion: "Retención",
};

export const NOMBRE_ROL: Record<Rol, string> = {
  cliente: "Cliente",
  mesero: "Mesero",
  cajero: "Cajero",
  admin: "Administrador",
  dueno: "Dueño",
};

export const NOMBRE_ESTADO: Record<EstadoPedido, string> = {
  pendiente: "Esperando confirmación",
  abierto: "En preparación",
  listo: "Listo",
  en_camino: "En camino",
  cerrado: "Entregado",
  anulado: "Cancelado",
  rechazado: "Rechazado",
};

export const DIAS_SEMANA = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

// Inicio del día en Bogotá como fecha UTC
export function inicioDelDia(fecha = new Date(), dias = 0) {
  const local = new Date(fecha.toLocaleString("en-US", { timeZone: ZONA_HORARIA }));
  local.setDate(local.getDate() + dias);
  const y = local.getFullYear();
  const m = String(local.getMonth() + 1).padStart(2, "0");
  const d = String(local.getDate()).padStart(2, "0");
  return new Date(`${y}-${m}-${d}T00:00:00-05:00`);
}

export function fechaISO(fecha: Date) {
  const local = new Date(fecha.toLocaleString("en-US", { timeZone: ZONA_HORARIA }));
  const y = local.getFullYear();
  const m = String(local.getMonth() + 1).padStart(2, "0");
  const d = String(local.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function desdeFechaISO(iso: string) {
  return new Date(`${iso}T00:00:00-05:00`);
}

export function fechaLarga(fecha: string | Date | null | undefined) {
  if (!fecha) return "";
  return new Date(fecha).toLocaleString("es-CO", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: ZONA_HORARIA,
  });
}
