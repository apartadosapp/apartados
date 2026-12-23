// Service worker mínimo de Apartados.
//
// Su único trabajo es cumplir el requisito de instalabilidad de la
// PWA. A propósito NO guarda nada en caché: ni HTML (puede traer la
// sesión del negocio o del cliente), ni respuestas de la API, ni
// datos. Todo va a la red tal cual, así un despliegue nuevo se ve de
// inmediato y nadie se queda pegado en una versión vieja.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // Solo GET del mismo origen pasa por aquí; el resto (la API vive en
  // otro origen, los POST de reserva/pago, etc.) ni se toca.
  if (request.method !== "GET") return;
  if (new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    fetch(request).catch(() => {
      // Sin red y navegando: un aviso simple en vez del error del
      // navegador. No es una pantalla offline con datos viejos.
      if (request.mode === "navigate") {
        return new Response(
          "<!doctype html><html lang=\"es\"><head><meta charset=\"utf-8\">" +
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
            "<title>Apartados — sin conexión</title></head>" +
            "<body style=\"font-family: system-ui, sans-serif; background: #f8f7f2; " +
            "color: #3b2f2f; margin: 0; padding: 48px 24px; text-align: center;\">" +
            "<h1 style=\"font-size: 22px;\">Sin conexión</h1>" +
            "<p>Apartados necesita internet para mostrar tu agenda. " +
            "Revisa tu conexión y vuelve a intentarlo.</p></body></html>",
          { headers: { "Content-Type": "text/html; charset=utf-8" } },
        );
      }
      return Response.error();
    }),
  );
});
