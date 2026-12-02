"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AccesoCliente } from "@/components/cliente/acceso-cliente";
import { useCliente } from "@/components/cliente/proveedor";
import { Cargando, Insignia, Vacio } from "@/components/ui";
import { cop, fechaHora, NOMBRE_ESTADO } from "@/lib/formato";
import type { Pedido } from "@/lib/tipos";

export default function MisPedidos() {
  const { supabase, session, cargandoSesion } = useCliente();
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);

  useEffect(() => {
    if (!session) return;
    supabase
      .from("pedidos")
      .select("*")
      .eq("cliente_id", session.user.id)
      .order("created_at", { ascending: false })
      .limit(50)
      .then(({ data }) => setPedidos((data as Pedido[]) ?? []));
  }, [session, supabase]);

  if (cargandoSesion) return <Cargando />;
  if (!session) {
    return (
      <div className="mx-auto max-w-md px-4 py-8">
        <AccesoCliente titulo="Entra para ver tus pedidos" />
      </div>
    );
  }
  if (!pedidos) return <Cargando />;

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <h1 className="titulo mb-4 text-4xl">Mis pedidos</h1>
      {pedidos.length === 0 ? (
        <Vacio titulo="Todavía no has hecho pedidos">
          <Link href="/" className="font-semibold text-oro-oscuro">
            Ver la carta
          </Link>
        </Vacio>
      ) : (
        <ul className="space-y-2">
          {pedidos.map((p) => {
            const enCurso = ["pendiente", "abierto", "listo", "en_camino"].includes(p.estado);
            return (
              <li key={p.id}>
                <Link href={`/pedido/${p.id}`} className="flex items-center justify-between rounded-2xl border border-arena bg-white p-4 hover:border-oro">
                  <div>
                    <p className="font-semibold">Pedido #{p.id}</p>
                    <p className="text-xs text-humo">{fechaHora(p.created_at)}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold">{cop(p.total)}</p>
                    <Insignia color={enCurso ? "oro" : p.estado === "cerrado" ? "ok" : "gris"}>{NOMBRE_ESTADO[p.estado]}</Insignia>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
