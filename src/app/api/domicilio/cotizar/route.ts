import { NextResponse } from "next/server";
import { geocodificar, kmEnLineaRecta, medirRuta, supabaseServicio } from "@/lib/google-maps";

// Calcula el domicilio de un cliente:
// 1. Ubica la dirección en Google Maps, cerca del restaurante
// 2. Mide la ruta más corta en carro desde el restaurante
// 3. Busca el precio de esos km en la tabla de tarifas
// 4. Guarda la cotización. El pedido usa ese valor, así nadie puede cambiarlo
//
// El barrio no cambia el precio: solo ayuda a Google a ubicar la dirección.
// Si algo queda en duda, el pedido no se frena: entra marcado para que caja
// revise bien la dirección antes de despacharlo.

// Más allá de esto en línea recta ya no es el área metropolitana
const KM_AREA_METROPOLITANA = 30;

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
  const barrio = String(body.barrio ?? "").trim().slice(0, 80);
  if (direccion.length < 5) return respuesta({ error: "Escribe la dirección" }, 400);

  const { data: cfg } = await sb
    .from("configuracion")
    .select("ciudad, ubicacion_lat, ubicacion_lng, domicilio_km_max")
    .eq("id", 1)
    .single();
  const kmMax = Number(cfg?.domicilio_km_max ?? 10);

  async function guardar(datos: Record<string, unknown>) {
    const { data: cot, error } = await sb
      .from("cotizaciones_domicilio")
      .insert({ cliente_id: u.user!.id, direccion, ...datos })
      .select("id")
      .single();
    return error ? null : (cot.id as string);
  }

  async function tarifa(km: number) {
    const { data } = await sb.rpc("costo_domicilio_por_km", { p_km: km });
    return typeof data === "number" ? data : null;
  }

  // La dirección quedó en duda. El cliente puede seguir y caja la revisa.
  // Si no hay km, se cobra la tarifa más baja y caja ajusta el valor
  async function enDuda(motivo: string, aviso: string, extra: Record<string, unknown> = {}) {
    const km = typeof extra.distancia_km === "number" ? Math.min(extra.distancia_km, kmMax) : 0;
    const costo = (await tarifa(km)) ?? (await tarifa(0)) ?? 0;
    const metodo = typeof extra.distancia_km === "number" ? "distancia" : "sin_medir";
    const id = await guardar({ ...extra, costo, metodo, revisar: true, motivo });
    if (!id) return respuesta({ error: "No se pudo guardar el cálculo" }, 500);
    return respuesta({
      disponible: true,
      id,
      costo,
      km: extra.distancia_km ?? null,
      lat: extra.lat,
      lng: extra.lng,
      revisar: true,
      aviso,
    });
  }

  if (!llave || !cfg?.ubicacion_lat || !cfg?.ubicacion_lng) {
    return enDuda(
      "No se midió la distancia porque Google Maps no está configurado",
      "No pudimos medir la distancia. Haz tu pedido y el restaurante confirma la dirección y el valor del domicilio.",
    );
  }
  const local = { lat: cfg.ubicacion_lat, lng: cfg.ubicacion_lng };

  // Solo la dirección y el barrio, sin edificio ni indicaciones. El
  // departamento ayuda a Google y la cercanía al restaurante decide entre
  // municipios con calles del mismo nombre
  const departamento = (cfg.ciudad ?? "").split(",").pop()?.trim() || "";
  const geo = await geocodificar(llave, [direccion, barrio, departamento, "Colombia"].filter(Boolean).join(", "), local);
  if (geo.tipo === "sin_servicio") {
    return enDuda(
      "Google Maps no respondió y no se midió la distancia",
      "No pudimos medir la distancia en este momento. Haz tu pedido y el restaurante confirma el valor del domicilio.",
    );
  }
  if (geo.tipo === "no_encontrado") {
    return enDuda(
      "Google Maps no encontró la dirección",
      "No encontramos esa dirección en el mapa. Revísala. Si está bien, haz tu pedido y el restaurante la confirma contigo.",
    );
  }
  const { lat, lng } = geo.punto;
  const punto = { direccion_encontrada: geo.punto.direccion, lat, lng };

  const lineaRecta = kmEnLineaRecta(local, { lat, lng });
  if (lineaRecta > KM_AREA_METROPOLITANA) {
    return enDuda(
      `Google ubicó la dirección en ${geo.punto.direccion}, a ${Math.round(lineaRecta)} km en línea recta, fuera del área metropolitana`,
      "Esa dirección quedó muy lejos en el mapa. Revisa que esté bien escrita y que tenga el municipio.",
      punto,
    );
  }

  const metros = await medirRuta(llave, local, { lat, lng });
  if (!metros) {
    return enDuda(
      "Google ubicó la dirección pero no pudo medir la ruta en carro",
      "No pudimos medir la ruta en este momento. Haz tu pedido y el restaurante confirma el valor del domicilio.",
      punto,
    );
  }

  const km = Math.ceil(metros / 100) / 10;
  const kmTexto = String(km).replace(".", ",");
  if (km > kmMax) {
    return enDuda(
      `La ruta da ${kmTexto} km y el domicilio llega hasta ${kmMax} km`,
      `Según el mapa estás a ${kmTexto} km y llegamos hasta ${kmMax} km. Revisa la dirección. Si está bien, el restaurante te confirma si puede llevarlo.`,
      { ...punto, distancia_km: km },
    );
  }
  const costo = await tarifa(km);
  if (costo === null) return respuesta({ error: "No hay tarifa para esa distancia. Llámanos para confirmar" }, 500);

  // Encontrada pero sin precisión: se cobra por la ruta y caja la revisa
  const dudas = [
    geo.punto.aproximada && "Google solo ubicó la zona, no la dirección exacta",
    geo.punto.parcial && `Google no encontró la dirección exacta y la cambió por ${geo.punto.direccion}`,
  ].filter(Boolean) as string[];
  const revisar = dudas.length > 0;

  const id = await guardar({ ...punto, distancia_km: km, costo, metodo: "distancia", revisar, motivo: revisar ? dudas.join(". ") : null });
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
    revisar,
    aviso: revisar ? "No ubicamos tu dirección con total precisión. Revísala. El restaurante la confirma antes de despacharlo." : undefined,
  });
}
