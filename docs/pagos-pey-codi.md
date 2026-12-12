# Pagos con Pey/CoDi — Apartados

> **Estado actual.** Este documento describe los pagos como están en `main`
> (verificado contra el código), no una propuesta. El flujo completo de una
> reserva está en [`flujo-reserva.md`](flujo-reserva.md) (§4–§5) y la
> arquitectura general en [`arquitectura.md`](arquitectura.md).

## 1. El modelo: el dinero nunca pasa por Apartados

Cada negocio registra su CLABE una vez en Pey y cada QR se crea con el
`bankAccountId` de ese negocio. CoDi no cobra comisión y el anticipo cae
directo en la cuenta del negocio, sin pasar por Apartados. La única API key
de Pey que existe es la de Apartados; lo que cambia por negocio es la
cuenta destino del cobro, no la llave.

Sin cuenta bancaria activa no hay citas (issue #46): `POST /bookings`
rechaza la creación en ambas vías (reserva pública y cita manual del
negocio) con **403 `payment_account_not_configured`**, y
`GET /availability` responde el mismo 403 para que la página pública
avise en vez de mostrar el formulario. El anticipo no tendría a dónde
caer, así que la cita no existe. La respuesta de `POST /payments` sigue
marcando `bankAccountStatus` (`"active"` con cuenta activa) para las
citas que ya existían.

## 2. Cuenta bancaria del negocio

### Registrarla

`POST /businesses/:slug/bank-account`
(`apps/api/src/routes/bank-accounts.ts`, solo el dueño: sesión + propiedad).
El cuerpo se valida con `registerBankAccountSchema`
(`packages/shared/src/schemas.ts`):

| Campo | Reglas |
| --- | --- |
| `alias` | Nombre corto para identificar la cuenta (1–255 caracteres) |
| `name` | Nombre legal del titular, persona o razón social (1–255) |
| `clabe` | 18 dígitos, con dígito verificador válido (algoritmo 3-7-1, `isValidClabe` en `packages/shared/src/schemas.ts`; la web lo duplica en `apps/web/components/bank-account-section.tsx`) |
| `entity` | `BUSINESS` (persona moral) o `PERSON` (persona física) |
| `taxId` | Opcional: RFC de 12 caracteres (moral) o 13 (física) |

La ruta llama a `registerBankAccount` (`packages/pey/src/client.ts`,
`POST https://api.pey.mx/bank-account`, timeout 30 s por defecto,
`PEY_BANK_ACCOUNT_TIMEOUT_MS`) y responde **201** con la vista segura de
la cuenta. Errores: Pey 400 (datos que Pey rechaza, p. ej. banco sin CoDi
habilitado) → **400 `pey_bank_account_invalid`**; cualquier otro fallo de
Pey → **503 `pey_bank_account_error`**. El error de Pey nunca trae la
CLABE: solo estado + mensaje.

### Qué se guarda (y qué no)

En `PeyBankAccount` (`packages/db/schema.prisma`) solo se guardan:

- `peyBankAccountId`: el id (ULID) que devuelve Pey; es el `bankAccountId`
  que va en el QR.
- `alias`, `status`, `holderName` (el `name` que se mandó), `clabeLast4`
  (últimos 4 dígitos, solo para mostrar) y `errorMessage` (solo en `ERROR`).

**La CLABE completa se manda una sola vez a Pey y NUNCA se guarda en
Apartados ni se devuelve en ninguna respuesta.** La vista que devuelve la
API (`bankAccountView`) solo trae `alias`, `status`, `holderName`,
`clabeLast4` y `errorMessage`. Ni siquiera el id interno de Pey se expone:
el negocio no lo necesita, el QR lo crea la API.

### Estados y refresco al leer

| Estado | Significado |
| --- | --- |
| `PENDING` | Recibido por Pey, aún no enviado a Banxico |
| `PROCESSING` | En validación con Banxico |
| `ACTIVE` | Puede recibir pagos: los QR ya se crean con su `bankAccountId` |
| `ERROR` | Registro rechazado (ver `errorMessage`) |

`GET /businesses/:slug/bank-account` (mismo archivo, solo el dueño)
devuelve el estado guardado. Si no es final (`PENDING`/`PROCESSING`), lo
refresca en Pey al leer (`GET /bank-account/{id}`) y guarda el cambio
(`refreshBankAccount`, `apps/api/src/services/payment-account.ts`). El
mismo refresco corre al verificar si el negocio puede recibir citas
(`hasActivePaymentAccount`): una cuenta que Banxico ya activó no sigue
bloqueando solo porque el dueño no ha abierto su página. No hay webhooks
de Pey para cuentas: el OpenAPI de Pey no los define. Si Pey no responde
al refrescar, se sirve el estado guardado, sin 500.

Pey no publica un plazo oficial de validación con Banxico, así que la web
dice "en validación con Banxico" sin número de días. Una guía comunitaria
de integración menciona ~5 días hábiles como referencia, no como regla.

### Dónde se registra en la web

- Paso saltable de `/onboarding` ("Cuenta de pagos"): se puede conectar
  después, pero sin cuenta activa el negocio no recibe citas.
- Sección "Cuenta de pagos" en Gestionar negocio
  (`/negocio/[slug]/ajustes`)
  (`apps/web/components/bank-account-section.tsx`).
- Estado resumido en `/dashboard`, desde `GET /auth/me`
  (`paymentAccountStatus`: `"none"` sin conectar, `"pending"` en
  validación, `"active"` recibe directo, `"error"` registro rechazado).

## 3. Crear el QR

`POST /payments` (`apps/api/src/routes/payments.ts`, flujo completo en
[`flujo-reserva.md`](flujo-reserva.md) §4). Recibe `appointmentId` y un
`amount` opcional (para la prueba técnica de $0.01 MXN: Pey no tiene
sandbox). Sin `amount`, cobra el anticipo de la cita, con el descuento de
lealtad si aplica (ver [`clientes-lealtad.md`](clientes-lealtad.md) §6).
Responde **201** con la cita, el QR, `qrPayload`, la recompensa aplicada
(`reward`) y `bankAccountStatus`.

La API valida el cobro con `createChargeSchema`
(`packages/shared/src/schemas.ts`): `amount` positivo, `concept`
(`Anticipo cita <startAt>`), `expiration: 600` (el QR expira en 10 min) y
`numRef` (la referencia numérica de 7 dígitos de la cita).

El QR se crea en Pey con `createPeyQr` (`packages/pey/src/client.ts`,
`POST https://api.pey.mx/codi/qr`, responde 201). La respuesta de Pey no
tiene una forma documentada fija: se devuelve el JSON tal cual y la web
muestra el campo que traiga (`qr`, `qrText`, `qr_text`, `image` o `url`)
vía `extractQrPayload`; el QR se dibuja como imagen escaneable con
`react-qr-code` (`apps/web/components/qr-code.tsx`).

### Tiempos

Pey tarda ~3 min en responder en pruebas reales, así que el timeout es de
**240 s** por defecto (`PEY_TIMEOUT_MS`). Un timeout corto rompería la
creación del QR siempre. Si se agota, la API responde **503
`pey_timeout`** con la cita: el hold sobrevive y la web ofrece "Reintentar
pago". Otro fallo de Pey → **503 `pey_error`**. Si el hold venció mientras
Pey respondía, la respuesta es **409 `hold_expired`** y no se muestra un QR
de una hora ya liberada. El reintento genera un segundo QR con el mismo
`numRef` si el cliente perdió la conexión justo cuando el primero ya se
había creado en Pey.

## 4. El webhook de Pey

`POST /webhooks/pey` (`apps/api/src/routes/webhooks/pey.ts`, URL pública
`https://apartados-api.onrender.com/webhooks/pey`).

### El secreto

Pey usa Standard Webhooks. El secreto (prefijo `whsec_`) se crea una vez
en `portal.pey.mx > Desarrollador > API Keys > Apartados > Configuración`,
poniendo la URL del webhook; se muestra una sola vez al crearlo y se guarda
en `PEY_WEBHOOK_SECRET` (en Render, nunca en el repo). Sin secreto
configurado, el webhook no se puede verificar: la verificación falla
cerrado y el pago no se confirma.

### Verificación

La lógica está en `packages/pey/src/verify.ts`. Cabeceras:

- `webhook-id`: clave de idempotencia.
- `webhook-timestamp`: unix seconds al enviar.
- `webhook-signature`: una o varias firmas separadas por espacio, cada una
  `v1,<firma en base64>`.

El contenido firmado es `"<webhook-id>.<webhook-timestamp>.<cuerpo crudo>"`
y la clave es el secreto sin el prefijo `whsec_`, decodificado de base64.
La firma es `base64(HMAC-SHA256(clave, contenido firmado))` y se compara
en tiempo constante. La verificación se hace sobre el **cuerpo crudo**
(`req.rawBody`, guardado antes de parsear en `apps/api/src/index.ts`),
nunca sobre el JSON re-serializado. Tolerancia de 5 minutos contra replay.
Firma inválida o sin secreto → **401 `Firma inválida`**.

### Qué hace con el evento

El cuerpo se valida con `peyWebhookSchema`
(`packages/shared/src/schemas.ts`): `type`, `amount`, `numRef`,
`transactionId`, `codiQrId`, `datePaid` (unix seconds) y `concept`
opcionales. Solo el tipo `codi.qr.payment_received` se procesa; otros
tipos se ignoran con `{ ok: true, ignored: <type> }`.

1. Busca la cita por `numRef` (404 si no existe).
2. El `amount` del webhook debe ser igual al anticipo de la cita
   (`depositAmount`): si no, **400 `Monto distinto al anticipo`**.
3. Confirma la cita (`confirmAppointment` en
   `apps/api/src/services/confirm.ts`): marca el pago como `paid` con su
   `transactionId` y `datePaid`, pasa la cita de `hold` a `confirmed` y
   confirma el evento en Google. Si la cita trae `discountAmount`, registra
   la `LoyaltyRedemption` y el progreso del cliente se reinicia.
4. Es **idempotente**: si el webhook llega duplicado y la cita ya está
   confirmada, no se vuelve a tocar Google ni se duplica nada.

Si Google falla al confirmar (token caducado), el pago **sí queda
registrado**: la cita se confirma igual en base de datos y la respuesta es
200 con `calendar: "auth-expired"`. No se contesta 500, porque Pey
reintentaría el webhook y fallaría igual hasta agotar sus reintentos, y el
cliente pagado se quedaría sin cita.

## 5. Qué pasa si algo falla

| Situación | Respuesta | Qué pasa con la cita |
| --- | --- | --- |
| Pey tarda más de 240 s | 503 `pey_timeout` | Sigue en `hold`; se puede reintentar |
| Pey devuelve error | 503 `pey_error` | Sigue en `hold`; se puede reintentar |
| El hold venció mientras se generaba el QR | 409 `hold_expired` | Ya está `released`; hay que apartar otra hora |
| El cliente paga tarde (hold ya vencido) | No se puede pagar esa cita | El hueco se liberó solo a los 10 min |
| Webhook con firma inválida | 401 | El pago no se confirma |
| Webhook con monto distinto al anticipo | 400 | No se confirma; queda en `hold` hasta vencer |
| Google sin token al confirmar | 200 `calendar: "auth-expired"` | Cita confirmada y pagada; el evento queda en espera y el negocio debe reconectar su calendario |

## 6. Lo que todavía no está

- **La API key de Apartados no tiene CoDi habilitado** (error 400
  `INVALID_STATE` al crear el QR en pruebas reales). El desbloqueo es
  activar CoDi en la cuenta BBVA del dueño (app BBVA: Operaciones QR+CoDi
  → Registrar → código SMS de Banxico) y revisar después el estado de la
  cuenta vinculada en `portal.pey.mx`. Sin esto no hay QR real que probar.
- **El secreto del webhook aún no existe**: se crea en el portal cuando
  CoDi esté activo.
- **Pey no tiene sandbox**: las pruebas son en producción, con montos
  pequeños ($0.01 MXN).
