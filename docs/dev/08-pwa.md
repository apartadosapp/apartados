---
title: PWA instalable
description: Manifest, iconos generados, service worker sin caché de datos y botón de instalación.
---

# PWA instalable

## Objetivo

Apartados puede instalarse desde el navegador como PWA. La instalada abre
en `/dashboard` en modo `standalone`; sin sesión, el flujo normal manda a
login.

## Manifest e iconos

- `apps/web/app/manifest.ts` genera `/manifest.webmanifest` con nombre,
  descripción en español, `lang: es`, `start_url: /dashboard`, `scope: /`,
  `display: standalone`, colores crema de marca y categorías.
- `apps/web/app/icons/[file]/route.tsx` genera los PNG con
  `ImageResponse` (`next/og`) desde el símbolo de marca: 192, 512,
  maskable 512 y apple-touch-icon 180. Así no se commitean binarios.
- `apps/web/app/layout.tsx` declara manifest, `themeColor`,
  `appleWebApp` y apple-touch-icon para todo el sitio.
- `apps/web/app/icon.svg` sigue siendo el favicon.

## Service worker

`apps/web/public/sw.js` se registra solo en producción desde
`apps/web/components/pwa-register.tsx`, con scope `/`.

Estrategia deliberada: **no cachea nada**.

- `install`: `skipWaiting()`.
- `activate`: `clients.claim()`.
- `fetch`: passthrough a red para GET del mismo origen; si la navegación
  falla sin conexión, responde un aviso simple en español.

No se cachea HTML autenticado, respuestas de API ni datos de negocio o
cliente. Esto cumple el requisito de instalabilidad sin riesgo de dejar a
nadie en una versión vieja tras un despliegue.

`apps/web/next.config.mjs` sirve `/sw.js` con `Cache-Control: no-cache` y
`Service-Worker-Allowed: /`.

## Sugerencia e instalación manual

Con manifest, iconos, service worker y HTTPS, Chrome/Android puede sugerir
la instalación por su cuenta.

Además, `apps/web/components/install-app.tsx` muestra una tarjeta discreta
**Instalar app** en Ajustes:

- Guarda el evento `beforeinstallprompt` y lo usa al tocar el botón.
- En iOS muestra la instrucción Compartir → Agregar a pantalla de inicio.
- Se oculta si ya está instalada (`display-mode: standalone` o
  `navigator.standalone`) o si el navegador no ofrece instalación.

No hay banners ni prompt automático al cargar.

## Verificación

Tras desplegar, comprobar:

1. `/manifest.webmanifest` responde JSON válido con tipo manifest.
2. Los iconos responden PNG del tamaño declarado.
3. `/sw.js` responde con headers anti-caché.
4. Chrome Android sugiere instalar y la instalada abre en dashboard o
   login según la sesión.
5. iOS permite Agregar a pantalla de inicio y abre en standalone.
