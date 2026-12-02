"use client";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { useRuta } from "./enrutador";

export default function Link({
  href,
  children,
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode; prefetch?: boolean }) {
  const { ir } = useRuta();
  delete (props as Record<string, unknown>).prefetch;
  return (
    <a
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        ir(href);
      }}
      {...props}
    >
      {children}
    </a>
  );
}
