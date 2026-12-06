// Prepara la base de la demostración: corre las migraciones reales, la carta,
// el personal de prueba y un mes de ventas a través de las mismas funciones
// del sistema. Guarda la base lista en demo/dist/datos.tar.gz
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import { procesarPendientes, type FuenteDian } from "../src/lib/dian";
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
    "update public.configuracion set telefono = 'Por definir', ubicacion_lat = 6.17, ubicacion_lng = -75.58, calculo_distancia = true where id = 1",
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

  // Tablas de ejemplo: resolución, costos, cocina y un cliente con crédito
  const res = await jefe.from("resoluciones").insert({
    tipo: "pos_electronico", numero: "18764000000000", fecha: "2026-01-15", prefijo: "POS", desde: 7000, hasta: 20000, siguiente: 7000,
    vigente_desde: "2026-01-15", vigente_hasta: "2028-01-15", activa: true, notas: "Resolución de ejemplo, cambiar por la real",
  });
  if (res.error) throw new Error(res.error.message);
  // Facturación electrónica simulada e impuesto al consumo, para ver la cola DIAN
  await db.exec(`update public.parametros set valores = valores || '{"activa": true, "proveedor": "simulado"}' where seccion = 'facturacion_electronica';
    update public.parametros set valores = valores || jsonb_build_object('impuesto_id', (select id from public.impuestos where tipo = 'INC' limit 1))
    where seccion = 'facturacion'`);
  await db.exec("update public.productos set costo = round(precio * (0.28 + (id % 9) * 0.02) / 100) * 100 where precio > 0");
  const cocinero = await rpc(jefe, "guardar_trabajador", { p_id: null, p_nombre: "Sofía", p_cargo: "Cocina", p_clave: "1234" });
  const auxiliar = await rpc(jefe, "guardar_trabajador", { p_id: null, p_nombre: "Mateo", p_cargo: "Auxiliar de cocina", p_clave: "5678", p_peso: 0.5 });
  const trab = (await jefe.from("trabajadores").select("id, nombre")).data as { id: number; nombre: string }[];
  const T = (n: string) => trab.find((t) => t.nombre === n)!.id;
  await jefe.from("terceros").insert([
    { tipo_persona: "juridica", tipo_documento: "31", documento: "901234567", dv: "8", nombre: "Oficina Vecina SAS", clases: ["Cliente"], cupo_credito: 2000000, responsabilidad_fiscal: "O-13" },
    { tipo_documento: "13", documento: "1037000111", nombre: "Juan Domiciliario", clases: ["Domiciliario"], telefono: "3000000000" },
    { tipo_persona: "juridica", tipo_documento: "31", documento: "900555444", dv: "1", nombre: "Pescados del Pacífico", clases: ["Proveedor"] },
  ]);
  const terceros = (await jefe.from("terceros").select("id, nombre")).data as { id: number; nombre: string }[];
  const TER = (n: string) => terceros.find((t) => t.nombre === n)!.id;
  const conceptos = (await jefe.from("conceptos_caja").select("id, nombre, sistema")).data as { id: number; nombre: string; sistema: string | null }[];
  const C = (n: string) => conceptos.find((c) => c.sistema === n || c.nombre === n)!.id;
  const movs: { id: number; fecha: string }[] = [];
  const turnos: [number, string, string, boolean][] = [];

  // Eventos: Sushi Master fue hace dos semanas, Sushi Fest está activo hoy
  const dISO = (dd: number) => new Date(Date.now() + dd * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
  const sm = (await rpc(jefe, "guardar_evento", {
    p_id: null, p_nombre: "Sushi Master 2026", p_descripcion: "Feria de sushi de Medellín. Stand con el rollo Ikigai Master solo o en combo con bebida",
    p_lugar: "Plaza Mayor, Medellín", p_desde: dISO(-14), p_hasta: dISO(-12), p_meta: 3000000,
    p_productos: [
      { nombre: "Rollo Ikigai Master", precio: 25000, costo: 9500, descripcion: "10 piezas" },
      { nombre: "Rollo Ikigai Master con Coca-Cola", precio: 29000, costo: 11000 },
      { nombre: "Rollo Ikigai Master con cerveza", precio: 33000, costo: 12500 },
    ],
  })) as number;
  await rpc(jefe, "cambiar_estado_evento", { p_id: sm, p_estado: "activo" });
  const prodSM = (await jefe.from("productos").select("id").eq("evento_id", sm).order("orden")).data as { id: number }[];
  await rpc(caja, "abrir_caja", { p_base: 200000 });
  const ajustes: { id: number; ini: string; fin: string }[] = [];
  const DIAS = 30;

  for (let d = DIAS; d >= 1; d--) {
    const fecha = new Date();
    fecha.setDate(fecha.getDate() - d);
    const finde = [0, 5, 6].includes(fecha.getDay());
    if (d >= 12 && d <= 14) {
      // Ventas en el stand del evento
      for (let n = 0; n < entre(14, 22); n++) {
        const w = azar(meseros);
        const pid = (await rpc(w, "abrir_pedido", { p_mesa_id: mesas.find((m) => m.tipo === "llevar")!.id, p_cliente_nombre: "Sushi Master" })) as number;
        const items = [{ producto_id: azar([prodSM[0], prodSM[1], prodSM[1], prodSM[2], prodSM[2]]).id, cantidad: entre(1, 3) }];
        if (Math.random() < 0.2) items.push({ producto_id: azar(prodSM).id, cantidad: 1 });
        await rpc(w, "enviar_a_cocina", { p_pedido_id: pid, p_items: items });
        const ped = (await caja.from("pedidos").select("subtotal").eq("id", pid).single()).data as { subtotal: number };
        const propina = Math.random() < 0.35 ? Math.round(ped.subtotal * 0.1) : 0;
        await rpc(caja, "cobrar_pedido", { p_pedido_id: pid, p_propina: propina, p_pagos: [{ metodo: azar(["efectivo", "tarjeta", "nequi", "nequi"]), monto: ped.subtotal + propina }] });
        const ini = new Date(fecha);
        ini.setUTCHours(azar([12, 13, 14, 15, 16, 17, 18, 19, 20]) + 5, entre(0, 59), 0, 0);
        ajustes.push({ id: pid, ini: ini.toISOString(), fin: new Date(ini.getTime() + entre(3, 12) * 60000).toISOString() });
      }
    }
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
    // Turnos del día en hora de Colombia: 11 am a 11 pm
    const dia = (h: number, m = 0) => { const x = new Date(fecha); x.setUTCHours(h + 5, m, 0, 0); return x.toISOString(); };
    for (const n of ["Laura", "Pedro", "Sofía", "Mateo", "Caja"]) {
      if ((n === "Pedro" && fecha.getDay() === 2) || (n === "Mateo" && !finde)) continue;
      turnos.push([T(n), dia(11, entre(0, 20)), dia(23, entre(0, 30)), false]);
    }
    // Egresos del día: domiciliario y a veces insumos
    const g = await rpc(caja, "registrar_movimiento", { p_concepto_id: C("Compra de insumos"), p_valor: entre(4, 12) * 5000, p_tercero_id: TER("Pescados del Pacífico"), p_descripcion: "Insumos del día" }) as { id: number };
    movs.push({ id: g.id, fecha: dia(10, 30) });
    if (finde) {
      const pd = ajustes[ajustes.length - 1].id;
      const e = await rpc(caja, "registrar_movimiento", { p_concepto_id: C("pago_domicilio"), p_valor: 6000, p_pedido_id: pd, p_tercero_id: TER("Juan Domiciliario") }) as { id: number };
      movs.push({ id: e.id, fecha: dia(21) });
    }
    if (d % 7 === 3) {
      const id = await rpc(meseros[0], "abrir_pedido", { p_mesa_id: M("Mesa 3"), p_personas: 4 });
      await rpc(meseros[0], "enviar_a_cocina", { p_pedido_id: id, p_items: [{ producto_id: P("Combo Ikigai"), cantidad: 2 }] });
      const pc = (await caja.from("pedidos").select("subtotal").eq("id", id).single()).data as { subtotal: number };
      await rpc(caja, "cobrar_pedido", { p_pedido_id: id, p_propina: 0, p_pagos: [{ metodo: "credito", monto: pc.subtotal }], p_tercero_id: TER("Oficina Vecina SAS") });
      ajustes.push({ id, ini: dia(13), fin: dia(14) });
    }
  }
  const ab = await rpc(caja, "registrar_movimiento", { p_concepto_id: C("abono_credito"), p_valor: 400000, p_forma_pago: "transferencia", p_tercero_id: TER("Oficina Vecina SAS"), p_descripcion: "Abono a la cuenta del mes" }) as { id: number };
  movs.push({ id: ab.id, fecha: new Date(Date.now() - 5 * 86400000).toISOString() });
  const bono = await rpc(caja, "emitir_bono", { p_tipo: "bono", p_valor: 100000, p_forma_pago: "tarjeta", p_beneficiario: "Valentina Gómez", p_notas: "Regalo de cumpleaños" }) as { id: number; codigo: string };

  for (const a of ajustes) {
    await db.query("update public.pedidos set created_at = $2, cerrado_at = $3 where id = $1", [a.id, a.ini, a.fin]);
    await db.query("update public.pedido_items set created_at = $2, anulado_at = case when anulado_at is null then null else $3::timestamptz end where pedido_id = $1", [a.id, a.ini, a.fin]);
    await db.query("update public.pagos set created_at = $2 where pedido_id = $1", [a.id, a.fin]);
    await db.query("update public.comandas set created_at = $2, impresa_at = $2 where pedido_id = $1", [a.id, a.ini]);
    await db.query("update public.solicitudes set created_at = $2, resuelto_at = $3 where pedido_id = $1", [a.id, a.ini, a.fin]);
  }
  for (const m of movs) await db.query("update public.movimientos_caja set created_at = $2 where id = $1", [m.id, m.fecha]);
  await db.query("update public.bonos set created_at = now() - interval '12 days' where id = $1", [bono.id]);
  for (const [t, e, sal, auto] of turnos) {
    await db.query("insert into public.asistencias (trabajador_id, entrada_at, salida_at, salida_automatica) values ($1, $2, $3, $4)", [t, e, sal, auto]);
  }
  await db.exec("alter table public.auditoria disable trigger auditoria_inmutable");
  await db.exec(`update public.auditoria a set created_at = coalesce(p.cerrado_at, a.created_at) from public.pedidos p where p.id = a.pedido_id`);
  await db.exec("alter table public.auditoria enable trigger auditoria_inmutable");
  await rpc(jefe, "cambiar_estado_evento", { p_id: sm, p_estado: "cerrado" });
  await db.query("update public.eventos set activado_at = $2, cerrado_at = $3 where id = $1", [sm, new Date(Date.now() - 14 * 86400000).toISOString(), new Date(Date.now() - 12 * 86400000).toISOString()]);
  // Las propinas de la primera quincena ya se pagaron por nómina
  await rpc(jefe, "liquidar_propinas", {
    p_desde: new Date(Date.now() - 31 * 86400000).toISOString(),
    p_hasta: new Date(Date.now() - 16 * 86400000).toISOString(),
    p_forma_pago: "ninguna",
    p_notas: "Pagadas con la nómina de la quincena",
  });
  const vivo = (await jefe.rpc("en_vivo", {})).data as { caja: { efectivo: number } };
  await rpc(caja, "cerrar_caja", { p_efectivo_contado: vivo.caja.efectivo, p_notas: "Cierre de datos de prueba" });
  await db.exec("update public.cajas set abierta_at = now() - interval '30 days', cerrada_at = now() - interval '1 day' + interval '23 hours' where estado = 'cerrada'");

  // Movimiento de hoy
  await rpc(caja, "abrir_caja", { p_base: 200000 });
  // Cada quien marca desde su sesión. Cocina marca con su clave en el computador de caja
  for (const [n, c] of [["Laura", meseros[0]], ["Pedro", meseros[1]], ["Caja", caja]] as const) {
    const r = (await rpc(c, "marcar_asistencia", { p_trabajador_id: T(n) })) as { error?: string };
    if (r.error) throw new Error(`presencia ${n}: ${r.error}`);
  }
  const rc = (await rpc(caja, "marcar_asistencia", { p_trabajador_id: cocinero, p_clave: "1234" })) as { error?: string };
  if (rc.error) throw new Error(rc.error);
  void auxiliar;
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
    if (m === "Mesa 7") {
      // La pareja pidió cuentas separadas
      const it = (await pedro.from("pedido_items").select("id").eq("pedido_id", id).order("id")).data as { id: number }[];
      await rpc(pedro, "separar_cuenta", { p_pedido_id: id, p_items: [{ id: it[1].id }] });
    }
    if (m === "Mesa 4") {
      const it = (await pedro.from("pedido_items").select("id").eq("pedido_id", id).limit(1)).data as { id: number }[];
      await rpc(pedro, "solicitar_cortesia", { p_item_id: it[0].id, p_motivo: "Cumpleaños del cliente" });
    }
    if (m === "Mesa 12") {
      const it = (await laura.from("pedido_items").select("id").eq("pedido_id", id).order("id", { ascending: false }).limit(1)).data as { id: number }[];
      await rpc(laura, "solicitar_anulacion_item", { p_item_id: it[0].id, p_motivo: "El cliente cambió de opinión" });
    }
  }
  await rpc(caja, "registrar_movimiento", { p_concepto_id: C("Gastos varios"), p_valor: 18000, p_descripcion: "Hielo y servilletas" });
  {
    const sf = (await rpc(jefe, "guardar_evento", {
      p_id: null, p_nombre: "Sushi Fest Envigado", p_descripcion: "Festival de sushi en el parque principal. Solo se vende el combo del festival",
      p_lugar: "Parque de Envigado", p_desde: dISO(0), p_hasta: dISO(2), p_meta: 1500000,
      p_productos: [
        { nombre: "Combo Sushi Fest", precio: 28000, costo: 10500, descripcion: "Rollo de 8 piezas" },
        { nombre: "Combo Sushi Fest con Coca-Cola", precio: 32000, costo: 12000 },
        { nombre: "Combo Sushi Fest con cerveza", precio: 36000, costo: 13500 },
      ],
    })) as number;
    await rpc(jefe, "cambiar_estado_evento", { p_id: sf, p_estado: "activo" });
    const pf = (await jefe.from("productos").select("id").eq("evento_id", sf).order("orden")).data as { id: number }[];
    for (const [w, it] of [[laura, [pf[2].id, 2]], [pedro, [pf[0].id, 1]], [laura, [pf[1].id, 3]]] as const) {
      const id = await rpc(w, "abrir_pedido", { p_mesa_id: mesas.find((m) => m.tipo === "llevar")!.id, p_cliente_nombre: "Sushi Fest Envigado" });
      await rpc(w, "enviar_a_cocina", { p_pedido_id: id, p_items: [{ producto_id: it[0], cantidad: it[1] }] });
      const p = (await caja.from("pedidos").select("subtotal").eq("id", id).single()).data as { subtotal: number };
      await rpc(caja, "cobrar_pedido", { p_pedido_id: id, p_propina: 0, p_pagos: [{ metodo: "nequi", monto: p.subtotal }] });
    }
  }
  // Persona nueva que agregó caja, esperando aprobación
  {
    const nv = await rpc(caja, "guardar_trabajador", { p_id: null, p_nombre: "Valentina Ríos", p_cargo: "Mesero", p_clave: "2468", p_telefono: "3104567890", p_documento: "1036999888" });
    await rpc(caja, "marcar_asistencia", { p_trabajador_id: nv, p_clave: "2468" });
  }
  await rpc(jefe, "guardar_evento", {
    p_id: null, p_nombre: "Burger y Sushi Week", p_descripcion: "Semana gastronómica con plato especial a precio fijo",
    p_lugar: "Restaurante", p_desde: dISO(20), p_hasta: dISO(27), p_meta: 0,
    p_productos: [{ nombre: "Plato Sushi Week", precio: 32000, costo: 12000 }],
  });
  // Una mesa pagó con el bono de regalo
  {
    const id = await rpc(laura, "abrir_pedido", { p_mesa_id: M("Mesa 5"), p_personas: 2 });
    await rpc(laura, "enviar_a_cocina", { p_pedido_id: id, p_items: [{ producto_id: P("Tokyo roll"), cantidad: 1 }, { producto_id: P("Kibou roll"), cantidad: 1 }] });
    const p = (await caja.from("pedidos").select("subtotal").eq("id", id).single()).data as { subtotal: number };
    const usa = Math.min(100000, p.subtotal);
    const pagos: Record<string, unknown>[] = [{ metodo: "bono", monto: usa, referencia: bono.codigo }];
    if (p.subtotal > usa) pagos.push({ metodo: "efectivo", monto: p.subtotal - usa });
    await rpc(caja, "cobrar_pedido", { p_pedido_id: id, p_propina: 0, p_pagos: pagos });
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
  // Los documentos electrónicos pasan por el proveedor simulado. Los dos
  // últimos quedan pendientes para probar el botón de envío
  const acceso = {
    tomar: async (n: number) => (await db.query<{ id: number }>("select public._tomar_pendientes_dian($1) as id", [n])).rows.map((r) => Number(r.id)),
    datos: async (id: number) => (await db.query<{ d: FuenteDian }>("select public._documento_dian($1) as d", [id])).rows[0].d,
    registrar: async (id: number, r: { estado: string; cufe: string | null; qr: string | null; mensaje: string; respuesta: unknown }) => {
      await db.query("select public._registrar_envio_dian($1, $2, $3, $4, $5, $6)", [id, r.estado, r.cufe, r.qr, r.mensaje, JSON.stringify(r.respuesta ?? null)]);
    },
  };
  // La fecha de cada documento es la de la venta
  await db.exec(`update public.documentos_electronicos d set created_at = coalesce(p.cerrado_at, p.created_at), updated_at = coalesce(p.cerrado_at, p.created_at)
    from public.pedidos p where p.id = d.pedido_id and d.tipo <> 'nota_credito'`);
  let enviados = 0;
  for (let r = await procesarPendientes(acceso, {}, 100); r.procesados; r = await procesarPendientes(acceso, {}, 100)) enviados += r.procesados;
  if (!enviados) throw new Error("No se generaron documentos electrónicos");
  await db.exec(`update public.documentos_electronicos set estado = 'pendiente', cufe = null, qr = null, mensaje = null, respuesta = null, intentos = 0
    where id in (select id from public.documentos_electronicos order by id desc limit 2)`);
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
