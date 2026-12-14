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

export interface DatosFacturaElectronica {
  estado: string;
  // Número con que quedó la factura. Con Siigo es el consecutivo de Siigo
  prefijo: string | null;
  numero: number | null;
  cufe: string | null;
  qrSvg: string | null;
  mensaje: string | null;
}

// Busca la factura electrónica de una venta y dibuja su QR para el recibo
export async function facturaDePedido(supabase: SupabaseClient, pedidoId: number): Promise<DatosFacturaElectronica | null> {
  const { data } = await supabase
    .from("documentos_electronicos")
    .select("estado, prefijo, numero, cufe, qr, mensaje")
    .eq("pedido_id", pedidoId)
    .eq("tipo", "factura_electronica")
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const d = data as { estado: string; prefijo: string | null; numero: number | null; cufe: string | null; qr: string | null; mensaje: string | null };
  let qrSvg: string | null = null;
  if (d.cufe && d.qr) {
    const QR = await import("qrcode");
    qrSvg = await QR.toString(d.qr, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
  }
  return { estado: d.estado, prefijo: d.prefijo, numero: d.numero, cufe: d.cufe, qrSvg, mensaje: d.mensaje };
}
