"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hora } from "@/lib/formato";
import { mensajeError } from "@/lib/supabase";
import type { Mensaje } from "@/lib/tipos";
import { avisar } from "./avisos";

export function ChatPedido({
  supabase,
  pedidoId,
  soyCliente,
  miId,
  alto = "h-80",
}: {
  supabase: SupabaseClient;
  pedidoId: number;
  soyCliente: boolean;
  miId: string;
  alto?: string;
}) {
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const final = useRef<HTMLDivElement>(null);

  const cargar = useCallback(async () => {
    const { data } = await supabase.from("mensajes").select("*").eq("pedido_id", pedidoId).order("created_at");
    setMensajes((data as Mensaje[]) ?? []);
    supabase.rpc("marcar_mensajes_leidos", { p_pedido_id: pedidoId });
  }, [supabase, pedidoId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
    const canal = supabase
      .channel(`chat-${pedidoId}-${soyCliente ? "c" : "r"}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "mensajes", filter: `pedido_id=eq.${pedidoId}` }, cargar)
      .subscribe();
    const t = setInterval(cargar, 20000);
    return () => {
      clearInterval(t);
      supabase.removeChannel(canal);
    };
  }, [supabase, pedidoId, soyCliente, cargar]);

  useEffect(() => {
    final.current?.scrollIntoView({ behavior: "smooth" });
  }, [mensajes.length]);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const t = texto.trim();
    if (!t) return;
    setEnviando(true);
    const { error } = await supabase.from("mensajes").insert({ pedido_id: pedidoId, de_cliente: soyCliente, texto: t, autor_id: miId });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    setTexto("");
    cargar();
  }

  return (
    <div className="flex flex-col">
      <div className={`${alto} space-y-2 overflow-y-auto rounded-2xl bg-marmol p-3`}>
        {mensajes.length === 0 && (
          <p className="py-8 text-center text-sm text-humo">
            {soyCliente ? "Escríbenos si necesitas algo con tu pedido." : "Sin mensajes todavía."}
          </p>
        )}
        {mensajes.map((m) => {
          // Los mensajes automáticos del estado del pedido van al centro para caja
          if (m.automatico && !soyCliente) {
            return (
              <p key={m.id} className="px-4 text-center text-xs text-humo">
                Mensaje automático · {m.texto} · {hora(m.created_at)}
              </p>
            );
          }
          const mio = m.de_cliente === soyCliente;
          return (
            <div key={m.id} className={`flex ${mio ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${mio ? "bg-tinta text-white" : "bg-white"}`}>
                {!mio && <p className="text-[0.65rem] font-bold text-oro-oscuro">{m.de_cliente ? "Cliente" : "Ikigai"}</p>}
                <p className="whitespace-pre-wrap">{m.texto}</p>
                <p className={`mt-0.5 text-right text-[0.6rem] ${mio ? "text-white/60" : "text-humo"}`}>{hora(m.created_at)}</p>
              </div>
            </div>
          );
        })}
        <div ref={final} />
      </div>
      <form onSubmit={enviar} className="mt-2 flex gap-2">
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          maxLength={1000}
          placeholder="Escribe un mensaje"
          className="min-w-0 flex-1 rounded-xl border border-arena px-3 py-2.5 outline-none focus:border-oro"
        />
        <button disabled={enviando || !texto.trim()} className="rounded-xl bg-tinta px-4 font-semibold text-white disabled:opacity-40">
          Enviar
        </button>
      </form>
    </div>
  );
}
