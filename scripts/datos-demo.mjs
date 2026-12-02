// Llena la base LOCAL con un mes de ventas de prueba para ver los reportes.
// Nunca correr contra la base de producción.
// Uso: node --env-file=.env.local scripts/datos-demo.mjs
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("127.0.0.1") && !url.includes("localhost")) {
  console.error("Este script solo se puede usar con el Supabase local.");
  process.exit(1);
}
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

async function entrar(u) {
  const c = createClient(url, anon, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: `${u}@staff.ikigai.app`, password: "123456" });
  if (error) throw new Error(`${u}: ${error.message}`);
  return c;
}
const azar = (a) => a[Math.floor(Math.random() * a.length)];
const entre = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
async function rpc(c, fn, args) {
  const { data, error } = await c.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

const meseros = [await entrar("laura"), await entrar("pedro")];
const caja = await entrar("caja");
const jefe = await entrar("admin");
const { data: mesas } = await caja.from("mesas").select("*").eq("activo", true);
const { data: productos } = await caja.from("productos").select("*").eq("activo", true);
const populares = productos.filter((p) => p.precio >= 18000);
const bebidas = productos.filter((p) => p.precio < 15000);

await caja.rpc("abrir_caja", { p_base: 200000 });
const ajustes = [];
const DIAS = 30;
let total = 0;

for (let d = DIAS; d >= 1; d--) {
  const fecha = new Date();
  fecha.setDate(fecha.getDate() - d);
  const finde = [0, 5, 6].includes(fecha.getDay());
  const cuantos = entre(finde ? 10 : 5, finde ? 18 : 10);
  for (let n = 0; n < cuantos; n++) {
    const mesero = azar(meseros);
    const tipo = Math.random();
    const mesa =
      tipo < 0.72 ? azar(mesas.filter((m) => m.tipo === "mesa")) : tipo < 0.86 ? mesas.find((m) => m.tipo === "rappi") : tipo < 0.94 ? mesas.find((m) => m.tipo === "didi") : mesas.find((m) => m.tipo === "llevar");
    let pid;
    try {
      pid = await rpc(mesero, "abrir_pedido", { p_mesa_id: mesa.id, p_personas: mesa.tipo === "mesa" ? entre(1, 5) : null, p_referencia: mesa.tipo === "mesa" ? null : String(entre(1000, 9999)) });
    } catch {
      continue;
    }
    const items = [];
    for (let i = 0; i < entre(1, 4); i++) {
      const p = azar(populares.length ? populares : productos);
      items.push({ producto_id: p.id, variante: p.precio_medio && Math.random() < 0.4 ? "medio" : "entero", cantidad: entre(1, 2) });
    }
    if (Math.random() < 0.7) items.push({ producto_id: azar(bebidas).id, cantidad: entre(1, 3) });
    await rpc(mesero, "enviar_a_cocina", { p_pedido_id: pid, p_items: items });

    if (Math.random() < 0.08) {
      const { data: its } = await mesero.from("pedido_items").select("id").eq("pedido_id", pid).limit(1);
      const sid = await rpc(mesero, "solicitar_anulacion_item", { p_item_id: its[0].id, p_motivo: azar(["El cliente cambió de opinión", "Se tomó mal el pedido", "Demora en cocina"]) });
      await rpc(jefe, "resolver_solicitud", { p_id: sid, p_aprobar: Math.random() < 0.8 });
    }
    const { data: ped } = await caja.from("pedidos").select("*").eq("id", pid).single();
    if (!ped.subtotal) {
      await mesero.rpc("solicitar_anulacion_pedido", { p_pedido_id: pid, p_motivo: "Sin productos" });
      continue;
    }
    const propina = mesa.tipo === "mesa" && Math.random() < 0.8 ? Math.round(ped.subtotal * 0.1) : 0;
    const totalPedido = ped.subtotal + propina;
    const metodo = mesa.tipo === "rappi" ? "rappi" : mesa.tipo === "didi" ? "didi" : azar(["efectivo", "tarjeta", "tarjeta", "transferencia", "nequi"]);
    await rpc(caja, "cobrar_pedido", { p_pedido_id: pid, p_propina: propina, p_pagos: [{ metodo, monto: totalPedido }] });

    const horaLocal = azar([12, 12, 13, 13, 13, 14, 15, 18, 19, 19, 20, 20, 20, 21, 21, 22]);
    const inicio = new Date(fecha);
    inicio.setUTCHours(horaLocal + 5, entre(0, 59), 0, 0);
    const fin = new Date(inicio.getTime() + entre(25, 95) * 60000);
    ajustes.push({ id: pid, created_at: inicio.toISOString(), cerrado_at: fin.toISOString() });
    total++;
  }
  process.stdout.write(`\rDía ${DIAS - d + 1} de ${DIAS} · ${total} pedidos`);
}

// Mover las fechas al pasado con la llave de servicio
for (const a of ajustes) {
  await admin.from("pedidos").update({ created_at: a.created_at, cerrado_at: a.cerrado_at }).eq("id", a.id);
  await admin.from("pedido_items").update({ created_at: a.created_at }).eq("pedido_id", a.id);
  await admin.from("pagos").update({ created_at: a.cerrado_at }).eq("pedido_id", a.id);
  await admin.from("pedido_items").update({ anulado_at: a.cerrado_at }).eq("pedido_id", a.id).not("anulado_at", "is", null);
  await admin.from("solicitudes").update({ created_at: a.created_at, resuelto_at: a.cerrado_at }).eq("pedido_id", a.id);
}
const vivo = await rpc(jefe, "en_vivo", {});
if (vivo?.caja) await rpc(caja, "cerrar_caja", { p_efectivo_contado: vivo.caja.efectivo, p_notas: "Caja de datos de prueba" });
console.log(`\nListo: ${total} pedidos de prueba en ${DIAS} días`);
