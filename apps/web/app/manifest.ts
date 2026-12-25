import type { MetadataRoute } from "next";

// Manifest de la PWA: con esto (más iconos, service worker y HTTPS)
// el navegador sugiere instalar Apartados en el teléfono. Al abrirla
// instalada va al dashboard; sin sesión, el propio dashboard manda a
// /login, así que no hace falta una ruta de arranque especial.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Apartados",
    short_name: "Apartados",
    description:
      "Citas para tu negocio con anticipo: el anticipo que confirma la cita.",
    lang: "es",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f8f7f2",
    theme_color: "#f8f7f2",
    categories: ["business", "productivity"],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
