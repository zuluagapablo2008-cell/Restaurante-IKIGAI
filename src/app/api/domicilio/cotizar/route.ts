import { NextResponse } from "next/server";
import { geocodificar, medirRuta, supabaseServicio } from "@/lib/google-maps";

// Calcula el domicilio de un cliente:
// 1. Ubica la dirección en Google Maps, cerca del restaurante
// 2. Mide la ruta en carro desde el restaurante
// 3. Busca el precio en la tabla de tarifas
// 4. Guarda la cotización. El pedido usa ese valor, así nadie puede cambiarlo
// Si Google no está configurado o no responde, cobra el valor del barrio
// para no frenar los pedidos.

function respuesta(datos: Record<string, unknown>, estado = 200) {
  return NextResponse.json(datos, { status: estado });
}

export async function POST(req: Request) {
  const llave = process.env.GOOGLE_MAPS_API_KEY;
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return respuesta({ error: "Inicia sesión" }, 401);

  const sb = supabaseServicio();
  const { data: u } = await sb.auth.getUser(token);
  if (!u.user) return respuesta({ error: "Inicia sesión" }, 401);

  const body = await req.json().catch(() => ({}));
  const direccion = String(body.direccion ?? "").trim().slice(0, 200);
  const zonaId = Number(body.zona_id) || null;
  if (direccion.length < 5) return respuesta({ error: "Escribe la dirección" }, 400);

  const [{ data: cfg }, { data: zona }] = await Promise.all([
    sb.from("configuracion").select("ciudad, ubicacion_lat, ubicacion_lng, domicilio_km_max").eq("id", 1).single(),
    sb.from("zonas_domicilio").select("id, costo").eq("id", zonaId ?? 0).eq("activo", true).maybeSingle(),
  ]);
  if (!zona) return respuesta({ error: "Elige tu barrio" }, 400);

  async function guardar(datos: Record<string, unknown>) {
    const { data: cot, error } = await sb
      .from("cotizaciones_domicilio")
      .insert({ cliente_id: u.user!.id, zona_id: zona!.id, direccion, ...datos })
      .select("id")
      .single();
    return error ? null : (cot.id as string);
  }

  // Sin Google: el valor del barrio
  async function porBarrio() {
    const id = await guardar({ costo: zona!.costo, metodo: "barrio" });
    if (!id) return respuesta({ error: "No se pudo guardar el cálculo" }, 500);
    return respuesta({ disponible: true, encontrada: false, por_barrio: true, id, costo: zona!.costo });
  }

  if (!llave || !cfg?.ubicacion_lat || !cfg?.ubicacion_lng) return porBarrio();
  const local = { lat: cfg.ubicacion_lat, lng: cfg.ubicacion_lng };

  // Solo la dirección, sin edificio ni indicaciones. El departamento ayuda a
  // Google y la cercanía al restaurante decide entre municipios
  const departamento = (cfg.ciudad ?? "").split(",").pop()?.trim() || "";
  const geo = await geocodificar(llave, [direccion, departamento, "Colombia"].filter(Boolean).join(", "), local);
  if (geo.tipo === "sin_servicio") return porBarrio();
  if (geo.tipo === "no_encontrado") return respuesta({ disponible: true, encontrada: false, error: "No encontramos esa dirección. Revísala" });
  const { lat, lng } = geo.punto;

  const metros = await medirRuta(llave, local, { lat, lng });
  if (!metros) return porBarrio();

  const km = Math.ceil(metros / 100) / 10;
  const { data: costo } = await sb.rpc("costo_domicilio_por_km", { p_km: km });
  if (costo === null || costo === undefined) {
    return respuesta({ disponible: true, encontrada: true, fuera: true, km, lat, lng, error: `Estás a ${km} km. Llegamos hasta ${cfg.domicilio_km_max} km` });
  }

  const id = await guardar({ direccion_encontrada: geo.punto.direccion, lat, lng, distancia_km: km, costo });
  if (!id) return respuesta({ error: "No se pudo guardar el cálculo" }, 500);

  return respuesta({
    disponible: true,
    encontrada: true,
    id,
    km,
    costo,
    lat,
    lng,
    direccion_encontrada: geo.punto.direccion,
    aproximada: geo.punto.aproximada,
  });
}
