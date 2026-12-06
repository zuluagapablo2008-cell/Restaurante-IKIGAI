"use client";

import { useParams } from "next/navigation";
import { usePersonal } from "@/components/acceso-personal";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { CajaCerrada, Encabezado, SinPermiso } from "@/components/pos/menu-caja";
import { Bonos } from "@/components/pos/transacciones/bonos";
import { Cotizar, PedidosComerciales } from "@/components/pos/transacciones/cotizaciones";
import { Creditos } from "@/components/pos/transacciones/creditos";
import { Devoluciones } from "@/components/pos/transacciones/devoluciones";
import { Documentos, IngresosEgresos, Traslados } from "@/components/pos/transacciones/documentos";
import { Facturar, Ordenes } from "@/components/pos/transacciones/ordenes";
import { PorDefinir } from "@/components/pos/transacciones/por-definir";

const ACCIONES: Record<string, { titulo: string; texto: string; accion: string; componente: () => React.ReactNode }> = {
  facturar: { titulo: "Facturar", texto: "Cuentas abiertas listas para cobrar. Toca una para cobrarla.", accion: "facturar", componente: () => <Facturar /> },
  ordenes: { titulo: "Órdenes de servicio", texto: "Todas las órdenes del turno con su estado, factura y tiempo.", accion: "ver las órdenes", componente: () => <Ordenes /> },
  documentos: { titulo: "Documentos de caja", texto: "Ingresos y egresos de la caja con su consecutivo. Se reimprimen o se anulan con aprobación.", accion: "ver los documentos", componente: () => <Documentos /> },
  "ingresos-egresos": { titulo: "Egresos e ingresos de caja", texto: "Cada salida o entrada de dinero queda con concepto, consecutivo y, cuando aplica, la orden relacionada.", accion: "registrar ingresos o egresos", componente: () => <IngresosEgresos /> },
  traslados: { titulo: "Transferencia de efectivo", texto: "Saca efectivo de la caja hacia la caja fuerte o el banco para no tener mucho dinero en el cajón.", accion: "trasladar efectivo", componente: () => <Traslados /> },
  devoluciones: { titulo: "Devoluciones", texto: "Productos devueltos de una orden ya cobrada. Un administrador aprueba y el dinero sale de caja o queda como vale.", accion: "registrar devoluciones", componente: () => <Devoluciones /> },
  cotizar: { titulo: "Cotizar productos y servicios", texto: "Arma una cotización para eventos o encargos, imprímela y conviértela en pedido cuando el cliente confirme.", accion: "cotizar", componente: () => <Cotizar /> },
  "pedidos-comerciales": { titulo: "Pedidos comerciales", texto: "Cotizaciones confirmadas con fecha de entrega y anticipo. El día de la entrega se abre la orden y se envía a cocina.", accion: "ver pedidos comerciales", componente: () => <PedidosComerciales /> },
  vales: { titulo: "Vales y consignaciones para consumo", texto: "El cliente paga por adelantado, en caja o por consignación, y consume después con el código del vale.", accion: "emitir vales", componente: () => <Bonos tipo="vale" /> },
  bonos: { titulo: "Bonos", texto: "Bonos de regalo con código único. Se pueden usar en varias visitas hasta agotar el saldo.", accion: "emitir bonos", componente: () => <Bonos tipo="bono" /> },
  creditos: { titulo: "Créditos de consumo", texto: "Clientes con cupo que consumen a crédito y pagan después con abonos.", accion: "ver créditos", componente: () => <Creditos /> },
  produccion: { titulo: "Producción y descomposición", texto: "", accion: "producir", componente: () => <PorDefinir clave="produccion" /> },
  seriales: { titulo: "Registro de seriales", texto: "", accion: "registrar seriales", componente: () => <PorDefinir clave="seriales" /> },
};

export default function PaginaAccion() {
  const { accion } = useParams<{ accion: string }>();
  const { puedeCobrar } = usePersonal();
  const { caja } = useDatosPOS();
  if (!puedeCobrar) return <SinPermiso />;
  const a = ACCIONES[accion];
  if (!a) return <SinPermiso texto="Esta opción no existe" />;
  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <Encabezado titulo={a.titulo} texto={a.texto || undefined} volver={{ href: "/pos/transacciones", texto: "Transacciones" }} />
      {caja ? a.componente() : <CajaCerrada accion={a.accion} />}
    </div>
  );
}
