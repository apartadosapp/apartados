# Cuentas de clientes y lealtad — Apartados

> **Estado actual.** Este documento describe las cuentas de clientes y la
> lealtad como están en `main` (verificado contra el código), no una
> propuesta. La arquitectura general está en
> [`arquitectura.md`](arquitectura.md) y el flujo de reserva (incluido el
> descuento en el QR y el reclamo de citas) en
> [`flujo-reserva.md`](flujo-reserva.md) (§4–§5, §7).

## 1. Por qué existe

Antes de la lealtad v1, una cita solo guardaba nombre y teléfono sueltos:
el cliente no podía ver su historial, ni las promociones que le
aplicaban, ni cuánto le faltaba para una recompensa. La decisión (Axel,
2026-11-30) fue que el cliente se registre con Google, sin fricción:
**solo nombre y teléfono** (que normalmente ya vienen correctos de su
cuenta de Google), **sin foto de perfil ni nada más**. La primera reserva
sigue sin necesitar cuenta; la cuenta es para el cliente que vuelve.

## 2. Login de cliente con Google

El mismo OAuth del login de dueño, con un `mode` en el estado firmado
(`apps/api/src/routes/auth.ts`):

- `GET /auth/google?mode=client` guarda `mode=client` en el estado (HMAC,
  comparado con la cookie `oauth_state`, como el login normal).
- En el callback, sin `returnTo` pedido, un cliente va a **`/cliente`** y
  no a `/onboarding` (sin el `mode`, un cliente sin negocios caería por
  error en el onboarding).
- Scopes de login: solo `openid`, `email`, `profile`. Nada de calendario
  para el cliente.

No hay rol en `User`: la distinción cliente/dueño es derivada (dueño =
tiene negocios). Un mismo usuario puede ser cliente en un negocio y dueño
en otro.

> Ojo: `docs/auth-design.md` dice que "el cliente final NO tiene login.
> Nunca." Eso era el diseño original (nov 2026) y quedó desactualizado
> con la lealtad v1 (PR #38). Este documento describe el estado actual.

## 3. Perfil: solo nombre y teléfono

Tras el primer login, si falta el teléfono, `/cliente` muestra la pantalla
para completarlo. `PATCH /auth/me` (`apps/api/src/routes/auth.ts`) actualiza
nombre y teléfono con `updateProfileSchema`
(`packages/shared/src/schemas.ts`): ambos opcionales, al menos uno, nombre
máx. 100 caracteres y teléfono máx. 20. Sin foto ni más datos.

El teléfono también sirve para prellenar la reserva y para el reclamo de
citas manuales (ver §7).

## 4. El dashboard del cliente: `/cliente`

`GET /cliente/citas` (`apps/api/src/routes/cliente.ts`, 401 sin sesión: la
web redirige a `/login?next=/cliente`). Devuelve al cliente agrupado por
negocio, **solo donde tiene historial**: las promos de negocios donde aún
no tiene visitas no se muestran en v1.

Cada tarjeta de negocio trae:

- `business`: id, slug, nombre.
- `campaigns`: una entrada por campaña **activa** del negocio, con su
  propio progreso: nombre, visitas requeridas, tipo de recompensa, %,
  `serviceNames` (servicios que cuentan), `visits` (confirmadas de esos
  servicios desde la última recompensa de esa campaña) y
  `rewardApplicable`. Sin campañas activas va vacía. Las pausadas no se
  muestran al cliente.
- `appointments`: su historial en ese negocio (fecha, estado, anticipo,
  nombre del servicio), más reciente primero.

Desde la tarjeta, la re-reserva es en un toque a `/b/[slug]` prellenada
con sus datos. **El negocio nunca ve el email del cliente**: en la vista
del negocio solo salen nombre, teléfono y visitas.

## 5. Campañas de fidelidad

Un negocio puede tener **varias campañas a la vez**; cada una se asigna a
**uno o varios servicios** y todas tienen la **misma prioridad** (no hay
orden ni campo de prioridad). Se gestionan solo siendo el dueño
(`apps/api/src/routes/loyalty.ts`):

- `GET /businesses/:slug/campaigns` — lista en orden de creación.
- `POST /businesses/:slug/campaigns` — crea (201).
- `PATCH /businesses/:slug/campaigns/:campaignId` — edición parcial (la
  completa de la tarjeta o la rápida de solo nombre).
- `DELETE /businesses/:slug/campaigns/:campaignId` — borra la campaña,
  sus redemptions y sus asignaciones; las citas conservan su
  `discountAmount` histórico.

El cuerpo se valida con `createCampaignSchema` / `updateCampaignSchema`
(`packages/shared/src/schemas.ts`):

| Campo | Reglas |
| --- | --- |
| `name` | Texto no vacío, máx. 100 caracteres |
| `visitsRequired` | Entero, 1–20 visitas confirmadas |
| `rewardPercent` | Entero, 1–90% de descuento sobre el anticipo |
| `active` | Opcional, `true` por defecto |
| `serviceIds` | Al menos un servicio, todos del propio negocio (un id ajeno o inexistente da el mismo 400, sin filtrar de quién es) |

El único tipo de recompensa es `deposit_percent` (% sobre el anticipo),
así que `rewardType` no se pide en el body: siempre es ese. Las campañas
viven en `LoyaltyCampaign` con la asignación en `LoyaltyCampaignService`
(`packages/db/schema.prisma`). Si se borran todos los servicios de una
campaña, queda sin asignaciones y no aplica a nada hasta reasignarla.

Fidelidad tiene su propia pestaña en el dashboard:
`/negocio/[slug]/fidelidad`, con una tarjeta expandible por campaña como
en Servicios. En Gestionar negocio solo queda el enlace a la pestaña. La
campaña demo sembrada en barberia-demo es **10% de descuento en el
anticipo tras 3 visitas** (`$50 → $45`), asignada a su servicio.

## 6. Cómo se aplica el descuento

La lógica está en `apps/api/src/services/loyalty.ts`:

1. **El progreso es derivado, sin contadores, y es por campaña**:
   visitas = citas `confirmed` del cliente en los **servicios asignados
   a esa campaña** desde **su** última recompensa usada (o todas, si
   nunca usó una). Una visita puede contar para varias campañas si
   comparten el servicio. La cita donde se usó la recompensa se creó
   antes que la redemption, así que no cuenta para el siguiente ciclo de
   esa campaña.
2. `getApplicableReward` busca candidatas entre las campañas activas
   asignadas al servicio de la cita, de tipo `deposit_percent`, con %
   mayor que 0 y meta alcanzada. Como todas tienen la misma prioridad,
   se aplica **una sola: la de mayor descuento efectivo**; en empate, la
   que pide menos visitas, luego la más antigua. El descuento es
   `Math.round(anticipo * % / 100)`; si redondea a $0 o el monto efectivo
   no sería positivo, no se aplica ni se quema nada. **Sin anticipo no
   hay recompensa que aplicar ni quemar.**
3. `POST /payments` aplica el descuento al QR (ver
   [`flujo-reserva.md`](flujo-reserva.md) §4): la respuesta trae `reward`
   (con `campaignId` y `campaignName`) y la cita guarda `discountAmount`
   + `loyaltyCampaignId`. **El canje NO se registra aquí**, para no quemar
   la recompensa de un cliente que nunca paga.
4. Al confirmar (webhook, ver
   [`pagos-pey-codi.md`](pagos-pey-codi.md) §4),
   `recordRedemptionForConfirmedAppointment` registra la
   `LoyaltyRedemption` contra la campaña guardada en la cita y el
   progreso **de esa campaña** se reinicia; las demás conservan el suyo.
   Es idempotente: si el webhook llega dos veces, la segunda no duplica
   nada (`appointmentId` único + chequeo previo). Citas viejas con
   descuento pero sin campaña guardada solo se atribuyen si el negocio
   tiene exactamente una campaña. El descuento lo absorbe el negocio,
   salvo que Apartados mismo haga una promoción.

Ejemplo de la demo: 3 visitas confirmadas → el QR del anticipo sale a
$45 en vez de $50; al pagar, se registra la redemption y el contador
vuelve a 0.

## 7. Citas reclamables

Una cita creada manual por el negocio nace sin cuenta (solo nombre y
teléfono sueltos). El cliente la guarda en su cuenta de dos formas (ver
[`flujo-reserva.md`](flujo-reserva.md) §7):

- **Botón en `/confirmar`**: `POST /appointments/:id/claim`
  (`apps/api/src/routes/bookings.ts`). Sesión obligatoria, solo en `hold`.
  Responde 409 si la cita ya tiene otro dueño, si el teléfono no coincide
  con el que registró el negocio ("esta cita es de otro número", tolerante
  a `+52` y espacios) o si el dueño del negocio intenta reclamar sus
  propias citas como cliente. Reclamar la propia cita dos veces es
  idempotente. Sin sesión, `/confirmar` muestra "Entrar con Google para
  guardar esta cita en tu cuenta" (con `returnTo` a la misma cita).
- **Al pagar con sesión**: `POST /payments` vincula la cita antes de
  generar el QR. Va antes del descuento: una cita recién vinculada ya
  puede tener recompensa aplicable. El reclamo es opcional: sin reclamar,
  el pago sigue exactamente igual.

## 8. Qué quedó fuera de v1

- **Anticipo gratis**: sin decidir. `createChargeSchema` exige monto
  positivo, así que $0 no puede pasar por `POST /payments`: necesitaría
  un endpoint aparte que confirmara directo.
- **% de descuento sobre el servicio**: el servicio se paga fuera de
  Apartados y no se puede verificar.
- **Puntos, varias campañas por negocio y promos visibles sin visitas
  previas**: fuera de alcance.
- **Vincular citas viejas por teléfono al registrarse**: no existe; la
  vía es el reclamo en `/confirmar` o al pagar con sesión.
- **Email del cliente para el negocio**: el negocio no lo ve.
