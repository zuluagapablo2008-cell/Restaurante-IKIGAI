"use client";
// Demostración de Ikigai: las tres apps reales corriendo sobre un Postgres
// dentro del navegador, con un selector para cambiar de app y de usuario.
import { PGlite } from "@electric-sql/pglite";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Motor, PARSERS } from "./motor";
import { ContextoRuta } from "./shims/enrutador";
import { alImprimir, type Ticket } from "./shims/impresion";
import { clienteDemo, establecerMotor, getSupabase } from "./shims/supabase";

import { Avisos, avisar } from "../src/components/avisos";
import { LogoIkigai } from "../src/components/ui";
import { EstacionImpresion } from "../src/components/pos/estacion-impresion";
import { CascaronPOS } from "../src/components/pos/cascaron";
import { CascaronDueno } from "../src/components/dueno/cascaron";
import { MarcoCliente } from "../src/components/cliente/marco";
import { ProveedorCliente } from "../src/components/cliente/proveedor";

import Carta from "../src/app/(cliente)/page";
import GrupoDeLaCarta from "../src/app/(cliente)/carta/[grupo]/page";
import Pedir from "../src/app/(cliente)/pedir/page";
import SeguimientoPedido from "../src/app/(cliente)/pedido/[id]/page";
import MisPedidos from "../src/app/(cliente)/mis-pedidos/page";
import Cuenta from "../src/app/(cliente)/cuenta/page";
import Terminos from "../src/app/(cliente)/terminos/page";
import Privacidad from "../src/app/(cliente)/privacidad/page";
import PaginaMesas from "../src/app/pos/page";
import PaginaPedido from "../src/app/pos/pedido/[id]/page";
import PaginaDomicilios from "../src/app/pos/domicilios/page";
import PaginaCaja from "../src/app/pos/caja/page";
import PaginaSolicitudes from "../src/app/pos/solicitudes/page";
import InicioDueno from "../src/app/dueno/page";
import Reportes from "../src/app/dueno/reportes/page";
import Aprobaciones from "../src/app/dueno/aprobaciones/page";
import PaginaAuditoria from "../src/app/dueno/auditoria/page";
import CartaCaja from "../src/app/pos/carta/page";
import Personal from "../src/app/dueno/personal/page";
import Ajustes from "../src/app/dueno/ajustes/page";
import AvisosDeLaApp from "../src/app/dueno/avisos/page";
import Transacciones from "../src/app/pos/transacciones/page";
import AccionCaja from "../src/app/pos/transacciones/[accion]/page";
import Tablas from "../src/app/pos/tablas/page";
import Tabla from "../src/app/pos/tablas/[tabla]/page";
import Parametros from "../src/app/pos/parametros/page";
import SeccionParametros from "../src/app/pos/parametros/[seccion]/page";
import Informes from "../src/app/pos/informes/page";
import Informe from "../src/app/pos/informes/[tipo]/page";
import Presencia from "../src/app/pos/presencia/page";
import Propinas from "../src/app/pos/propinas/page";
import Eventos from "../src/app/pos/eventos/page";
import EventoDetalle from "../src/app/pos/eventos/[id]/page";
import DocumentosDian from "../src/app/pos/dian/page";
import { procesarPendientes, type FuenteDian } from "../src/lib/dian";

type AreaApp = "cliente" | "pos" | "dueno";
const RUTAS: { patron: string; area: AreaApp; Pagina: ComponentType }[] = [
  { patron: "/", area: "cliente", Pagina: Carta },
  { patron: "/carta/:grupo", area: "cliente", Pagina: GrupoDeLaCarta },
  { patron: "/pedir", area: "cliente", Pagina: Pedir },
  { patron: "/pedido/:id", area: "cliente", Pagina: SeguimientoPedido },
  { patron: "/mis-pedidos", area: "cliente", Pagina: MisPedidos },
  { patron: "/cuenta", area: "cliente", Pagina: Cuenta },
  { patron: "/terminos", area: "cliente", Pagina: Terminos },
  { patron: "/privacidad", area: "cliente", Pagina: Privacidad },
  { patron: "/pos", area: "pos", Pagina: PaginaMesas },
  { patron: "/pos/pedido/:id", area: "pos", Pagina: PaginaPedido },
  { patron: "/pos/domicilios", area: "pos", Pagina: PaginaDomicilios },
  { patron: "/pos/caja", area: "pos", Pagina: PaginaCaja },
  { patron: "/pos/solicitudes", area: "pos", Pagina: PaginaSolicitudes },
  { patron: "/dueno", area: "dueno", Pagina: InicioDueno },
  { patron: "/dueno/reportes", area: "dueno", Pagina: Reportes },
  { patron: "/dueno/aprobaciones", area: "dueno", Pagina: Aprobaciones },
  { patron: "/dueno/auditoria", area: "dueno", Pagina: PaginaAuditoria },
  { patron: "/pos/carta", area: "pos", Pagina: CartaCaja },
  { patron: "/dueno/personal", area: "dueno", Pagina: Personal },
  { patron: "/dueno/ajustes", area: "dueno", Pagina: Ajustes },
  { patron: "/dueno/avisos", area: "dueno", Pagina: AvisosDeLaApp },
  { patron: "/pos/transacciones", area: "pos", Pagina: Transacciones },
  { patron: "/pos/transacciones/:accion", area: "pos", Pagina: AccionCaja },
  { patron: "/pos/tablas", area: "pos", Pagina: Tablas },
  { patron: "/pos/tablas/:tabla", area: "pos", Pagina: Tabla },
  { patron: "/pos/parametros", area: "pos", Pagina: Parametros },
  { patron: "/pos/parametros/:seccion", area: "pos", Pagina: SeccionParametros },
  { patron: "/pos/informes", area: "pos", Pagina: Informes },
  { patron: "/pos/informes/:tipo", area: "pos", Pagina: Informe },
  { patron: "/pos/presencia", area: "pos", Pagina: Presencia },
  { patron: "/pos/propinas", area: "pos", Pagina: Propinas },
  { patron: "/pos/eventos", area: "pos", Pagina: Eventos },
  { patron: "/pos/eventos/:id", area: "pos", Pagina: EventoDetalle },
  { patron: "/pos/dian", area: "pos", Pagina: DocumentosDian },
];

// En un computador la app del cliente se muestra dentro de un celular
function usePantallaGrande() {
  const consulta = "(min-width: 900px) and (min-height: 560px)";
  const [grande, setGrande] = useState(() => window.matchMedia(consulta).matches);
  useEffect(() => {
    const m = window.matchMedia(consulta);
    const cambio = () => setGrande(m.matches);
    m.addEventListener("change", cambio);
    return () => m.removeEventListener("change", cambio);
  }, []);
  return grande;
}

function buscarRuta(ruta: string) {
  const partes = ruta.split("?")[0].split("/").filter(Boolean);
  for (const r of RUTAS) {
    const p = r.patron.split("/").filter(Boolean);
    if (p.length !== partes.length) continue;
    const params: Record<string, string> = {};
    if (p.every((s, i) => (s.startsWith(":") ? ((params[s.slice(1)] = partes[i]), true) : s === partes[i]))) return { ...r, params };
  }
  return { ...RUTAS[0], params: {} };
}

const DOM = "staff.ikigai.app";
const VISTAS = [
  { id: "cliente", texto: "Cliente", detalle: "App de domicilios", ruta: "/" },
  { id: "mesero", texto: "Mesero", detalle: "Laura en el celular", ruta: "/pos", usuario: "laura" },
  { id: "caja", texto: "Caja", detalle: "POS del computador", ruta: "/pos", usuario: "caja" },
  { id: "dueno", texto: "Dueño", detalle: "Daniel", ruta: "/dueno", usuario: "daniel" },
] as const;
type Vista = (typeof VISTAS)[number]["id"];

// Las páginas leen ?cierre=1 o ?desde= de la dirección, como en la app real
function ponerConsulta(ruta: string) {
  try {
    const q = ruta.split("?")[1];
    window.history.replaceState(window.history.state, "", window.location.pathname + (q ? `?${q}` : ""));
  } catch {
    // el marco puede no permitirlo
  }
}

function Demo() {
  const [ruta, setRuta] = useState("/");
  const [vista, setVista] = useState<Vista>("cliente");
  const historial = useRef<string[]>([]);
  const lienzo = useRef<HTMLDivElement>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [verImpresora, setVerImpresora] = useState(false);
  const [verGuia, setVerGuia] = useState(true);
  const encontrada = useMemo(() => buscarRuta(ruta), [ruta]);
  const barraDemo = useRef<HTMLDivElement>(null);
  const pantallaGrande = usePantallaGrande();
  const [verEnPC, setVerEnPC] = useState(false);

  // La pantalla de pedido mide su alto con la ventana; se le descuenta la barra de la demo
  useEffect(() => {
    const el = barraDemo.current;
    if (!el) return;
    const medir = new ResizeObserver(() => document.documentElement.style.setProperty("--barra-demo", `${el.offsetHeight}px`));
    medir.observe(el);
    return () => medir.disconnect();
  }, []);

  const ir = useCallback((nueva: string, reemplazar = false) => {
    ponerConsulta(nueva);
    setRuta((actual) => {
      if (!reemplazar) historial.current.push(actual);
      return nueva;
    });
    lienzo.current?.scrollTo(0, 0);
  }, []);
  const atras = useCallback(() => {
    const anterior = historial.current.pop() ?? "/";
    ponerConsulta(anterior);
    setRuta(anterior);
  }, []);

  useEffect(
    () =>
      alImprimir((t) => {
        setTickets((l) => [t, ...l].slice(0, 30));
        avisar("Se imprimió un ticket en la impresora de caja", "info");
      }),
    [],
  );

  async function cambiarVista(v: (typeof VISTAS)[number]) {
    setVista(v.id);
    if ("usuario" in v) {
      const area = v.id === "dueno" ? "dueno" : "pos";
      await clienteDemo(area).auth.entrarComo(`${v.usuario}@${DOM}`);
    }
    historial.current = [];
    ir(v.ruta, true);
  }

  // Si el usuario navega a otra app desde los enlaces, se mueve el selector
  const areaPrevia = useRef(encontrada.area);
  useEffect(() => {
    if (areaPrevia.current === encontrada.area) return;
    areaPrevia.current = encontrada.area;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (encontrada.area === "cliente") setVista("cliente");
    if (encontrada.area === "dueno") setVista("dueno");
  }, [encontrada.area]);

  const { Pagina, area, params } = encontrada;
  // En computador el cliente y el mesero se ven dentro de un celular
  const appDeCelular = area === "cliente" || (area === "pos" && vista === "mesero");
  const enCelular = pantallaGrande && !verEnPC && appDeCelular;
  // Alto de la pantalla del celular, para la pantalla del pedido del mesero
  useEffect(() => {
    const el = lienzo.current;
    if (!enCelular || !el) return;
    const medir = new ResizeObserver(() => document.documentElement.style.setProperty("--alto-lienzo", `${el.clientHeight}px`));
    medir.observe(el);
    return () => medir.disconnect();
  }, [enCelular]);
  const pagina = <Pagina key={ruta} />;
  let contenido: ReactNode;
  if (area === "cliente")
    contenido = (
      <ProveedorCliente>
        <MarcoCliente>{pagina}</MarcoCliente>
      </ProveedorCliente>
    );
  else if (area === "pos") contenido = <CascaronPOS>{pagina}</CascaronPOS>;
  else contenido = <CascaronDueno>{pagina}</CascaronDueno>;

  return (
    <ContextoRuta.Provider value={{ ruta, params, ir, atras }}>
      <div className="flex h-dvh flex-col">
        <div ref={barraDemo} className="z-40 flex shrink-0 items-center gap-2 overflow-x-auto bg-[#0b0b0b] px-3 py-2 text-white sin-barra">
          <span className="hidden shrink-0 pr-2 text-xs font-semibold text-white/50 md:block">Demostración</span>
          {VISTAS.map((v) => (
            <button
              key={v.id}
              onClick={() => cambiarVista(v)}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-left transition ${vista === v.id ? "fondo-dorado text-white" : "bg-white/10 text-white/80 hover:bg-white/15"}`}
            >
              <span className="block text-sm font-bold leading-tight">{v.texto}</span>
              <span className="hidden text-[0.65rem] leading-tight opacity-80 sm:block">{v.detalle}</span>
            </button>
          ))}
          <span className="flex-1" />
          {pantallaGrande && appDeCelular && (
            <div className="flex shrink-0 rounded-xl bg-white/10 p-1 text-sm font-semibold" role="group" aria-label="Cómo ver la app">
              <button
                onClick={() => setVerEnPC(false)}
                aria-pressed={!verEnPC}
                className={`rounded-lg px-3 py-1 transition ${!verEnPC ? "fondo-dorado text-white" : "text-white/70 hover:text-white"}`}
              >
                Celular
              </button>
              <button
                onClick={() => setVerEnPC(true)}
                aria-pressed={verEnPC}
                className={`rounded-lg px-3 py-1 transition ${verEnPC ? "fondo-dorado text-white" : "text-white/70 hover:text-white"}`}
              >
                PC
              </button>
            </div>
          )}
          <button onClick={() => setVerImpresora(true)} className="shrink-0 rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/15">
            Impresora{tickets.length ? ` · ${tickets.length}` : ""}
          </button>
          <button onClick={() => setVerGuia(true)} className="shrink-0 rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/15">
            Guía
          </button>
        </div>
        {enCelular ? (
          <div className="escenario-celular relative flex min-h-0 flex-1 items-center justify-center gap-16 overflow-hidden px-6 py-4">
            <div className="hidden max-w-xs text-white xl:block">
              <LogoIkigai className="h-24 w-auto" />
              {area === "cliente" ? (
                <>
                  <p className="mt-6 text-2xl font-semibold leading-snug">La app de domicilios de Ikigai</p>
                  <p className="mt-3 text-sm leading-relaxed text-white/60">
                    Así la ve el cliente en su celular. Pide a domicilio o para recoger, sigue su pedido y chatea con el restaurante.
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-6 text-2xl font-semibold leading-snug">La app de los meseros</p>
                  <p className="mt-3 text-sm leading-relaxed text-white/60">
                    Así la usa el mesero en su celular. Abre mesas, toma el pedido, lo manda a cocina y marca quién atiende para las propinas.
                  </p>
                </>
              )}
            </div>
            <div className="marco-celular">
              <div className="pantalla-celular">
                <div className="barra-estado" aria-hidden>
                  <span>9:41</span>
                  <span className="isla" />
                  <span className="iconos-estado">
                    <svg viewBox="0 0 18 12" className="h-3 w-[18px]" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1" /><rect x="5" y="5.5" width="3" height="6.5" rx="1" /><rect x="10" y="3" width="3" height="9" rx="1" /><rect x="15" y="0" width="3" height="12" rx="1" /></svg>
                    <svg viewBox="0 0 26 12" className="h-3 w-[26px]" fill="none" stroke="currentColor"><rect x="0.5" y="0.5" width="22" height="11" rx="3" opacity=".5" /><rect x="2" y="2" width="17" height="8" rx="1.8" fill="currentColor" stroke="none" /><rect x="24" y="4" width="1.6" height="4" rx=".8" fill="currentColor" stroke="none" opacity=".5" /></svg>
                  </span>
                </div>
                <div ref={lienzo} className="lienzo-celular">
                  {contenido}
                </div>
                <span className="indicador-inicio" aria-hidden />
                <Avisos />
              </div>
            </div>
          </div>
        ) : (
          <div ref={lienzo} className="relative min-h-0 flex-1 overflow-y-auto">
            {contenido}
          </div>
        )}
      </div>
      <EstacionOculta />
      {!enCelular && <Avisos />}

      {verGuia && (
        <Hoja alCerrar={() => setVerGuia(false)} titulo="Cómo probar la demostración">
          <ol className="space-y-3 text-sm">
            <li>
              <b>1. Cliente.</b> Entra solo con tu nombre y apellido. Toca Domicilio, entra a una sección de la carta y agrega platos con un toque. En el pedido usa Agregar bebida. Al pagar escribe la dirección y el barrio: el domicilio se cobra por los km de la ruta. Una dirección sin número queda en duda y caja ve el aviso de revisarla.
            </li>
            <li>
              <b>2. Caja.</b> En Domicilios aparece el pedido nuevo. Acéptalo y sale la comanda en la Impresora. Luego toca Marcar listo: se abre la factura para revisarla, corregirla e imprimirla sin cerrar el pedido. En Carta marca un plato agotado y míralo en la app del cliente.
            </li>
            <li>
              <b>Caja, lo nuevo.</b> Transacciones trae primero lo de todos los días. En Egresos basta escribir qué se compra o a quién se le paga. En Mesas abre la mesa de Rappi, toca un plato y escribe el precio que cobró Rappi. En Carta, Promociones, está el martes 2x1 en rollos que cobra el más caro. Al cobrar, Factura electrónica a nombre del cliente pide todos sus datos. Informes empieza con el Informe diario, que se imprime en el rollo de la caja. Cotizaciones ahora está en Eventos. La clave de Sofía en Presencia es 1234.
            </li>
            <li>
              <b>3. Mesero.</b> Solo ve las mesas. Abre una mesa libre, agrega platos y envíalos a cocina. Prueba Anular: queda esperando aprobación.
            </li>
            <li>
              <b>4. Dueño.</b> Aprueba o rechaza la anulación, mira el tablero, los reportes del último mes y la auditoría.
            </li>
          </ol>
          <p className="mt-4 rounded-xl bg-marmol p-3 text-xs text-humo">
            Todo corre con la base de datos y las reglas de seguridad reales, dentro de tu navegador. Las ventas del último mes son datos de prueba
            y todo vuelve a empezar al recargar la página. El mapa y la distancia son simulados porque aquí no hay conexión con Google. Usuarios para entrar a mano: daniel, admin, caja, laura y pedro, todos con clave 123456.
          </p>
          <button onClick={() => setVerGuia(false)} className="fondo-dorado mt-4 w-full rounded-xl py-3 font-semibold text-white">
            Empezar
          </button>
        </Hoja>
      )}

      {verImpresora && (
        <Hoja alCerrar={() => setVerImpresora(false)} titulo="Impresora térmica de caja">
          <p className="mb-3 text-sm text-humo">Así salen en papel de 80 mm las comandas, precuentas, comprobantes y cierres de caja.</p>
          {tickets.length === 0 && <p className="py-8 text-center text-sm text-humo">Todavía no se ha impreso nada.</p>}
          <div className="space-y-4">
            {tickets.map((t) => (
              <div key={t.id}>
                <p className="mb-1 text-xs text-humo">{t.hora.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" })}</p>
                <iframe
                  title={`Ticket ${t.id}`}
                  srcDoc={t.html}
                  className="mx-auto block h-[420px] w-[310px] rounded-lg border border-arena bg-white shadow"
                  onLoad={(e) => {
                    try {
                      const f = e.currentTarget;
                      const h = f.contentDocument?.documentElement.scrollHeight;
                      if (h) f.style.height = `${h + 8}px`;
                    } catch {
                      // el marco no deja medir, se queda con la altura fija
                    }
                  }}
                />
              </div>
            ))}
          </div>
        </Hoja>
      )}
    </ContextoRuta.Provider>
  );
}

// Simula el computador de caja que imprime las comandas
function EstacionOculta() {
  const [lista, setLista] = useState(false);
  useEffect(() => {
    clienteDemo("impresora")
      .auth.entrarComo(`caja@${DOM}`)
      .then(() => setLista(true));
  }, []);
  if (!lista) return null;
  return (
    <div className="hidden">
      <EstacionImpresion supabase={getSupabase("impresora")} activa />
    </div>
  );
}

function Hoja({ titulo, alCerrar, children }: { titulo: string; alCerrar: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={alCerrar}>
      <div className="animar-entrada max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="titulo text-3xl">{titulo}</h2>
          <button onClick={alCerrar} className="text-2xl leading-none text-humo" aria-label="Cerrar">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------
function prepararNavegador(motor: Motor) {
  // El marco de la página puede bloquear localStorage y confirm
  try {
    window.localStorage.setItem("ikigai-prueba", "1");
  } catch {
    const mem = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      value: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
        clear: () => mem.clear(),
      },
    });
  }
  window.localStorage.removeItem("ikigai-carrito");
  window.localStorage.setItem("ikigai-estacion-impresion", "0");
  window.confirm = () => true;

  // La ruta del servidor que crea personal, hecha aquí con la misma regla: solo el dueño
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    const esCotizar = url.endsWith("/api/domicilio/cotizar");
    const esUbicar = url.endsWith("/api/domicilio/ubicar-restaurante");
    const esDian = url.endsWith("/api/dian/enviar");
    if (!url.endsWith("/api/personal") && !esCotizar && !esUbicar && !esDian) return fetchOriginal(entrada, init);
    const responder = (cuerpo: object, estado = 200) => new Response(JSON.stringify(cuerpo), { status: estado, headers: { "Content-Type": "application/json" } });
    if (esUbicar) return responder({ error: "En la demostración no hay conexión con Google. En la app real este botón ubica el restaurante" }, 400);
    const token = new Headers(init?.headers).get("Authorization")?.replace("Bearer demo-", "") ?? "";

    // Envío a la DIAN con el proveedor simulado, la misma lógica del servidor
    if (esDian) {
      const quien = await motor.db.query<{ rol: string }>("select rol from public.perfiles where id::text = $1 and activo", [token]);
      if (!["cajero", "admin", "dueno"].includes(quien.rows[0]?.rol ?? "")) return responder({ error: "No autorizado" }, 401);
      const resumen = await procesarPendientes(
        {
          tomar: async (n) => (await motor.db.query<{ id: number }>("select public._tomar_pendientes_dian($1) as id", [n])).rows.map((r) => Number(r.id)),
          datos: async (id) => (await motor.db.query<{ d: FuenteDian }>("select public._documento_dian($1) as d", [id])).rows[0].d,
          registrar: async (id, r) => {
            await motor.db.query("select public._registrar_envio_dian($1, $2, $3, $4, $5, $6, $7, $8)", [
              id,
              r.estado,
              r.cufe,
              r.qr,
              r.mensaje,
              JSON.stringify(r.respuesta ?? null),
              r.prefijo ?? null,
              r.numero ?? null,
            ]);
          },
        },
        {},
      );
      motor.avisarCambio();
      return responder(resumen);
    }

    // Cotización del domicilio. En la app real Google mide la ruta; aquí la
    // distancia sale de la dirección escrita para que siempre dé lo mismo
    if (esCotizar) {
      const b = JSON.parse(String(init?.body ?? "{}"));
      const direccion = String(b.direccion ?? "").trim();
      if (direccion.length < 5) return responder({ error: "Escribe la dirección completa" }, 400);
      const existe = await motor.db.query("select 1 from public.perfiles where id::text = $1", [token]);
      if (!existe.rows.length) return responder({ error: "Inicia sesión" }, 401);
      const guardar = async (km: number | null, costo: number, revisar: boolean, motivo: string | null) =>
        (
          await motor.db.query<{ id: string }>(
            `insert into public.cotizaciones_domicilio (cliente_id, direccion, direccion_encontrada, distancia_km, costo, metodo, revisar, motivo)
             values ($1, $2, $2, $3, $4, $5, $6, $7) returning id`,
            [token, direccion, km, costo, km === null ? "sin_medir" : "distancia", revisar, motivo],
          )
        ).rows[0].id;
      const tarifa = async (km: number) =>
        (await motor.db.query<{ costo: number | null }>("select public.costo_domicilio_por_km($1) as costo", [km])).rows[0]?.costo ?? null;
      // Sin número de casa la dirección queda en duda, como cuando Google no la encuentra
      if (!/\d/.test(direccion)) {
        const costo = (await tarifa(0)) ?? 0;
        const id = await guardar(null, costo, true, "Google Maps no encontró la dirección");
        return responder({
          disponible: true,
          id,
          costo,
          revisar: true,
          simulado: true,
          aviso: "No encontramos esa dirección en el mapa. Revísala. Si está bien, haz tu pedido y el restaurante la confirma contigo.",
        });
      }
      let h = 0;
      for (const c of direccion.toLowerCase().replace(/\s+/g, " ")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      const km = Math.round((1.2 + (h % 80) / 10) * 10) / 10;
      const max = Number((await motor.db.query<{ m: number }>("select domicilio_km_max as m from public.configuracion where id = 1")).rows[0].m);
      if (km > max) {
        const costo = (await tarifa(max)) ?? 0;
        const kmT = String(km).replace(".", ",");
        const id = await guardar(km, costo, true, `La ruta da ${kmT} km y el domicilio llega hasta ${max} km`);
        return responder({
          disponible: true,
          id,
          km,
          costo,
          revisar: true,
          simulado: true,
          aviso: `Según el mapa estás a ${kmT} km y llegamos hasta ${max} km. Revisa la dirección. Si está bien, el restaurante te confirma si puede llevarlo.`,
        });
      }
      const costo = (await tarifa(km)) ?? 0;
      const id = await guardar(km, costo, false, null);
      return responder({ disponible: true, encontrada: true, id, km, costo, simulado: true });
    }

    const quien = await motor.db.query<{ rol: string }>("select rol from public.perfiles where id::text = $1 and activo", [token]);
    if (quien.rows[0]?.rol !== "dueno") return responder({ error: "No autorizado" }, 401);
    const b = JSON.parse(String(init?.body ?? "{}"));
    if (init?.method === "PATCH") {
      if (String(b.clave ?? "").length < 6) return responder({ error: "La clave debe tener al menos 6 caracteres" }, 400);
      await motor.db.query("update auth.users set clave = $1 where id::text = $2", [b.clave, b.id]);
      return responder({ ok: true });
    }
    const usuario = String(b.usuario ?? "").trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) return responder({ error: "El usuario debe tener de 3 a 30 letras o números, sin espacios" }, 400);
    if (String(b.clave ?? "").length < 6) return responder({ error: "La clave debe tener al menos 6 caracteres" }, 400);
    if (!b.nombre) return responder({ error: "Escribe el nombre" }, 400);
    const ya = await motor.db.query("select 1 from auth.users where email = $1", [`${usuario}@${DOM}`]);
    if (ya.rows.length) return responder({ error: "Ese usuario ya existe" }, 400);
    const id = await motor.crearUsuario(`${usuario}@${DOM}`, b.clave, { rol: b.rol, usuario }, { nombre: b.nombre });
    motor.avisarCambio();
    return responder({ id });
  };
}

function desdeBase64(texto: string) {
  const bin = atob(texto.trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes]);
}

async function descargar(archivo: string, alAvanzar: (bytes: number) => void) {
  const r = await fetch(archivo);
  if (!r.ok || !r.body) throw new Error(`No se pudo cargar ${archivo}`);
  const lector = r.body.getReader();
  const partes: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    partes.push(value);
    alAvanzar(value.length);
  }
  return new Blob(partes as BlobPart[]);
}

// Mueve las fechas de prueba para que "hoy" siempre tenga movimiento
async function actualizarFechas(db: PGlite) {
  const r = await db.query<{ dias: number }>(
    "select ((now() at time zone 'America/Bogota')::date - (generado at time zone 'America/Bogota')::date) as dias from auth.demo_info",
  );
  const dias = r.rows[0]?.dias ?? 0;
  if (dias > 0) {
    const columnas: Record<string, string[]> = {
      pedidos: ["created_at", "aceptado_at", "listo_at", "despachado_at", "cerrado_at", "anulado_at"],
      pedido_items: ["created_at", "anulado_at"],
      comandas: ["created_at", "impresa_at"],
      pagos: ["created_at"],
      cajas: ["abierta_at", "cerrada_at"],
      solicitudes: ["created_at", "resuelto_at"],
      auditoria: ["created_at"],
      mensajes: ["created_at", "leido_at"],
    };
    await db.exec("alter table public.auditoria disable trigger auditoria_inmutable");
    for (const [t, cols] of Object.entries(columnas)) {
      await db.exec(`update public.${t} set ${cols.map((c) => `${c} = ${c} + interval '${dias} days'`).join(", ")}`);
    }
    await db.exec("alter table public.auditoria enable trigger auditoria_inmutable");
  }
  // Las cuentas abiertas aparecen como recién abiertas
  await db.exec(`
    update public.pedidos set created_at = now() - (5 + id % 25) * interval '1 minute' where estado in ('pendiente', 'abierto', 'listo', 'en_camino');
    update public.pedido_items i set created_at = p.created_at from public.pedidos p where p.id = i.pedido_id and p.estado in ('pendiente', 'abierto', 'listo', 'en_camino');
    update public.comandas c set created_at = p.created_at, impresa_at = p.created_at from public.pedidos p where p.id = c.pedido_id and p.estado in ('pendiente', 'abierto', 'listo', 'en_camino');
    update public.solicitudes s set created_at = p.created_at + interval '2 minutes' from public.pedidos p where p.id = s.pedido_id and s.estado = 'pendiente';
    update public.mensajes m set created_at = p.created_at + interval '1 minute' from public.pedidos p where p.id = m.pedido_id and p.estado = 'pendiente';
    update public.cajas set abierta_at = now() - interval '3 hours' where estado = 'abierta';
  `);
}

async function arrancar() {
  const barra = document.getElementById("progreso");
  const texto = document.getElementById("progreso-texto");
  const total = Number(document.body.dataset.bytes || 20000000);
  let recibidos = 0;
  const avanzar = (n: number) => {
    recibidos += n;
    const pct = Math.min(99, Math.round((recibidos / total) * 100));
    if (barra) barra.style.width = `${pct}%`;
    if (texto) texto.textContent = `Cargando la base de datos · ${(recibidos / 1048576).toFixed(1)} de ${(total / 1048576).toFixed(1)} MB`;
  };
  try {
    const [wasm, datosFs, base] = await Promise.all([
      descargar("pglite.wasm", avanzar),
      descargar("pglite-data.txt", avanzar).then(async (b) => desdeBase64(await b.text())),
      descargar("datos.txt", avanzar).then(async (b) => desdeBase64(await b.text())),
    ]);
    if (texto) texto.textContent = "Abriendo Postgres en tu navegador";
    const wasmModule = await WebAssembly.compile(await wasm.arrayBuffer());
    const db = await PGlite.create({ wasmModule, fsBundle: datosFs, loadDataDir: base, parsers: PARSERS });
    await actualizarFechas(db);
    const motor = new Motor(db);
    establecerMotor(motor);
    prepararNavegador(motor);
    document.getElementById("carga")?.remove();
    createRoot(document.getElementById("app")!).render(<Demo />);
  } catch (e) {
    if (texto) texto.textContent = `No se pudo abrir la demostración: ${(e as Error).message}`;
  }
}

arrancar();
