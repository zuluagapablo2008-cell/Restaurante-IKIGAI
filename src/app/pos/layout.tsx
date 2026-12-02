import type { Metadata } from "next";
import { CascaronPOS } from "@/components/pos/cascaron";

export const metadata: Metadata = {
  title: "Ikigai · Restaurante",
  manifest: "/manifest-pos.webmanifest",
};

export default function LayoutPOS({ children }: { children: React.ReactNode }) {
  return <CascaronPOS>{children}</CascaronPOS>;
}
