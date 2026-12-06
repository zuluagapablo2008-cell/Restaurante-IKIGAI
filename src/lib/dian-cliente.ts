import type { SupabaseClient } from "@supabase/supabase-js";
import type { ResumenEnvio } from "@/lib/dian";

// Pide al servidor que envíe los documentos en cola. No bloquea la caja:
// si falla, el documento queda pendiente y se reintenta desde Documentos DIAN
export async function dispararEnvioDian(supabase: SupabaseClient): Promise<ResumenEnvio | { error: string } | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  try {
    const r = await fetch("/api/dian/enviar", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: "{}",
    });
    return (await r.json()) as ResumenEnvio | { error: string };
  } catch {
    return { error: "Sin conexión con el servidor" };
  }
}
