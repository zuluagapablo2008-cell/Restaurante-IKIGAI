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
  aproximada: boolean;
}

// encontrado: el punto. no_encontrado: Google no conoce esa dirección.
// sin_servicio: Google no respondió o la llave falló
export type ResultadoGeo = { tipo: "encontrado"; punto: Punto } | { tipo: "no_encontrado" } | { tipo: "sin_servicio" };

interface RespuestaGeo {
  status: string;
  results: { formatted_address: string; geometry: { location: { lat: number; lng: number }; location_type: string } }[];
}

export async function geocodificar(llave: string, texto: string, cerca?: { lat: number; lng: number }): Promise<ResultadoGeo> {
  const p = new URLSearchParams({ address: texto, components: "country:CO", region: "co", language: "es", key: llave });
  // Prefiere resultados en unos 13 km alrededor del restaurante
  if (cerca) p.set("bounds", `${cerca.lat - 0.12},${cerca.lng - 0.12}|${cerca.lat + 0.12},${cerca.lng + 0.12}`);
  const geo = (await fetch(`https://maps.googleapis.com/maps/api/geocode/json?${p}`)
    .then((r) => r.json())
    .catch(() => null)) as RespuestaGeo | null;
  if (!geo) return { tipo: "sin_servicio" };
  if (geo.status === "ZERO_RESULTS") return { tipo: "no_encontrado" };
  if (geo.status !== "OK" || !geo.results.length) return { tipo: "sin_servicio" };
  const r = geo.results[0];
  return {
    tipo: "encontrado",
    punto: { ...r.geometry.location, direccion: r.formatted_address, aproximada: r.geometry.location_type === "APPROXIMATE" },
  };
}

// Metros de la ruta en carro. null si Google no respondió
export async function medirRuta(llave: string, desde: { lat: number; lng: number }, hasta: { lat: number; lng: number }) {
  const ruta = (await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": llave, "X-Goog-FieldMask": "routes.distanceMeters" },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: desde.lat, longitude: desde.lng } } },
      destination: { location: { latLng: { latitude: hasta.lat, longitude: hasta.lng } } },
      travelMode: "DRIVE",
    }),
  })
    .then((r) => r.json())
    .catch(() => null)) as { routes?: { distanceMeters?: number }[] } | null;
  return ruta?.routes?.[0]?.distanceMeters ?? null;
}
