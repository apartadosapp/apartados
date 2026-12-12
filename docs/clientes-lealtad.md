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
- `campaign`: la campaña activa del negocio (visitas requeridas, tipo de
  recompensa, %, activa) o `null`.
- `visits`: visitas confirmadas desde la última recompensa usada.
- `visitsRequired` y `rewardApplicable`: si ya puede usar la recompensa.
- `appointments`: su historial en ese negocio (fecha, estado, anticipo,
  nombre del servicio), más reciente primero.

Desde la tarjeta, la re-reserva es en un toque a `/b/[slug]` prellenada
con sus datos. **El negocio nunca ve el email del cliente**: en la vista
del negocio solo salen nombre, teléfono y visitas.

## 5. Campañas de fidelidad

Una campaña activa por negocio. `GET /businesses/:slug/campaign` y `POST
/businesses/:slug/campaign` (`apps/api/src/routes/loyalty.ts`, solo el
dueño; el POST responde 201). El cuerpo se valida con
`saveCampaignSchema` (`packages/shared/src/schemas.ts`):

| Campo | Reglas |
| --- | --- |
| `visitsRequired` | Entero, 1–20 visitas confirmadas |
| `rewardPercent` | Entero, 1–90% de descuento sobre el anticipo |
| `active` | Opcional, `true` por defecto |

En v1 el único tipo de recompensa es `deposit_percent` (% sobre el
anticipo), así que `rewardType` no se pide en el body: siempre es ese. La
campaña vive en `LoyaltyCampaign` (`packages/db/schema.prisma`, 1:1 con el
negocio).

La sección "Fidelidad" está en `/negocio/[slug]/ajustes`
(`apps/web/components/loyalty-section.tsx`). La campaña demo sembrada en
barberia-demo es **10% de descuento en el anticipo tras 3 visitas**
(`$50 → $45`).

## 6. Cómo se aplica el descuento

La lógica está en `apps/api/src/services/loyalty.ts`:

1. **El progreso es derivado, sin contadores**: visitas = citas
   `confirmed` del cliente en ese negocio **desde su última recompensa
   usada** (o todas, si nunca usó una). La cita donde se usó la recompensa
   se creó antes que la redemption, así que no cuenta para el siguiente
   ciclo.
2. `getApplicableReward` devuelve la recompensa solo si hay campaña activa
   de tipo `deposit_percent`, con % mayor que 0, y el cliente ya llegó a N
   visitas. El descuento es `Math.round(anticipo * % / 100)` y el monto
   efectivo siempre debe seguir siendo positivo.
3. `POST /payments` aplica el descuento al QR (ver
   [`flujo-reserva.md`](flujo-reserva.md) §4): la respuesta trae `reward`
   y la cita guarda `discountAmount`. **El canje NO se registra aquí**,
   para no quemar la recompensa de un cliente que nunca paga.
4. Al confirmar (webhook, ver
   [`pagos-pey-codi.md`](pagos-pey-codi.md) §4),
   `recordRedemptionForConfirmedAppointment` registra la
   `LoyaltyRedemption` y el progreso se reinicia. Es idempotente: si el
   webhook llega dos veces, la segunda no duplica nada (`appointmentId`
   único + chequeo previo). El descuento lo absorbe el negocio, salvo que
   Apartados mismo haga una promoción.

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
