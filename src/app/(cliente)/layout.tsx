import type { Metadata } from "next";
import { MarcoCliente } from "@/components/cliente/marco";
import { ProveedorCliente } from "@/components/cliente/proveedor";

export const metadata: Metadata = {
  title: "Ikigai Fusion Food · Pide a domicilio",
  manifest: "/manifest-cliente.webmanifest",
  appleWebApp: { capable: true, title: "Ikigai", statusBarStyle: "black-translucent" },
};

export default function LayoutCliente({ children }: { children: React.ReactNode }) {
  return (
    <ProveedorCliente>
      <MarcoCliente>{children}</MarcoCliente>
    </ProveedorCliente>
  );
}
