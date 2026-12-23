import type { Metadata, Viewport } from "next";
import { Bebas_Neue, Cormorant_Garamond, Gotu, Josefin_Sans, Jost, Montserrat } from "next/font/google";
import { Avisos } from "@/components/avisos";
import "./globals.css";

const cuerpo = Montserrat({ variable: "--font-cuerpo", subsets: ["latin"] });
const titulo = Bebas_Neue({ variable: "--font-titulo-ikigai", subsets: ["latin"], weight: "400" });
const logo = Josefin_Sans({ variable: "--font-logo-ikigai", subsets: ["latin"], weight: ["200", "300"] });
// App del cliente: títulos con trazo de pincel japonés y texto geométrico como el del logo
const tituloCliente = Gotu({ variable: "--font-titulo-cliente", subsets: ["latin"], weight: "400" });
const platoCliente = Cormorant_Garamond({ variable: "--font-plato-cliente", subsets: ["latin"], weight: ["600", "700"] });
const cuerpoCliente = Jost({ variable: "--font-cuerpo-cliente", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Ikigai Fusion Food",
  description: "Pide tu sushi favorito de Ikigai Fusion Food a domicilio.",
  icons: { icon: "/icono.svg", apple: "/icono-192.png" },
};

export const viewport: Viewport = {
  themeColor: "#141414",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${cuerpo.variable} ${titulo.variable} ${logo.variable} ${tituloCliente.variable} ${cuerpoCliente.variable} ${platoCliente.variable} h-full antialiased`}>
      <body className="min-h-full">
        {children}
        <Avisos />
      </body>
    </html>
  );
}
