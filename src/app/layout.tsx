import type { Metadata, Viewport } from "next";
import { Bebas_Neue, Josefin_Sans, Montserrat } from "next/font/google";
import { Avisos } from "@/components/avisos";
import "./globals.css";

const cuerpo = Montserrat({ variable: "--font-cuerpo", subsets: ["latin"] });
const titulo = Bebas_Neue({ variable: "--font-titulo-ikigai", subsets: ["latin"], weight: "400" });
const logo = Josefin_Sans({ variable: "--font-logo-ikigai", subsets: ["latin"], weight: ["200", "300"] });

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
    <html lang="es" className={`${cuerpo.variable} ${titulo.variable} ${logo.variable} h-full antialiased`}>
      <body className="min-h-full">
        {children}
        <Avisos />
      </body>
    </html>
  );
}
