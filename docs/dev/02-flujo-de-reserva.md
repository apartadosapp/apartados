---
title: Flujo de reserva
description: Disponibilidad, holds, confirmación sin anticipo, QR de CoDi, webhook y expiración.
---

# Flujo de reserva

> **Estado actual.** Este documento describe el flujo como está en el código actual
> (verificado contra el código), no una propuesta. La arquitectura general
> (monorepo, paquetes, datos, despliegue) está en
> [Arquitectura](01-arquitectura.md).

## 1. El flujo en 4 pasos

```
Cliente                          API (Fastify)                 Pey / Google
  │                                  │                              │
  │  GET /availability               │                              │
  │ ────────────────────────────────►│  freeBusy / citas guardadas  │
  │  huecos libres                   │ ────────────────────────────►│ Google
  │ ◄────────────────────────────────│                              │
  │                                  │                              │
  │  POST /bookings                  │                              │
  │ ────────────────────────────────►│  crea hold + evento          │
  │  cita en espera (10 min)         │  en espera ────────────────►│ Google
  │ ◄────────────────────────────────│                              │
  │                                  │                              │
  │  POST /payments                  │                              │
  │ ────────────────────────────────►│  crea QR ──────────────────►│ Pey
  │  QR de CoDi ($50)                │                              │
  │ ◄────────────────────────────────│                              │
  │                                  │                              │
  │  paga con su app bancaria        │                              │
  │ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─│  webhook de pago ◄──────────│ Pey
  │                                  │  confirma cita + evento      │
  │  cita confirmada                 │ ────────────────────────────►│ Google
  │ ◄────────────────────────────────│                              │
```

Los pasos con anticipo corresponden a los endpoints
`GET /availability`, `POST /bookings`, `POST /payments` y
`POST /webhooks/pey` (código en `apps/api/src/routes/`). La confirmación
sin anticipo usa `POST /appointments/:id/confirm`.

### Servicios deshabilitados y confirmación sin anticipo

El modo de anticipo de cada servicio lo decide
`apps/api/src/services/deposit.ts`. Hay tres modos:

- **Con anticipo**: anticipo mayor a $0 y **cuenta de pagos activa**
  que puede generar el QR. Flujo de siempre: hold → QR → el webhook
  confirma.
- **Sin anticipo**: el servicio tiene anticipo $0. La cita se confirma
  sin pago, pero con un **botón explícito del cliente**: en la página
  pública al tocar "Confirmar cita", o en `/confirmar/[id]` para la
  cita manual (`POST /appointments/:id/confirm`). Entrar al link nunca
  confirma nada por sí solo; la cita manual nace en `hold` (60 min) y
  su evento de Google se confirma recién con el botón, diciendo "sin
  anticipo". La recompensa de fidelidad no se quema: el descuento de
  anticipo no aplica cuando no hay anticipo.
- **Deshabilitado**: anticipo mayor a $0 sin forma de cobrarlo (sin
  cuenta de pagos conectada, en validación, rechazada, o Pey ya
  rechazó un QR por CoDi no habilitado). No se aceptan citas de ese
  servicio en ninguna superficie — reserva pública, cita manual y
  `POST /payments` responden `403 service_disabled` — porque confirmar
  sin cobro en silencio le haría perder al negocio el dinero de los
  adelantos. La página pública se lo dice al cliente y no ofrece
  huecos de ese servicio (los demás servicios siguen reservables); el
  dashboard alerta al dueño con cada servicio deshabilitado y su
  razón, con las acciones para resolverlo: conectar o activar la
  cuenta de pagos, o quitar el anticipo del servicio
  (`PATCH /businesses/:slug/services/:serviceId`). Cuando la cuenta se
  active, el servicio se habilita solo.

`/availability` trae `requiresDeposit`, `serviceDisabled` y
`disabledReason` (razón exacta para el dueño, mensaje claro para el
cliente) más la lista `services` con el estado de cada uno;
`GET /appointments/:id` trae lo mismo para la cita, más
`canConfirmWithoutDeposit` cuando espera el botón del cliente.

## 2. Paso 1 — Disponibilidad

`GET /availability?slug=barberia-demo&date=2026-12-12`
(`apps/api/src/routes/availability.ts`). Con `&serviceId=<id>` los
huecos son los de ese servicio (selector de Apartar y de la
página pública de reserva, que con más de un servicio deja elegir al
cliente y acepta `?servicio=<id>` en su URL para preseleccionar uno;
un id inexistente o de otro negocio responde 404); sin el parámetro
se ofrece el primer servicio habilitado.

- Los huecos son los **periodos del horario de servicio** del negocio
  (issue #47): inicios cada `slotMinutes` desde la apertura
  (`openMinutes`) cuyo tramo apartado cabe antes del cierre
  (`closeMinutes`), para el servicio elegido. Una cita aparta los periodos que cubre su
  duración: 40 min con periodos de 30 aparta dos periodos, y los
  traslapes se revisan contra ese tramo completo, no solo contra la
  duración real. Sin configurar, el horario es el histórico: periodos
  de 1 h de **10:00 a 18:00**. El negocio lo ajusta en
  `/negocio/[slug]/ajustes`, sección "Horario de servicio" (rango único para
  todos los días).
- **Con Google conectado**: se consulta `freeBusy` del calendario del negocio
  y se quitan los huecos ocupados (las citas guardadas también se quitan,
  cubre citas apartadas sin evento). La respuesta trae `google: "connected"`.
- **Sin Google conectado**: la única fuente son las citas guardadas. Un hueco
  con una cita en `hold` vigente o `confirmed` deja de ofrecerse; una cita
  `released`, `cancelled` o vencida vuelve a ofrecerse
  (`appointmentBlocksSlot` en `apps/api/src/services/hold.ts`). La respuesta
  trae `google: "not-configured"`.
- **Agenda privada**: si el negocio tiene `agendaVisibility: "private"` y quien
  pregunta no es el dueño, la respuesta es **403**
  `{"error": "Agenda privada…", "visibility": "private"}`. La reserva
  anónima desde la web queda bloqueada; solo el dueño (con sesión) puede
  reservar o crear citas manuales.

## 3. Paso 2 — Hold: la hora queda apartada 10 minutos

`POST /bookings` (`apps/api/src/routes/bookings.ts`,
`apps/api/src/services/hold.ts`).

1. Re-consulta la disponibilidad del hueco elegido (freeBusy si hay Google;
   si no, las citas guardadas). Si ya está ocupado, responde **409**
   `SLOT_TAKEN` antes de crear nada. La ruta de Google no se toca.
2. Crea el **evento en espera** en Google Calendar (`createHoldEvent` de
   `@apartados/google-calendar`). Si el negocio no tiene Google conectado,
   la cita se crea solo en base de datos y `googleEventId` queda en `null`.
3. Guarda la cita (`Appointment`) en estado `hold` con:
   - `numRef`: referencia numérica secuencial de Pey, de 7 dígitos (empieza
     en `1000001`). Es única por cita y es la que viaja en el QR.
   - `expiresAt`: creación + **10 min** para la reserva del cliente
     (`HOLD_MINUTES` en `packages/shared/src/constants.ts`), **60 min**
     cuando la cita la crea el negocio (flujo manual por WhatsApp).
   - `depositAmount`: el anticipo del servicio elegido.
4. Devuelve la cita. La web muestra "Tu hora está apartada" y pasa al pago.

### Reserva anónima vs manual

| | Anónima (cliente) | Manual (negocio) |
| --- | --- | --- |
| Quién la crea | Cualquier visitante en `/b/[slug]` | El dueño en `/negocio/[slug]/cita`, con sesión |
| Hold | 10 min | 60 min |
| Cliente | Solo nombre y teléfono sueltos | Solo nombre y teléfono sueltos |
| Cuenta | Sin `customerUserId` | Sin `customerUserId` |
| Compartir | — | Link `/confirmar/[appointmentId]` por WhatsApp |

La cita manual nace sin cuenta: el cliente la reclama después (ver §7).

## 4. Paso 3 — QR: el anticipo por CoDi

`POST /payments` (`apps/api/src/routes/payments.ts`).

1. Busca la cita. Si ya no está en `hold`, responde **409 `hold_expired`** y
   no se muestra ningún QR de una hora ya liberada.
2. Si quien paga trae sesión de cliente y la cita aún no tiene cuenta, **la
   vincula antes de generar el QR** (mismo efecto que reclamarla; el link de
   la cita ya es la credencial que autoriza pagarla). No se roba una cita ya
   reclamada por otro.
3. Calcula el monto: si el cliente tiene una recompensa de fidelidad
   aplicable en una campaña activa asignada a ese servicio (en la demo:
   una campaña aplicable), el QR sale por el monto con descuento y la
   cita guarda `discountAmount` + `loyaltyCampaignId`. Si aplican varias campañas
   se usa la de mayor descuento (todas tienen la misma prioridad). El
   canje NO se registra aquí: se registra al confirmar (ver §5), para no
   quemar la recompensa de un cliente que nunca paga.
4. Crea el QR en Pey (`createPeyQr` de `@apartados/pey`) con el `numRef` de
   la cita. Aquí la cuenta bancaria ya está **activa** (sin ella el servicio
   estaría deshabilitado, ver arriba), así que el QR se crea con su
   `bankAccountId` y el anticipo cae directo en su cuenta. El QR se genera
   como imagen escaneable en la web con `react-qr-code`.
5. Guarda el `Payment` en `pending` y devuelve el QR.

### Tiempos y errores

- Pey tarda ~3 min en responder: el timeout es de **240 s** por defecto
  (`PEY_TIMEOUT_MS`, `packages/pey/src/client.ts`). Si se agota, la API
  responde **503 `pey_timeout`** (o **`pey_error`** ante otro fallo de Pey)
  **con la cita**: el hold sobrevive y la web ofrece "Reintentar pago".
- El reintento genera un **segundo QR con el mismo `numRef`**: si el cliente
  perdió la conexión justo cuando el primer QR ya se había creado en Pey,
  quedan dos QR vivos con la misma referencia.
- El monto debe ser positivo (`createChargeSchema` en
  `packages/shared/src/schemas.ts`): un anticipo de $0 nunca genera QR; la
  confirmación sin anticipo va por el botón del cliente, no por un cobro.
- Si Pey rechaza el QR porque la cuenta no tiene CoDi habilitado, la API
  responde **503 `service_disabled`** con un mensaje claro para el cliente
  (no el error crudo de Pey), la cita **no** se confirma sin cobro y la
  cuenta queda marcada: el servicio se deshabilita y el dashboard alerta
  al dueño hasta que vuelva a conectar su cuenta de pagos.

## 5. Paso 4 — Confirmación: el webhook de Pey

`POST /webhooks/pey` (`apps/api/src/routes/webhooks/pey.ts`).

1. **Verificación**: Pey usa Standard Webhooks. La API verifica la firma
   sobre el **cuerpo crudo** (guardado en `req.rawBody` antes de parsear)
   con las cabeceras `webhook-id`, `webhook-timestamp` y
   `webhook-signature` (`v1,<base64>`). La lógica está en
   `packages/pey/src/verify.ts`. Sin secreto configurado (`PEY_WEBHOOK_SECRET`)
   el webhook no se puede verificar.
2. **Confirmación** (`apps/api/src/services/confirm.ts`, `confirmAppointment`):
   - Marca el `Payment` como `paid` con su `transactionId` y `datePaid`.
   - Pasa la cita de `hold` a **`confirmed`**.
   - Confirma el evento en Google (`confirmEvent`): el evento que nació "en
     espera" pasa a confirmado en el calendario del negocio.
   - Si la cita trae `discountAmount`, registra el `LoyaltyRedemption`
     contra la campaña de `loyaltyCampaignId` y el progreso de esa
     campaña se reinicia; las demás conservan el suyo.
   - Es **idempotente**: si el webhook llega duplicado y la cita ya está
     confirmada, no se vuelve a tocar Google ni se duplica nada.
3. Si Google falla al confirmar (p. ej. token caducado), el pago **sí queda
   registrado** y la respuesta es 200 con `calendar: "auth-expired"`: la cita
   está pagada pero el evento no se movió, y el negocio debe reconectar su
   calendario.

## 6. Expiración: a los 10 minutos se libera solo

`apps/api/src/services/release-expired.ts`, disparado de dos formas
(`apps/api/src/index.ts`):

- `POST /release-expired` (para llamarlo desde un cron externo).
- Un `setInterval` cada 60 s dentro del proceso de la API.

Por cada cita en `hold` con `expiresAt` pasado: borra el evento de Google
(`deleteEvent`) y pasa la cita a **`released`**. Ese hueco vuelve a ofrecerse
como libre en `/availability`. El cliente que pagó tarde ya no puede pagar
esa cita: `POST /payments` responde 409 `hold_expired`.

## 7. Estados de la cita y casos borde

### Estados (`Appointment.status`, texto libre en Prisma)

| Estado | Significado |
| --- | --- |
| `hold` | Apartada, esperando el pago (10 o 60 min) |
| `confirmed` | Confirmada, pagada o sin anticipo (`depositAmount` 0); el evento está confirmado en Google |
| `released` | Hold vencido sin pago; el hueco se liberó |
| `cancelled` | Cancelada |

`Payment.status` solo tiene `pending` y `paid`.

### Reclamar una cita manual

`POST /appointments/:id/claim` (`apps/api/src/routes/bookings.ts`): el
cliente guarda en su cuenta una cita que el negocio creó manual. Sesión
obligatoria, en `hold` o ya `confirmed` (la cita manual sin anticipo se
puede guardar antes o después de que el cliente la confirme con su botón). Responde 409 si la cita ya tiene otro dueño, si
el teléfono no coincide con el que registró el negocio ("esta cita es de otro
número", tolerante a `+52` y espacios) o si el dueño del negocio intenta
reclamar sus propias citas como cliente. Reclamar la propia cita dos veces es
idempotente. En `/confirmar`, sin sesión se muestra "Entrar con Google para
guardar esta cita en tu cuenta" (con `returnTo` a la misma cita). El reclamo
es opcional: sin reclamar, el pago sigue exactamente igual.

### Casos borde

- **El QR tarda (~3 min)**: timeout de 240 s + reintento en la web; el hold
  sobrevive al timeout.
- **Segundo QR con el mismo `numRef`**: reintentar el pago tras perder la
  conexión genera otro QR con la misma referencia (ver §4).
- **Google sin token**: si el access token expiró (1 h), `withGoogleAuthRetry`
  lo refresca solo con el refresh token guardado y reintenta una vez. Si el
  refresh también falla (p. ej. caducó a los 7 días por la pantalla de
  consentimiento en modo Testing), la API responde **503 `google_auth_expired`**
  y la web muestra el enlace para reconectar el calendario. El pago por
  webhook, en cambio, sí se registra aunque Google falle (ver §5).
- **Agenda privada**: `/availability` responde 403 al visitante anónimo y
  `/b/[slug]` no deja reservar. En privada, solo el dueño con sesión puede apartar.
- **Doble reserva sin Google**: aunque el negocio no tenga Google conectado,
  `createHold` rechaza el hueco ocupado con 409 y `/availability` filtra las
  citas guardadas (ver §2). Sin ese filtro, dos clientes podrían apartar la
  misma hora.
- **La web no inventa disponibilidad**: los huecos salen del calendario real
  del negocio (freeBusy) o de las citas guardadas; nunca de datos fijos.
