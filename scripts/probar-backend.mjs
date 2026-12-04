// Prueba de punta a punta de las reglas del negocio contra Supabase.
// Uso: node --env-file=.env.local scripts/probar-backend.mjs
// Requiere los usuarios de demo: daniel, admin, caja, laura (clave 123456)
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const DOM = "staff.ikigai.app";
let fallos = 0;

async function entrar(usuario) {
  const c = createClient(url, anon, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: `${usuario}@${DOM}`, password: "123456" });
  if (error) throw new Error(`login ${usuario}: ${error.message}`);
  return c;
}
function ok(cond, msg) {
  console.log(`${cond ? "OK " : "FALLA"}  ${msg}`);
  if (!cond) fallos++;
}
async function rpc(c, fn, args) {
  const { data, error } = await c.rpc(fn, args);
  return { data, error: error?.message };
}

const mesero = await entrar("laura");
const caja = await entrar("caja");
const admin = await entrar("admin");
const dueno = await entrar("daniel");
const anonimo = createClient(url, anon, { auth: { persistSession: false } });

// Carta visible sin sesión
const { data: prods } = await anonimo.from("productos").select("id,nombre,precio,precio_medio").order("id");
ok(prods.length > 100, `carta pública con ${prods.length} productos`);
const { data: mesasAnon } = await anonimo.from("mesas").select("*");
ok((mesasAnon ?? []).length === 0, "las mesas no se ven sin sesión");

const california = prods.find((p) => p.nombre === "California");
const edamames = prods.find((p) => p.nombre === "Edamames");
const { data: mesas } = await mesero.from("mesas").select("*").order("orden");
ok(mesas.length === 15, "mesero ve 12 mesas y 3 canales");

// Abrir mesa y enviar a cocina
const mesa1 = mesas.find((m) => m.nombre === "Mesa 1");
const { data: pid } = await rpc(mesero, "abrir_pedido", { p_mesa_id: mesa1.id, p_personas: 2 });
ok(!!pid, `mesero abre Mesa 1, pedido ${pid}`);
const { data: pid2 } = await rpc(mesero, "abrir_pedido", { p_mesa_id: mesa1.id });
ok(pid2 === pid, "abrir la misma mesa devuelve la misma cuenta");

let r = await rpc(mesero, "enviar_a_cocina", {
  p_pedido_id: pid,
  p_items: [
    { producto_id: california.id, variante: "medio", cantidad: 2, notas: "sin pepino" },
    { producto_id: edamames.id, cantidad: 1 },
  ],
});
ok(!r.error, `enviar a cocina crea comanda ${r.data} ${r.error ?? ""}`);
let { data: ped } = await mesero.from("pedidos").select("*").eq("id", pid).single();
ok(ped.subtotal === 2 * 20000 + 20000, `subtotal calculado en servidor ${ped.subtotal}`);
const { data: com } = await caja.from("comandas").select("*").eq("pedido_id", pid);
ok(com.length === 1 && com[0].detalle.items.length === 2, "comanda queda en cola de impresión");

// Escritura directa bloqueada
const { error: e1 } = await mesero.from("pedidos").update({ total: 0 }).eq("id", pid);
const { data: ped2 } = await mesero.from("pedidos").select("total").eq("id", pid).single();
ok(e1 || ped2.total !== 0, "nadie puede cambiar totales directamente");
const { error: e2 } = await mesero.from("pedido_items").delete().eq("pedido_id", pid);
ok(!!e2, "nadie puede borrar productos de un pedido");
const { error: e3 } = await mesero.from("auditoria").select("*").limit(1);
const { data: aud } = await mesero.from("auditoria").select("*").limit(1);
ok(!e3 && aud.length === 0, "el mesero no ve la auditoría");

// Anulación con aprobación
const { data: items } = await mesero.from("pedido_items").select("*").eq("pedido_id", pid).order("id");
r = await rpc(mesero, "solicitar_anulacion_item", { p_item_id: items[0].id, p_motivo: "El cliente cambió de opinión", p_cantidad: 1 });
ok(!r.error, "mesero solicita anular 1 medio California");
({ data: ped } = await mesero.from("pedidos").select("*").eq("id", pid).single());
ok(ped.subtotal === 60000, "mientras está pendiente el valor no cambia");
r = await rpc(mesero, "resolver_solicitud", { p_id: r.data, p_aprobar: true });
ok(!!r.error, `mesero no puede aprobar: ${r.error}`);
r = await rpc(caja, "cobrar_pedido", { p_pedido_id: pid, p_propina: 0, p_pagos: [{ metodo: "efectivo", monto: 60000 }] });
ok(!!r.error, `no se cobra sin caja abierta: ${r.error}`);

const { data: sols } = await admin.from("solicitudes").select("*").eq("estado", "pendiente");
r = await rpc(admin, "resolver_solicitud", { p_id: sols[0].id, p_aprobar: true, p_nota: "ok" });
ok(!r.error, `admin aprueba la anulación ${r.error ?? ""}`);
({ data: ped } = await mesero.from("pedidos").select("*").eq("id", pid).single());
ok(ped.subtotal === 40000, `subtotal baja a ${ped.subtotal}`);
const { data: comAn } = await caja.from("comandas").select("*").eq("pedido_id", pid).eq("tipo", "anulacion");
ok(comAn.length === 1, "cocina recibe comanda de anulación");

// Descuento
r = await rpc(mesero, "solicitar_descuento", { p_pedido_id: pid, p_monto: 5000, p_motivo: "Cliente frecuente" });
ok(!r.error, "mesero pide descuento");
r = await rpc(dueno, "resolver_solicitud", { p_id: r.data, p_aprobar: false, p_nota: "No aplica" });
ok(!r.error, "dueño rechaza el descuento");

// Caja y cobro
r = await rpc(mesero, "abrir_caja", { p_base: 100000 });
ok(!!r.error, "mesero no puede abrir caja");
r = await rpc(caja, "abrir_caja", { p_base: 100000 });
ok(!r.error, "cajero abre caja con base 100.000");
r = await rpc(mesero, "cobrar_pedido", { p_pedido_id: pid, p_propina: 4000, p_pagos: [{ metodo: "efectivo", monto: 44000 }] });
ok(!!r.error, "mesero no puede cobrar");
r = await rpc(caja, "cobrar_pedido", { p_pedido_id: pid, p_propina: 4000, p_pagos: [{ metodo: "efectivo", monto: 40000 }] });
ok(!!r.error, `pagos que no cuadran se rechazan: ${r.error}`);
r = await rpc(caja, "cobrar_pedido", {
  p_pedido_id: pid, p_propina: 4000,
  p_pagos: [{ metodo: "efectivo", monto: 24000 }, { metodo: "tarjeta", monto: 20000 }],
});
ok(!r.error, `cobro mixto con propina ${r.error ?? ""}`);
r = await rpc(mesero, "solicitar_anulacion_pedido", { p_pedido_id: pid, p_motivo: "intento" });
ok(!!r.error, "no se puede anular un pedido ya cobrado");

// Rappi
const rappi = mesas.find((m) => m.tipo === "rappi");
const { data: pr } = await rpc(mesero, "abrir_pedido", { p_mesa_id: rappi.id, p_referencia: "RP-123" });
const { data: pr2 } = await rpc(mesero, "abrir_pedido", { p_mesa_id: rappi.id, p_referencia: "RP-124" });
ok(pr && pr2 && pr !== pr2, "Rappi permite varios pedidos a la vez");
await rpc(mesero, "enviar_a_cocina", { p_pedido_id: pr, p_items: [{ producto_id: edamames.id, cantidad: 2 }] });
r = await rpc(caja, "cobrar_pedido", { p_pedido_id: pr, p_propina: 0, p_pagos: [{ metodo: "rappi", monto: 40000 }] });
ok(!r.error, "pedido Rappi cobrado");
r = await rpc(mesero, "solicitar_anulacion_pedido", { p_pedido_id: pr2, p_motivo: "abierto por error" });
ok(!r.error && r.data === null, "pedido vacío se anula sin aprobación");

// Cliente de la app
const email = `cliente${Date.now()}@correo.com`;
const cliente = createClient(url, anon, { auth: { persistSession: false } });
const { error: eS } = await cliente.auth.signUp({ email, password: "123456", options: { data: { nombre: "Ana", apellido: "Gómez", rol: "dueno" } } });
ok(!eS, "cliente se registra");
const { data: perfil } = await cliente.from("perfiles").select("*").single();
ok(perfil.rol === "cliente", "aunque intente registrarse como dueño queda como cliente");
ok(perfil.nombre === "Ana" && perfil.apellido === "Gómez", "el registro guarda nombre y apellido");
let u = await cliente.from("perfiles").update({ nombre: "Otra" }).eq("id", perfil.id).select();
ok(!!u.error || !u.data?.length, "el cliente no puede cambiar su nombre");
u = await cliente.from("perfiles").update({ apellido: "Otro" }).eq("id", perfil.id).select();
ok(!!u.error || !u.data?.length, "el cliente no puede cambiar su apellido");
u = await rpc(cliente, "completar_mi_perfil", { p_nombre: "Otra", p_apellido: "Otro" });
const { data: perfil2 } = await cliente.from("perfiles").select("*").single();
ok(perfil2.nombre === "Ana" && perfil2.apellido === "Gómez", "completar perfil no reemplaza un nombre ya guardado");
u = await cliente.from("perfiles").update({ telefono: "3009998877" }).eq("id", perfil.id).select();
ok(!u.error && u.data?.[0]?.telefono === "3009998877", "el cliente sí puede cambiar su celular");
const { data: zonas } = await cliente.from("zonas_domicilio").select("*");
r = await rpc(cliente, "crear_pedido_app", {
  p_items: [{ producto_id: california.id, variante: "entero", cantidad: 1 }],
  p_tipo_entrega: "domicilio", p_nombre: "Nombre falso", p_telefono: "3001234567", p_metodo_pago: "efectivo",
  p_zona_id: zonas[0].id, p_direccion: "Calle 10 # 20-30", p_paga_con: 50000,
});
ok(!r.error, `cliente hace pedido a domicilio ${r.data} ${r.error ?? ""}`);
const appId = r.data;
const { data: pa } = await cliente.from("pedidos").select("*").eq("id", appId).single();
ok(pa.total === 36000 + zonas[0].costo, `total con domicilio ${pa.total}`);
ok(pa.cliente_nombre === "Ana Gómez", `el pedido sale con el nombre registrado ${pa.cliente_nombre}`);
const { data: ajenos } = await cliente.from("pedidos").select("id");
ok(ajenos.length === 1, "el cliente solo ve sus pedidos");
r = await rpc(cliente, "enviar_a_cocina", { p_pedido_id: appId, p_items: [{ producto_id: california.id, cantidad: 5 }] });
ok(!!r.error, "el cliente no puede usar funciones del POS");
const { error: eM } = await cliente.from("mensajes").insert({ pedido_id: appId, de_cliente: true, texto: "Hola, timbre dañado" });
ok(!eM, "cliente escribe en el chat");
const { error: eM2 } = await cliente.from("mensajes").insert({ pedido_id: pid, de_cliente: true, texto: "hack" });
ok(!!eM2, "cliente no puede escribir en pedidos ajenos");
r = await rpc(mesero, "aceptar_pedido_app", { p_pedido_id: appId });
ok(!!r.error, "un mesero no atiende domicilios");
const { data: chatMesero } = await mesero.from("mensajes").select("id").eq("pedido_id", appId);
ok((chatMesero ?? []).length === 0, "un mesero no ve el chat de los domicilios");
r = await rpc(caja, "aceptar_pedido_app", { p_pedido_id: appId });
ok(!r.error, "caja acepta pedido de la app y se crea comanda");
r = await rpc(cliente, "cancelar_mi_pedido", { p_pedido_id: appId });
ok(!!r.error, "cliente ya no puede cancelar cuando está en preparación");
await rpc(caja, "actualizar_estado_pedido", { p_pedido_id: appId, p_estado: "en_camino" });
r = await rpc(caja, "cobrar_pedido", { p_pedido_id: appId, p_propina: 0, p_pagos: [{ metodo: "efectivo", monto: pa.total }] });
ok(!r.error, "domicilio entregado y cobrado");

// Cierre de caja
r = await rpc(caja, "cerrar_caja", { p_efectivo_contado: 100000 + 24000 + pa.total - 1000 });
ok(!r.error && r.data.diferencia === -1000, `cierre de caja detecta faltante ${r.data?.diferencia}`);

// Reportes y auditoría
const hoy = new Date(); const ini = new Date(hoy); ini.setDate(ini.getDate() - 1);
const fin = new Date(hoy); fin.setDate(fin.getDate() + 1);
r = await rpc(dueno, "reporte", { p_desde: ini.toISOString(), p_hasta: fin.toISOString() });
ok(!r.error && r.data.resumen.pedidos === 3, `reporte: ${r.data?.resumen.pedidos} pedidos, ventas ${r.data?.resumen.ventas}`);
ok(r.data?.anulaciones.length === 1, "reporte muestra la anulación");
ok(r.data?.por_mesero.length >= 1, "reporte por mesero");
const { data: audD } = await dueno.from("auditoria").select("accion");
ok(audD.length > 10, `auditoría con ${audD.length} eventos`);
await dueno.from("auditoria").delete().gt("id", 0);
const { data: audD2 } = await dueno.from("auditoria").select("accion");
ok(audD2.length === audD.length, "ni el dueño puede borrar la auditoría");
r = await rpc(dueno, "en_vivo", {});
ok(!r.error && r.data, "indicadores en vivo");

// Domicilio por distancia
const servicio = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
for (const [km, esperado] of [[0.8, 6000], [1.5, 6000], [1.51, 6100], [3, 8900], [3.05, 9000], [4.6, 10500], [7.5, 16200], [9.9, 19100], [10, 19200], [10.1, null]]) {
  r = await rpc(anonimo, "costo_domicilio_por_km", { p_km: km });
  ok(r.data === esperado, `tarifa ${km} km = ${r.data}`);
}
const { error: eCot } = await cliente.from("cotizaciones_domicilio").insert({ cliente_id: perfil.id, direccion: "Calle 1 # 2-3", distancia_km: 1, costo: 1 });
ok(!!eCot, "el cliente no puede inventarse una cotización");
await servicio.from("configuracion").update({ calculo_distancia: true, lluvia_activa: true, recargo_lluvia: 2000 }).eq("id", 1);
const itemsApp = [{ producto_id: california.id, variante: "entero", cantidad: 1 }];
const baseApp = { p_items: itemsApp, p_tipo_entrega: "domicilio", p_nombre: "x", p_telefono: "3001234567", p_metodo_pago: "efectivo", p_zona_id: zonas[0].id, p_direccion: "Carrera 43A # 10-20" };
r = await rpc(cliente, "crear_pedido_app", baseApp);
ok(!!r.error, "con cobro por distancia no se puede pedir sin cotización");
const { data: cot } = await servicio.from("cotizaciones_domicilio").insert({ cliente_id: perfil.id, zona_id: zonas[0].id, direccion: "Carrera 43A # 10-20", distancia_km: 3.4, costo: 9400, lat: 6.2, lng: -75.5 }).select("id").single();
r = await rpc(cliente, "crear_pedido_app", { ...baseApp, p_direccion: "Otra dirección 123", p_cotizacion_id: cot.id });
ok(!!r.error, "la cotización no sirve para otra dirección");
r = await rpc(cliente, "crear_pedido_app", { ...baseApp, p_cotizacion_id: cot.id, p_bono_lluvia: true, p_detalle_direccion: "Torre 2 apto 501", p_referencia: "Portería azul", p_paga_con: 100000 });
ok(!r.error, `pedido con cotización por distancia ${r.error ?? ""}`);
const idDist = r.data;
const { data: pd } = await cliente.from("pedidos").select("*").eq("id", idDist).single();
ok(pd.costo_domicilio === 11400 && pd.recargo_lluvia === 2000 && Number(pd.distancia_km) === 3.4, `domicilio por distancia con lluvia ${pd.costo_domicilio}`);
ok(pd.total === 36000 + 11400 && pd.detalle_direccion === "Torre 2 apto 501", `total y detalle ${pd.total}`);
await servicio.from("configuracion").update({ calculo_distancia: false, lluvia_activa: false }).eq("id", 1);

// Lluvia y factura
r = await rpc(mesero, "cambiar_lluvia", { p_activa: true });
ok(!!r.error, "un mesero no puede activar la lluvia");
r = await rpc(caja, "cambiar_lluvia", { p_activa: false });
ok(!r.error, "caja activa o quita la lluvia");
r = await rpc(caja, "aceptar_pedido_app", { p_pedido_id: idDist });
await rpc(caja, "actualizar_estado_pedido", { p_pedido_id: idDist, p_estado: "listo" });
r = await rpc(mesero, "actualizar_estado_pedido", { p_pedido_id: idDist, p_estado: "abierto" });
ok(!!r.error, "un mesero no cambia el estado de un domicilio");
r = await rpc(mesero, "editar_datos_factura", {
  p_pedido_id: idDist, p_nombre: "X", p_telefono: "3000000000", p_direccion: "Calle 1 # 2-3", p_detalle_direccion: null,
  p_referencia: null, p_metodo_pago: "efectivo", p_paga_con: null, p_notas: null,
});
ok(!!r.error, "un mesero no corrige facturas de domicilio");
r = await rpc(caja, "editar_datos_factura", {
  p_pedido_id: idDist, p_nombre: "Ana Gómez", p_telefono: "3001234567", p_direccion: "Carrera 43A # 10-20", p_detalle_direccion: "Torre 3 apto 502",
  p_referencia: "Portería azul", p_metodo_pago: "efectivo", p_paga_con: 50000, p_notas: null,
});
ok(!r.error, `corregir datos de la factura ${r.error ?? ""}`);
r = await rpc(mesero, "cambiar_costo_domicilio", { p_pedido_id: idDist, p_costo: 0, p_motivo: "prueba" });
ok(!!r.error, "un mesero no puede cambiar el valor del domicilio");
r = await rpc(admin, "cambiar_costo_domicilio", { p_pedido_id: idDist, p_costo: 8000, p_motivo: "Dirección más cerca" });
ok(!r.error, "administración corrige el domicilio");
r = await rpc(caja, "registrar_factura", { p_pedido_id: idDist });
const { data: pf } = await caja.from("pedidos").select("*").eq("id", idDist).single();
ok(r.data === 1 && pf.total === 36000 + 8000 && pf.detalle_direccion === "Torre 3 apto 502" && pf.estado === "listo", `factura revisada sin cerrar el pedido ${pf.total} ${pf.estado}`);
const { data: audF } = await dueno.from("auditoria").select("accion").eq("pedido_id", idDist);
ok(["editar_factura", "cambiar_domicilio", "imprimir_factura"].every((a) => audF.some((x) => x.accion === a)), "la factura queda en la auditoría");
// Carta desde caja
const prueba = prods.find((p) => p.nombre === "Edamames");
let up = await mesero.from("productos").update({ agotado: true }).eq("id", prueba.id).select("id");
ok(!up.error && !(up.data ?? []).length, "un mesero no puede marcar agotados");
up = await caja.from("productos").update({ agotado: true }).eq("id", prueba.id).select("id");
ok(!up.error && up.data.length === 1, "caja marca un plato agotado");
up = await caja.from("productos").update({ agotado: false, precio: 15500 }).eq("id", prueba.id).select("precio");
ok(!up.error && up.data[0].precio === 15500, "caja cambia el precio");
const { data: audP } = await dueno.from("auditoria").select("accion, detalle").order("id", { ascending: false }).limit(5);
ok(audP.some((a) => /precio/.test(a.accion)), "el cambio de precio queda en la auditoría");
await caja.from("productos").update({ precio: prueba.precio }).eq("id", prueba.id);

// Cliente solo con nombre y apellido
const anonCli = createClient(url, anon, { auth: { persistSession: false } });
const { data: sa, error: eA } = await anonCli.auth.signInAnonymously({ options: { data: { nombre: "Luis", apellido: "Pérez" } } });
ok(!eA && !!sa.session, `entrar solo con nombre y apellido ${eA?.message ?? ""}`);
const { data: perA } = await anonCli.from("perfiles").select("nombre, apellido, rol").eq("id", sa.user.id).single();
ok(perA.nombre === "Luis" && perA.apellido === "Pérez" && perA.rol === "cliente", "queda como cliente con su nombre");
await anonCli.from("perfiles").update({ nombre: "Otro" }).eq("id", sa.user.id);
const { data: perA2 } = await anonCli.from("perfiles").select("nombre").eq("id", sa.user.id).single();
ok(perA2.nombre === "Luis", "el nombre no se puede cambiar");
r = await rpc(anonCli, "crear_pedido_app", {
  p_items: [{ producto_id: california.id, variante: "entero", cantidad: 1 }],
  p_tipo_entrega: "recoger", p_nombre: "x", p_telefono: "3009998877", p_metodo_pago: "efectivo",
});
ok(!r.error, `pide para recoger con su celular ${r.error ?? ""}`);
const { data: pA } = await anonCli.from("pedidos").select("cliente_nombre").eq("id", r.data).single();
ok(pA?.cliente_nombre === "Luis Pérez", "el pedido sale a su nombre");

r = await rpc(anonimo, "productos_populares", { p_limite: 5 });
ok(Array.isArray(r.data), `lo más pedido ${JSON.stringify(r.data)}`);

console.log(fallos ? `\n${fallos} pruebas fallaron` : "\nTodas las pruebas pasaron");
process.exit(fallos ? 1 : 0);
