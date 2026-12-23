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
  valido,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { etiqueta?: string; ayuda?: string; valido?: boolean }) {
  const [verClave, setVerClave] = useState(false);
  const esClave = type === "password";
  return (
    <label className={`block ${className}`}>
      {etiqueta && <span className="mb-1 block text-sm font-medium text-humo">{etiqueta}</span>}
      <span className="relative block">
        <input
          type={esClave && verClave ? "text" : type}
          className={`w-full rounded-xl border bg-white px-3 py-2.5 text-base outline-none transition focus:border-oro focus:ring-2 focus:ring-oro/20 ${esClave || valido !== undefined ? "pr-11" : ""} ${valido ? "border-ok/50" : "border-arena"}`}
          {...props}
        />
        {/* Confirmación al instante cuando el dato ya está bien */}
        {valido && !esClave && (
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-ok" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path className="check-animado" d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
        )}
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

// Rama del logo de Ikigai, sacada de la carta impresa. Se usa de fondo
export function Rama({ className = "" }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/marca/rama-ikigai.webp" alt="" aria-hidden="true" draggable={false} className={`select-none ${className}`} />;
}

// Logo completo de Ikigai: rama, nombre y Fusion Food en dorado
export function LogoIkigai({ className = "" }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/marca/logo-ikigai.webp" alt="Ikigai Fusion Food" draggable={false} className={`select-none ${className}`} />;
}
