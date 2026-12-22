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
  const { caja, pedidos, mesas, personal, recargar } = useDatosPOS();
  const router = useRouter();
  const [creando, setCreando] = useState(false);
  if (!puedeCobrar) return <SinPermiso />;

  const abierta = !!caja;
  const sinCaja = "Requiere apertura de caja";
  const cuentas = pedidos.filter((p) => ["abierto", "listo", "en_camino"].includes(p.estado)).length;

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

  const apertura: OpcionMenu = {
    clave: "apertura",
    titulo: "Apertura de caja",
    texto: "Base inicial contada por billetes y monedas",
    icono: "🔓",
    href: "/pos/caja",
    activo: !abierta,
    motivo: "La caja ya está abierta",
  };

  // Primero lo que se usa todo el día. Con la caja cerrada la apertura va de primera
  const opciones: OpcionMenu[] = [
    ...(abierta ? [] : [apertura]),
    T({ clave: "facturar", titulo: "Facturar", texto: `${cuentas} cuenta${cuentas === 1 ? "" : "s"} por cobrar`, icono: "🧾", href: "/pos/transacciones/facturar" }),
    T({ clave: "rapida", titulo: "Factura rápida", texto: "Venta de mostrador sin mesa", icono: "⚡", alPulsar: creando ? undefined : facturaRapida }),
    T({ clave: "ie", titulo: "Egresos e ingresos de caja", texto: "Pago a domiciliario, compras, gastos", icono: "💵", href: "/pos/transacciones/ingresos-egresos" }),
    T({ clave: "ordenes", titulo: "Órdenes de servicio", texto: "Todas las órdenes del día", icono: "📋", href: "/pos/transacciones/ordenes" }),
    T({ clave: "documentos", titulo: "Documentos de caja", texto: "Reimprimir o anular ingresos y egresos", icono: "📂", href: "/pos/transacciones/documentos" }),
    T({ clave: "cierre", titulo: "Cierre de caja", texto: "Arqueo por billetes y formas de pago", icono: "🔒", href: "/pos/caja?cierre=1" }),
    ...(abierta ? [apertura] : []),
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
