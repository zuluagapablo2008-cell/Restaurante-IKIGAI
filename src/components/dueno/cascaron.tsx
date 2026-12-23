"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AccesoPersonal, usePersonal } from "@/components/acceso-personal";
import { Logo } from "@/components/ui";
import { NOMBRE_ROL } from "@/lib/formato";
import { useTiempoReal } from "@/lib/hooks";

export function CascaronDueno({ children }: { children: ReactNode }) {
  return (
    <AccesoPersonal area="dueno" roles={["admin", "dueno"]} titulo="Panel del dueño">
      <Marco>{children}</Marco>
    </AccesoPersonal>
  );
}

function Marco({ children }: { children: ReactNode }) {
  const { supabase, perfil, salir, esDueno } = usePersonal();
  const ruta = usePathname();
  const [pendientes, setPendientes] = useState(0);

  const contar = useCallback(async () => {
    const { count } = await supabase.from("solicitudes").select("id", { count: "exact", head: true }).eq("estado", "pendiente");
    setPendientes(count ?? 0);
  }, [supabase]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    contar();
  }, [contar]);
  useTiempoReal(supabase, ["solicitudes"], contar);

  const enlaces = [
    { href: "/dueno", texto: "Inicio", icono: "M3 12l9-8 9 8M5 10v10h14V10" },
    { href: "/dueno/reportes", texto: "Reportes", icono: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
    { href: "/dueno/aprobaciones", texto: "Aprobar", icono: "M5 13l4 4L19 7", insignia: pendientes },
    { href: "/dueno/avisos", texto: "Avisos", icono: "M4 10v4h3l5 4V6L7 10H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" },
    { href: "/dueno/auditoria", texto: "Auditoría", icono: "M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z" },
    ...(esDueno
      ? [
          { href: "/dueno/personal", texto: "Personal", icono: "M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21c1-4 4-6 8-6s7 2 8 6" },
          { href: "/dueno/ajustes", texto: "Ajustes", icono: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12h2M3 12h2M12 3v2M12 19v2" },
        ]
      : []),
  ];

  const activo = (href: string) => (href === "/dueno" ? ruta === "/dueno" : ruta.startsWith(href));

  return (
    <div className="min-h-screen bg-marmol lg:flex">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-tinta p-4 text-white lg:flex">
        <div className="mb-8 mt-2">
          <Logo claro />
        </div>
        <nav className="flex-1 space-y-1">
          {enlaces.map((e) => (
            <Link
              key={e.href}
              href={e.href}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                activo(e.href) ? "bg-white text-tinta" : "text-white/75 hover:bg-white/10"
              }`}
            >
              <Icono d={e.icono} />
              {e.texto}
              {!!e.insignia && <span className="latido ml-auto rounded-full bg-alerta px-2 text-xs text-white">{e.insignia}</span>}
            </Link>
          ))}
        </nav>
        <div className="border-t border-white/10 pt-4 text-sm">
          <p className="font-semibold">{perfil.nombre}</p>
          <p className="text-xs text-white/60">{NOMBRE_ROL[perfil.rol]}</p>
          <button onClick={salir} className="mt-2 text-xs text-white/60 underline hover:text-white">
            Cerrar sesión
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1 pb-24 lg:pb-0">
        <header className="sticky top-0 z-20 flex items-center justify-between bg-tinta px-4 py-2.5 text-white lg:hidden">
          <Logo claro pequeno />
          <button onClick={salir} className="text-xs text-white/70">
            Salir
          </button>
        </header>
        {children}
      </div>

      <nav className="sin-barra fixed inset-x-0 bottom-0 z-30 flex overflow-x-auto border-t border-arena bg-white lg:hidden">
        {enlaces.map((e) => (
          <Link
            key={e.href}
            href={e.href}
            className={`relative flex min-w-[4.5rem] flex-1 flex-col items-center gap-0.5 px-2 py-2 text-[0.65rem] font-semibold ${
              activo(e.href) ? "text-tinta" : "text-humo"
            }`}
          >
            <Icono d={e.icono} />
            {e.texto}
            {!!e.insignia && (
              <span className="absolute right-3 top-1 rounded-full bg-alerta px-1.5 text-[0.6rem] text-white">{e.insignia}</span>
            )}
          </Link>
        ))}
      </nav>
    </div>
  );
}

function Icono({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
