"use client";

import { useCallback, useEffect, useState } from "react";
import { usePersonal } from "@/components/acceso-personal";
import { avisar } from "@/components/avisos";
import { useDatosPOS } from "@/components/pos/datos-pos";
import { CampoValor, SelectorTercero } from "@/components/pos/menu-caja";
import { AreaTexto, Boton, Campo, Insignia, Modal, Selector, Tarjeta, Vacio } from "@/components/ui";
import { cop, fechaHora } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";
import { encabezadoDe, htmlBono, imprimirHTML } from "@/lib/impresion";
import { mensajeError } from "@/lib/supabase";
import type { Bono, Tercero } from "@/lib/tipos";

export function Bonos({ tipo }: { tipo: "bono" | "vale" }) {
  const { supabase, esAdmin } = usePersonal();
  const { formasPago, parametros } = useDatosPOS();
  const [lista, setLista] = useState<Bono[]>([]);
  const [buscar, setBuscar] = useState("");
  const [valor, setValor] = useState<number | "">("");
  const [forma, setForma] = useState(tipo === "vale" ? "transferencia" : "efectivo");
  const [beneficiario, setBeneficiario] = useState("");
  const [tercero, setTercero] = useState<Tercero | null>(null);
  const [vence, setVence] = useState("");
  const [notas, setNotas] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [anular, setAnular] = useState<Bono | null>(null);
  const [motivo, setMotivo] = useState("");
  const enc = encabezadoDe(parametros);
  const nombre = tipo === "bono" ? "bono" : "vale";

  const cargar = useCallback(async () => {
    const { data } = await supabase.from("bonos").select("*").eq("tipo", tipo).order("created_at", { ascending: false }).limit(100);
    setLista((data as Bono[]) ?? []);
  }, [supabase, tipo]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);
  useTiempoReal(supabase, ["bonos"], cargar);

  async function emitir() {
    setEnviando(true);
    const { data, error } = await supabase.rpc("emitir_bono", {
      p_tipo: tipo,
      p_valor: valor,
      p_forma_pago: forma,
      p_beneficiario: beneficiario || tercero?.nombre || null,
      p_tercero_id: tercero?.id ?? null,
      p_vence: vence || null,
      p_notas: notas || null,
    });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    const b = data as Bono;
    avisar(`${tipo === "bono" ? "Bono" : "Vale"} ${b.codigo} emitido`);
    imprimirHTML(htmlBono(b, enc));
    setValor("");
    setBeneficiario("");
    setTercero(null);
    setNotas("");
    setVence("");
  }

  async function confirmarAnulacion() {
    if (!anular) return;
    setEnviando(true);
    const { error } = await supabase.rpc("anular_bono", { p_id: anular.id, p_motivo: motivo });
    setEnviando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(`${anular.codigo} anulado`);
    setAnular(null);
    setMotivo("");
  }

  const t = buscar.trim().toUpperCase();
  const vista = lista.filter((b) => !t || b.codigo.includes(t) || (b.beneficiario ?? "").toUpperCase().includes(t));
  const formas = formasPago.filter((f) => f.activo && !["credito", "bono", "retencion", "rappi", "didi", "wompi"].includes(f.codigo));

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <Tarjeta className="lg:col-span-2">
        <p className="mb-3 font-bold">Emitir {nombre}</p>
        <div className="space-y-3">
          <CampoValor etiqueta="Valor" valor={valor} alCambiar={setValor} atajos={[50000, 100000, 150000, 200000]} />
          <Selector etiqueta={tipo === "vale" ? "Cómo pagó, en caja o consignación" : "Cómo pagó"} value={forma} onChange={(e) => setForma(e.target.value)}>
            {formas.map((f) => (
              <option key={f.codigo} value={f.codigo}>
                {f.nombre}
              </option>
            ))}
          </Selector>
          {tipo === "vale" ? (
            <SelectorTercero supabase={supabase} valor={tercero} alCambiar={setTercero} etiqueta="Cliente o empresa" />
          ) : (
            <Campo etiqueta="Para quién es el regalo" value={beneficiario} onChange={(e) => setBeneficiario(e.target.value)} />
          )}
          <Campo etiqueta="Válido hasta" type="date" value={vence} onChange={(e) => setVence(e.target.value)} ayuda="Déjalo vacío si no vence" />
          <Campo etiqueta="Notas" value={notas} onChange={(e) => setNotas(e.target.value)} placeholder={tipo === "vale" ? "Número de la consignación" : "Mensaje o motivo"} />
          <Boton variante="oro" tamano="lg" className="w-full" disabled={!valor} cargando={enviando} onClick={emitir}>
            Emitir {nombre} de {cop(Number(valor) || 0)}
          </Boton>
          <p className="text-xs text-humo">
            El dinero entra a caja como ingreso. Al pagar una cuenta se elige la forma de pago Bono o vale y se escribe el código.
          </p>
        </div>
      </Tarjeta>
      <div className="lg:col-span-3">
        <Campo className="mb-3" placeholder="Buscar por código o nombre" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        {!vista.length && <Vacio titulo={`No hay ${nombre}s todavía`} />}
        <div className="space-y-2">
          {vista.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-arena bg-white p-3">
              <div>
                <p className="font-mono text-lg font-bold">{b.codigo}</p>
                <p className="text-xs text-humo">
                  {b.beneficiario ?? "Sin nombre"} · {fechaHora(b.created_at)}
                  {b.vence ? ` · vence ${b.vence}` : ""}
                </p>
              </div>
              <div className="text-right">
                <p className="font-bold">
                  {cop(b.saldo)} <span className="text-xs font-normal text-humo">de {cop(b.valor_inicial)}</span>
                </p>
                <Insignia color={b.estado === "activo" ? "ok" : b.estado === "anulado" ? "peligro" : "gris"}>
                  {b.estado === "activo" ? "Activo" : b.estado === "anulado" ? "Anulado" : "Agotado"}
                </Insignia>
              </div>
              <div className="flex w-full gap-3 text-xs font-semibold">
                <button className="text-oro-oscuro" onClick={() => imprimirHTML(htmlBono(b, enc))}>
                  Reimprimir
                </button>
                {esAdmin && b.estado === "activo" && b.saldo === b.valor_inicial && (
                  <button className="text-peligro" onClick={() => setAnular(b)}>
                    Anular
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
      <Modal abierto={!!anular} alCerrar={() => setAnular(null)} titulo={`Anular ${anular?.codigo ?? ""}`}>
        <p className="mb-3 text-sm text-humo">Solo se anulan sin uso. Si se devuelve el dinero, registra después el egreso.</p>
        <AreaTexto etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <Boton variante="peligro" tamano="lg" className="mt-4 w-full" disabled={motivo.trim().length < 4} cargando={enviando} onClick={confirmarAnulacion}>
          Anular
        </Boton>
      </Modal>
    </div>
  );
}
