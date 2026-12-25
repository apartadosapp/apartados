import { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import DashboardShell from "../components/dashboard-shell";
import PwaRegister from "../components/pwa-register";

export const metadata: Metadata = {
  title: 'Apartados – El anticipo que confirma la cita',
  description:
    'Página de reserva para tu negocio, con servicios, Google Calendar y fidelidad: tus clientes apartan sin anticipo o aseguran su cita con un anticipo por CoDi.',
  openGraph: {
    title: 'Apartados – El anticipo que confirma la cita',
    description:
      'Página de reserva para tu negocio, con servicios, Google Calendar y fidelidad: tus clientes apartan sin anticipo o aseguran su cita con un anticipo por CoDi.',
    siteName: 'Apartados',
    locale: 'es_MX',
    type: 'website',
  },
  // PWA instalable: manifest (app/manifest.ts), icono de iOS y modo
  // app en Safari. El favicon sigue siendo app/icon.svg.
  manifest: '/manifest.webmanifest',
  icons: {
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: {
    capable: true,
    title: 'Apartados',
    statusBarStyle: 'default',
  },
}

export const viewport: Viewport = {
  // Crema de la marca: la barra del sistema se funde con el fondo.
  themeColor: '#f8f7f2',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: "24px" }}>
        <Analytics />
        <PwaRegister />
        {/* DashboardShell monta la sidebar del dashboard una sola vez
            (persistente entre secciones); fuera del dashboard no
            envuelve nada. */}
        <DashboardShell>{children}</DashboardShell>
      </body>
    </html>
  );
}
