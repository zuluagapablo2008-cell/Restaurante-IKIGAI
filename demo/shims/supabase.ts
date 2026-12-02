"use client";
// Reemplaza src/lib/supabase.ts en la demostración: cada app recibe un
// cliente conectado al Postgres que corre en el navegador.
import type { SupabaseClient } from "@supabase/supabase-js";
import { crearCliente, type ClienteDemo, type Motor } from "../motor";

export type Area = string;
let motor: Motor | null = null;
const clientes = new Map<string, ClienteDemo>();

export function establecerMotor(m: Motor) {
  motor = m;
}

export function clienteDemo(area: string): ClienteDemo {
  if (!motor) throw new Error("La base de la demostración no ha cargado");
  let c = clientes.get(area);
  if (!c) {
    c = crearCliente(motor);
    clientes.set(area, c);
  }
  return c;
}

export function getSupabase(area: Area): SupabaseClient {
  return clienteDemo(area) as unknown as SupabaseClient;
}

export const DOMINIO_PERSONAL = "staff.ikigai.app";

export function usuarioAEmail(usuario: string) {
  return `${usuario.trim().toLowerCase()}@${DOMINIO_PERSONAL}`;
}

export function mensajeError(error: unknown): string {
  if (!error) return "";
  const msg = typeof error === "string" ? error : (error as { message?: string }).message ?? "Ocurrió un error";
  if (msg.includes("Invalid login credentials")) return "Usuario o clave incorrectos";
  if (msg.includes("User already registered")) return "Ya existe una cuenta con ese correo";
  if (msg.includes("Password should be at least")) return "La clave debe tener al menos 6 caracteres";
  if (msg.includes("permission denied")) return "No tienes permiso para hacer esto";
  return msg;
}
