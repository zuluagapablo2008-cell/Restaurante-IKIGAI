import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

// Crear usuarios del personal y cambiar claves requiere la llave de servicio,
// por eso vive en el servidor. Solo el dueño puede usar esta ruta.
const DOMINIO = "staff.ikigai.app";
const ROLES = ["mesero", "cajero", "admin", "dueno"];

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Falta configurar SUPABASE_SERVICE_ROLE_KEY en el servidor");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function verificarDueno(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const sb = admin();
  const { data } = await sb.auth.getUser(token);
  if (!data.user) return null;
  const { data: perfil } = await sb.from("perfiles").select("rol, activo").eq("id", data.user.id).single();
  if (!perfil || perfil.rol !== "dueno" || !perfil.activo) return null;
  return { sb, id: data.user.id };
}

function error(mensaje: string, estado = 400) {
  return NextResponse.json({ error: mensaje }, { status: estado });
}

export async function POST(req: Request) {
  const ok = await verificarDueno(req).catch(() => null);
  if (!ok) return error("No autorizado", 401);
  const body = await req.json().catch(() => ({}));
  const usuario = String(body.usuario ?? "").trim().toLowerCase();
  const clave = String(body.clave ?? "");
  const nombre = String(body.nombre ?? "").trim();
  const rol = String(body.rol ?? "");
  if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) return error("El usuario debe tener de 3 a 30 letras o números, sin espacios");
  if (clave.length < 6) return error("La clave debe tener al menos 6 caracteres");
  if (!nombre) return error("Escribe el nombre");
  if (!ROLES.includes(rol)) return error("Rol inválido");

  const { data, error: e } = await ok.sb.auth.admin.createUser({
    email: `${usuario}@${DOMINIO}`,
    password: clave,
    email_confirm: true,
    app_metadata: { rol, usuario },
    user_metadata: { nombre },
  });
  if (e) return error(e.message.includes("already") ? "Ese usuario ya existe" : e.message);
  await ok.sb.from("auditoria").insert({
    actor_id: ok.id,
    accion: "actualizar_personal",
    detalle: { usuario, antes: null, despues: { rol, activo: true, nombre } },
  });
  return NextResponse.json({ id: data.user.id });
}

export async function PATCH(req: Request) {
  const ok = await verificarDueno(req).catch(() => null);
  if (!ok) return error("No autorizado", 401);
  const body = await req.json().catch(() => ({}));
  const id = String(body.id ?? "");
  const clave = String(body.clave ?? "");
  if (clave.length < 6) return error("La clave debe tener al menos 6 caracteres");
  const { data: perfil } = await ok.sb.from("perfiles").select("rol, usuario").eq("id", id).single();
  if (!perfil || perfil.rol === "cliente") return error("Usuario no encontrado", 404);
  const { error: e } = await ok.sb.auth.admin.updateUserById(id, { password: clave });
  if (e) return error(e.message);
  await ok.sb.from("auditoria").insert({ actor_id: ok.id, accion: "cambiar_clave_personal", detalle: { usuario: perfil.usuario } });
  return NextResponse.json({ ok: true });
}
