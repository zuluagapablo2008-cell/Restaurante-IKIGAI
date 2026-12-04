import { NextResponse } from "next/server";
import { geocodificar, supabaseServicio } from "@/lib/google-maps";

// Ubica el restaurante con Google a partir de la dirección y la ciudad de
// Ajustes y guarda las coordenadas. Solo el dueño o un administrador.
export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const sb = supabaseServicio();
  const { data: u } = await sb.auth.getUser(token);
  const { data: perfil } = await sb.from("perfiles").select("rol, activo").eq("id", u.user?.id ?? "").maybeSingle();
  if (!perfil?.activo || !["admin", "dueno"].includes(perfil.rol)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const llave = process.env.GOOGLE_MAPS_API_KEY;
  if (!llave) return NextResponse.json({ error: "Falta la llave de Google Maps en el servidor" }, { status: 400 });

  const { data: cfg } = await sb.from("configuracion").select("direccion, ciudad").eq("id", 1).single();
  if (!cfg?.direccion?.trim()) return NextResponse.json({ error: "Escribe primero la dirección del restaurante" }, { status: 400 });

  const geo = await geocodificar(llave, [cfg.direccion, cfg.ciudad, "Colombia"].filter(Boolean).join(", "));
  if (geo.tipo === "sin_servicio") return NextResponse.json({ error: "Google no respondió. Intenta de nuevo" }, { status: 502 });
  if (geo.tipo === "no_encontrado") return NextResponse.json({ error: "Google no encontró esa dirección. Revísala" }, { status: 400 });

  const { lat, lng, direccion, aproximada } = geo.punto;
  const { error } = await sb.from("configuracion").update({ ubicacion_lat: lat, ubicacion_lng: lng }).eq("id", 1);
  if (error) return NextResponse.json({ error: "No se pudo guardar la ubicación" }, { status: 500 });
  return NextResponse.json({ lat, lng, direccion, aproximada });
}
