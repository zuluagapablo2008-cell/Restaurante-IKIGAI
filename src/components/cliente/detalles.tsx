"use client";

// Detalles de movimiento de la app del cliente. Todo respeta a quien pidió
// menos movimiento en su celular

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

function menosMovimiento() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

// La sección sube suave cuando aparece en pantalla
export function Revelar({ children, className = "", retraso = 0 }: { children: ReactNode; className?: string; retraso?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!("IntersectionObserver" in window)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return (
    <div ref={ref} className={`revelar ${visible ? "visible" : ""} ${className}`} style={{ transitionDelay: `${retraso}ms` }}>
      {children}
    </div>
  );
}

// Número que cuenta desde cero cuando se ve
export function ContarHasta({ valor, duracion = 1400 }: { valor: number; duracion?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [actual, setActual] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cuadro = 0;
    const arrancar = () => {
      if (menosMovimiento()) return setActual(valor);
      const inicio = performance.now();
      const paso = (t: number) => {
        const p = Math.min(1, (t - inicio) / duracion);
        setActual(Math.round(valor * (1 - Math.pow(1 - p, 3))));
        if (p < 1) cuadro = requestAnimationFrame(paso);
      };
      cuadro = requestAnimationFrame(paso);
    };
    if (!("IntersectionObserver" in window)) {
      arrancar();
      return;
    }
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        arrancar();
        obs.disconnect();
      }
    });
    obs.observe(el);
    return () => {
      obs.disconnect();
      cancelAnimationFrame(cuadro);
    };
  }, [valor, duracion]);
  return <span ref={ref}>{actual.toLocaleString("es-CO")}</span>;
}

// Mientras carga la carta se ve su forma con un brillo, no una pantalla vacía
export function EsqueletoCarta({ tarjetas = 6 }: { tarjetas?: number }) {
  return (
    <div className="mx-auto max-w-5xl px-4 pt-7" aria-busy="true" aria-label="Cargando la carta">
      <div className="esqueleto mb-4 h-9 w-48 rounded-xl" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: tarjetas }).map((_, i) => (
          <div key={i} className="rounded-3xl bg-white p-2 ring-1 ring-arena">
            <div className="esqueleto aspect-[4/3] w-full rounded-2xl" />
            <div className="esqueleto mx-auto mb-2 mt-3 h-4 w-2/3 rounded-full" />
            <div className="esqueleto mx-auto mb-1 h-3 w-1/3 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function EsqueletoPlatos({ filas = 4 }: { filas?: number }) {
  return (
    <div className="mx-auto max-w-5xl px-4 pt-6" aria-busy="true" aria-label="Cargando">
      <div className="esqueleto mb-5 h-9 w-56 rounded-xl" />
      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: filas }).map((_, i) => (
          <div key={i} className="rounded-3xl bg-white p-4 ring-1 ring-arena">
            <div className="flex justify-between gap-3">
              <div className="esqueleto h-4 w-1/2 rounded-full" />
              <div className="esqueleto h-4 w-16 rounded-full" />
            </div>
            <div className="esqueleto mt-3 h-3 w-full rounded-full" />
            <div className="esqueleto mt-2 h-3 w-4/5 rounded-full" />
            <div className="esqueleto mt-4 h-9 w-full rounded-xl" />
          </div>
        ))}
      </div>
    </div>
  );
}

// El plato vuela hasta el pedido y el contador rebota
export function volarAlPedido(origen: Element | null, imagen?: string | null) {
  if (typeof document === "undefined" || !origen) return;
  const destinos = [...document.querySelectorAll<HTMLElement>("[data-destino-pedido]")].filter((d) => d.offsetParent !== null);
  const destino = destinos.at(-1);
  if (!destino) return;
  const rebotar = () => {
    destino.classList.remove("rebote");
    void destino.offsetWidth;
    destino.classList.add("rebote");
  };
  if (menosMovimiento()) return rebotar();

  const a = origen.getBoundingClientRect();
  const b = destino.getBoundingClientRect();
  const tam = 44;
  const bola = document.createElement("div");
  bola.setAttribute("aria-hidden", "true");
  Object.assign(bola.style, {
    position: "fixed",
    left: `${a.left + a.width / 2 - tam / 2}px`,
    top: `${a.top + a.height / 2 - tam / 2}px`,
    width: `${tam}px`,
    height: `${tam}px`,
    borderRadius: "9999px",
    zIndex: "60",
    pointerEvents: "none",
    boxShadow: "0 8px 20px rgba(0,0,0,.25)",
    border: "2px solid #d8bd8a",
    background: imagen ? `center / cover no-repeat url("${imagen}")` : "linear-gradient(135deg,#8a6a3b,#d8bd8a)",
  });
  document.body.appendChild(bola);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const anim = bola.animate(
    [
      { transform: "translate(0,0) scale(1)", opacity: 1 },
      { transform: `translate(${dx * 0.55}px, ${dy * 0.55 - 90}px) scale(0.85)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.3)`, opacity: 0.6 },
    ],
    { duration: 650, easing: "cubic-bezier(.45,.05,.55,.95)" },
  );
  anim.onfinish = () => {
    bola.remove();
    rebotar();
  };
}

// Corazón de favoritos que se llena de abajo hacia arriba
export function Corazon({ activo, alTocar, className = "" }: { activo: boolean; alTocar: () => void; className?: string }) {
  const id = `c${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        alTocar();
      }}
      aria-pressed={activo}
      aria-label={activo ? "Quitar de favoritos" : "Guardar en favoritos"}
      className={`flex h-9 w-9 items-center justify-center rounded-full bg-white/90 shadow-sm ring-1 ring-arena backdrop-blur ${className}`}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
        <defs>
          <clipPath id={id}>
            <path d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.7 3.8 4.5 7.1 4.5c2 0 3.6 1.1 4.9 2.9 1.3-1.8 2.9-2.9 4.9-2.9 3.3 0 5.5 3.2 4.3 6.6-1.7 4.8-9.2 9.4-9.2 9.4Z" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${id})`}>
          <rect x="0" y="0" width="24" height="24" fill="#c8102e" className="corazon-relleno" style={{ translate: activo ? "0 0" : "0 24px" }} />
        </g>
        <path
          d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.7 3.8 4.5 7.1 4.5c2 0 3.6 1.1 4.9 2.9 1.3-1.8 2.9-2.9 4.9-2.9 3.3 0 5.5 3.2 4.3 6.6-1.7 4.8-9.2 9.4-9.2 9.4Z"
          fill="none"
          stroke={activo ? "#c8102e" : "#6b6560"}
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

// Pestañas con un resaltado que se desliza en vez de saltar
export function PestanasDeslizantes<T extends string | number>({
  opciones,
  activa,
  alElegir,
  oscuro = false,
  className = "",
}: {
  opciones: { valor: T; texto: string }[];
  activa: T | null;
  alElegir: (v: T) => void;
  oscuro?: boolean;
  className?: string;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const [marca, setMarca] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = caja.current?.querySelector<HTMLElement>(`[data-valor="${String(activa)}"]`);
    if (!el) return setMarca(null);
    setMarca({ left: el.offsetLeft, width: el.offsetWidth });
    el.scrollIntoView?.({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [activa, opciones.length]);
  return (
    <div ref={caja} className={`sin-barra relative flex gap-1 overflow-x-auto ${className}`} role="tablist">
      {marca && (
        <span
          aria-hidden="true"
          className={`absolute inset-y-0 rounded-full shadow transition-all duration-300 ease-out ${oscuro ? "fondo-dorado" : "bg-tinta"}`}
          style={{ left: marca.left, width: marca.width }}
        />
      )}
      {opciones.map((o) => (
        <button
          key={String(o.valor)}
          type="button"
          role="tab"
          aria-selected={activa === o.valor}
          data-valor={String(o.valor)}
          onClick={() => alElegir(o.valor)}
          className={`relative z-10 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors duration-300 ${
            activa === o.valor ? "text-white" : oscuro ? "text-white/80" : "text-carbon"
          }`}
        >
          {o.texto}
        </button>
      ))}
    </div>
  );
}
