"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { Encabezado, SinPermiso } from "@/components/pos/menu-caja";
import { Boton, Cargando, Selector, Vacio } from "@/components/ui";
import { descargarLibroInforme } from "@/lib/excel-informes";
import { cop, desdeFechaISO, fechaHora, fechaISO, NOMBRE_CANAL, ZONA_HORARIA } from "@/lib/formato";
import { imprimirHTML } from "@/lib/impresion";
import { INFORMES, type Columna, type DefInforme } from "@/lib/informes";
import { mensajeError } from "@/lib/supabase";

type Fila = Record<string, unknown>;

const PRESETS = [
  { clave: "hoy", texto: "Hoy" },
  { clave: "ayer", texto: "Ayer" },
  { clave: "7", texto: "7 días" },
  { clave: "mes", texto: "Este mes" },
  { clave: "anterior", texto: "Mes anterior" },
  { clave: "30", texto: "30 días" },
];

function rangoPreset(p: string): [string, string] {
  const hoy = new Date();
  const iso = (d: Date) => fechaISO(d);
  const menos = (n: number) => new Date(hoy.getTime() - n * 86400000);
  const [y, m] = iso(hoy).split("-").map(Number);
  if (p === "ayer") return [iso(menos(1)), iso(menos(1))];
  if (p === "7") return [iso(menos(6)), iso(hoy)];
  if (p === "30") return [iso(menos(29)), iso(hoy)];
  if (p === "mes") return [`${y}-${String(m).padStart(2, "0")}-01`, iso(hoy)];
  if (p === "anterior") {
    const py = m === 1 ? y - 1 : y;
    const pm = m === 1 ? 12 : m - 1;
    const ultimo = new Date(py, pm, 0).getDate();
    return [`${py}-${String(pm).padStart(2, "0")}-01`, `${py}-${String(pm).padStart(2, "0")}-${ultimo}`];
  }
  return [iso(hoy), iso(hoy)];
}

function formato(c: Columna, v: unknown) {
  if (v === null || v === undefined || v === "") return "";
  if (c.tipo === "$") return cop(Number(v));
  if (c.tipo === "%") return `${Number(v).toLocaleString("es-CO")}%`;
  if (c.tipo === "n") return Number(v).toLocaleString("es-CO");
  if (c.tipo === "fh") return fechaHora(String(v));
  if (c.tipo === "f") return new Date(String(v).length === 10 ? `${v}T12:00:00-05:00` : String(v)).toLocaleDateString("es-CO", { timeZone: ZONA_HORARIA, day: "numeric", month: "short", year: "numeric" });
  if (c.tipo === "h") return `${v}:00`;
  if (c.clave === "canal" && typeof v === "string" && v in NOMBRE_CANAL) return NOMBRE_CANAL[v as keyof typeof NOMBRE_CANAL];
  return String(v);
}

export default function PaginaInforme() {
  const { tipo } = useParams<{ tipo: string }>();
  const def = INFORMES.find((i) => i.clave === tipo);
  const { puedeCobrar, esAdmin } = usePersonal();
  if (!puedeCobrar) return <SinPermiso />;
  if (!def) return <SinPermiso texto="Este informe no existe" />;
  if (def.soloAdmin && !esAdmin) return <SinPermiso texto="Este informe es solo para administración" />;
  return <Informe key={def.clave} def={def} />;
}

function Informe({ def }: { def: DefInforme }) {
  const { supabase, perfil } = usePersonal();
  const { personal, formasPago } = useDatosPOS();
  const [desde, setDesde] = useState(() => rangoPreset("hoy")[0]);
  const [hasta, setHasta] = useState(() => rangoPreset("hoy")[1]);
  const [filtros, setFiltros] = useState<Record<string, string>>({});
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [opciones, setOpciones] = useState<{ categorias: Fila[]; terceros: Fila[]; clases: Fila[]; trabajadores: Fila[] }>({
    categorias: [],
    terceros: [],
    clases: [],
    trabajadores: [],
  });
  // Como en el POS anterior: por fechas, por número de arqueo o por rango de facturas
  const [por, setPor] = useState<"fechas" | "arqueo" | "numeros">("fechas");
  const [arqueos, setArqueos] = useState<Fila[]>([]);

  // Los informes conectados llegan con el mismo rango en la dirección
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const d = q.get("desde");
    const h = q.get("hasta");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (d) setDesde(d);
    if (h) setHasta(h);
  }, []);

  useEffect(() => {
    const f = def.filtros ?? [];
    Promise.all([
      f.includes("categoria") ? supabase.from("categorias").select("id,nombre").order("orden") : Promise.resolve({ data: [] }),
      f.includes("tercero") ? supabase.from("terceros").select("id,nombre").order("nombre") : Promise.resolve({ data: [] }),
      f.includes("clase_tercero") ? supabase.from("clases_tercero").select("id,nombre").order("nombre") : Promise.resolve({ data: [] }),
      f.includes("trabajador") ? supabase.from("trabajadores").select("id,nombre").order("nombre") : Promise.resolve({ data: [] }),
    ]).then(([a, b, c, t]) =>
      setOpciones({ categorias: (a.data as Fila[]) ?? [], terceros: (b.data as Fila[]) ?? [], clases: (c.data as Fila[]) ?? [], trabajadores: (t.data as Fila[]) ?? [] }),
    );
    if (!def.sinFechas)
      supabase
        .from("cajas")
        .select("id,abierta_at,cerrada_at")
        .order("id", { ascending: false })
        .limit(60)
        .then(({ data }) => setArqueos((data as Fila[]) ?? []));
  }, [supabase, def]);

  const rango = useCallback(() => {
    const d = desdeFechaISO(desde);
    const h = new Date(desdeFechaISO(hasta).getTime() + 86400000);
    return def.sinFechas ? { d: new Date("2000-01-01T00:00:00Z"), h: new Date(Date.now() + 86400000) } : { d, h };
  }, [desde, hasta, def.sinFechas]);

  const pFiltros = useMemo(() => {
    const f: Record<string, string> = {};
    if (filtros.categoria) f.categoria_id = filtros.categoria;
    if (filtros.tercero) f.tercero_id = filtros.tercero;
    if (filtros.mesero) f.mesero_id = filtros.mesero;
    if (filtros.metodo) f.metodo = filtros.metodo;
    if (filtros.canal) f.canal = filtros.canal;
    if (filtros.tipo) f.tipo = filtros.tipo;
    if (filtros.top) f.top = filtros.top;
    if (filtros.orden) f.orden = filtros.orden;
    if (filtros.medida) f.medida = filtros.medida;
    if (filtros.trabajador) f.trabajador_id = filtros.trabajador;
    if (por === "arqueo" && filtros.arqueo) f.arqueo = filtros.arqueo;
    if (por === "numeros" && filtros.numero_desde) f.numero_desde = filtros.numero_desde;
    if (por === "numeros" && filtros.numero_hasta) f.numero_hasta = filtros.numero_hasta;
    return f;
  }, [filtros, por]);

  const llamar = useCallback(
    async (tipo: string, f: Record<string, string> = {}) => {
      const { d, h } = rango();
      const { data, error } = await supabase.rpc("informe", { p_tipo: tipo, p_desde: d.toISOString(), p_hasta: h.toISOString(), p_filtros: f });
      if (error) throw error;
      return (data as Fila[]) ?? [];
    },
    [supabase, rango],
  );

  const consultar = useCallback(async () => {
    setCargando(true);
    try {
      setFilas(await llamar(def.tipo, pFiltros));
    } catch (e) {
      avisar(mensajeError(e as Error), "error");
      setFilas([]);
    }
    setCargando(false);
  }, [llamar, def.tipo, pFiltros]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    consultar();
  }, [consultar]);

  const totales = useMemo(() => {
    const t: Record<string, number> = {};
    for (const c of def.columnas) if (c.suma) t[c.clave] = (filas ?? []).reduce((a, f) => a + (Number(f[c.clave]) || 0), 0);
    return t;
  }, [filas, def.columnas]);

  const textoFiltros = useMemo(() => {
    const t: string[] = [];
    if (filtros.categoria) t.push(`Categoría ${opciones.categorias.find((x) => String(x.id) === filtros.categoria)?.nombre ?? ""}`);
    if (filtros.tercero) t.push(`Tercero ${opciones.terceros.find((x) => String(x.id) === filtros.tercero)?.nombre ?? ""}`);
    if (filtros.mesero) t.push(`Mesero ${personal[filtros.mesero]?.nombre ?? ""}`);
    if (filtros.metodo) t.push(`Forma de pago ${filtros.metodo}`);
    if (filtros.canal) t.push(`Canal ${filtros.canal}`);
    if (filtros.tipo) t.push(`Tipo ${filtros.tipo}`);
    if (filtros.trabajador) t.push(`Persona ${opciones.trabajadores.find((x) => String(x.id) === filtros.trabajador)?.nombre ?? ""}`);
    if (por === "arqueo" && filtros.arqueo) t.push(`Arqueo ${filtros.arqueo}`);
    if (por === "numeros" && (filtros.numero_desde || filtros.numero_hasta)) t.push(`Facturas ${filtros.numero_desde ?? ""} a ${filtros.numero_hasta ?? ""}`);
    if (filtros.medida === "rotacion") t.push("Por rotación");
    if (filtros.top) t.push(`${filtros.orden === "menor" ? "Los" : "Top"} ${filtros.top} ${filtros.orden === "menor" ? "menos vendidos" : ""}`.trim());
    return t;
  }, [filtros, opciones, personal, por]);

  async function excel() {
    if (!filas) return;
    setExportando(true);
    try {
      const [cancelaciones, acumulado, formas] = await Promise.all([llamar("cancelaciones"), llamar("ventas_acumulado"), llamar("formas_pago")]);
      const { d, h } = rango();
      await descargarLibroInforme({
        def,
        filas,
        cancelaciones,
        acumulado,
        formasPago: formas,
        desde: d,
        hasta: new Date(h.getTime() - 1000),
        filtros: textoFiltros,
        usuario: perfil.nombre,
      });
    } catch (e) {
      avisar(mensajeError(e as Error), "error");
    }
    setExportando(false);
  }

  function imprimir() {
    if (!filas) return;
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const cab = def.columnas.map((c) => `<th>${esc(c.etiqueta)}</th>`).join("");
    const cuerpo = filas
      .map((f) => `<tr${f.resaltar ? ' class="r"' : ""}>${def.columnas.map((c) => `<td class="${["$", "n", "%"].includes(c.tipo) ? "n" : ""}">${esc(formato(c, f[c.clave]))}</td>`).join("")}</tr>`)
      .join("");
    const tot = def.columnas.some((c) => c.suma)
      ? `<tr class="r">${def.columnas.map((c, i) => `<td class="n">${i === 0 ? "TOTAL" : c.suma ? esc(formato(c, totales[c.clave])) : ""}</td>`).join("")}</tr>`
      : "";
    imprimirHTML(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(def.titulo)}</title><style>
      @page { size: letter landscape; margin: 12mm; } body { font-family: Arial, sans-serif; font-size: 10px; color: #111; }
      h1 { font-size: 16px; margin: 0; } p { margin: 2px 0 8px; color: #555; } table { width: 100%; border-collapse: collapse; }
      th { background: #141414; color: #fff; text-align: left; padding: 4px; } td { border-bottom: 1px solid #ddd; padding: 3px 4px; }
      td.n { text-align: right; white-space: nowrap; } tr.r td { font-weight: bold; }
    </style></head><body><h1>IKIGAI · ${esc(def.titulo)}</h1>
    <p>${def.sinFechas || por !== "fechas" ? "" : `Del ${desde} al ${hasta}. `}${esc(textoFiltros.join(" · "))} Generado por ${esc(perfil.nombre)} el ${fechaHora(new Date())}</p>
    <table><thead><tr>${cab}</tr></thead><tbody>${cuerpo}${tot}</tbody></table></body></html>`);
  }

  const grafica = def.grafica && filas?.length ? filas.slice(0, def.grafica.etiqueta === "fecha" || def.grafica.etiqueta === "hora" ? 40 : 12) : null;
  const maximo = grafica ? Math.max(1, ...grafica.map((f) => Number(f[def.grafica!.valor]) || 0)) : 1;
  const qs = `?desde=${desde}&hasta=${hasta}`;
  const f = def.filtros ?? [];
  const meseros = Object.values(personal).filter((p) => p.rol === "mesero" || p.rol === "cajero" || p.rol === "admin");

  return (
    <div className="mx-auto max-w-7xl p-3 sm:p-5">
      <Encabezado titulo={def.titulo} texto={def.texto} volver={{ href: "/pos/informes", texto: "Informes" }}>
        <Boton variante="secundario" onClick={imprimir} disabled={!filas?.length}>
          Imprimir
        </Boton>
        <Boton variante="oro" onClick={excel} cargando={exportando} disabled={!filas}>
          Descargar Excel
        </Boton>
      </Encabezado>

      <div className="mb-4 rounded-2xl border border-arena bg-white p-3">
        {!def.sinFechas && (
          <div className="mb-2 flex flex-wrap gap-1.5 text-sm">
            {(
              [
                ["fechas", "Por fechas"],
                ["arqueo", "Por número de arqueo"],
                ["numeros", "Por rango de facturas"],
              ] as const
            ).map(([k, t]) => (
              <button
                key={k}
                onClick={() => setPor(k)}
                className={`rounded-lg px-3 py-1 font-semibold ${por === k ? "bg-oro text-tinta" : "bg-marmol text-humo hover:bg-arena"}`}
              >
                {t}
              </button>
            ))}
          </div>
        )}
        {!def.sinFechas && por === "arqueo" && (
          <Selector value={filtros.arqueo ?? ""} onChange={(e) => setFiltros({ ...filtros, arqueo: e.target.value })}>
            <option value="">Elige el arqueo</option>
            {arqueos.map((a) => (
              <option key={String(a.id)} value={String(a.id)}>
                Arqueo {String(a.id)} · {fechaHora(String(a.abierta_at))}
                {a.cerrada_at ? ` a ${fechaHora(String(a.cerrada_at))}` : " · abierta"}
              </option>
            ))}
          </Selector>
        )}
        {!def.sinFechas && por === "numeros" && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-humo">Facturas desde el número</span>
            <input
              type="number"
              className="w-32 rounded-lg border border-arena px-2 py-1.5"
              value={filtros.numero_desde ?? ""}
              onChange={(e) => setFiltros({ ...filtros, numero_desde: e.target.value })}
            />
            <span className="text-humo">hasta el</span>
            <input
              type="number"
              className="w-32 rounded-lg border border-arena px-2 py-1.5"
              value={filtros.numero_hasta ?? ""}
              onChange={(e) => setFiltros({ ...filtros, numero_hasta: e.target.value })}
            />
          </div>
        )}
        {!def.sinFechas && por === "fechas" && (
          <div className="flex flex-wrap items-end gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.clave}
                onClick={() => {
                  const [a, b] = rangoPreset(p.clave);
                  setDesde(a);
                  setHasta(b);
                }}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold ${rangoPreset(p.clave)[0] === desde && rangoPreset(p.clave)[1] === hasta ? "bg-tinta text-white" : "bg-marmol hover:bg-arena"}`}
              >
                {p.texto}
              </button>
            ))}
            <label className="ml-auto text-xs text-humo">
              Desde
              <input type="date" className="ml-1 rounded-lg border border-arena px-2 py-1.5 text-sm text-tinta" value={desde} onChange={(e) => setDesde(e.target.value)} />
            </label>
            <label className="text-xs text-humo">
              Hasta
              <input type="date" className="ml-1 rounded-lg border border-arena px-2 py-1.5 text-sm text-tinta" value={hasta} onChange={(e) => setHasta(e.target.value)} />
            </label>
          </div>
        )}
        {f.length > 0 && (
          <div className={`grid gap-2 sm:grid-cols-2 lg:grid-cols-4 ${def.sinFechas ? "" : "mt-3"}`}>
            {f.includes("categoria") && (
              <Selector value={filtros.categoria ?? ""} onChange={(e) => setFiltros({ ...filtros, categoria: e.target.value })}>
                <option value="">Todas las categorías</option>
                {opciones.categorias.map((x) => (
                  <option key={String(x.id)} value={String(x.id)}>
                    {String(x.nombre)}
                  </option>
                ))}
              </Selector>
            )}
            {f.includes("tercero") && (
              <Selector value={filtros.tercero ?? ""} onChange={(e) => setFiltros({ ...filtros, tercero: e.target.value })}>
                <option value="">Todos los terceros</option>
                {opciones.terceros.map((x) => (
                  <option key={String(x.id)} value={String(x.id)}>
                    {String(x.nombre)}
                  </option>
                ))}
              </Selector>
            )}
            {f.includes("mesero") && (
              <Selector value={filtros.mesero ?? ""} onChange={(e) => setFiltros({ ...filtros, mesero: e.target.value })}>
                <option value="">Todos los meseros</option>
                {meseros.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </Selector>
            )}
            {f.includes("metodo") && (
              <Selector value={filtros.metodo ?? ""} onChange={(e) => setFiltros({ ...filtros, metodo: e.target.value })}>
                <option value="">Todas las formas de pago</option>
                {formasPago.map((x) => (
                  <option key={x.codigo} value={x.codigo}>
                    {x.nombre}
                  </option>
                ))}
              </Selector>
            )}
            {f.includes("canal") && (
              <Selector value={filtros.canal ?? ""} onChange={(e) => setFiltros({ ...filtros, canal: e.target.value })}>
                <option value="">Todos los canales</option>
                {Object.entries(NOMBRE_CANAL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Selector>
            )}
            {f.includes("tipo_movimiento") && (
              <Selector value={filtros.tipo ?? ""} onChange={(e) => setFiltros({ ...filtros, tipo: e.target.value })}>
                <option value="">Ingresos y egresos</option>
                <option value="ingreso">Solo ingresos</option>
                <option value="egreso">Solo egresos</option>
              </Selector>
            )}
            {f.includes("clase_tercero") && (
              <Selector value={filtros.tipo ?? ""} onChange={(e) => setFiltros({ ...filtros, tipo: e.target.value })}>
                <option value="">Todas las clases</option>
                {opciones.clases.map((x) => (
                  <option key={String(x.id)} value={String(x.nombre)}>
                    {String(x.nombre)}
                  </option>
                ))}
              </Selector>
            )}
            {f.includes("tipo_bono") && (
              <Selector value={filtros.tipo ?? ""} onChange={(e) => setFiltros({ ...filtros, tipo: e.target.value })}>
                <option value="">Bonos y vales</option>
                <option value="bono">Solo bonos de regalo</option>
                <option value="vale">Solo vales de consumo</option>
              </Selector>
            )}
            {f.includes("trabajador") && (
              <Selector value={filtros.trabajador ?? ""} onChange={(e) => setFiltros({ ...filtros, trabajador: e.target.value })}>
                <option value="">Todo el equipo</option>
                {opciones.trabajadores.map((x) => (
                  <option key={String(x.id)} value={String(x.id)}>
                    {String(x.nombre)}
                  </option>
                ))}
              </Selector>
            )}
            {f.includes("medida") && (
              <Selector value={filtros.medida ?? "ingresos"} onChange={(e) => setFiltros({ ...filtros, medida: e.target.value })}>
                <option value="ingresos">Ordenar por ingresos</option>
                <option value="rotacion">Ordenar por rotación, unidades vendidas</option>
              </Selector>
            )}
            {f.includes("top") && (
              <div className="flex gap-2">
                <Selector className="flex-1" value={filtros.top ?? ""} onChange={(e) => setFiltros({ ...filtros, top: e.target.value })}>
                  <option value="">Todos</option>
                  <option value="5">Top 5</option>
                  <option value="10">10</option>
                  <option value="20">20</option>
                  <option value="50">50</option>
                </Selector>
                <Selector className="flex-1" value={filtros.orden ?? "mayor"} onChange={(e) => setFiltros({ ...filtros, orden: e.target.value })}>
                  <option value="mayor">De mayor a menor</option>
                  <option value="menor">De menor a mayor</option>
                </Selector>
              </div>
            )}
          </div>
        )}
      </div>

      {!def.sinFechas && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-humo">Conectado con</span>
          {[
            ["cancelaciones", "Cancelaciones"],
            ["ventas-acumulado", "Venta acumulada"],
            ["formas-pago", "Formas de pago"],
          ]
            .filter(([k]) => k !== def.clave)
            .map(([k, t]) => (
              <Link key={k} href={`/pos/informes/${k}${qs}`} className="rounded-full bg-oro/10 px-3 py-1 font-semibold text-oro-oscuro hover:bg-oro/20">
                {t} →
              </Link>
            ))}
        </div>
      )}

      {cargando || filas === null ? (
        <Cargando />
      ) : !filas.length ? (
        <Vacio titulo="Sin datos para este rango" texto="Prueba con otro rango de fechas o quita filtros." />
      ) : (
        <>
          {def.columnas.some((c) => c.suma) && (
            <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {def.columnas
                .filter((c) => c.suma)
                .slice(0, 4)
                .map((c) => (
                  <div key={c.clave} className="rounded-2xl border border-arena bg-white p-3">
                    <p className="text-xs text-humo">{c.etiqueta}</p>
                    <p className="text-xl font-bold">{formato(c, totales[c.clave])}</p>
                  </div>
                ))}
            </div>
          )}
          {grafica && (
            <div className="mb-4 rounded-2xl border border-arena bg-white p-4">
              <div className="space-y-1.5">
                {grafica.map((x, i) => {
                  const v = Number(x[def.grafica!.valor]) || 0;
                  const col = def.columnas.find((c) => c.clave === def.grafica!.etiqueta);
                  return (
                    <div key={i} className="flex items-center gap-2 text-xs">
                      <span className="w-36 shrink-0 truncate text-right text-humo">{col ? formato(col, x[col.clave]) : String(x[def.grafica!.etiqueta])}</span>
                      <span className="h-4 rounded-r bg-oro" style={{ width: `${Math.max(1, (v / maximo) * 70)}%` }} />
                      <span className="font-semibold">{cop(v)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <div className="overflow-x-auto rounded-2xl border border-arena bg-white">
            <table className="w-full text-sm">
              <thead className="bg-marmol text-left text-xs uppercase text-humo">
                <tr>
                  {def.columnas.map((c) => (
                    <th key={c.clave} className={`whitespace-nowrap p-3 ${["$", "n", "%"].includes(c.tipo) ? "text-right" : ""}`}>
                      {c.etiqueta}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-arena">
                {filas.map((x, i) => (
                  <tr key={i} className={x.resaltar ? "bg-marmol font-bold" : ""}>
                    {def.columnas.map((c) => (
                      <td
                        key={c.clave}
                        className={`p-3 ${["$", "n", "%"].includes(c.tipo) ? "whitespace-nowrap text-right" : ""} ${c.tipo === "$" && Number(x[c.clave]) < 0 ? "text-peligro" : ""}`}
                        title={typeof x.nota === "string" ? x.nota : undefined}
                      >
                        {formato(c, x[c.clave])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {def.columnas.some((c) => c.suma) && (
                <tfoot className="bg-tinta text-white">
                  <tr>
                    {def.columnas.map((c, i) => (
                      <td key={c.clave} className={`whitespace-nowrap p-3 font-bold ${["$", "n", "%"].includes(c.tipo) ? "text-right" : ""}`}>
                        {i === 0 ? "Total" : c.suma ? formato(c, totales[c.clave]) : ""}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <p className="mt-2 text-xs text-humo">{filas.length} filas</p>
        </>
      )}
    </div>
  );
}
