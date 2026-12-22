"use client";

import { useParams } from "next/navigation";
import { usePersonal } from "@/components/acceso-personal";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { CajaCerrada, Encabezado, SinPermiso } from "@/components/pos/menu-caja";
import { Documentos, IngresosEgresos } from "@/components/pos/transacciones/documentos";
import { Facturar, Ordenes } from "@/components/pos/transacciones/ordenes";

const ACCIONES: Record<string, { titulo: string; texto: string; accion: string; componente: () => React.ReactNode }> = {
  facturar: { titulo: "Facturar", texto: "Cuentas abiertas listas para cobrar. Toca una para cobrarla.", accion: "facturar", componente: () => <Facturar /> },
  ordenes: { titulo: "Órdenes de servicio", texto: "Todas las órdenes del turno con su estado, factura y tiempo.", accion: "ver las órdenes", componente: () => <Ordenes /> },
  documentos: { titulo: "Documentos de caja", texto: "Ingresos y egresos de la caja con su consecutivo. Se reimprimen o se anulan con aprobación.", accion: "ver los documentos", componente: () => <Documentos /> },
  "ingresos-egresos": { titulo: "Egresos e ingresos de caja", texto: "Escribe qué se compra o a quién se le paga. Cada salida o entrada queda con su consecutivo y, cuando aplica, la orden relacionada.", accion: "registrar ingresos o egresos", componente: () => <IngresosEgresos /> },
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
