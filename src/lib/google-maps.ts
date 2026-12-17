import { createClient } from "@supabase/supabase-js";

// Ayudas del servidor para Google Maps. La llave nunca llega al navegador.

export function supabaseServicio() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Falta configurar SUPABASE_SERVICE_ROLE_KEY en el servidor");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export interface Punto {
  lat: number;
  lng: number;
  direccion: string;
  // Google solo ubicó la zona, el barrio o la ciudad, no la dirección
  aproximada: boolean;
  // Google no encontró la dirección exacta y devolvió una parecida
  parcial: boolean;
}

// encontrado: el punto. no_encontrado: Google no conoce esa dirección.
// sin_servicio: Google no respondió o la llave falló
export type ResultadoGeo = { tipo: "encontrado"; punto: Punto } | { tipo: "no_encontrado" } | { tipo: "sin_servicio" };

interface RespuestaGeo {
  status: string;
  results: {
    formatted_address: string;
    partial_match?: boolean;
    types?: string[];
    geometry: { location: { lat: number; lng: number }; location_type: string };
  }[];
}

// Resultados que son una zona y no una dirección
const ZONAS = new Set([
  "locality",
  "sublocality",
  "sublocality_level_1",
  "neighborhood",
  "political",
  "administrative_area_level_1",
  "administrative_area_level_2",
  "administrative_area_level_3",
  "postal_code",
  "country",
  "colloquial_area",
]);

export async function geocodificar(llave: string, texto: string, cerca?: { lat: number; lng: number }): Promise<ResultadoGeo> {
  // La llave va en el encabezado y no en la dirección web, para que no quede en registros
  const p = new URLSearchParams({ address: texto, components: "country:CO", region: "co", language: "es" });
  // Prefiere resultados en unos 13 km alrededor del restaurante
  if (cerca) p.set("bounds", `${cerca.lat - 0.12},${cerca.lng - 0.12}|${cerca.lat + 0.12},${cerca.lng + 0.12}`);
  const geo = (await fetch(`https://maps.googleapis.com/maps/api/geocode/json?${p}`, { headers: { "X-Goog-Api-Key": llave } })
    .then((r) => r.json())
    .catch(() => null)) as RespuestaGeo | null;
  if (!geo) return { tipo: "sin_servicio" };
  if (geo.status === "ZERO_RESULTS") return { tipo: "no_encontrado" };
  if (geo.status !== "OK" || !geo.results.length) return { tipo: "sin_servicio" };
  const r = geo.results[0];
  const tipos = r.types ?? [];
  const soloZona = tipos.length > 0 && tipos.every((t) => ZONAS.has(t));
  return {
    tipo: "encontrado",
    punto: {
      ...r.geometry.location,
      direccion: r.formatted_address,
      aproximada: r.geometry.location_type === "APPROXIMATE" || soloZona,
      parcial: !!r.partial_match,
    },
  };
}

// Metros de la ruta más corta en carro. Google puede proponer varias rutas:
// se pide que muestre las alternativas y se toma la de menos metros.
// null si Google no respondió
export async function medirRuta(llave: string, desde: { lat: number; lng: number }, hasta: { lat: number; lng: number }) {
  const ruta = (await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": llave, "X-Goog-FieldMask": "routes.distanceMeters" },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: desde.lat, longitude: desde.lng } } },
      destination: { location: { latLng: { latitude: hasta.lat, longitude: hasta.lng } } },
      travelMode: "DRIVE",
      computeAlternativeRoutes: true,
      languageCode: "es",
      units: "METRIC",
    }),
  })
    .then((r) => r.json())
    .catch(() => null)) as { routes?: { distanceMeters?: number }[] } | null;
  const metros = (ruta?.routes ?? []).map((r) => r.distanceMeters ?? 0).filter((m) => m > 0);
  return metros.length ? Math.min(...metros) : null;
}

// Distancia en línea recta, en km
export function kmEnLineaRecta(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

// Más allá de esto en línea recta ya no es el área metropolitana
export const KM_AREA_METROPOLITANA = 30;

export type Medicion =
  | { estado: "sin_servicio" }
  | { estado: "no_encontrado" }
  | { estado: "fuera_area"; punto: Punto; lineaRecta: number }
  | { estado: "sin_ruta"; punto: Punto; lineaRecta: number }
  | { estado: "medida"; punto: Punto; lineaRecta: number; km: number; dudas: string[] };

// Ubica la dirección, revisa que quede en el área metropolitana y mide la
// ruta más corta en carro. Devuelve las dudas que caja debe revisar
export async function medirDireccion(llave: string, local: { lat: number; lng: number }, texto: string): Promise<Medicion> {
  const geo = await geocodificar(llave, texto, local);
  if (geo.tipo === "sin_servicio") return { estado: "sin_servicio" };
  if (geo.tipo === "no_encontrado") return { estado: "no_encontrado" };
  const punto = geo.punto;
  const lineaRecta = kmEnLineaRecta(local, punto);
  if (lineaRecta > KM_AREA_METROPOLITANA) return { estado: "fuera_area", punto, lineaRecta };
  const metros = await medirRuta(llave, local, punto);
  if (!metros) return { estado: "sin_ruta", punto, lineaRecta };
  const dudas = [
    punto.aproximada && "Google solo ubicó la zona, no la dirección exacta",
    punto.parcial && `Google no encontró la dirección exacta y la cambió por ${punto.direccion}`,
  ].filter(Boolean) as string[];
  return { estado: "medida", punto, lineaRecta, km: Math.ceil(metros / 100) / 10, dudas };
}
