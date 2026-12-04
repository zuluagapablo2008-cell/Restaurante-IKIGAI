"use client";

import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";

type Variante = "primario" | "oro" | "secundario" | "fantasma" | "peligro" | "ok";

const estilos: Record<Variante, string> = {
  primario: "bg-tinta text-white hover:bg-carbon",
  oro: "fondo-dorado text-white hover:brightness-110",
  secundario: "bg-white text-tinta border border-arena hover:border-oro",
  fantasma: "text-tinta hover:bg-black/5",
  peligro: "bg-peligro text-white hover:brightness-110",
  ok: "bg-ok text-white hover:brightness-110",
};

export function Boton({
  variante = "primario",
  tamano = "md",
  cargando,
  className = "",
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: Variante;
  tamano?: "sm" | "md" | "lg";
  cargando?: boolean;
}) {
  const t = tamano === "sm" ? "px-3 py-1.5 text-sm" : tamano === "lg" ? "px-5 py-3.5 text-base" : "px-4 py-2.5 text-sm";
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${t} ${estilos[variante]} ${className}`}
      disabled={disabled || cargando}
      {...props}
    >
      {cargando && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

export function Campo({
  etiqueta,
  ayuda,
  className = "",
  type,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { etiqueta?: string; ayuda?: string }) {
  const [verClave, setVerClave] = useState(false);
  const esClave = type === "password";
  return (
    <label className={`block ${className}`}>
      {etiqueta && <span className="mb-1 block text-sm font-medium text-humo">{etiqueta}</span>}
      <span className="relative block">
        <input
          type={esClave && verClave ? "text" : type}
          className={`w-full rounded-xl border border-arena bg-white px-3 py-2.5 text-base outline-none transition focus:border-oro focus:ring-2 focus:ring-oro/20 ${esClave ? "pr-12" : ""}`}
          {...props}
        />
        {esClave && (
          <button
            type="button"
            onClick={() => setVerClave((v) => !v)}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-humo hover:text-carbon"
            aria-label={verClave ? "Ocultar clave" : "Ver clave"}
            aria-pressed={verClave}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
              <circle cx="12" cy="12" r="3" />
              {verClave && <path d="M3 3l18 18" />}
            </svg>
          </button>
        )}
      </span>
      {ayuda && <span className="mt-1 block text-xs text-humo">{ayuda}</span>}
    </label>
  );
}

export function AreaTexto({
  etiqueta,
  className = "",
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { etiqueta?: string }) {
  return (
    <label className={`block ${className}`}>
      {etiqueta && <span className="mb-1 block text-sm font-medium text-humo">{etiqueta}</span>}
      <textarea
        className="w-full rounded-xl border border-arena bg-white px-3 py-2.5 text-base outline-none transition focus:border-oro focus:ring-2 focus:ring-oro/20"
        rows={3}
        {...props}
      />
    </label>
  );
}

export function Selector({
  etiqueta,
  children,
  className = "",
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { etiqueta?: string }) {
  return (
    <label className={`block ${className}`}>
      {etiqueta && <span className="mb-1 block text-sm font-medium text-humo">{etiqueta}</span>}
      <select
        className="w-full rounded-xl border border-arena bg-white px-3 py-2.5 text-base outline-none focus:border-oro"
        {...props}
      >
        {children}
      </select>
    </label>
  );
}

export function Interruptor({
  activo,
  alCambiar,
  etiqueta,
  disabled,
}: {
  activo: boolean;
  alCambiar: (v: boolean) => void;
  etiqueta?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activo}
      disabled={disabled}
      onClick={() => alCambiar(!activo)}
      className="inline-flex items-center gap-2 disabled:opacity-50"
    >
      <span className={`relative h-6 w-11 rounded-full transition ${activo ? "bg-ok" : "bg-arena"}`}>
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${activo ? "left-[22px]" : "left-0.5"}`}
        />
      </span>
      {etiqueta && <span className="text-sm">{etiqueta}</span>}
    </button>
  );
}

export function Modal({
  abierto,
  alCerrar,
  titulo,
  children,
  ancho = "max-w-lg",
}: {
  abierto: boolean;
  alCerrar: () => void;
  titulo?: ReactNode;
  children: ReactNode;
  ancho?: string;
}) {
  useEffect(() => {
    if (!abierto) return;
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && alCerrar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [abierto, alCerrar]);

  if (!abierto) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={alCerrar}>
      <div
        role="dialog"
        aria-modal="true"
        className={`animar-entrada max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl ${ancho}`}
        onClick={(e) => e.stopPropagation()}
      >
        {titulo && (
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 className="text-lg font-bold">{titulo}</h2>
            <button onClick={alCerrar} className="rounded-full px-2 text-2xl leading-none text-humo hover:bg-black/5" aria-label="Cerrar">
              ×
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function Insignia({ children, color = "gris" }: { children: ReactNode; color?: "gris" | "oro" | "ok" | "alerta" | "peligro" | "negro" }) {
  const c = {
    gris: "bg-arena text-carbon",
    oro: "bg-oro/15 text-oro-oscuro",
    ok: "bg-ok/12 text-ok",
    alerta: "bg-alerta/12 text-alerta",
    peligro: "bg-peligro/12 text-peligro",
    negro: "bg-tinta text-white",
  }[color];
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${c}`}>{children}</span>;
}

export function Cargando({ texto = "Cargando" }: { texto?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-humo">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-oro border-t-transparent" />
      {texto}
    </div>
  );
}

export function Vacio({ titulo, texto, children }: { titulo: string; texto?: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-arena bg-white/60 px-6 py-12 text-center">
      <p className="font-semibold">{titulo}</p>
      {texto && <p className="mt-1 text-sm text-humo">{texto}</p>}
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}

export function Tarjeta({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-arena bg-white p-4 ${className}`}>{children}</div>;
}

export function Logo({ claro = false, pequeno = false }: { claro?: boolean; pequeno?: boolean }) {
  return (
    <div className="flex flex-col items-center leading-none">
      <span className={`logo-texto ${pequeno ? "text-xl" : "text-3xl"} ${claro ? "text-oro-claro" : "dorado"}`}>IKIGAI</span>
      <span className={`mt-1 text-[0.55rem] font-semibold tracking-[0.45em] ${claro ? "text-oro-claro/80" : "text-oro-oscuro"}`}>
        FUSION FOOD
      </span>
    </div>
  );
}

export function Rama({ className = "" }: { className?: string }) {
  // Rama de cerezo inspirada en el logo, dibujada en trazos simples
  return (
    <svg viewBox="0 0 120 80" className={className} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
      <path d="M8 74c14-6 22-14 30-26 6-9 14-16 26-20 10-3 20-8 28-16" />
      <path d="M38 48c4-2 10-2 14 1" />
      <path d="M64 28c-2-6-1-12 3-16" />
      <path d="M78 22c6 0 12 2 16 6" />
      <path d="M52 38c-3-5-9-8-15-8" />
      {[
        [92, 12],
        [67, 12],
        [94, 28],
        [37, 30],
        [52, 49],
        [100, 8],
      ].map(([x, y], i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx="0" cy="-3" rx="1.8" ry="3" transform={`rotate(${a})`} />
          ))}
        </g>
      ))}
    </svg>
  );
}
