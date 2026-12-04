import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

// Calcula el domicilio de un cliente:
// 1. Ubica la dirección en Google Maps
// 2. Mide la ruta en carro desde el restaurante
// 3. Busca el precio en la tabla de tarifas
// 4. Guarda la cotización. El pedido usa ese valor, así nadie puede cambiarlo
// La llave de Google vive solo en el servidor.

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Falta configurar SUPABASE_SERVICE_ROLE_KEY en el servidor");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function respuesta(datos: Record<string, unknown>, estado = 200) {
  return NextResponse.json(datos, { status: estado });
}

interface Geocodigo {
  status: string;
  results: { formatted_address: string; geometry: { location: { lat: number; lng: number }; location_type: string } }[];
}

export async function POST(req: Request) {
  const llave = process.env.GOOGLE_MAPS_API_KEY;
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return respuesta({ error: "Inicia sesión" }, 401);

  const sb = admin();
  const { data: u } = await sb.auth.getUser(token);
  if (!u.user) return respuesta({ error: "Inicia sesión" }, 401);

  const body = await req.json().catch(() => ({}));
  const direccion = String(body.direccion ?? "").trim().slice(0, 200);
  const zonaId = Number(body.zona_id) || null;
  if (direccion.length < 5) return respuesta({ error: "Escribe la dirección" }, 400);

  const { data: cfg } = await sb.from("configuracion").select("ciudad, ubicacion_lat, ubicacion_lng, domicilio_km_max").eq("id", 1).single();
  if (!llave || !cfg?.ubicacion_lat || !cfg?.ubicacion_lng) {
    return respuesta({ disponible: false, motivo: "El cálculo por distancia no está configurado" });
  }

  // Solo la dirección, sin edificio ni indicaciones, más la ciudad del restaurante
  const consulta = [direccion, cfg.ciudad, "Colombia"].filter(Boolean).join(", ");
  const geo = (await fetch(
    `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(consulta)}&components=country:CO&region=co&language=es&key=${llave}`,
  )
    .then((r) => r.json())
    .catch(() => null)) as Geocodigo | null;
  const lugar = geo?.status === "OK" ? geo.results[0] : null;
  if (!lugar) return respuesta({ disponible: true, encontrada: false, error: "No encontramos esa dirección. Revísala" });
  const { lat, lng } = lugar.geometry.location;

  const ruta = (await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": llave,
      "X-Goog-FieldMask": "routes.distanceMeters",
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: cfg.ubicacion_lat, longitude: cfg.ubicacion_lng } } },
      destination: { location: { latLng: { latitude: lat, longitude: lng } } },
      travelMode: "DRIVE",
    }),
  })
    .then((r) => r.json())
    .catch(() => null)) as { routes?: { distanceMeters?: number }[] } | null;
  const metros = ruta?.routes?.[0]?.distanceMeters;
  if (!metros) return respuesta({ disponible: true, encontrada: false, error: "No pudimos medir la ruta hasta esa dirección" });

  const km = Math.ceil(metros / 100) / 10;
  const { data: costo } = await sb.rpc("costo_domicilio_por_km", { p_km: km });
  if (costo === null || costo === undefined) {
    return respuesta({
      disponible: true,
      encontrada: true,
      fuera: true,
      km,
      lat,
      lng,
      error: `Estás a ${km} km. Llegamos hasta ${cfg.domicilio_km_max} km`,
    });
  }

  const { data: cot, error: e } = await sb
    .from("cotizaciones_domicilio")
    .insert({
      cliente_id: u.user.id,
      zona_id: zonaId,
      direccion,
      direccion_encontrada: lugar.formatted_address,
      lat,
      lng,
      distancia_km: km,
      costo,
    })
    .select("id")
    .single();
  if (e) return respuesta({ error: "No se pudo guardar el cálculo" }, 500);

  return respuesta({
    disponible: true,
    encontrada: true,
    id: cot.id,
    km,
    costo,
    lat,
    lng,
    direccion_encontrada: lugar.formatted_address,
    aproximada: lugar.geometry.location_type === "APPROXIMATE",
  });
}
