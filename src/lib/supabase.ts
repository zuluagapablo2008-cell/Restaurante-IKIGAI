"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Cada app guarda su propia sesión. Así el computador de caja puede tener
// abierta la web del restaurante y, en otra pestaña, la app del dueño sin
// que una sesión pise a la otra.
export type Area = "cliente" | "pos" | "dueno";

const clientes: Partial<Record<Area, SupabaseClient>> = {};

export function getSupabase(area: Area): SupabaseClient {
  const existente = clientes[area];
  if (existente) return existente;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error("Faltan NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY en .env.local");
  }

  const cliente = createClient(url, key, {
    auth: {
      storageKey: `ikigai-${area}`,
      persistSession: true,
      autoRefreshToken: true,
    },
  });
  clientes[area] = cliente;
  return cliente;
}

// El personal entra con usuario y clave. Por dentro se usa un correo interno.
export const DOMINIO_PERSONAL = "staff.ikigai.app";

export function usuarioAEmail(usuario: string) {
  return `${usuario.trim().toLowerCase()}@${DOMINIO_PERSONAL}`;
}

// Mensajes de error de Postgres y Supabase en lenguaje claro
export function mensajeError(error: unknown): string {
  if (!error) return "";
  const msg =
    typeof error === "string"
      ? error
      : (error as { message?: string }).message ?? "Ocurrió un error";
  if (msg.includes("Invalid login credentials")) return "Usuario o clave incorrectos";
  if (msg.includes("User already registered")) return "Ya existe una cuenta con ese correo";
  if (msg.includes("Password should be at least")) return "La clave debe tener al menos 6 caracteres";
  if (msg.includes("Failed to fetch")) return "Sin conexión. Revisa el internet e intenta de nuevo";
  return msg;
}
