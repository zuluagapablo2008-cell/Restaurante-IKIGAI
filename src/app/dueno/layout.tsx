import type { Metadata } from "next";
import { CascaronDueno } from "@/components/dueno/cascaron";

export const metadata: Metadata = {
  title: "Ikigai · Dueño",
  manifest: "/manifest-dueno.webmanifest",
  robots: { index: false, follow: false },
};

export default function LayoutDueno({ children }: { children: React.ReactNode }) {
  return <CascaronDueno>{children}</CascaronDueno>;
}
