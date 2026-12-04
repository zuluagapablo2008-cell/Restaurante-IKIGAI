"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { avisar } from "@/components/avisos";
import { precioConPromo } from "@/lib/hooks";
import { armarGrupos, ModalProducto, PlatoCarta } from "@/components/cliente/carta";
import { useCliente } from "@/components/cliente/proveedor";
import { Cargando, Vacio } from "@/components/ui";
import type { Producto } from "@/lib/tipos";

export default function GrupoDeLaCarta() {
  const { grupo: slug } = useParams<{ grupo: string }>();
  const { carta, carrito, agregar } = useCliente();
  const { categorias, productos, promos, cargando } = carta;
  const [elegido, setElegido] = useState<Producto | null>(null);

  const grupos = useMemo(() => armarGrupos(categorias, productos, promos), [categorias, productos, promos]);
  const grupo = grupos.find((g) => g.slug === slug);
  const indice = grupos.findIndex((g) => g.slug === slug);
  const siguiente = indice >= 0 ? grupos[indice + 1] : undefined;

  function agregarRapido(p: Producto, variante: "entero" | "medio") {
    const base = variante === "medio" && p.precio_medio ? p.precio_medio : p.precio;
    agregar({ producto_id: p.id, nombre: p.nombre, variante, precio: precioConPromo(base, promos[p.id]), cantidad: 1, notas: "", imagen_url: p.imagen_url });
    avisar(`Agregaste ${variante === "medio" ? "medio " : ""}${p.nombre}`);
  }
  const enPedido = (id: number) => carrito.filter((l) => l.producto_id === id).reduce((a, l) => a + l.cantidad, 0);

  if (cargando) return <Cargando texto="Cargando la carta" />;
  if (!grupo) {
    return (
      <div className="mx-auto max-w-lg px-4 py-10">
        <Vacio titulo="No encontramos esta sección" texto="Vuelve a la carta para ver todo.">
          <Link href="/" className="font-semibold text-oro-oscuro">
            Ver la carta
          </Link>
        </Vacio>
      </div>
    );
  }

  const variasSecciones = grupo.categorias.length > 1;

  return (
    <div className="mx-auto max-w-5xl px-4 pb-6">
      <div className="sticky top-[61px] z-20 -mx-4 border-b border-arena bg-marmol/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-xl shadow-sm ring-1 ring-arena" aria-label="Volver a la carta">
            ‹
          </Link>
          <h1 className="titulo min-w-0 flex-1 truncate text-3xl">{grupo.nombre}</h1>
        </div>
        {variasSecciones && (
          <div className="sin-barra -mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
            {grupo.categorias.map((c) => (
              <a key={c.id} href={`#cat-${c.id}`} className="whitespace-nowrap rounded-full bg-white px-3 py-1.5 text-sm font-semibold ring-1 ring-arena">
                {c.nombre}
              </a>
            ))}
          </div>
        )}
      </div>

      {grupo.categorias.map((c) => {
        const lista = productos.filter((p) => p.en_app && p.categoria_id === c.id);
        return (
          <section key={c.id} id={`cat-${c.id}`} className="scroll-mt-40 pt-6">
            {(variasSecciones || c.descripcion) && (
              <div className="mb-3">
                {variasSecciones && <h2 className="text-xl font-bold">{c.nombre}</h2>}
                {c.descripcion && <p className="text-sm text-humo">{c.descripcion}</p>}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {lista.map((p) => (
                <PlatoCarta key={p.id} p={p} promo={promos[p.id]} enPedido={enPedido(p.id)} alAgregar={agregarRapido} alAbrir={setElegido} />
              ))}
            </div>
          </section>
        );
      })}

      {siguiente && (
        <Link
          href={`/carta/${siguiente.slug}`}
          className="mt-8 flex items-center justify-between rounded-3xl bg-white p-4 shadow-sm ring-1 ring-arena transition hover:ring-oro"
        >
          <span>
            <span className="block text-xs text-humo">Sigue con</span>
            <span className="font-bold">{siguiente.nombre}</span>
          </span>
          <span className="text-2xl text-oro-oscuro">›</span>
        </Link>
      )}

      <ModalProducto producto={elegido} alCerrar={() => setElegido(null)} />
    </div>
  );
}
