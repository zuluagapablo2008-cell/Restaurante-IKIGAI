/* eslint-disable @typescript-eslint/no-explicit-any */
// Prueba de humo de la caja: corre cada función nueva como cada rol
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import { armarDocumento, enviarDocumento, procesarPendientes, type FuenteDian } from "../src/lib/dian";
import { crearCliente, Motor, PARSERS } from "./motor";

const DOM = "staff.ikigai.app";
async function main() {
  const db = await PGlite.create({ parsers: PARSERS });
  await db.exec(fs.readFileSync("demo/prelude.sql", "utf8"));
  for (const f of fs.readdirSync("supabase/migrations").sort()) {
    await db.exec(fs.readFileSync(`supabase/migrations/${f}`, "utf8").replace("create extension if not exists pgcrypto;", ""));
  }
  await db.exec(fs.readFileSync("supabase/seed.sql", "utf8"));
  const motor = new Motor(db);
  for (const [u, rol] of [["admin", "admin"], ["caja", "cajero"], ["laura", "mesero"], ["daniel", "dueno"]]) await motor.crearUsuario(`${u}@${DOM}`, "123456", { rol, usuario: u }, { nombre: u });
  const entrar = async (u: string) => { const c = crearCliente(motor); await c.auth.signInWithPassword({ email: `${u}@${DOM}`, password: "123456" }); return c; };
  const admin = await entrar("admin"), caja = await entrar("caja"), laura = await entrar("laura");
  let fallos = 0;
  async function rpc(c: ReturnType<typeof crearCliente>, fn: string, a: Record<string, unknown>, espera = true) {
    const r = await c.rpc(fn, a);
    if (espera && r.error) { fallos++; console.log("FALLA", fn, r.error.message); }
    if (!espera && !r.error) { fallos++; console.log("DEBIÓ FALLAR", fn); }
    if (!espera && r.error) console.log("  bloqueado ok:", fn, "->", r.error.message);
    return r.data as any;
  }
  // Transacciones gris sin caja
  await rpc(caja, "registrar_movimiento", { p_concepto_id: 6, p_valor: 1000 }, false);
  await rpc(caja, "abrir_caja", { p_base: 100000, p_conteo: { 50000: 2 } });
  await rpc(admin, "rpc_no_existe", {}, false);
  const mesas = (await caja.from("mesas").select("*")).data as any[];
  const prods = (await caja.from("productos").select("*")).data as any[];
  // resolución
  // Solo factura electrónica: no deja activar una resolución de POS
  const resPos = await admin.from("resoluciones").insert({ tipo: "pos_electronico", numero: "1", fecha: "2026-01-01", prefijo: "POS", desde: 1, hasta: 9, siguiente: 1, vigente_desde: "2026-01-01", vigente_hasta: "2027-12-31", activa: true });
  if (!resPos.error) { fallos++; console.log("DEBIÓ FALLAR resolución POS"); } else console.log("  bloqueado ok: resolución POS ->", resPos.error.message);
  const res = await admin.from("resoluciones").insert({ numero: "18764000000001", fecha: "2026-01-01", prefijo: "FE", desde: 7000, hasta: 7002, siguiente: 7000, vigente_desde: "2026-01-01", vigente_hasta: "2027-12-31", activa: true });
  if (res.error) { fallos++; console.log("res", res.error.message); }
  const feOn = await admin.from("parametros").update({ valores: { activa: true, proveedor: "simulado", ambiente: "pruebas", documento: "factura_electronica" } }).eq("seccion", "facturacion_electronica");
  if (feOn.error) { fallos++; console.log("fe", feOn.error.message); }
  const conceptos = (await caja.from("conceptos_caja").select("*")).data as any[];
  const C = (s: string) => conceptos.find((c) => c.sistema === s || c.nombre === s).id;
  // pedido y cobro
  const m1 = mesas.find((m) => m.tipo === "mesa").id;
  const p1 = await rpc(laura, "abrir_pedido", { p_mesa_id: m1, p_personas: 2 });
  await rpc(laura, "enviar_a_cocina", { p_pedido_id: p1, p_items: [{ producto_id: prods[0].id, cantidad: 2 }] });
  const ped = (await caja.from("pedidos").select("*").eq("id", p1).single()).data as any;
  // trabajadores y presencia
  const tr = (await caja.from("trabajadores").select("*")).data as any[];
  console.log("trabajadores auto:", tr.map((t) => t.nombre));
  const t2 = await rpc(admin, "guardar_trabajador", { p_id: null, p_nombre: "Cocinero Uno", p_cargo: "Cocina", p_clave: "1234" });
  await rpc(laura, "guardar_trabajador", { p_id: null, p_nombre: "X", p_cargo: "Cocina", p_clave: "1234" }, false);
  const mal = await rpc(caja, "marcar_asistencia", { p_trabajador_id: t2, p_clave: "9999" });
  console.log("clave mala:", mal);
  console.log("entrada:", (await rpc(caja, "marcar_asistencia", { p_trabajador_id: t2, p_clave: "1234" })).accion);
  const tl = tr.find((t) => t.nombre === "laura").id;
  console.log("laura propia:", (await rpc(laura, "marcar_asistencia", { p_trabajador_id: tl })).accion);
  const leer = (await caja.from("trabajadores_clave").select("*"));
  console.log("leer claves:", leer.error ? "bloqueado ok" : `EXPUESTO ${JSON.stringify(leer.data)}`);
  const cob = await rpc(caja, "cobrar_pedido", { p_pedido_id: p1, p_propina: 2000, p_pagos: [{ metodo: "efectivo", monto: ped.subtotal + 2000 }] });
  console.log("cobro:", cob);
  // egreso domicilio con tope
  await rpc(caja, "registrar_movimiento", { p_concepto_id: C("pago_domicilio"), p_valor: 5000 }, false);
  const eg = await rpc(caja, "registrar_movimiento", { p_concepto_id: C("pago_domicilio"), p_valor: 5000, p_pedido_id: p1 });
  console.log("egreso:", eg?.numero);
  await rpc(caja, "registrar_movimiento", { p_concepto_id: C("Gastos varios"), p_valor: 250000 }, false);
  await rpc(caja, "trasladar_efectivo", { p_valor: 20000, p_destino: "Caja fuerte" });
  // Bonos y créditos de consumo se quitaron de caja
  const p2 = await rpc(laura, "abrir_pedido", { p_mesa_id: mesas.filter((m) => m.tipo === "mesa")[1].id, p_personas: 1 });
  await rpc(laura, "enviar_a_cocina", { p_pedido_id: p2, p_items: [{ producto_id: prods[1].id, cantidad: 1 }] });
  const ped2 = (await caja.from("pedidos").select("*").eq("id", p2).single()).data as any;
  await rpc(caja, "cobrar_pedido", { p_pedido_id: p2, p_propina: 0, p_pagos: [{ metodo: "bono", monto: ped2.subtotal, referencia: "X" }] }, false);
  await rpc(caja, "cobrar_pedido", { p_pedido_id: p2, p_propina: 0, p_pagos: [{ metodo: "efectivo", monto: ped2.subtotal }] });
  // Factura a nombre de una empresa con sus datos completos
  const terR = await caja.from("terceros").insert({ documento: "900123", tipo_documento: "31", dv: "4", tipo_persona: "juridica", nombre: "Empresa Amiga", clases: ["Cliente"], correo: "facturas@amiga.co", telefono: "3001234567", direccion: "Calle 10 # 40-20", ciudad: "Medellín", responsabilidad_fiscal: "O-13" }).select().single();
  if (terR.error) { fallos++; console.log("TER", terR.error.message); }
  const ter = terR.data as any;
  const p3 = await rpc(laura, "abrir_pedido", { p_mesa_id: mesas.filter((m) => m.tipo === "mesa")[2].id, p_personas: 1 });
  await rpc(laura, "enviar_a_cocina", { p_pedido_id: p3, p_items: [{ producto_id: prods[2].id, cantidad: 1 }] });
  const ped3 = (await caja.from("pedidos").select("*").eq("id", p3).single()).data as any;
  await rpc(caja, "cobrar_pedido", { p_pedido_id: p3, p_propina: 0, p_pagos: [{ metodo: "credito", monto: ped3.subtotal }], p_tercero_id: ter.id }, false);
  await rpc(caja, "cobrar_pedido", { p_pedido_id: p3, p_propina: 0, p_pagos: [{ metodo: "transferencia", monto: ped3.subtotal, referencia: "TR-1" }], p_tercero_id: ter.id });
  await rpc(caja, "registrar_movimiento", { p_concepto_id: C("abono_credito"), p_valor: 1000, p_tercero_id: ter.id }, false);
  // Egresos: basta con escribir qué se compra o a quién se le paga
  await rpc(caja, "registrar_movimiento", { p_concepto_id: C("Compra de insumos"), p_valor: 15000 }, false);
  const egLibre = await rpc(caja, "registrar_movimiento", { p_concepto_id: C("Compra de insumos"), p_valor: 15000, p_beneficiario: "Plaza de mercado, limones y aguacates" });
  console.log("egreso libre:", egLibre?.numero, egLibre?.beneficiario);
  if (egLibre?.beneficiario !== "Plaza de mercado, limones y aguacates") { fallos++; console.log("FALLA egreso libre sin beneficiario"); }
  // resolución agotada
  const p4 = await rpc(laura, "abrir_pedido", { p_mesa_id: mesas.filter((m) => m.tipo === "mesa")[3].id, p_personas: 1 });
  await rpc(laura, "enviar_a_cocina", { p_pedido_id: p4, p_items: [{ producto_id: prods[2].id, cantidad: 1 }] });
  const ped4 = (await caja.from("pedidos").select("*").eq("id", p4).single()).data as any;
  await rpc(caja, "cobrar_pedido", { p_pedido_id: p4, p_propina: 0, p_pagos: [{ metodo: "efectivo", monto: ped4.subtotal }] }, false);
  // devolución
  const its = (await caja.from("pedido_items").select("*").eq("pedido_id", p1)).data as any[];
  const dev = await rpc(caja, "solicitar_devolucion", { p_pedido_id: p1, p_items: [{ item_id: its[0].id, cantidad: 1 }], p_motivo: "Plato frío", p_forma_reembolso: "efectivo" });
  console.log("devolución:", dev?.estado);
  await rpc(caja, "resolver_devolucion", { p_id: dev.id, p_aprobar: true }, false);
  await rpc(admin, "resolver_devolucion", { p_id: dev.id, p_aprobar: true });
  // cotización
  const cot = await rpc(caja, "guardar_cotizacion", { p_id: null, p_cliente_nombre: "Evento Sofía", p_cliente_telefono: "300", p_tercero_id: null, p_items: [{ producto_id: prods[0].id, cantidad: 10 }] });
  const conv = await rpc(caja, "convertir_en_pedido_comercial", { p_id: cot, p_fecha_entrega: new Date(Date.now() + 86400000).toISOString(), p_anticipo: 20000, p_forma_pago: "transferencia" });
  console.log("vale anticipo:", conv?.vale);
  const orden = await rpc(caja, "abrir_orden_de_cotizacion", { p_id: cot });
  console.log("orden desde cotización:", orden);
  // lista de precios rappi
  await admin.from("listas_precios").update({ ajuste_porcentaje: 20 }).eq("canal", "rappi");
  console.log("precio rappi:", prods[0].precio, "->", await rpc(caja, "precio_en_canal", { p_producto_id: prods[0].id, p_canal: "rappi", p_medio: false }));
  // informes
  const desde = new Date(Date.now() - 86400000).toISOString(), hasta = new Date(Date.now() + 86400000).toISOString();
  const tipos = ["cartera", "cortes_credito", "documentos_caja", "ingresos_egresos", "productos", "lista_precios", "ventas_producto", "utilidad_producto", "ventas_categoria", "menus", "impuestos", "conceptos_impuesto", "retenciones", "fiscal_dian", "ventas_documento", "exportar_facturas", "ventas_cliente", "ventas_vendedor", "facturacion_usuario", "ventas_canal", "ventas_mesa", "ventas_hora", "ventas_acumulado", "formas_pago", "perdidas_ganancias", "devoluciones", "facturas_anuladas", "cancelaciones", "terceros", "bonos", "vales_bonos", "puntos", "pedidos", "ordenes", "domicilios", "reparto_propinas", "detalle_propinas", "asistencia", "descuentos", "solicitudes_usuario"];
  for (const t of tipos) {
    const r = await admin.rpc("informe", { p_tipo: t, p_desde: desde, p_hasta: hasta, p_filtros: {} });
    if (r.error) { fallos++; console.log("INFORME FALLA", t, r.error.message); } else console.log(t.padEnd(20), (r.data as any[]).length, JSON.stringify((r.data as any[])[0] ?? null).slice(0, 160));
  }
  await rpc(caja, "informe", { p_tipo: "perdidas_ganancias", p_desde: desde, p_hasta: hasta }, false);
  await rpc(laura, "informe", { p_tipo: "ventas_producto", p_desde: desde, p_hasta: hasta }, false);
  // internas bloqueadas
  await rpc(caja, "_insertar_movimiento", { p_sistema: "traslado", p_concepto_id: null, p_valor: 1, p_forma_pago: "efectivo", p_tercero_id: null, p_pedido_id: null, p_descripcion: "x" }, false);
  // DIAN: la cola y el envío simulado
  const cola = (await caja.from("documentos_electronicos").select("*")).data as any[];
  console.log("documentos en cola:", cola.map((d) => `${d.tipo}:${d.prefijo ?? ""}${d.numero ?? ""}:${d.estado}`));
  if (!cola.length) { fallos++; console.log("FALLA no se encoló ningún documento"); }
  if (cola.some((d) => d.tipo === "pos_electronico")) { fallos++; console.log("FALLA quedó un documento POS en la cola"); }
  await rpc(caja, "_documento_dian", { p_id: cola[0]?.id ?? 0 }, false);
  await rpc(caja, "_tomar_pendientes_dian", { p_limite: 5 }, false);
  const acceso = {
    tomar: async (n: number) => (await db.query<{ id: number }>("select public._tomar_pendientes_dian($1) as id", [n])).rows.map((r) => Number(r.id)),
    datos: async (id: number) => (await db.query<{ d: FuenteDian }>("select public._documento_dian($1) as d", [id])).rows[0].d,
    registrar: async (id: number, r: any) => { await db.query("select public._registrar_envio_dian($1, $2, $3, $4, $5, $6)", [id, r.estado, r.cufe, r.qr, r.mensaje, JSON.stringify(r.respuesta ?? null)]); },
  };
  const envio = await procesarPendientes(acceso, {}, 20);
  console.log("envío simulado:", envio.procesados, envio.aceptados, envio.detalle[0]?.mensaje);
  const docs = (await caja.from("documentos_electronicos").select("*")).data as any[];
  for (const d of docs) {
    if (d.estado !== "aceptado" || !/^[0-9a-f]{96}$/.test(d.cufe ?? "")) { fallos++; console.log("FALLA documento", d.id, d.estado, d.cufe); }
  }
  const ejemplo = armarDocumento(await acceso.datos(docs[0].id));
  console.log("documento normalizado:", JSON.stringify({ n: ejemplo.prefijo + ejemplo.numero, base: ejemplo.totales.base, imp: ejemplo.totales.impuestos, total: ejemplo.totales.total, pagos: ejemplo.pagos }));
  const real = await enviarDocumento(ejemplo, { proveedor: "http" });
  console.log("proveedor real sin configurar:", real.estado, real.mensaje);
  if (real.estado !== "error") fallos++;
  await rpc(caja, "reintentar_documento", { p_id: docs[0].id }, false);
  // Ronda 5: propinas durante la orden, cortesías, separar y unir cuentas
  const nuevo = async (n: string, c: string) => rpc(admin, "guardar_trabajador", { p_id: null, p_nombre: n, p_cargo: "Mesero", p_clave: c });
  const tA = await nuevo("Ana Prueba", "1111"), tB = await nuevo("Beto Prueba", "2222"), tC = await nuevo("Carla Prueba", "3333");
  await db.query(
    `insert into public.asistencias (trabajador_id, entrada_at, salida_at) values
     ($1, now() - interval '120 min', now() - interval '50 min'), ($2, now() - interval '30 min', null), ($3, now() - interval '200 min', now() - interval '90 min')`,
    [tA, tB, tC],
  );
  const mesaP = mesas.filter((m) => m.tipo === "mesa")[4].id;
  const pp = await rpc(laura, "abrir_pedido", { p_mesa_id: mesaP, p_personas: 2 });
  await rpc(laura, "enviar_a_cocina", { p_pedido_id: pp, p_items: [{ producto_id: prods[0].id, cantidad: 1, tiempo: "entrada" }, { producto_id: prods[1].id, cantidad: 2, tiempo: "fuerte" }] });
  await db.query("update public.pedidos set created_at = now() - interval '60 min' where id = $1", [pp]);
  const com = (await caja.from("comandas").select("*").eq("pedido_id", pp)).data as any[];
  console.log("comanda con tiempos:", com[0]?.detalle?.items?.map((i: any) => `${i.nombre}:${i.tiempo}`), "personas", com[0]?.detalle?.personas);
  let itemsP = (await caja.from("pedido_items").select("*").eq("pedido_id", pp).order("id")).data as any[];
  // Las cortesías vienen apagadas. Caja no las puede prender, administración sí
  const ord = (await admin.from("parametros").select("valores").eq("seccion", "ordenes").single()).data as any;
  if (ord.valores.cortesias_activas !== false) { fallos++; console.log("FALLA cortesías deberían venir apagadas", ord.valores); }
  await rpc(caja, "solicitar_cortesia", { p_item_id: itemsP[1].id, p_motivo: "Cumpleaños", p_cantidad: 1 }, false);
  const cajaPrende = await caja.from("parametros").update({ valores: { ...ord.valores, cortesias_activas: true } }).eq("seccion", "ordenes");
  if (!cajaPrende.error) { fallos++; console.log("FALLA caja prendió las cortesías"); } else console.log("  bloqueado ok: caja prende cortesías ->", cajaPrende.error.message);
  await admin.from("parametros").update({ valores: { ...ord.valores, cortesias_activas: true } }).eq("seccion", "ordenes");
  const sc = await rpc(laura, "solicitar_cortesia", { p_item_id: itemsP[1].id, p_motivo: "Cumpleaños", p_cantidad: 1 });
  await rpc(laura, "resolver_solicitud", { p_id: sc, p_aprobar: true }, false);
  await rpc(caja, "resolver_solicitud", { p_id: sc, p_aprobar: true });
  // Las anulaciones siguen con administración: caja no las aprueba
  const sa = await rpc(laura, "solicitar_anulacion_item", { p_item_id: itemsP[0].id, p_motivo: "Se equivocó de plato", p_cantidad: 1 });
  await rpc(caja, "resolver_solicitud", { p_id: sa, p_aprobar: true }, false);
  await rpc(admin, "resolver_solicitud", { p_id: sa, p_aprobar: false, p_nota: "Se queda" });
  itemsP = (await caja.from("pedido_items").select("*").eq("pedido_id", pp).order("id")).data as any[];
  const cortesias = itemsP.filter((i) => i.cortesia && i.precio_unitario === 0);
  if (cortesias.length !== 1 || cortesias[0].cantidad !== 1) { fallos++; console.log("FALLA cortesía", itemsP); } else console.log("cortesía ok:", cortesias[0].nombre);
  await admin.from("parametros").update({ valores: { ...ord.valores, cortesias_activas: false } }).eq("seccion", "ordenes");
  const sub = await rpc(laura, "separar_cuenta", { p_pedido_id: pp, p_items: [{ id: itemsP[0].id, cantidad: 1 }] });
  console.log("cuenta separada:", sub, "principal sigue:", (await rpc(laura, "abrir_pedido", { p_mesa_id: mesaP })) === pp);
  await rpc(laura, "separar_cuenta", { p_pedido_id: pp, p_items: itemsP.filter((i) => i.pedido_id === pp && i.id !== itemsP[0].id).map((i) => ({ id: i.id })) }, false);
  await rpc(laura, "unir_cuentas", { p_origen: sub, p_destino: pp });
  const subP = (await caja.from("pedidos").select("*").eq("id", sub).single()).data as any;
  if (subP.estado !== "anulado" || subP.unido_a !== pp) { fallos++; console.log("FALLA unir", subP); }
  const amplia = await admin.from("resoluciones").update({ hasta: 7010 }).eq("activa", true);
  if (amplia.error) { fallos++; console.log("ampliar resolución", amplia.error.message); }
  const pedP = (await caja.from("pedidos").select("*").eq("id", pp).single()).data as any;
  await rpc(caja, "cobrar_pedido", { p_pedido_id: pp, p_propina: 10001, p_pagos: [{ metodo: "efectivo", monto: pedP.subtotal - pedP.descuento + 10001 }] });
  const partesDe = async () => ((await rpc(admin, "informe", { p_tipo: "propinas_persona", p_desde: desde, p_hasta: hasta })) as any[]).filter((x) => x.orden === pp);
  const modo = async (m: string) => { const r = await admin.from("parametros").update({ valores: { modo: m, minutos_minimos: 0 } }).eq("seccion", "propinas"); if (r.error) { fallos++; console.log("modo", r.error.message); } };
  let partes = await partesDe();
  const suma = (xs: any[]) => xs.reduce((a, x) => a + x.parte, 0);
  const tiene = (xs: any[], n: string) => xs.some((x) => x.nombre === n);
  console.log("durante:", partes.map((x) => `${x.nombre} ${x.parte}`).join(", "));
  if (suma(partes) !== 10001 || !tiene(partes, "Ana Prueba") || !tiene(partes, "Beto Prueba") || tiene(partes, "Carla Prueba")) { fallos++; console.log("FALLA modo durante"); }
  await modo("cobro");
  partes = await partesDe();
  console.log("cobro:", partes.map((x) => `${x.nombre} ${x.parte}`).join(", "));
  if (suma(partes) !== 10001 || tiene(partes, "Ana Prueba") || !tiene(partes, "Beto Prueba")) { fallos++; console.log("FALLA modo cobro"); }
  await modo("proporcional");
  partes = await partesDe();
  console.log("proporcional:", partes.map((x) => `${x.nombre} ${x.parte} (${x.minutos} min)`).join(", "));
  const parte = (n: string) => partes.find((x) => x.nombre === n)?.parte ?? 0;
  if (suma(partes) !== 10001 || !(parte("Ana Prueba") < parte("Beto Prueba"))) { fallos++; console.log("FALLA modo proporcional"); }
  await modo("durante");
  // Liquidación
  await rpc(laura, "liquidar_propinas", { p_desde: desde, p_hasta: hasta, p_forma_pago: "efectivo" }, false);
  const liq = await rpc(caja, "liquidar_propinas", { p_desde: desde, p_hasta: hasta, p_forma_pago: "efectivo" });
  console.log("liquidación:", liq?.id, liq?.total, liq?.detalle?.map((d: any) => `${d.nombre} ${d.valor} E-${d.egreso}`).join(", "));
  await rpc(admin, "liquidar_propinas", { p_desde: desde, p_hasta: hasta, p_forma_pago: "efectivo" }, false);
  const rep = await rpc(caja, "reparto_propinas", { p_desde: desde, p_hasta: hasta });
  if (rep.pendiente !== 0 || rep.liquidado !== rep.total) { fallos++; console.log("FALLA liquidado", rep.pendiente, rep.liquidado, rep.total); }
  await rpc(caja, "anular_liquidacion_propinas", { p_id: liq.id, p_motivo: "Prueba de anulación" }, false);
  await rpc(admin, "anular_liquidacion_propinas", { p_id: liq.id, p_motivo: "Prueba de anulación" });
  const liq2 = await rpc(admin, "liquidar_propinas", { p_desde: desde, p_hasta: hasta, p_forma_pago: "ninguna" });
  console.log("liquidación sin caja:", liq2?.total, liq2?.detalle?.every((d: any) => !d.movimiento_id));
  // Informes nuevos
  const cajaAbierta = ((await caja.from("cajas").select("*").eq("estado", "abierta")).data as any[])[0];
  for (const [t, f] of [["ventas_producto", { medida: "rotacion", top: 3 }], ["ventas_producto_detalle", {}], ["ventas_producto_hora", {}], ["productos_sin_venta", {}], ["cortesias", {}], ["propinas_persona", {}], ["propinas_dia", {}], ["liquidaciones_propinas", {}], ["cambios_cuenta", {}], ["arqueos", {}], ["ventas_documento", { arqueo: cajaAbierta.id }], ["ventas_documento", { numero_desde: 7000, numero_hasta: 7001 }]] as [string, any][]) {
    const r = await admin.rpc("informe", { p_tipo: t, p_desde: desde, p_hasta: hasta, p_filtros: f });
    if (r.error) { fallos++; console.log("INFORME FALLA", t, r.error.message); } else console.log(t.padEnd(24), JSON.stringify(f), (r.data as any[]).length, JSON.stringify((r.data as any[])[0] ?? null).slice(0, 140));
  }
  await rpc(caja, "_partes_propinas", { p_desde: desde, p_hasta: hasta }, false);
  await rpc(caja, "_informe_base", { p_tipo: "ventas_hora", p_desde: desde, p_hasta: hasta, p_filtros: {} }, false);
  // Ronda 6: eventos y personas por aprobar
  const prodsEv = [
    { nombre: "Sushi Master solo", precio: 25000, costo: 9000 },
    { nombre: "Sushi Master con Coca-Cola", precio: 30000, costo: 11000 },
    { nombre: "Sushi Master con cerveza", precio: 33000, costo: 12500 },
  ];
  await rpc(laura, "guardar_evento", { p_id: null, p_nombre: "Sushi Master", p_descripcion: "Feria", p_lugar: "Plaza Mayor", p_desde: "2026-12-01", p_hasta: "2026-12-08", p_meta: 0, p_productos: prodsEv }, false);
  const ev = await rpc(caja, "guardar_evento", { p_id: null, p_nombre: "Sushi Master", p_descripcion: "Feria de sushi", p_lugar: "Plaza Mayor", p_desde: "2026-12-01", p_hasta: "2026-12-08", p_meta: 500000, p_productos: prodsEv });
  let pe = (await caja.from("productos").select("*").eq("evento_id", ev).order("orden")).data as any[];
  console.log("evento:", ev, "productos:", pe.map((x) => `${x.nombre} activo=${x.activo}`).join(", "));
  const llevar = mesas.find((m) => m.tipo === "llevar")!.id;
  const pe1 = await rpc(laura, "abrir_pedido", { p_mesa_id: llevar });
  await rpc(laura, "enviar_a_cocina", { p_pedido_id: pe1, p_items: [{ producto_id: pe[0].id, cantidad: 1 }] }, false);
  await rpc(laura, "cambiar_estado_evento", { p_id: ev, p_estado: "activo" }, false);
  await rpc(caja, "cambiar_estado_evento", { p_id: ev, p_estado: "activo" });
  await rpc(laura, "enviar_a_cocina", { p_pedido_id: pe1, p_items: [{ producto_id: pe[0].id, cantidad: 2 }, { producto_id: pe[2].id, cantidad: 1 }, { producto_id: prods[0].id, cantidad: 1 }] });
  await rpc(caja, "cambiar_estado_evento", { p_id: ev, p_estado: "cerrado" }, false);
  const pedE = (await caja.from("pedidos").select("*").eq("id", pe1).single()).data as any;
  if (pedE.evento_id !== ev) { fallos++; console.log("FALLA pedido sin evento", pedE.evento_id); }
  await rpc(caja, "cobrar_pedido", { p_pedido_id: pe1, p_propina: 3000, p_pagos: [{ metodo: "efectivo", monto: pedE.subtotal + 3000 }] });
  const ie = await rpc(caja, "informe_evento", { p_id: ev });
  console.log("informe evento:", JSON.stringify(ie.resumen), ie.productos.map((x: any) => `${x.producto} ${x.cantidad} ${x.ventas}`).join(", "), "propinas:", ie.propinas.map((x: any) => `${x.nombre} ${x.valor}`).join(", "));
  const esperado = 2 * 25000 + 33000 + prods[0].precio;
  if (ie.resumen.ventas !== esperado || ie.resumen.pedidos !== 1 || ie.resumen.unidades_evento !== 3 || ie.propinas.reduce((a: number, x: any) => a + x.valor, 0) !== 3000) { fallos++; console.log("FALLA informe evento", esperado); }
  const ive = await rpc(caja, "informe", { p_tipo: "ventas_evento", p_desde: desde, p_hasta: hasta, p_filtros: {} });
  console.log("ventas por evento:", JSON.stringify(ive));
  await rpc(caja, "guardar_evento", { p_id: ev, p_nombre: "Sushi Master 2026", p_descripcion: "Feria de sushi", p_lugar: "Plaza Mayor", p_desde: "2026-12-01", p_hasta: "2026-12-08", p_meta: 500000, p_productos: [{ ...prodsEv[0], id: pe[0].id, precio: 26000 }, { ...prodsEv[2], id: pe[2].id }] });
  pe = (await caja.from("productos").select("*").eq("evento_id", ev).order("id")).data as any[];
  console.log("tras editar:", pe.map((x) => `${x.nombre} ${x.precio} activo=${x.activo}`).join(", "));
  if (pe[1].activo || !pe[0].activo || pe[0].precio !== 26000) { fallos++; console.log("FALLA editar evento"); }
  await rpc(caja, "cambiar_estado_evento", { p_id: ev, p_estado: "cerrado" });
  pe = (await caja.from("productos").select("*").eq("evento_id", ev)).data as any[];
  if (pe.some((x) => x.activo)) { fallos++; console.log("FALLA productos activos tras cerrar"); }
  await rpc(caja, "_informe_filtros", { p_tipo: "ventas_hora", p_desde: desde, p_hasta: hasta, p_filtros: {} }, false);
  // Persona nueva desde caja: queda lista de una, con propina
  const tN = await rpc(caja, "guardar_trabajador", { p_id: null, p_nombre: "Nuevo Caja", p_cargo: "Mesero", p_clave: "4444", p_participa: true });
  await rpc(laura, "guardar_trabajador", { p_id: tN, p_nombre: "Nuevo Caja", p_cargo: "Mesero", p_peso: 5 }, false);
  await rpc(caja, "guardar_trabajador", { p_id: tN, p_nombre: "Nuevo Caja", p_cargo: "Mesero", p_peso: 2, p_telefono: "3001234567" });
  const tNr = (await caja.from("trabajadores").select("*").eq("id", tN).single()).data as any;
  console.log("persona de caja:", tNr.aprobado, tNr.participa_propinas, tNr.peso);
  if (!tNr.aprobado || !tNr.participa_propinas || Number(tNr.peso) !== 2) { fallos++; console.log("FALLA persona desde caja"); }
  // Caja cambia costo de un plato y una mesa
  const upd = await caja.from("productos").update({ costo: 7777 }).eq("id", prods[0].id);
  if (upd.error) { fallos++; console.log("FALLA costo desde caja", upd.error.message); }
  const mx = mesas.find((m) => m.tipo !== "llevar")!;
  const mz = await caja.from("mesas").update({ zona: mx.zona }).eq("id", mx.id);
  if (mz.error) { fallos++; console.log("FALLA mesa desde caja", mz.error.message); }
  // Domicilio de la app: se cobra antes de cocinar. El cobro lo manda a
  // cocina con su comanda, la factura electrónica queda en cola y el pedido
  // sigue en el tablero hasta que se entrega
  await db.query("update public.configuracion set app_abierta = true");
  const cli = crearCliente(motor);
  await cli.auth.signUp({ email: "cliente.prueba@correo.com", password: "123456", options: { data: { nombre: "Cliente", apellido: "Prueba" } } });
  const pa = await rpc(cli, "crear_pedido_app", {
    p_items: [{ producto_id: prods[0].id, cantidad: 1 }],
    p_tipo_entrega: "recoger",
    p_nombre: "Cliente Prueba",
    p_telefono: "3001112233",
    p_metodo_pago: "transferencia",
  });
  const pedA = (await caja.from("pedidos").select("*").eq("id", pa).single()).data as any;
  await rpc(laura, "cobrar_pedido", { p_pedido_id: pa, p_propina: 0, p_pagos: [{ metodo: "transferencia", monto: pedA.total }] }, false);
  await rpc(caja, "cobrar_pedido", { p_pedido_id: pa, p_propina: 0, p_pagos: [{ metodo: "transferencia", monto: pedA.total }] });
  const pedA2 = (await caja.from("pedidos").select("*").eq("id", pa).single()).data as any;
  const comA = (await caja.from("comandas").select("id").eq("pedido_id", pa)).data as any[];
  const docA = (await caja.from("documentos_electronicos").select("tipo").eq("pedido_id", pa)).data as any[];
  console.log("domicilio pagado antes:", pedA2.estado, pedA2.pagado, "comandas", comA.length, "documento", docA.map((d) => d.tipo).join(","));
  if (pedA2.estado !== "abierto" || !pedA2.pagado || comA.length !== 1 || docA.length !== 1) { fallos++; console.log("FALLA domicilio pagado antes de cocinar"); }
  await rpc(caja, "cobrar_pedido", { p_pedido_id: pa, p_propina: 0, p_pagos: [{ metodo: "transferencia", monto: pedA.total }] }, false);
  await rpc(caja, "actualizar_estado_pedido", { p_pedido_id: pa, p_estado: "listo" });
  await rpc(laura, "entregar_pedido", { p_pedido_id: pa }, false);
  await rpc(caja, "entregar_pedido", { p_pedido_id: pa });
  const pedA3 = (await caja.from("pedidos").select("estado").eq("id", pa).single()).data as any;
  if (pedA3.estado !== "cerrado") { fallos++; console.log("FALLA entregar", pedA3.estado); }
  // Mensajes automáticos en el chat: recibido, aceptado y listo para recoger
  const msA = (await cli.from("mensajes").select("texto, automatico, de_cliente").eq("pedido_id", pa).order("id")).data as any[];
  console.log("mensajes automáticos:", msA.map((m) => m.texto.slice(0, 30)).join(" | "));
  if (msA.length !== 3 || !msA.every((m) => m.automatico && !m.de_cliente) || !msA[0].texto.startsWith("Gracias por pedir en Ikigai")) { fallos++; console.log("FALLA mensajes automáticos", msA); }
  // Domicilio: sin datáfono, barrio escrito y dirección en duda con aviso para caja
  const yoCli = (await cli.auth.getUser()).data.user!;
  const cotD = await db.query<{ id: string }>(
    "insert into public.cotizaciones_domicilio (cliente_id, direccion, costo, metodo, revisar, motivo) values ($1, 'Calle falsa 123', public.costo_domicilio_por_km(0), 'sin_medir', true, 'Google Maps no encontró la dirección') returning id",
    [yoCli.id],
  );
  const baseD = { p_items: [{ producto_id: prods[0].id, cantidad: 3 }], p_tipo_entrega: "domicilio", p_nombre: "Cliente Prueba", p_telefono: "3001112233", p_direccion: "Calle falsa 123", p_cotizacion_id: cotD.rows[0].id, p_barrio: "Zúñiga" };
  await rpc(cli, "crear_pedido_app", { ...baseD, p_metodo_pago: "tarjeta" }, false);
  await rpc(cli, "crear_pedido_app", { ...baseD, p_metodo_pago: "efectivo", p_cotizacion_id: null }, false);
  const pd = await rpc(cli, "crear_pedido_app", { ...baseD, p_metodo_pago: "efectivo" });
  const pedD = (await caja.from("pedidos").select("barrio, revisar_direccion, revisar_motivo, zona_id").eq("id", pd).single()).data as any;
  console.log("domicilio en duda:", pedD.barrio, pedD.revisar_direccion, pedD.revisar_motivo);
  if (pedD.barrio !== "Zúñiga" || !pedD.revisar_direccion || pedD.zona_id !== null) { fallos++; console.log("FALLA domicilio en duda", pedD); }
  await rpc(laura, "confirmar_direccion", { p_pedido_id: pd }, false);
  await rpc(caja, "confirmar_direccion", { p_pedido_id: pd });
  await rpc(caja, "rechazar_pedido_app", { p_pedido_id: pd, p_motivo: "Prueba" });
  const pedD2 = (await caja.from("pedidos").select("revisar_direccion").eq("id", pd).single()).data as any;
  const msD = (await cli.from("mensajes").select("texto").eq("pedido_id", pd).order("id")).data as any[];
  if (pedD2.revisar_direccion || msD.length !== 2 || !msD[1].texto.includes("Prueba")) { fallos++; console.log("FALLA confirmar o rechazar", pedD2, msD); }
  // Rappi: cada producto lleva el precio que cobró la plataforma
  const mRappi = mesas.find((m) => m.tipo === "rappi").id;
  const pr8 = await rpc(laura, "abrir_pedido", { p_mesa_id: mRappi, p_referencia: "R-77" });
  await rpc(laura, "enviar_a_cocina", { p_pedido_id: pr8, p_items: [{ producto_id: prods[0].id, cantidad: 1 }] }, false);
  await rpc(laura, "enviar_a_cocina", { p_pedido_id: pr8, p_items: [{ producto_id: prods[0].id, cantidad: 2, precio: 31500 }] });
  const pedR = (await caja.from("pedidos").select("subtotal").eq("id", pr8).single()).data as any;
  console.log("rappi con precio escrito:", pedR.subtotal);
  if (pedR.subtotal !== 63000) { fallos++; console.log("FALLA precio de Rappi", pedR); }
  // Promoción 2x1 en Rollos Ikigai: se cobra el más caro y sale sola en la cuenta
  const catIk = (await caja.from("categorias").select("id").eq("nombre", "Rollos Ikigai").single()).data as any;
  const rollos = (await caja.from("productos").select("*").eq("categoria_id", catIk.id).order("precio", { ascending: false })).data as any[];
  await caja.from("promociones").insert({ nombre: "Martes de rollos 2x1", tipo: "nxm", lleva: 2, paga: 2, cobra: "mas_caro", categoria_id: catIk.id }).then((r) => { if (!r.error) { fallos++; console.log("DEBIÓ FALLAR promo mal armada"); } });
  const promo = await caja.from("promociones").insert({ nombre: "Martes de rollos 2x1", tipo: "nxm", lleva: 2, paga: 1, cobra: "mas_caro", categoria_id: catIk.id }).select().single();
  if (promo.error) { fallos++; console.log("FALLA crear promo", promo.error.message); }
  const pp2 = await rpc(laura, "abrir_pedido", { p_mesa_id: mesas.filter((m) => m.tipo === "mesa")[6].id, p_personas: 2 });
  await rpc(laura, "enviar_a_cocina", { p_pedido_id: pp2, p_items: [{ producto_id: rollos[0].id, cantidad: 1 }] });
  let pedPr = (await caja.from("pedidos").select("*").eq("id", pp2).single()).data as any;
  const sinPar = pedPr.descuento_promo;
  await rpc(laura, "enviar_a_cocina", { p_pedido_id: pp2, p_items: [{ producto_id: rollos[2].id, cantidad: 1 }, { producto_id: rollos[1].id, cantidad: 1, variante: "medio" }] });
  pedPr = (await caja.from("pedidos").select("*").eq("id", pp2).single()).data as any;
  console.log("2x1:", sinPar, "->", pedPr.descuento_promo, pedPr.promo_detalle, "total", pedPr.total, "de", pedPr.subtotal);
  if (sinPar !== 0 || pedPr.descuento_promo !== rollos[2].precio || pedPr.promo_detalle !== "Martes de rollos 2x1") { fallos++; console.log("FALLA 2x1 cobra el más caro"); }
  // Un descuento manual se suma al de la promoción
  const sd = await rpc(caja, "solicitar_descuento", { p_pedido_id: pp2, p_monto: 5000, p_motivo: "Cliente frecuente" });
  pedPr = (await caja.from("pedidos").select("*").eq("id", pp2).single()).data as any;
  console.log("promo más manual:", sd ? "aplicado" : "", pedPr.descuento, pedPr.descuento_promo);
  if (pedPr.descuento !== rollos[2].precio + 5000 || pedPr.descuento_promo !== rollos[2].precio) { fallos++; console.log("FALLA descuento manual con promo"); }
  await rpc(caja, "cobrar_pedido", { p_pedido_id: pp2, p_propina: 0, p_pagos: [{ metodo: "efectivo", monto: pedPr.total }] });
  // Rappi no lleva promoción
  await rpc(laura, "enviar_a_cocina", { p_pedido_id: pr8, p_items: [{ producto_id: rollos[0].id, cantidad: 2, precio: 50000 }] });
  const pedR2 = (await caja.from("pedidos").select("descuento_promo").eq("id", pr8).single()).data as any;
  if (pedR2.descuento_promo !== 0) { fallos++; console.log("FALLA Rappi con promo"); }
  await admin.from("promociones").update({ activo: false }).eq("id", promo.data?.id ?? 0);
  // Informe diario con todo el día y equipo solo para administración
  const dia = await rpc(caja, "informe", { p_tipo: "cierre_dia", p_desde: desde, p_hasta: hasta, p_filtros: {} }) as any[];
  const secciones = Array.from(new Set(dia.map((x) => x.seccion)));
  console.log("informe diario:", secciones.join(", "), "|", dia.find((x) => x.concepto === "Facturas emitidas")?.cantidad, "facturas");
  if (!["Facturas", "Ventas", "Formas de pago", "Canales", "Caja", "Egresos"].every((x) => secciones.includes(x))) { fallos++; console.log("FALLA informe diario", secciones); }
  await rpc(caja, "informe", { p_tipo: "reparto_propinas", p_desde: desde, p_hasta: hasta, p_filtros: {} }, false);
  await rpc(caja, "informe", { p_tipo: "asistencia", p_desde: desde, p_hasta: hasta, p_filtros: {} }, false);
  const docsCaja = await rpc(caja, "informe", { p_tipo: "documentos_caja", p_desde: desde, p_hasta: hasta, p_filtros: {} }) as any[];
  if (!docsCaja.some((x) => x.tercero === "Plaza de mercado, limones y aguacates")) { fallos++; console.log("FALLA documentos de caja sin el nombre libre"); }
  // El tope de egresos y el cierre ciego solo los cambia administración
  const dc = (await caja.from("parametros").select("valores").eq("seccion", "documentos_caja").single()).data as any;
  const subeTope = await caja.from("parametros").update({ valores: { ...dc.valores, tope_egreso_cajero: 9999999 } }).eq("seccion", "documentos_caja");
  const quitaCiego = await caja.from("parametros").update({ valores: { ...dc.valores, cierre_ciego: false } }).eq("seccion", "documentos_caja");
  const otroCaja = await caja.from("parametros").update({ valores: { ...dc.valores, imprimir_comprobante: false } }).eq("seccion", "documentos_caja");
  const topeAdmin = await admin.from("parametros").update({ valores: { ...dc.valores, tope_egreso_cajero: 250000 } }).eq("seccion", "documentos_caja");
  console.log("controles de caja:", subeTope.error?.message ?? "CAMBIÓ", "|", quitaCiego.error ? "bloqueado" : "CAMBIÓ", "|", otroCaja.error?.message ?? "caja cambia lo demás", "|", topeAdmin.error?.message ?? "admin cambia el tope");
  if (!subeTope.error || !quitaCiego.error || otroCaja.error || topeAdmin.error) { fallos++; console.log("FALLA controles de caja"); }
  await admin.from("parametros").update({ valores: dc.valores }).eq("seccion", "documentos_caja");
  // Avisos de la app: administración los crea, caja no, y el cliente solo ve los activos
  const avCaja = await caja.from("avisos_app").insert({ titulo: "Aviso de caja" });
  const avOk = await admin.from("avisos_app").insert({ titulo: "Hoy abrimos hasta tarde", estilo: "ventana", dias: [2], enlace: "/carta/rollos" }).select().single();
  const avMalo = await admin.from("avisos_app").insert({ titulo: "Enlace raro", enlace: "https://otro-sitio.com" });
  const avApagado = await admin.from("avisos_app").insert({ titulo: "Aviso apagado", activo: false }).select().single();
  const anon = crearCliente(motor);
  const vistos = ((await anon.from("avisos_app").select("titulo")).data as any[]) ?? [];
  console.log("avisos:", avCaja.error ? "caja bloqueada" : "CAJA CREÓ", "|", avOk.error?.message ?? "admin crea", "|", avMalo.error ? "enlace externo bloqueado" : "ENLACE EXTERNO PASÓ", "|", "cliente ve", vistos.map((v) => v.titulo).join(", "));
  if (!avCaja.error || avOk.error || !avMalo.error || avApagado.error || vistos.some((v) => v.titulo === "Aviso apagado") || !vistos.some((v) => v.titulo === "Hoy abrimos hasta tarde")) {
    fallos++;
    console.log("FALLA avisos de la app");
  }
  const cfgPortada = (await anon.from("configuracion").select("frase_portada, historia_texto, fotos_lugar").eq("id", 1).single()).data as any;
  if (!cfgPortada?.frase_portada || !cfgPortada?.historia_texto || !Array.isArray(cfgPortada?.fotos_lugar)) { fallos++; console.log("FALLA portada sin datos", cfgPortada); }
  const cajaPortada = await caja.from("configuracion").update({ frase_portada: "Frase de caja" }).eq("id", 1).select();
  if (!cajaPortada.error && (cajaPortada.data as any[])?.length) { fallos++; console.log("FALLA caja cambió la portada"); }

  // Términos y privacidad: la aceptación queda con fecha del servidor y el cliente no la puede falsear
  const clienteLina = crearCliente(motor);
  await clienteLina.auth.signInAnonymously({ options: { data: { nombre: "Lina", apellido: "Prueba", acepta_terminos: "true", acepta_promociones: "true" } } });
  const pLina = (await clienteLina.from("perfiles").select("acepto_terminos_at, version_terminos, acepta_promociones").single()).data as any;
  const sinAceptar = crearCliente(motor);
  await sinAceptar.auth.signInAnonymously({ options: { data: { nombre: "Tomás", apellido: "Prueba" } } });
  const pTomas = (await sinAceptar.from("perfiles").select("acepto_terminos_at, acepta_promociones").single()).data as any;
  const rechazo = await sinAceptar.rpc("guardar_consentimiento", { p_acepta_terminos: false, p_promociones: true });
  const acepta = await sinAceptar.rpc("guardar_consentimiento", { p_acepta_terminos: true, p_promociones: false });
  const falsea = await clienteLina.from("perfiles").update({ acepto_terminos_at: "2020-01-01T00:00:00Z" } as any).not("id", "is", null).select();
  const quitaPromos = (await clienteLina.rpc("guardar_consentimiento", { p_acepta_terminos: true, p_promociones: false })).data as any;
  console.log(
    "consentimiento:",
    pLina?.acepto_terminos_at ? "Lina aceptó" : "LINA SIN FECHA",
    "|",
    pTomas?.acepto_terminos_at ? "TOMÁS QUEDÓ ACEPTADO" : "Tomás pendiente",
    "|",
    rechazo.error ? "no sigue sin aceptar" : "SIGUIÓ SIN ACEPTAR",
    "|",
    acepta.error?.message ?? "acepta después",
    "|",
    falsea.error || !(falsea.data as any[])?.length ? "no puede falsear la fecha" : "FALSEÓ LA FECHA",
  );
  if (
    !pLina?.acepto_terminos_at || pLina.version_terminos !== "2026-12-23" || pLina.acepta_promociones !== true ||
    pTomas?.acepto_terminos_at || pTomas?.acepta_promociones !== false ||
    !rechazo.error || acepta.error || !(acepta.data as any)?.acepto_terminos_at ||
    (!falsea.error && (falsea.data as any[])?.length) || quitaPromos?.acepta_promociones !== false
  ) {
    fallos++;
    console.log("FALLA consentimiento", JSON.stringify({ pLina, pTomas, a: acepta.data, quitaPromos }));
  }
  const daniel = await entrar("daniel");
  const datosLegales = await daniel.from("configuracion").update({ razon_social: "Ikigai Fusion Food SAS", nit: "900123456-7", correo_contacto: "hola@ejemplo.co" }).eq("id", 1).select();
  const correoMalo = await daniel.from("configuracion").update({ correo_contacto: "no-es-correo" }).eq("id", 1);
  if (datosLegales.error || !(datosLegales.data as any[])?.length || !correoMalo.error) { fallos++; console.log("FALLA datos legales", JSON.stringify({ e: datosLegales.error, n: (datosLegales.data as any[])?.length, m: correoMalo.error?.message, yo: (await daniel.auth.getUser()).data?.user?.email, rol: (await daniel.from("perfiles").select("rol").limit(1)).data })); }

  // cierre
  const cierre = await rpc(caja, "cerrar_caja", { p_efectivo_contado: 100000, p_declarado: { efectivo: 100000 } });
  console.log("cierre esperado/dif:", cierre.efectivo_esperado, cierre.diferencia, JSON.stringify(cierre.resumen).slice(0, 300));
  const abiertas = (await caja.from("asistencias").select("*").is("salida_at", null)).data as any[];
  console.log("asistencias abiertas tras cierre:", abiertas.length);
  console.log(fallos ? `FALLOS: ${fallos}` : "TODO BIEN");
}
main().catch((e) => { console.error(e); process.exit(1); });
