---
title: Arquitectura
description: Mapa del monorepo, aplicaciones, paquetes, rutas y reglas principales del sistema.
---

# Arquitectura

> **Estado actual.** Este documento describe el sistema como está en el
> código actual, no una propuesta. La autenticación está en
> [Autenticación](07-autenticación.md), el despliegue en
> [Despliegue](10-despliegue.md) y el flujo completo de una reserva en
> [Flujo de reserva](02-flujo-de-reserva.md).

## 1. Visión general

Apartados es un monorepo **Turborepo + pnpm + TypeScript**. Dos aplicaciones
y seis paquetes:

- `apps/web`: la parte pública (reserva, confirmación, dashboard del negocio,
  onboarding, cliente).
- `apps/api`: la fuente de verdad (citas, pagos, webhooks, Google Calendar).
- `packages/*`: código compartido entre ambas.

El producto permite apartar citas con o sin anticipo. Sin anticipo, el
cliente confirma con un botón explícito. Con anticipo, un QR de CoDi (Pey)
confirma la cita cuando llega el pago. En ambos casos la hora queda
bloqueada en Apartados y, si el negocio conectó Google Calendar, también en
su calendario. El dinero del anticipo no pasa por Apartados: el QR se crea
con la cuenta bancaria del negocio y CoDi deposita directo ahí.

## 2. Mapa del repo

```
apartados/
├── apps/
│   ├── web/                  # Next.js 15 + React 19, la parte pública
│   └── api/                  # Node + Fastify, la fuente de verdad
├── packages/
│   ├── shared/               # Tipos, esquemas Zod y constantes
│   ├── db/                   # Prisma + Supabase/Postgres
│   ├── pey/                  # Cliente de la API de Pey (CoDi) + verificación del webhook
│   ├── google-calendar/      # Cliente de Google Calendar (freeBusy, eventos, OAuth)
│   ├── ui/                   # Reservado, sin código todavía
│   └── config/               # Reservado, sin código todavía
├── docs/
│   ├── users/                # Ayuda para negocios y clientes (futura web)
│   └── dev/                  # Documentación técnica
├── design/                   # Diseño visual (export de Figma, mockup) — no es documentación técnica
├── render.yaml               # Blueprint de la API en Render
└── .env.example              # Todas las variables de entorno, con valores de ejemplo
```

`packages/ui` y `packages/config` existen en el árbol pero hoy solo tienen
su `package.json`: no hay código en ellos todavía.

## 3. Regla de oro: la web nunca toca Pey ni Google

La web **solo llama a la API**. No importa `@apartados/pey` ni
`@apartados/google-calendar` en ningún archivo de `apps/web` (verificado por
búsqueda en el código). Toda la comunicación va por `fetch` a la URL de la
API, que en cada página se resuelve así:

```ts
const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
```

Solo la API (`apps/api/src/index.ts`, comentario en la cabecera del archivo)
puede:

- crear la cita en espera (hold),
- generar el QR de Pey,
- verificar el webhook de Pey,
- mover el evento de Google de en espera a confirmado.

## 4. `apps/web`: Next.js y sus rutas

Aplicación Next.js (App Router). Rutas:

| Ruta | Qué es |
| --- | --- |
| `/` | Landing pública |
| `/b/[slug]` | Reserva pública de un negocio (elige servicio y hueco; confirma sin anticipo o paga el QR) |
| `/confirmar/[appointmentId]` | Confirmación de una cita (link que se comparte por WhatsApp); ahí se reclama la cita a una cuenta |
| `/dashboard` | Resumen del dueño, con sidebar y selector rápido de negocios (issue #49) |
| `/negocio/[slug]/cita` | Apartar: cita manual para un cliente |
| `/negocio/[slug]/servicios` | Servicios del negocio: tarjeta expandible por servicio (crear, editar, edición rápida, borrar) |
| `/negocio/[slug]/fidelidad` | Fidelidad del negocio: tarjeta expandible por campaña, asignada a uno o varios servicios |
| `/negocio/[slug]/ajustes` | Negocio: datos, visibilidad público/privado, horario, cuenta de pagos, enlace a Fidelidad |
| `/dashboard/ajustes` | Ajustes: cuenta y gestión de negocios |
| `/negocio/[slug]` | Ruta vieja: redirige a `/cita` (o a `/ajustes` al volver de Google Calendar) |
| `/onboarding` | Alta de negocio: datos y primer servicio, visibilidad, cuenta de pagos y calendario |
| `/cliente` | Tarjeta de fidelidad del cliente: progreso por campaña activa, recompensas, historial |
| `/login` | Entrar con Google |
| `/privacidad`, `/terminos` | Aviso de privacidad y términos |

Utilidades propias en `apps/web/lib/`: `api-error.ts` (normaliza los errores
del API a texto legible, incluidos los errores de validación Zod) y
`format-fecha.ts` (fecha de la cita en español, zona horaria del navegador).
El QR se dibuja con `react-qr-code` (componente
`apps/web/components/qr-code.tsx`).

## 5. `apps/api`: Fastify y sus rutas

Node + Fastify, corriendo como CommonJS bajo `tsx` (sin top-level await: el
`main()` es `async`). Escucha en `0.0.0.0` en `PORT ?? API_PORT ?? 3001`.
Punto de entrada: `apps/api/src/index.ts`.

### Configuración de red que importa

- **CORS** (`@fastify/cors`, `credentials: true`, orígenes de `CORS_ORIGINS`
  separados por coma; en prod `https://apartados.app,https://www.apartados.app`).
  Los métodos van explícitos (`GET, HEAD, PUT, PATCH, POST, DELETE`) porque
  el default del paquete es solo `GET,HEAD,POST` y el navegador bloqueaba el
  `PATCH` del toggle de visibilidad en el preflight.
- **Cuerpo crudo**: el parser de `application/json` guarda el cuerpo sin
  parsear en `req.rawBody` antes de hacer `JSON.parse`, porque la firma del
  webhook de Pey se verifica sobre el cuerpo crudo. Sin esto la firma nunca
  cuadra.
- **Salud**: `GET /health` responde `{"ok": true}`.

### Rutas (un módulo por archivo en `apps/api/src/routes/`)

| Módulo | Endpoints principales |
| --- | --- |
| `auth.ts` | `GET /auth/google` (login, con `mode=client\|owner` en el estado firmado), `GET /auth/google/callback`, `GET /auth/me`, `PATCH /auth/me` (teléfono del cliente), `POST /auth/logout` |
| `availability.ts` | `GET /availability?slug&date&serviceId?` |
| `bookings.ts` | `POST /bookings`, `GET /appointments/:id`, `POST /appointments/:id/claim` |
| `businesses.ts` | `GET /businesses/:slug`, `POST /businesses`, `PATCH /businesses/:slug`, `DELETE /businesses/:slug`, y servicios del dueño: `GET`/`POST /businesses/:slug/services`, `PATCH`/`DELETE /businesses/:slug/services/:serviceId` |
| `bank-accounts.ts` | `POST /businesses/:slug/bank-account`, `GET /businesses/:slug/bank-account` |
| `payments.ts` | `POST /payments` |
| `loyalty.ts` | Campañas de fidelidad del dueño: `GET`/`POST /businesses/:slug/campaigns`, `PATCH`/`DELETE /businesses/:slug/campaigns/:campaignId` |
| `cliente.ts` | `GET /cliente/citas` |
| `google.ts` | `GET /google/auth`, `GET /google/callback` (conectar el calendario) |
| `webhooks/pey.ts` | `POST /webhooks/pey` |

Además, en `index.ts`: `POST /release-expired` (libera holds vencidos, para
cron) y un `setInterval` cada 60 s que hace lo mismo dentro del proceso.

### Servicios (`apps/api/src/services/`)

| Servicio | Responsabilidad |
| --- | --- |
| `hold.ts` | Crea el hold: re-consulta disponibilidad, crea el evento en espera en Google, guarda la cita |
| `confirm.ts` | Confirma una cita pagada: actualiza la cita, confirma el evento de Google, registra la recompensa de lealtad |
| `release-expired.ts` | Libera holds vencidos: borra el evento de Google y pasa la cita a `released` |
| `loyalty.ts` | Progreso por campaña, recompensa aplicable (mayor descuento, misma prioridad) y registro del canje al confirmar |
| `google-auth.ts` | Resuelve el contexto de Google de un negocio (tokens descifrados) |
| `session.ts` | Sesiones opacas (ver §6, auth) |
| `oauth-state.ts` | Estado firmado (HMAC) para los flujos de OAuth |
| `token-crypto.ts` | Cifrado AES-256-GCM de los refresh tokens de Google |
| `demo-owner.ts` | Reclama `barberia-demo` al usuario cuyo `googleSub` coincide con `DEMO_OWNER_GOOGLE_SUB` |

### Autenticación y sesiones

Solo Google, sin contraseñas propias. Login con `openid/email/profile` y
conexión de Calendar aparte, con sus propios scopes (`calendar.freebusy` +
`calendar.events.owned`). Sesiones opacas de 256 bits: el hash SHA-256 se
guarda en base de datos y el valor va en una cookie `httpOnly` (30 días con
deslizamiento, 90 días máximo). Cada endpoint de negocio verifica sesión +
propiedad en Fastify; esconder un botón en la web no protege nada.

El modelo de datos de auth y el diseño original están en
[Autenticación](07-autenticación.md).

## 6. Paquetes

### `packages/shared` — tipos, esquemas y constantes

Exporta tres módulos (`packages/shared/src/index.ts`):

- `types.ts`: tipos compartidos web/API.
- `schemas.ts`: esquemas Zod (p. ej. `createChargeSchema` exige monto positivo,
  por eso un anticipo gratis de $0 no puede pasar por `POST /payments`).
- `constants.ts`: `HOLD_MINUTES = 10` (el hold del cliente) y
  `EXPIRATION = 600` segundos, entre otros.

### `packages/db` — Prisma + Supabase/Postgres

Paquete `@apartados/db` (Prisma 5). El esquema vivo es
`packages/db/schema.prisma`; `packages/db/prisma/schema.prisma` es una copia
sincronizada que vive junto a las migraciones (`packages/db/prisma/migrations/`),
porque Prisma busca `./migrations` junto al esquema que se le pasa. Los dos
archivos deben mantenerse byte-idénticos.

Hay **dos stores** en la API (`apps/api/src/store.ts` y
`apps/api/src/store-prisma.ts`, misma interfaz `AppointmentStore`):

- Con `DATABASE_URL`: Prisma + Supabase/Postgres; los datos sobreviven a
  reinicios y redeploys. El seed crea el negocio demo (ver §7).
- Sin `DATABASE_URL`: store en memoria (solo para desarrollo local).

Los 11 modelos están en la sección 7.

### `packages/pey` — cliente de Pey (CoDi)

- `client.ts`: `createPeyQr` (crea el QR con `bankAccountId` opcional),
  `extractQrPayload`, `registerBankAccount` (`POST /bank-account`) y
  `getBankAccount` (`GET /bank-account/{id}`).
- `verify.ts`: verificación del webhook con **Standard Webhooks**: cabeceras
  `webhook-id`, `webhook-timestamp` y `webhook-signature` (`v1,<base64>`)
  sobre el cuerpo crudo.
- Timeout por defecto de 240 s (`PEY_TIMEOUT_MS`): el QR de Pey tarda ~3 min
  en responder. El de cuenta bancaria tiene su propio timeout
  (`PEY_BANK_ACCOUNT_TIMEOUT_MS`).

### `packages/google-calendar` — cliente de Google Calendar

- `freebusy.ts`: `getFreeBusy`, `overlaps`.
- `events.ts`: `createHoldEvent`, `confirmEvent`, `deleteEvent`.
- `oauth.ts`: `buildGoogleAuthUrl`, `exchangeGoogleCode`,
  `refreshGoogleToken`.
- `auth-retry.ts`: `withGoogleAuthRetry`: ante un 401, descifra el refresh
  token guardado, pide un access token nuevo, lo persiste y reintenta una
  vez. Si el refresh falla, el llamador recibe el error y la API responde
  503 `google_auth_expired`.
- `timeout.ts`: timeout de Google, 30 s por defecto (`GOOGLE_TIMEOUT_MS`).

## 7. Datos: los 11 modelos de Prisma

Esquema en `packages/db/schema.prisma` (ver §6 para la copia junto a las
migraciones).

| Modelo | Qué guarda |
| --- | --- |
| `User` | Identidad por `googleSub` (único), nombre, email, `phone` (cliente) |
| `Session` | Sesiones opacas: hash SHA-256 + expiración |
| `Business` | Negocio: `slug`, nombre, `agendaVisibility` (`public\|private`), horario (`openMinutes`, `closeMinutes`, `slotMinutes`), `ownerId` |
| `Service` | Servicio de un negocio: nombre, `description`, `durationMin`, `depositAmount` |
| `Appointment` | Cita: `status` (`hold\|confirmed\|released\|cancelled`), `startAt`/`endAt`, `numRef` (único, máx. 7 dígitos), `googleEventId`, `peyQrId`, `customerName`/`customerPhone`, `customerUserId` (null = sin cuenta), `discountAmount`, `loyaltyCampaignId`, `expiresAt` |
| `Payment` | Pago: `status` (`pending\|paid`), `amount`, `numRef` (= `Appointment.numRef`), `transactionId`, `codiQrId`, `datePaid` |
| `GoogleAccount` | Tokens de Google del negocio (access token + refresh token cifrado) y `calendarId` |
| `PeyBankAccount` | Cuenta de pagos del negocio: solo `peyBankAccountId`, alias, estado, titular, últimos 4 de la CLABE. **La CLABE completa nunca se guarda** |
| `LoyaltyCampaign` | Campaña de fidelidad: varias por negocio, nombre, visitas requeridas, tipo de recompensa, %, activa/pausada |
| `LoyaltyCampaignService` | Asignación muchos a muchos entre campañas y servicios |
| `LoyaltyRedemption` | Canje de recompensa al confirmar una cita con descuento |

El seed (en `store-prisma.ts` y `store.ts`) crea el negocio demo
**barberia-demo** con su servicio inicial y su campaña demo de fidelidad.
Los servicios y anticipos visibles en producción pueden diferir del seed
porque el negocio demo se administra como un negocio real.

## 8. Despliegue

| Pieza | Dónde | Detalle |
| --- | --- | --- |
| Web | Vercel (proyecto `apartados`, raíz `apps/web`) | Dominio `https://apartados.app` (el apex redirige a `www`) |
| API | Render, plan gratis (región Oregón) | Servicio `apartados-api`, `render.yaml` es el Blueprint; duerme tras 15 min sin uso y tarda ~1 min en despertar |
| Base de datos | Supabase, Postgres gratis (región us-east-1) | Conexión por session pooler; la API necesita `?connect_timeout=30&sslmode=require` en la URL |

Las variables de entorno están todas en `.env.example` (Pey, Google, `WEB_URL`,
`CORS_ORIGINS`, `DATABASE_URL`, `DEMO_OWNER_GOOGLE_SUB`,
`GOOGLE_TOKEN_ENCRYPTION_KEY`, etc.). Los secretos viven en el dashboard de
Render, nunca en el repo. La guía paso a paso está en
[Despliegue](10-despliegue.md).

> Nota: `GOOGLE_TOKEN_ENCRYPTION_KEY` no debe cambiarse una vez fijada en
> Render: los refresh tokens ya cifrados dejarían de descifrarse.
