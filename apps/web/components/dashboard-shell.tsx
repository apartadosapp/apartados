// Shell persistente del dashboard: monta OwnerShell (sidebar) una
// sola vez desde el layout raíz para que navegar entre Resumen,
// Generar cita, Servicios, Fidelidad, Gestionar negocio y Ajustes
// solo cambie el contenido y la sidebar no se desmonte ni pierda su
// estado (colapso, negocio seleccionado). Las secciones viven en
// segmentos distintos (/dashboard y /negocio/[slug]/…), así que un
// layout.tsx anidado no las cubre todas; por eso el gate vive aquí,
// en el layout raíz, que Next.js conserva entre navegaciones del
// cliente. Fuera del dashboard renderiza los hijos tal cual, sin shell.
"use client";

import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import OwnerShell from "./owner-shell";

export default function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const inDashboard =
    pathname === "/dashboard" ||
    pathname.startsWith("/dashboard/") ||
    /^\/negocio\/[^/]+\/(cita|servicios|fidelidad|ajustes)$/.test(pathname);
  if (!inDashboard) return <>{children}</>;
  return <OwnerShell>{children}</OwnerShell>;
}
