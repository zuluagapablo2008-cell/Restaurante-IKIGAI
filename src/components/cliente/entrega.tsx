"use client";

import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";

export interface Cotizacion {
  estado: "inactivo" | "calculando" | "listo" | "error" | "no_disponible";
  id?: string;
  km?: number;
  costo?: number;
  lat?: number;
  lng?: number;
  error?: string;
  simulado?: boolean;
  // La dirección quedó en duda: el pedido entra con aviso para caja
  revisar?: boolean;
  aviso?: string;
}

// Pide al servidor los km de la ruta y el valor del domicilio para la
// dirección. El barrio solo ayuda a ubicarla. Espera a que el cliente deje
// de escribir para no gastar consultas.
export function useCotizacion({
  session,
  activo,
  direccion,
  barrio,
}: {
  session: Session | null;
  activo: boolean;
  direccion: string;
  barrio: string;
}): Cotizacion {
  const [cot, setCot] = useState<Cotizacion>({ estado: "inactivo" });
  const texto = direccion.trim();
  const zona = barrio.trim();
  const listoParaCalcular = activo && !!session && texto.length >= 5;

  useEffect(() => {
    if (!listoParaCalcular) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCot({ estado: "inactivo" });
      return;
    }
    let vigente = true;
    setCot({ estado: "calculando" });
    const t = setTimeout(async () => {
      try {
        const r = await fetch("/api/domicilio/cotizar", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session!.access_token}` },
          body: JSON.stringify({ direccion: texto, barrio: zona }),
        });
        const d = await r.json();
        if (!vigente) return;
        if (d.disponible === false) return setCot({ estado: "no_disponible" });
        if (!r.ok || d.error || !d.id) return setCot({ estado: "error", error: d.error ?? "No pudimos calcular el domicilio", lat: d.lat, lng: d.lng });
        setCot({
          estado: "listo",
          id: d.id,
          km: d.km ?? undefined,
          costo: d.costo,
          lat: d.lat,
          lng: d.lng,
          simulado: d.simulado,
          revisar: !!d.revisar,
          aviso: d.aviso,
        });
      } catch {
        if (vigente) setCot({ estado: "error", error: "Sin conexión. Intenta de nuevo" });
      }
    }, 900);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [listoParaCalcular, session, texto, zona]);

  return cot;
}

// Mapa con el punto de la dirección. Solo usa la dirección y la ciudad
export function MapaDireccion({ direccion, ciudad, lat, lng }: { direccion: string; ciudad: string; lat?: number; lng?: number }) {
  const [consulta, setConsulta] = useState("");
  const texto = [direccion.trim(), ciudad, "Colombia"].filter(Boolean).join(", ");

  // Espera a que el cliente termine de escribir para mover el mapa
  useEffect(() => {
    const t = setTimeout(() => setConsulta(direccion.trim().length >= 5 ? texto : ""), 900);
    return () => clearTimeout(t);
  }, [direccion, texto]);

  if (!consulta) return null;

  if (process.env.NEXT_PUBLIC_DEMO) {
    return (
      <div className="relative h-52 overflow-hidden rounded-2xl bg-[#e9e4da] ring-1 ring-arena">
        <svg viewBox="0 0 400 200" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <g stroke="#fff" strokeWidth="10" fill="none">
            <path d="M-10 60h420M-10 140h420M80-10v220M220-10v220M330-10v220" />
          </g>
          <g stroke="#f6f2ea" strokeWidth="4" fill="none">
            <path d="M-10 100h420M150-10v220M275-10v220" />
          </g>
          <path d="M20 170c60-30 120-10 190-60s120-40 200-70" stroke="#b9d4e6" strokeWidth="12" fill="none" />
        </svg>
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full">
          <svg viewBox="0 0 24 32" className="h-10 w-8 drop-shadow" aria-hidden="true">
            <path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 20 12 20s12-11 12-20C24 5.4 18.6 0 12 0Z" fill="#c8102e" />
            <circle cx="12" cy="12" r="4.5" fill="#fff" />
          </svg>
        </div>
        <p className="absolute inset-x-3 bottom-3 rounded-xl bg-white/90 px-3 py-2 text-xs text-humo">
          En la app real aquí sale el mapa de Google con el punto exacto de {direccion.trim()}.
        </p>
      </div>
    );
  }

  const llave = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY;
  const q = lat !== undefined && lng !== undefined ? `${lat},${lng}` : consulta;
  const src = llave
    ? `https://www.google.com/maps/embed/v1/place?key=${llave}&q=${encodeURIComponent(q)}&zoom=17&language=es`
    : `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=17&hl=es&output=embed`;
  return (
    <iframe
      key={src}
      src={src}
      title={`Mapa de ${direccion}`}
      loading="lazy"
      referrerPolicy="no-referrer-when-downgrade"
      className="h-52 w-full rounded-2xl border-0 ring-1 ring-arena"
    />
  );
}

// Mapa del restaurante para la portada
export function MapaRestaurante({ direccion, ciudad, lat, lng }: { direccion: string; ciudad: string; lat?: number | null; lng?: number | null }) {
  const texto = [direccion, ciudad, "Colombia"].filter(Boolean).join(", ");
  if (process.env.NEXT_PUBLIC_DEMO) {
    return (
      <div className="relative h-56 overflow-hidden rounded-3xl bg-[#e9e4da] ring-1 ring-arena">
        <svg viewBox="0 0 400 200" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <g stroke="#fff" strokeWidth="10" fill="none">
            <path d="M-10 70h420M-10 150h420M90-10v220M240-10v220M340-10v220" />
          </g>
          <g stroke="#f6f2ea" strokeWidth="4" fill="none">
            <path d="M-10 110h420M160-10v220M290-10v220" />
          </g>
          <path d="M10 180c70-40 130-10 200-60s110-50 200-80" stroke="#b9d4e6" strokeWidth="12" fill="none" />
        </svg>
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full">
          <svg viewBox="0 0 24 32" className="h-11 w-9 drop-shadow" aria-hidden="true">
            <path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 20 12 20s12-11 12-20C24 5.4 18.6 0 12 0Z" fill="#141414" />
            <circle cx="12" cy="12" r="4.5" fill="#d8bd8a" />
          </svg>
        </div>
        <p className="absolute inset-x-3 bottom-3 rounded-xl bg-white/90 px-3 py-2 text-xs text-humo">En la app real aquí sale el mapa de Google con Ikigai.</p>
      </div>
    );
  }
  const llave = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY;
  const q = lat != null && lng != null ? `${lat},${lng}` : texto;
  const src = llave
    ? `https://www.google.com/maps/embed/v1/place?key=${llave}&q=${encodeURIComponent(q)}&zoom=16&language=es`
    : `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=16&hl=es&output=embed`;
  return (
    <iframe
      src={src}
      title="Mapa de Ikigai"
      loading="lazy"
      referrerPolicy="no-referrer-when-downgrade"
      className="h-56 w-full rounded-3xl border-0 ring-1 ring-arena"
    />
  );
}
