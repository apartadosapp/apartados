import { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import DashboardShell from "../components/dashboard-shell";

export const metadata: Metadata = {
  title: 'Apartados – El anticipo que confirma la cita'
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: "24px" }}>
        <Analytics />
        {/* DashboardShell monta la sidebar del dashboard una sola vez
            (persistente entre secciones); fuera del dashboard no
            envuelve nada. */}
        <DashboardShell>{children}</DashboardShell>
      </body>
    </html>
  );
}
