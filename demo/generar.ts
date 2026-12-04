// Prepara la base de la demostración: corre las migraciones reales, la carta,
// el personal de prueba y un mes de ventas a través de las mismas funciones
// del sistema. Guarda la base lista en demo/dist/datos.tar.gz
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import { crearCliente, Motor, PARSERS } from "./motor";

const DOM = "staff.ikigai.app";
const azar = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const entre = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));

export async function prepararEsquema(db: PGlite) {
  await db.exec(fs.readFileSync("demo/prelude.sql", "utf8"));
  for (const f of fs.readdirSync("supabase/migrations").sort()) {
    await db.exec(fs.readFileSync(`supabase/migrations/${f}`, "utf8").replace("create extension if not exists pgcrypto;", ""));
  }
  await db.exec(fs.readFileSync("supabase/seed.sql", "utf8").replaceAll("'/fotos/", "'fotos/"));
}

async function main() {
  const db = await PGlite.create({ parsers: PARSERS });
  await prepararEsquema(db);
  const motor = new Motor(db);

  const personal: [string, string, string][] = [
    ["daniel", "dueno", "Daniel"],
    ["admin", "admin", "Administrador"],
    ["caja", "cajero", "Caja"],
    ["laura", "mesero", "Laura"],
    ["pedro", "mesero", "Pedro"],
  ];
  for (const [u, rol, nombre] of personal) await motor.crearUsuario(`${u}@${DOM}`, "123456", { rol, usuario: u }, { nombre });
  await db.exec(
    "update public.configuracion set direccion = 'Dirección del restaurante por definir', telefono = 'Por definir', ciudad = 'Ciudad de ejemplo', ubicacion_lat = 6.2, ubicacion_lng = -75.57, calculo_distancia = true where id = 1",
  );

  async function entrar(u: string) {
    const c = crearCliente(motor);
    await c.auth.signInWithPassword({ email: `${u}@${DOM}`, password: "123456" });
    return c;
  }
  async function rpc(c: ReturnType<typeof crearCliente>, fn: string, args: Record<string, unknown>) {
    const r = await c.rpc(fn, args);
    if (r.error) throw new Error(`${fn}: ${r.error.message}`);
    return r.data as never;
  }

  const meseros = [await entrar("laura"), await entrar("pedro")];
  const caja = await entrar("caja");
  const jefe = await entrar("admin");
  const mesas = (await caja.from("mesas").select("*")).data as { id: number; nombre: string; tipo: string }[];
  const productos = (await caja.from("productos").select("*")).data as { id: number; nombre: string; precio: number; precio_medio: number | null }[];
  const fuertes = productos.filter((p) => p.precio >= 18000);
  const bebidas = productos.filter((p) => p.precio < 15000);
  const P = (n: string) => productos.find((p) => p.nombre === n)!.id;
  const M = (n: string) => mesas.find((m) => m.nombre === n)!.id;

  await rpc(caja, "abrir_caja", { p_base: 200000 });
  const ajustes: { id: number; ini: string; fin: string }[] = [];
  const DIAS = 30;

  for (let d = DIAS; d >= 1; d--) {
    const fecha = new Date();
    fecha.setDate(fecha.getDate() - d);
    const finde = [0, 5, 6].includes(fecha.getDay());
    for (let n = 0; n < entre(finde ? 10 : 5, finde ? 18 : 10); n++) {
      const mesero = azar(meseros);
      const t = Math.random();
      const mesa = t < 0.72 ? azar(mesas.filter((m) => m.tipo === "mesa")) : t < 0.86 ? mesas.find((m) => m.tipo === "rappi")! : t < 0.94 ? mesas.find((m) => m.tipo === "didi")! : mesas.find((m) => m.tipo === "llevar")!;
      const r = await mesero.rpc("abrir_pedido", {
        p_mesa_id: mesa.id,
        p_personas: mesa.tipo === "mesa" ? entre(1, 5) : null,
        p_referencia: mesa.tipo === "mesa" ? null : String(entre(1000, 9999)),
      });
      if (r.error) continue;
      const pid = r.data as number;
      const items: Record<string, unknown>[] = [];
      for (let i = 0; i < entre(1, 4); i++) {
        const p = azar(fuertes);
        items.push({ producto_id: p.id, variante: p.precio_medio && Math.random() < 0.4 ? "medio" : "entero", cantidad: entre(1, 2) });
      }
      if (Math.random() < 0.7) items.push({ producto_id: azar(bebidas).id, cantidad: entre(1, 3) });
      await rpc(mesero, "enviar_a_cocina", { p_pedido_id: pid, p_items: items });
      if (Math.random() < 0.08 && items.length > 1) {
        const its = (await mesero.from("pedido_items").select("id").eq("pedido_id", pid).limit(1)).data as { id: number }[];
        const sid = await rpc(mesero, "solicitar_anulacion_item", {
          p_item_id: its[0].id,
          p_motivo: azar(["El cliente cambió de opinión", "Se tomó mal el pedido", "Demora en cocina"]),
        });
        await rpc(jefe, "resolver_solicitud", { p_id: sid, p_aprobar: Math.random() < 0.8 });
      }
      const ped = (await caja.from("pedidos").select("*").eq("id", pid).single()).data as { subtotal: number };
      const propina = mesa.tipo === "mesa" && Math.random() < 0.8 ? Math.round(ped.subtotal * 0.1) : 0;
      const metodo = mesa.tipo === "rappi" ? "rappi" : mesa.tipo === "didi" ? "didi" : azar(["efectivo", "tarjeta", "tarjeta", "transferencia", "nequi"]);
      await rpc(caja, "cobrar_pedido", { p_pedido_id: pid, p_propina: propina, p_pagos: [{ metodo, monto: ped.subtotal + propina }] });
      const hora = azar([12, 12, 13, 13, 13, 14, 15, 18, 19, 19, 20, 20, 20, 21, 21, 22]);
      const ini = new Date(fecha);
      ini.setUTCHours(hora + 5, entre(0, 59), 0, 0);
      const fin = new Date(ini.getTime() + entre(25, 95) * 60000);
      ajustes.push({ id: pid, ini: ini.toISOString(), fin: fin.toISOString() });
    }
  }

  for (const a of ajustes) {
    await db.query("update public.pedidos set created_at = $2, cerrado_at = $3 where id = $1", [a.id, a.ini, a.fin]);
    await db.query("update public.pedido_items set created_at = $2, anulado_at = case when anulado_at is null then null else $3::timestamptz end where pedido_id = $1", [a.id, a.ini, a.fin]);
    await db.query("update public.pagos set created_at = $2 where pedido_id = $1", [a.id, a.fin]);
    await db.query("update public.comandas set created_at = $2, impresa_at = $2 where pedido_id = $1", [a.id, a.ini]);
    await db.query("update public.solicitudes set created_at = $2, resuelto_at = $3 where pedido_id = $1", [a.id, a.ini, a.fin]);
  }
  await db.exec("alter table public.auditoria disable trigger auditoria_inmutable");
  await db.exec(`update public.auditoria a set created_at = coalesce(p.cerrado_at, a.created_at) from public.pedidos p where p.id = a.pedido_id`);
  await db.exec("alter table public.auditoria enable trigger auditoria_inmutable");
  const vivo = (await jefe.rpc("en_vivo", {})).data as { caja: { efectivo: number } };
  await rpc(caja, "cerrar_caja", { p_efectivo_contado: vivo.caja.efectivo, p_notas: "Cierre de datos de prueba" });
  await db.exec("update public.cajas set abierta_at = now() - interval '30 days', cerrada_at = now() - interval '1 day' + interval '23 hours' where estado = 'cerrada'");

  // Movimiento de hoy
  await rpc(caja, "abrir_caja", { p_base: 200000 });
  const [laura, pedro] = meseros;
  for (const [m, its, w] of [
    ["Mesa 2", ["Combo Ikigai", "Margaritas 2x1"], laura],
    ["Mesa 9", ["Ramen sea food", "Tokyo roll", "Cerveza Asahi"], pedro],
    ["Mesa 11", ["Kibou roll", "Limonada de coco"], laura],
  ] as const) {
    const id = await rpc(w, "abrir_pedido", { p_mesa_id: M(m), p_personas: 2 });
    await rpc(w, "enviar_a_cocina", { p_pedido_id: id, p_items: its.map((n) => ({ producto_id: P(n), cantidad: 1 })) });
    const p = (await caja.from("pedidos").select("subtotal").eq("id", id).single()).data as { subtotal: number };
    const prop = Math.round(p.subtotal * 0.1);
    await rpc(caja, "cobrar_pedido", { p_pedido_id: id, p_propina: prop, p_pagos: [{ metodo: "efectivo", monto: p.subtotal + prop }] });
  }
  for (const [m, its, w, pers] of [
    ["Mesa 1", ["Togarashi roll", "Edamames", "Pepsi regular 400 ml"], laura, 3],
    ["Mesa 4", ["Combo Isso"], pedro, 2],
    ["Mesa 7", ["Bowl de salmón poke", "Wok mixto", "Jugo de mango maracuyá"], pedro, 2],
    ["Mesa 12", ["Philadelphia", "Cerveza Corona", "Cerveza Corona"], laura, 4],
  ] as const) {
    const id = await rpc(w, "abrir_pedido", { p_mesa_id: M(m), p_personas: pers });
    await rpc(w, "enviar_a_cocina", { p_pedido_id: id, p_items: its.map((n) => ({ producto_id: P(n), cantidad: 1 })) });
    if (m === "Mesa 12") {
      const it = (await laura.from("pedido_items").select("id").eq("pedido_id", id).order("id", { ascending: false }).limit(1)).data as { id: number }[];
      await rpc(laura, "solicitar_anulacion_item", { p_item_id: it[0].id, p_motivo: "El cliente cambió de opinión" });
    }
  }
  const rp = await rpc(pedro, "abrir_pedido", { p_mesa_id: mesas.find((m) => m.tipo === "rappi")!.id, p_referencia: "4581", p_cliente_nombre: "Andrés" });
  await rpc(pedro, "enviar_a_cocina", { p_pedido_id: rp, p_items: [{ producto_id: P("Dragon roll"), cantidad: 1 }, { producto_id: P("Camarones crispy"), cantidad: 1 }] });

  const cli = crearCliente(motor);
  await cli.auth.signUp({ email: "camila@correo.com", password: "123456", options: { data: { nombre: "Camila", apellido: "Restrepo" } } });
  const zona = ((await cli.from("zonas_domicilio").select("id").order("orden").limit(1)).data as { id: number }[])[0];
  const yo = (await cli.auth.getUser()).data.user!;
  const cot = await db.query<{ id: string }>(
    "insert into public.cotizaciones_domicilio (cliente_id, zona_id, direccion, distancia_km, costo) values ($1, $2, $3, 3.4, public.costo_domicilio_por_km(3.4)) returning id",
    [yo.id, zona.id, "Calle 7 # 39-120"],
  );
  const ap = await rpc(cli, "crear_pedido_app", {
    p_items: [
      { producto_id: P("Oishi roll"), variante: "entero", cantidad: 1 },
      { producto_id: P("Gyozas de camarón"), cantidad: 1 },
      { producto_id: P("Choki cake"), cantidad: 1 },
    ],
    p_tipo_entrega: "domicilio",
    p_nombre: "Camila Restrepo",
    p_telefono: "3017654321",
    p_metodo_pago: "efectivo",
    p_zona_id: zona.id,
    p_direccion: "Calle 7 # 39-120",
    p_detalle_direccion: "Edificio de ejemplo, apto 1104",
    p_referencia: "Timbrar en la portería",
    p_cotizacion_id: cot.rows[0].id,
    p_paga_con: 100000,
    p_notas: "Por favor salsa de soya extra",
  });
  const u = (await cli.auth.getUser()).data.user!;
  await cli.from("mensajes").insert({ pedido_id: ap, de_cliente: true, texto: "Hola, ¿más o menos cuánto se demora?", autor_id: u.id });
  // Todas las comandas viejas ya salieron impresas
  await db.exec("update public.comandas set impresa_at = created_at");

  await db.exec("create table auth.demo_info (generado timestamptz not null default now())");
  await db.exec("insert into auth.demo_info default values");
  const resumen = await db.query("select count(*) as n from public.pedidos");
  const dump = await db.dumpDataDir("gzip");
  fs.mkdirSync("demo/dist", { recursive: true });
  fs.writeFileSync("demo/dist/datos.tar.gz", Buffer.from(await dump.arrayBuffer()));
  console.log("Base de demostración lista:", resumen.rows[0], Math.round(dump.size / 1024), "KB");
  await db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
