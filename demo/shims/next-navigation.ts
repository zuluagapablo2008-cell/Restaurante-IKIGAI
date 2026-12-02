"use client";
import { useRuta } from "./enrutador";

export function usePathname() {
  return useRuta().ruta;
}
export function useParams<T extends Record<string, string>>() {
  return useRuta().params as T;
}
export function useRouter() {
  const r = useRuta();
  return {
    push: (ruta: string) => r.ir(ruta),
    replace: (ruta: string) => r.ir(ruta, true),
    back: () => r.atras(),
    refresh: () => {},
    prefetch: () => {},
  };
}
export function useSearchParams() {
  return new URLSearchParams();
}
