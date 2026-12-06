"use client";

import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { Dato, Encabezado, SinPermiso } from "@/components/pos/menu-caja";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { ESTADO_EVENTO, fechasEvento, FormularioEvento } from "@/components/pos/evento-form";
import { Boton, Cargando, Insignia, Modal, Tarjeta, Vacio } from "@/components/ui";
import { descargarHojas } from "@/lib/excel";
import { cop, fechaCorta, hora, NOMBRE_CANAL } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";
import { encabezadoDe, htmlInformeEvento, imprimirHTML } from "@/lib/impresion";
import { mensajeError } from "@/lib/supabase";
import type { Canal, Evento, Producto } from "@/lib/tipos";

interface Informe {
  evento: Evento;
  resumen: {
    ventas: number;
    pedidos: number;
    ticket: number;
    propinas: number;
    descuentos: number;
    personas: number;
    unidades: number;
    unidades_evento: number;
    costo: number;
    cortesias: number;
    cortesias_valor: number;
    abiertas: number;
    anuladas: number;
    primera: string | null;
    ultima: string | null;
  };
  productos: { producto: string; variante: string; del_evento: boolean; cantidad: number; ventas: number; costo: number; utilidad: number; cortesias: number; participacion: number }[];
  dias: { dia: string; pedidos: number; ventas: number; propinas: number }[];
  horas: { hora: number; pedidos: number; ventas: number }[];
  pagos: { metodo: string; nombre: string; pagos: number; valor: number }[];
  vendedores: { nombre: string; pedidos: number; ventas: number }[];
  propinas: { nombre: string; cargo: string; valor: number; ordenes: number }[];
  ordenes: { orden: number; factura: string | null; fecha: string; canal: Canal; mesa: string | null; cliente: string | null; mesero: string | null; ventas: number; propina: number; total: number }[];
}

const VISTAS = [
  ["productos", "Por producto"],
  ["dias", "Por día"],
  ["horas", "Por hora"],
  ["pagos", "Formas de pago"],
  ["vendedores", "Vendedores"],
  ["propinas", "Propinas"],
  ["ordenes", "Órdenes"],
] as const;
type Vista = (typeof VISTAS)[number][0];

export default function PaginaEvento() {
  const { id } = useParams<{ id: string }>();
  const eventoId = Number(id);
  const router = useRouter();
  const { supabase, puedeCobrar, esAdmin } = usePersonal();
  const { mesas, parametros, recargar } = useDatosPOS();
  const [inf, setInf] = useState<Informe | null>(null);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [noExiste, setNoExiste] = useState(false);
  const [vista, setVista] = useState<Vista>("productos");
  const [editando, setEditando] = useState(false);
  const [confirmar, setConfirmar] = useState<Evento["estado"] | null>(null);
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    const [r, p] = await Promise.all([
      supabase.rpc("informe_evento", { p_id: eventoId }),
      supabase.from("productos").select("*").eq("evento_id", eventoId).order("orden"),
    ]);
    if (r.error) {
      setNoExiste(true);
      return;
    }
    setInf(r.data as Informe);
    setProductos((p.data as Producto[]) ?? []);
  }, [supabase, eventoId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["eventos", "pedidos", "productos"], cargar);

  if (!puedeCobrar) return <SinPermiso />;
  if (noExiste) return <div className="p-6"><Vacio titulo="Este evento no existe" /></div>;
  if (!inf) return <Cargando />;

  const e = inf.evento;
  const r = inf.resumen;
  const enVenta = productos.filter((p) => p.en_evento !== false);
  const avance = e.meta_ventas ? Math.round((100 * r.ventas) / e.meta_ventas) : null;
  const max = (xs: number[]) => Math.max(1, ...xs);

  async function cambiarEstado(estado: Evento["estado"]) {
    setEnviando(true);
    const { error } = await supabase.rpc("cambiar_estado_evento", { p_id: eventoId, p_estado: estado });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    setConfirmar(null);
    avisar(estado === "activo" ? "Evento activo. Sus productos ya salen en la carta de caja" : estado === "cerrado" ? "Evento cerrado" : "Evento en preparación");
    cargar();
  }

  async function venderAhora() {
    const llevar = mesas.find((m) => m.tipo === "llevar");
    if (!llevar) return avisar("No existe la mesa Para llevar", "error");
    const { data, error } = await supabase.rpc("abrir_pedido", { p_mesa_id: llevar.id, p_personas: null, p_referencia: null, p_cliente_nombre: e.nombre });
    if (error) return avisar(mensajeError(error), "error");
    await recargar();
    router.push(`/pos/pedido/${data}`);
  }

  const imprimir = () => imprimirHTML(htmlInformeEvento(inf, encabezadoDe(parametros)));
  const excel = () =>
    descargarHojas(`evento-${e.nombre.toLowerCase().replace(/\s+/g, "-")}.xlsx`, [
      {
        nombre: "Resumen",
        filas: [
          { Indicador: "Evento", Valor: e.nombre },
          { Indicador: "Lugar", Valor: e.lugar ?? "" },
          { Indicador: "Fechas", Valor: fechasEvento(e) },
          { Indicador: "Ventas", Valor: r.ventas },
          { Indicador: "Órdenes", Valor: r.pedidos },
          { Indicador: "Ticket promedio", Valor: r.ticket },
          { Indicador: "Unidades", Valor: r.unidades },
          { Indicador: "Propinas", Valor: r.propinas },
          { Indicador: "Descuentos", Valor: r.descuentos },
          { Indicador: "Cortesías", Valor: r.cortesias },
          { Indicador: "Costo", Valor: r.costo },
          { Indicador: "Utilidad", Valor: r.ventas - r.costo },
          { Indicador: "Meta", Valor: e.meta_ventas ?? "" },
        ],
      },
      {
        nombre: "Por producto",
        filas: inf.productos.map((p) => ({ Producto: p.producto, Porción: p.variante, "Del evento": p.del_evento ? "Sí" : "No", Cantidad: p.cantidad, Ventas: p.ventas, Costo: p.costo, Utilidad: p.utilidad, Cortesías: p.cortesias, "Participación %": p.participacion })),
        moneda: ["Ventas", "Costo", "Utilidad"],
      },
      { nombre: "Por día", filas: inf.dias.map((d) => ({ Día: d.dia, Órdenes: d.pedidos, Ventas: d.ventas, Propinas: d.propinas })), moneda: ["Ventas", "Propinas"] },
      { nombre: "Por hora", filas: inf.horas.map((d) => ({ Hora: `${d.hora}:00`, Órdenes: d.pedidos, Ventas: d.ventas })), moneda: ["Ventas"] },
      { nombre: "Formas de pago", filas: inf.pagos.map((d) => ({ Forma: d.nombre, Pagos: d.pagos, Valor: d.valor })), moneda: ["Valor"] },
      { nombre: "Vendedores", filas: inf.vendedores.map((d) => ({ Vendedor: d.nombre, Órdenes: d.pedidos, Ventas: d.ventas })), moneda: ["Ventas"] },
      { nombre: "Propinas", filas: inf.propinas.map((d) => ({ Persona: d.nombre, Cargo: d.cargo, Órdenes: d.ordenes, Propina: d.valor })), moneda: ["Propina"] },
      {
        nombre: "Órdenes",
        filas: inf.ordenes.map((o) => ({ Orden: o.orden, Factura: o.factura ?? "", Fecha: o.fecha, Canal: NOMBRE_CANAL[o.canal], Cliente: o.cliente ?? "", Mesero: o.mesero ?? "", Ventas: o.ventas, Propina: o.propina, Total: o.total })),
        moneda: ["Ventas", "Propina", "Total"],
      },
    ]);

  const th = "px-3 py-2";
  const td = "px-3 py-2";

  return (
    <div className="mx-auto max-w-6xl p-3 sm:p-5">
      <Encabezado
        titulo={e.nombre}
        volver={{ href: "/pos/eventos", texto: "Eventos" }}
        texto={
          <>
            <Insignia color={e.estado === "activo" ? "ok" : e.estado === "cerrado" ? "gris" : "oro"}>{ESTADO_EVENTO[e.estado]}</Insignia>{" "}
            {fechasEvento(e)}
            {e.lugar ? ` · ${e.lugar}` : ""}
            {e.descripcion ? <span className="mt-1 block">{e.descripcion}</span> : null}
          </>
        }
      >
        {e.estado === "activo" && (
          <Boton variante="oro" onClick={venderAhora}>
            Vender ahora
          </Boton>
        )}
        <Boton variante="secundario" onClick={imprimir}>
          Imprimir
        </Boton>
        <Boton variante="secundario" onClick={excel}>
          Excel
        </Boton>
        {esAdmin && (
          <>
            <Boton variante="secundario" onClick={() => setEditando(true)}>
              Editar
            </Boton>
            {e.estado !== "activo" ? (
              <Boton variante="ok" onClick={() => setConfirmar("activo")}>
                {e.estado === "cerrado" ? "Reabrir" : "Activar"}
              </Boton>
            ) : (
              <Boton variante="peligro" onClick={() => setConfirmar("cerrado")}>
                Cerrar evento
              </Boton>
            )}
          </>
        )}
      </Encabezado>

      {e.estado === "preparacion" && (
        <div className="mb-4 rounded-2xl bg-oro/10 p-3 text-sm">
          El evento está en preparación. Sus productos todavía no salen en caja.{esAdmin ? " Tócale Activar cuando empiece." : ""}
        </div>
      )}
      {r.abiertas > 0 && (
        <div className="mb-4 rounded-2xl bg-alerta/10 p-3 text-sm text-alerta">
          Hay {r.abiertas} órdenes del evento sin cobrar. No entran en estos informes hasta que se cobren.
        </div>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        <Dato titulo="Ventas" valor={cop(r.ventas)} oscuro />
        <Dato titulo="Órdenes" valor={r.pedidos} />
        <Dato titulo="Ticket promedio" valor={cop(r.ticket)} />
        <Dato titulo="Unidades" valor={r.unidades} />
        <Dato titulo="Propinas" valor={cop(r.propinas)} />
        {esAdmin ? <Dato titulo="Utilidad" valor={cop(r.ventas - r.costo)} /> : <Dato titulo="Cortesías" valor={r.cortesias} />}
      </div>

      {avance !== null && (
        <Tarjeta className="mb-5 p-4">
          <div className="mb-1 flex justify-between text-sm">
            <span className="font-semibold">Meta {cop(e.meta_ventas)}</span>
            <span className="font-bold text-oro-oscuro">{avance}%</span>
          </div>
          <Barra valor={Math.min(r.ventas, e.meta_ventas!)} de={e.meta_ventas!} />
          <p className="mt-1 text-xs text-humo">{r.ventas >= e.meta_ventas! ? "Meta cumplida" : `Faltan ${cop(e.meta_ventas! - r.ventas)}`}</p>
        </Tarjeta>
      )}

      <h2 className="mb-2 text-sm font-bold uppercase tracking-widest text-humo">Productos del evento</h2>
      {enVenta.length === 0 ? (
        <Vacio titulo="Sin productos" texto={esAdmin ? "Tócale Editar para agregarlos." : undefined} />
      ) : (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {enVenta.map((p) => {
            const v = inf.productos.find((x) => x.producto === p.nombre);
            return (
              <Tarjeta key={p.id} className="p-4">
                <p className="font-bold leading-tight">{p.nombre}</p>
                <p className="text-lg font-bold text-oro-oscuro">{cop(p.precio)}</p>
                <p className="text-sm text-humo">
                  {v?.cantidad ?? 0} vendidos · {cop(v?.ventas ?? 0)}
                </p>
                {p.agotado && <Insignia color="peligro">Agotado</Insignia>}
              </Tarjeta>
            );
          })}
        </div>
      )}

      <div className="mb-3 flex gap-1 overflow-x-auto">
        {VISTAS.map(([v, t]) => (
          <button
            key={v}
            onClick={() => setVista(v)}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${vista === v ? "bg-tinta text-white" : "bg-white"}`}
          >
            {t}
          </button>
        ))}
      </div>

      <Tarjeta className="overflow-x-auto p-0">
        {inf.ordenes.length === 0 ? (
          <div className="p-6">
            <Vacio titulo="Todavía no hay ventas cobradas del evento" />
          </div>
        ) : (
          <table className="w-full text-sm">
            {vista === "productos" && (
              <>
                <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
                  <tr>
                    <th className={th}>Producto</th>
                    <th className={`${th} text-right`}>Cantidad</th>
                    <th className={`${th} text-right`}>Ventas</th>
                    {esAdmin && <th className={`${th} text-right`}>Utilidad</th>}
                    <th className={`${th} w-1/4`}>Participación</th>
                  </tr>
                </thead>
                <tbody>
                  {inf.productos.map((p) => (
                    <tr key={p.producto + p.variante} className="border-t border-arena/60">
                      <td className={td}>
                        <span className="font-semibold">{p.producto}</span>
                        {p.variante ? ` · ${p.variante}` : ""}
                        {!p.del_evento && <span className="ml-1 text-xs text-humo">carta normal</span>}
                        {p.cortesias > 0 && <span className="ml-1 text-xs text-ok">{p.cortesias} cortesía</span>}
                      </td>
                      <td className={`${td} text-right`}>{p.cantidad}</td>
                      <td className={`${td} text-right font-semibold`}>{cop(p.ventas)}</td>
                      {esAdmin && <td className={`${td} text-right`}>{cop(p.utilidad)}</td>}
                      <td className={td}>
                        <div className="flex items-center gap-2">
                          <Barra valor={p.ventas} de={max(inf.productos.map((x) => x.ventas))} />
                          <span className="w-12 text-right text-xs">{String(p.participacion).replace(".", ",")}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </>
            )}
            {vista === "dias" && (
              <>
                <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
                  <tr>
                    <th className={th}>Día</th>
                    <th className={`${th} text-right`}>Órdenes</th>
                    <th className={`${th} text-right`}>Ventas</th>
                    <th className={`${th} text-right`}>Propinas</th>
                    <th className={`${th} w-1/4`} />
                  </tr>
                </thead>
                <tbody>
                  {inf.dias.map((d) => (
                    <tr key={d.dia} className="border-t border-arena/60">
                      <td className={`${td} font-semibold`}>{fechaCorta(`${d.dia}T12:00:00`)}</td>
                      <td className={`${td} text-right`}>{d.pedidos}</td>
                      <td className={`${td} text-right font-semibold`}>{cop(d.ventas)}</td>
                      <td className={`${td} text-right`}>{cop(d.propinas)}</td>
                      <td className={td}>
                        <Barra valor={d.ventas} de={max(inf.dias.map((x) => x.ventas))} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </>
            )}
            {vista === "horas" && (
              <>
                <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
                  <tr>
                    <th className={th}>Hora</th>
                    <th className={`${th} text-right`}>Órdenes</th>
                    <th className={`${th} text-right`}>Ventas</th>
                    <th className={`${th} w-1/3`} />
                  </tr>
                </thead>
                <tbody>
                  {inf.horas.map((d) => (
                    <tr key={d.hora} className="border-t border-arena/60">
                      <td className={`${td} font-semibold`}>
                        {d.hora}:00 a {d.hora + 1}:00
                      </td>
                      <td className={`${td} text-right`}>{d.pedidos}</td>
                      <td className={`${td} text-right font-semibold`}>{cop(d.ventas)}</td>
                      <td className={td}>
                        <Barra valor={d.ventas} de={max(inf.horas.map((x) => x.ventas))} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </>
            )}
            {vista === "pagos" && (
              <>
                <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
                  <tr>
                    <th className={th}>Forma de pago</th>
                    <th className={`${th} text-right`}>Pagos</th>
                    <th className={`${th} text-right`}>Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {inf.pagos.map((d) => (
                    <tr key={d.metodo} className="border-t border-arena/60">
                      <td className={`${td} font-semibold`}>{d.nombre}</td>
                      <td className={`${td} text-right`}>{d.pagos}</td>
                      <td className={`${td} text-right font-semibold`}>{cop(d.valor)}</td>
                    </tr>
                  ))}
                </tbody>
              </>
            )}
            {vista === "vendedores" && (
              <>
                <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
                  <tr>
                    <th className={th}>Vendedor</th>
                    <th className={`${th} text-right`}>Órdenes</th>
                    <th className={`${th} text-right`}>Ventas</th>
                  </tr>
                </thead>
                <tbody>
                  {inf.vendedores.map((d) => (
                    <tr key={d.nombre} className="border-t border-arena/60">
                      <td className={`${td} font-semibold`}>{d.nombre}</td>
                      <td className={`${td} text-right`}>{d.pedidos}</td>
                      <td className={`${td} text-right font-semibold`}>{cop(d.ventas)}</td>
                    </tr>
                  ))}
                </tbody>
              </>
            )}
            {vista === "propinas" && (
              <>
                <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
                  <tr>
                    <th className={th}>Persona</th>
                    <th className={th}>Cargo</th>
                    <th className={`${th} text-right`}>Órdenes</th>
                    <th className={`${th} text-right`}>Le corresponde</th>
                  </tr>
                </thead>
                <tbody>
                  {inf.propinas.length === 0 ? (
                    <tr>
                      <td className={`${td} text-humo`} colSpan={4}>
                        Sin propinas repartidas. Se reparten entre quienes marcaron presencia durante cada orden.
                      </td>
                    </tr>
                  ) : (
                    inf.propinas.map((d) => (
                      <tr key={d.nombre} className="border-t border-arena/60">
                        <td className={`${td} font-semibold`}>{d.nombre}</td>
                        <td className={td}>{d.cargo}</td>
                        <td className={`${td} text-right`}>{d.ordenes}</td>
                        <td className={`${td} text-right font-semibold`}>{cop(d.valor)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </>
            )}
            {vista === "ordenes" && (
              <>
                <thead className="bg-marmol text-left text-xs uppercase tracking-wider text-humo">
                  <tr>
                    <th className={th}>Orden</th>
                    <th className={th}>Fecha</th>
                    <th className={th}>Canal</th>
                    <th className={th}>Mesero</th>
                    <th className={`${th} text-right`}>Ventas</th>
                    <th className={`${th} text-right`}>Propina</th>
                  </tr>
                </thead>
                <tbody>
                  {inf.ordenes.map((o) => (
                    <tr key={o.orden} className="border-t border-arena/60">
                      <td className={`${td} font-semibold`}>
                        {o.orden}
                        {o.factura ? <span className="text-xs text-humo"> · Fac. {o.factura}</span> : null}
                      </td>
                      <td className={td}>
                        {fechaCorta(o.fecha)} {hora(o.fecha)}
                      </td>
                      <td className={td}>{o.mesa ?? NOMBRE_CANAL[o.canal]}</td>
                      <td className={td}>{o.mesero ?? ""}</td>
                      <td className={`${td} text-right font-semibold`}>{cop(o.ventas)}</td>
                      <td className={`${td} text-right`}>{cop(o.propina)}</td>
                    </tr>
                  ))}
                </tbody>
              </>
            )}
          </table>
        )}
      </Tarjeta>
      <p className="mt-3 text-xs text-humo">
        Estas ventas también salen en los informes generales, como Ventas por producto y Formas de pago, y en el informe Ventas por evento.
      </p>

      {editando && (
        <FormularioEvento
          evento={e}
          productos={productos}
          alCerrar={() => setEditando(false)}
          alGuardar={() => {
            setEditando(false);
            cargar();
          }}
        />
      )}

      <Modal abierto={!!confirmar} alCerrar={() => setConfirmar(null)} titulo={confirmar === "cerrado" ? "Cerrar el evento" : "Activar el evento"}>
        <p className="mb-4 text-sm text-humo">
          {confirmar === "cerrado"
            ? "Sus productos dejan de salir en caja. Los informes del evento quedan guardados. Se puede reabrir después."
            : `Sus ${enVenta.length} productos salen primero en la carta de caja y cada venta con ellos queda marcada con el evento.`}
        </p>
        <Boton
          variante={confirmar === "cerrado" ? "peligro" : "ok"}
          tamano="lg"
          className="w-full"
          cargando={enviando}
          onClick={() => confirmar && cambiarEstado(confirmar)}
        >
          {confirmar === "cerrado" ? "Cerrar evento" : "Activar evento"}
        </Boton>
      </Modal>
    </div>
  );
}

function Barra({ valor, de }: { valor: number; de: number }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-arena">
      <div className="h-full rounded-full bg-oro" style={{ width: `${Math.round((100 * valor) / de)}%` }} />
    </div>
  );
}
