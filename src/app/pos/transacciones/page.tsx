"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { Encabezado, Mosaico, SinPermiso, type OpcionMenu } from "@/components/pos/menu-caja";
import { cop, fechaHora } from "@/lib/formato";
import { mensajeError } from "@/lib/supabase";

export default function PaginaTransacciones() {
  const { supabase, puedeCobrar } = usePersonal();
  const { caja, pedidos, mesas, personal, devolucionesPendientes, recargar } = useDatosPOS();
  const router = useRouter();
  const [creando, setCreando] = useState(false);
  if (!puedeCobrar) return <SinPermiso />;

  const abierta = !!caja;
  const sinCaja = "Requiere apertura de caja";
  const cuentas = pedidos.filter((p) => ["abierto", "listo", "en_camino"].includes(p.estado)).length;
  const appPendientes = pedidos.filter((p) => p.estado === "pendiente").length;

  async function facturaRapida() {
    const llevar = mesas.find((m) => m.tipo === "llevar");
    if (!llevar) return avisar("No existe la mesa Para llevar", "error");
    setCreando(true);
    const { data, error } = await supabase.rpc("abrir_pedido", { p_mesa_id: llevar.id, p_personas: null, p_referencia: null });
    setCreando(false);
    if (error) return avisar(mensajeError(error), "error");
    await recargar();
    router.push(`/pos/pedido/${data}`);
  }

  const T = (o: Omit<OpcionMenu, "activo" | "motivo">, activo = abierta): OpcionMenu => ({ ...o, activo, motivo: activo ? undefined : sinCaja });

  const opciones: OpcionMenu[] = [
    {
      clave: "apertura",
      titulo: "Apertura de caja",
      texto: "Base inicial contada por billetes y monedas",
      icono: "🔓",
      href: "/pos/caja",
      activo: !abierta,
      motivo: "La caja ya está abierta",
    },
    T({ clave: "facturar", titulo: "Facturar", texto: `${cuentas} cuenta${cuentas === 1 ? "" : "s"} por cobrar`, icono: "🧾", href: "/pos/transacciones/facturar" }),
    T({ clave: "rapida", titulo: "Factura rápida", texto: "Venta de mostrador sin mesa", icono: "⚡", alPulsar: creando ? undefined : facturaRapida }),
    T({ clave: "documentos", titulo: "Documentos de caja", texto: "Ingresos y egresos de la caja", icono: "📂", href: "/pos/transacciones/documentos" }),
    T({ clave: "ie", titulo: "Egresos e ingresos de caja", texto: "Pago a domiciliario, insumos, abonos", icono: "💵", href: "/pos/transacciones/ingresos-egresos" }),
    T({ clave: "ordenes", titulo: "Órdenes de servicio", texto: "Todas las órdenes del día", icono: "📋", href: "/pos/transacciones/ordenes" }),
    T({ clave: "comerciales", titulo: "Pedidos comerciales", texto: "Eventos y encargos con fecha de entrega", icono: "📦", href: "/pos/transacciones/pedidos-comerciales" }),
    T({ clave: "domicilios", titulo: "Domicilios", texto: appPendientes ? `${appPendientes} por aceptar` : "Pedidos de la app", icono: "🛵", href: "/pos/domicilios", insignia: appPendientes }),
    T({ clave: "devoluciones", titulo: "Devoluciones", texto: "Productos devueltos con aprobación", icono: "↩️", href: "/pos/transacciones/devoluciones", insignia: devolucionesPendientes }),
    T({ clave: "traslados", titulo: "Transferencia de efectivo", texto: "Sacar efectivo a caja fuerte o banco", icono: "🏦", href: "/pos/transacciones/traslados" }),
    T({ clave: "cierre", titulo: "Cierre de caja", texto: "Arqueo por billetes y formas de pago", icono: "🔒", href: "/pos/caja?cierre=1" }),
    T({ clave: "cotizar", titulo: "Cotizar productos y servicios", texto: "Cotización imprimible para eventos", icono: "📝", href: "/pos/transacciones/cotizar" }),
    T({ clave: "produccion", titulo: "Producción y descomposición", texto: "Preparaciones e inventario", icono: "🍣", href: "/pos/transacciones/produccion" }),
    T({ clave: "mesas", titulo: "Mesas y barras", texto: "Mapa de mesas, barra y plataformas", icono: "🍽️", href: "/pos" }),
    T({ clave: "vales", titulo: "Vales y consignaciones para consumo", texto: "Consumo pagado por adelantado", icono: "🎟️", href: "/pos/transacciones/vales" }),
    T({ clave: "creditos", titulo: "Créditos de consumo", texto: "Cuentas por cobrar y abonos", icono: "🤝", href: "/pos/transacciones/creditos" }),
    T({ clave: "bonos", titulo: "Bonos", texto: "Bonos de regalo con código", icono: "🎁", href: "/pos/transacciones/bonos" }),
    T({ clave: "seriales", titulo: "Registro de seriales", texto: "Equipos o productos con serial", icono: "🔢", href: "/pos/transacciones/seriales" }),
  ];

  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <Encabezado
        titulo="Transacciones"
        texto={
          abierta ? (
            <>
              Caja #{caja.id} abierta por {personal[caja.abierta_por]?.nombre ?? "caja"} desde {fechaHora(caja.abierta_at)} con base de{" "}
              {cop(caja.base_inicial)}.
            </>
          ) : (
            "La caja está cerrada. Haz la apertura para habilitar las demás opciones."
          )
        }
      >
        <span
          className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ${
            abierta ? "bg-ok/12 text-ok" : "bg-alerta/12 text-alerta"
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${abierta ? "bg-ok" : "latido bg-alerta"}`} />
          {abierta ? "Caja abierta" : "Caja cerrada"}
        </span>
      </Encabezado>
      <Mosaico opciones={opciones} />
    </div>
  );
}
