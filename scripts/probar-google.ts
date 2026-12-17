// Prueba con Google de verdad: ubica el restaurante, mide la ruta más corta
// a direcciones reales y muestra el valor del domicilio con la tabla de tarifas.
// La llave sale de GOOGLE_MAPS_API_KEY. En una sesión de Claude Code en la
// nube con la llave guardada en el entorno, el proxy la pone sola.
// Uso: npm run probar:google
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import { geocodificar, medirDireccion } from "../src/lib/google-maps";

const RESTAURANTE = "Transversal 31 Sur # 32D-70, Zona 2, Envigado, Antioquia, Colombia";

// Lugares públicos del área metropolitana, más dos casos que deben quedar en duda
const DIRECCIONES = [
  "Carrera 48 # 32B Sur-139, Envigado",
  "Carrera 43 # 38 Sur-35, Envigado",
  "Calle 51 Sur # 48-57, Sabaneta",
  "Carrera 43A # 7 Sur-170, El Poblado",
  "Carrera 25A # 1A Sur-45, El Tesoro",
  "Calle 50 # 50-35, Itagüí",
  "Calle 10 # 40-20, Medellín",
  "Calle 30 # 2-50, Rionegro",
  "Calle falsa 123",
  "Zúñiga",
];

async function main() {
  const llave = process.env.GOOGLE_MAPS_API_KEY || "llave-del-entorno";

  // La tabla de tarifas real, de las migraciones
  const db = await PGlite.create();
  await db.exec(fs.readFileSync("demo/prelude.sql", "utf8"));
  for (const f of fs.readdirSync("supabase/migrations").sort()) {
    await db.exec(fs.readFileSync(`supabase/migrations/${f}`, "utf8").replace("create extension if not exists pgcrypto;", ""));
  }
  const kmMax = Number((await db.query<{ m: number }>("select domicilio_km_max as m from public.configuracion where id = 1")).rows[0]?.m ?? 10);
  const tarifa = async (km: number) =>
    (await db.query<{ c: number | null }>("select public.costo_domicilio_por_km($1) as c", [km])).rows[0]?.c ?? null;

  const r = await geocodificar(llave, RESTAURANTE);
  if (r.tipo !== "encontrado") {
    console.log("No se pudo ubicar el restaurante:", r.tipo, "Revisa que la llave esté guardada y que Geocoding API esté activa");
    process.exit(1);
  }
  const local = { lat: r.punto.lat, lng: r.punto.lng };
  console.log(`Restaurante: ${r.punto.direccion} · ${local.lat.toFixed(6)}, ${local.lng.toFixed(6)}${r.punto.aproximada ? " · APROXIMADO, revisar" : ""}`);
  console.log(`Máximo de domicilio: ${kmMax} km\n`);

  for (const d of DIRECCIONES) {
    const m = await medirDireccion(llave, local, `${d}, Antioquia, Colombia`);
    console.log(`▸ ${d}`);
    if (m.estado === "sin_servicio" || m.estado === "no_encontrado") {
      console.log(`  ${m.estado === "no_encontrado" ? "Google no la encontró" : "Google no respondió"} · entra con aviso para caja\n`);
      continue;
    }
    console.log(`  Google: ${m.punto.direccion} · ${m.lineaRecta.toFixed(1)} km en línea recta`);
    if (m.estado === "fuera_area") {
      console.log("  Fuera del área metropolitana · entra con aviso para caja\n");
      continue;
    }
    if (m.estado === "sin_ruta") {
      console.log("  No se pudo medir la ruta · revisa que Routes API esté activa\n");
      continue;
    }
    const costo = m.km <= kmMax ? await tarifa(m.km) : null;
    const ruta = `https://www.google.com/maps/dir/?api=1&origin=${local.lat},${local.lng}&destination=${m.punto.lat},${m.punto.lng}&travelmode=driving`;
    console.log(`  Ruta más corta: ${m.km} km · domicilio ${costo === null ? `pasa de ${kmMax} km, aviso para caja` : `$${costo.toLocaleString("es-CO")}`}`);
    if (m.dudas.length) console.log(`  Aviso para caja: ${m.dudas.join(". ")}`);
    console.log(`  Comparar en Google Maps: ${ruta}\n`);
  }
  await db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
