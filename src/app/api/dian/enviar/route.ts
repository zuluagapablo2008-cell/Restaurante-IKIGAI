import { NextResponse } from "next/server";
import { procesarPendientes, type AccesoDian, type FuenteDian } from "@/lib/dian";
import { supabaseServicio } from "@/lib/google-maps";

// Envía a la DIAN, por medio de Siigo como proveedor tecnológico, los documentos que
// quedaron en cola al cobrar o al aprobar una devolución. La llama la caja
// después de cobrar y, si se configura, un cron con CRON_SECRET
const ROLES = ["cajero", "admin", "dueno"];

function error(mensaje: string, estado = 400) {
  return NextResponse.json({ error: mensaje }, { status: estado });
}

async function autorizado(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return false;
  if (process.env.CRON_SECRET && token === process.env.CRON_SECRET) return true;
  const sb = supabaseServicio();
  const { data } = await sb.auth.getUser(token);
  if (!data.user) return false;
  const { data: perfil } = await sb.from("perfiles").select("rol, activo").eq("id", data.user.id).single();
  return !!perfil?.activo && ROLES.includes(perfil.rol);
}

async function procesar(req: Request) {
  if (!(await autorizado(req).catch(() => false))) return error("No autorizado", 401);
  const sb = supabaseServicio();
  const cuerpo = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const limite = Math.min(50, Math.max(1, Number(cuerpo.limite) || 20));

  const acceso: AccesoDian = {
    async tomar(n) {
      const { data, error: e } = await sb.rpc("_tomar_pendientes_dian", { p_limite: n });
      if (e) throw new Error(e.message);
      return ((data as (number | { _tomar_pendientes_dian: number })[]) ?? []).map((x) => Number(typeof x === "object" ? x._tomar_pendientes_dian : x));
    },
    async datos(id) {
      const { data, error: e } = await sb.rpc("_documento_dian", { p_id: id });
      if (e) throw new Error(e.message);
      return data as FuenteDian;
    },
    async registrar(id, r) {
      const { error: e } = await sb.rpc("_registrar_envio_dian", {
        p_id: id,
        p_estado: r.estado,
        p_cufe: r.cufe,
        p_qr: r.qr,
        p_mensaje: r.mensaje.slice(0, 1000),
        p_respuesta: (r.respuesta ?? null) as object | null,
        p_prefijo: r.prefijo ?? null,
        p_numero: r.numero ?? null,
      });
      if (e) throw new Error(e.message);
    },
  };

  try {
    const resumen = await procesarPendientes(
      acceso,
      {
        url: process.env.DIAN_PROVEEDOR_URL,
        token: process.env.DIAN_PROVEEDOR_TOKEN,
        clave_tecnica: process.env.DIAN_CLAVE_TECNICA,
        siigo: {
          usuario: process.env.SIIGO_USUARIO,
          llave: process.env.SIIGO_ACCESS_KEY,
          partner: process.env.SIIGO_PARTNER_ID,
          url: process.env.SIIGO_API_URL,
        },
      },
      limite,
    );
    return NextResponse.json(resumen);
  } catch (e) {
    return error((e as Error).message, 500);
  }
}

export const POST = procesar;
export const GET = procesar;
