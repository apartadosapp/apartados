---
title: Google Calendar
description: OAuth separado, tokens cifrados, refresh, sincronización y errores de calendario.
---

# Google Calendar

> **Estado actual.** Este documento describe la integración con Google
> Calendar como está en el código actual (verificado contra el código), no una
> propuesta. La arquitectura general está en
> [Arquitectura](01-arquitectura.md) (§5–§6) y el flujo completo de una
> reserva en [Flujo de reserva](02-flujo-de-reserva.md).

## 1. Dos pasos separados, a propósito

El calendario del negocio es su agenda de siempre y la fuente de verdad de
la disponibilidad, pero el login y el calendario son dos permisos
distintos y se piden por separado (mínimo privilegio):

| Paso | Scopes | Flujo |
| --- | --- | --- |
| Entrar con Google (dueño o cliente) | Solo `openid`, `email`, `profile` | `GET /auth/google` → `GET /auth/google/callback` |
| Conectar el calendario (solo el dueño) | `calendar.freebusy` + `calendar.events.owned` | `GET /google/auth` → `GET /google/callback` |

El login nunca pide scopes de calendario, y conectar el calendario nunca
pide identidad de más: cada flujo usa su propio cliente de callback y sus
propias redirect URIs (`AUTH_GOOGLE_REDIRECT_URI` para login,
`GOOGLE_REDIRECT_URI` para calendario, ambas registradas en el cliente
OAuth "Apartados Web" de Google Cloud). No se pide el ámbito amplio
`calendar`: es sensible y requiere revisión.

## 2. Conectar el calendario

### Iniciar: `GET /google/auth`

(`apps/api/src/routes/google.ts`, solo el dueño del negocio: 401 sin
sesión, 403 si no es suyo). El `state` es un payload firmado (HMAC) con
`{ slug, userId, nonce, redirect, exp }`, de un solo uso, 10 minutos, y se
compara con la cookie `httpOnly` `oauth_state`. El `redirect` al que vuelve
la web tras conectar es `/negocio/<slug>` por defecto (o el `redirect`
pedido si es seguro). La URL de autorización se construye con
`buildGoogleAuthUrl` (`packages/google-calendar/src/oauth.ts`) con
`access_type: "offline"` (para guardar refresh token) y `prompt:
"consent"`.

### Callback: `GET /google/callback`

1. Verifica el `state` firmado y que coincida con la cookie: si es
   inválido, manipulado, expirado o distinto, responde **400** sin
   redirect (posible CSRF).
2. Si el negocio cambió de dueño entre el inicio y el callback, responde
   **403** ("Este negocio no es tuyo").
3. Intercambia el `code` por tokens (`exchangeGoogleCode`).
4. Cifra el refresh token y lo guarda junto al access token y el
   `calendarId` (`GOOGLE_TEST_CALENDAR_ID` o `"primary"` por defecto).
5. Termina con un **302 a la web** (`WEB_URL` + redirect, con
   `?calendar=connected` o `?calendar=error`). Solo como fallback, si no
   hay `WEB_URL` configurada, responde JSON.

El botón para conectar vive en Negocio (`/negocio/[slug]/ajustes`) y el
resumen también ofrece el acceso cuando falta conectar.

## 3. Cómo se guardan los tokens

El access token dura 1 hora y puede ir en claro. El refresh token (larga
vida: equivale a acceso permanente al calendario) **nunca va en claro,
nunca en logs y nunca en respuestas de la API**. Se cifra en reposo con
AES-256-GCM (`apps/api/src/services/token-crypto.ts`):

- Clave: `GOOGLE_TOKEN_ENCRYPTION_KEY`, 32 bytes en base64, en env.
- Formato guardado: `"v1:" + base64url(iv 12B || tag 16B || ciphertext)`.
- Fail-closed: sin clave válida no se cifra ni se guarda nada; el callback
  falla a propósito en vez de guardar el refresh token en claro.
- Un valor guardado antes (en claro, sin prefijo `v1:`) o cifrado con otra
  clave se trata como ausente: el dueño reconecta el calendario y el token
  nuevo queda cifrado. No hay migración de datos.

> La clave de cifrado no debe cambiarse una vez fijada en Render: los
> refresh tokens ya cifrados dejarían de descifrarse.

Los tokens viven en `GoogleAccount` (`packages/db/schema.prisma`, 1:1 con
el negocio): `calendarId`, `accessToken` y `refreshToken` cifrado.

## 4. Refresh automático del access token

Google da access tokens de 1 hora: la primera llamada con un token caducado
da 401. `withGoogleAuthRetry` (`packages/google-calendar/src/auth-retry.ts`)
lo resuelve así:

1. Llama con el access token guardado.
2. Ante un 401, descifra el refresh token guardado, pide un access token
   nuevo (`refreshGoogleToken`), lo persiste (incluida la rotación del
   refresh token si Google devuelve uno nuevo) y **reintenta una sola vez**.
3. Si el refresh falla con `invalid_grant` (revocado o caducado), lanza
   `GoogleAuthExpiredError`. Un 401 en el reintento tampoco se vuelve a
   refrescar: evita bucles y dobles escrituras en Google.
4. Un fallo transitorio del endpoint de OAuth (timeout, red) se propaga
   como error: no se disfraza de "caducado".

El retry se aplica a freeBusy y a insert/patch/delete de eventos. Si el
refresh falla, la API responde **503 `google_auth_expired`** y la web
muestra el enlace para reconectar el calendario. El pago por webhook, en
cambio, sí se registra aunque Google falle (ver
[Flujo de reserva](02-flujo-de-reserva.md) §5 y
[Pagos con Pey y CoDi](03-pagos-pey-codi.md) §4).

## 5. El refresh token de 7 días y la reconexión manual

La pantalla de consentimiento de OAuth está en modo Testing, así que los
refresh tokens caducan a los **7 días** y el login de cliente también está
limitado a usuarios de prueba. Publicar la pantalla de consentimiento es
un paso pendiente para abrir el acceso general y evitar la reconexión
periódica del calendario.

Mientras tanto, la salida es **reconectar el calendario a mano** desde
Negocio: el token nuevo da otros 7 días. Si el token murió, la
disponibilidad y la confirmación de eventos pueden fallar con
503 `google_auth_expired` hasta que el dueño reconecte. El estado real del
token solo se comprueba al llamar a Google; “conectado” en la interfaz solo
indica que hay una conexión guardada.

## 6. Qué hace Apartados con el calendario

Código en `packages/google-calendar/src/`:

| Función | Qué hace |
| --- | --- |
| `getFreeBusy` (`freebusy.ts`) | Consulta los bloques ocupados del calendario para un rango; la disponibilidad quita esos huecos (respuesta con `google: "connected"`) |
| `createHoldEvent` (`events.ts`) | Crea el evento en espera cuando se aparta la hora |
| `confirmEvent` (`events.ts`) | Pasa el evento de en espera a confirmado al pagar |
| `deleteEvent` (`events.ts`) | Borra el evento al vencer el hold o al eliminar el negocio |

- Sin Google conectado, la única fuente de disponibilidad son las citas
  guardadas (respuesta con `google: "not-configured"`) y `googleEventId`
  queda en `null`. Esas citas no se pierden: la sincronización base de
  datos → Calendar (`apps/api/src/services/calendar-sync.ts`, issue #69)
  crea sus eventos en cuanto se pueda — al conectar o reconectar
  Calendar, al crear una cita nueva y al confirmarse un pago. Solo sube
  citas futuras confirmadas o en hold vigente, es idempotente (una cita
  con `googleEventId` no se vuelve a subir) y un fallo de Google deja la
  cita pendiente para el siguiente disparador sin tumbar la conexión ni
  la cita. Los borrados hechos a mano en Calendar no se reflejan en la
  base.
- **"Conectado ✓" solo significa que existe la fila `GoogleAccount`**:
  `GET /auth/me` devuelve `calendarConnected` como "hay access token y
  calendarId guardados" (`apps/api/src/routes/auth.ts`). No comprueba que
  el token siga vivo; eso solo se sabe cuando una llamada a Google da 401
  y el refresh no lo resuelve.
- Al eliminar un negocio, los eventos de sus citas se borran **best
  effort** antes de borrar la base: si Google falla (token caducado, evento
  ya borrado), el negocio se borra igual y los eventos que queden son una
  limitación conocida.

## 7. Tiempos y errores

- Timeout de Google: **30 s** por defecto (`GOOGLE_TIMEOUT_MS`).
- `GoogleApiError`: error de la API de Google con su status HTTP.
- `GoogleAuthExpiredError`: el refresh token no sirve (revocado o caducado
  a los 7 días) → el dueño debe reconectar el calendario.
