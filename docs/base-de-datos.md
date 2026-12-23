# Base de datos — Apartados

> **Estado actual.** Este documento describe la base de datos como está en
> `main` (verificado contra el código), no una propuesta. La arquitectura
> general está en [`arquitectura.md`](arquitectura.md) (§6–§7) y los 10
> modelos se resumen ahí; aquí está el detalle de esquema, migraciones,
> stores y conexión.

## 1. Stack

Prisma 5 + Supabase (Postgres gratis, región us-east-1). Paquete
`@apartados/db` (`packages/db/package.json`): dependencias
`@prisma/client` y `prisma` (v5), scripts `generate` y `postinstall`
(ambos `prisma generate`).

## 2. Los dos `schema.prisma` (y por qué hay dos)

| Archivo | Qué es |
| --- | --- |
| `packages/db/schema.prisma` | **El esquema vivo.** Es el que usa `prisma generate` sin `--schema` y del que sale el cliente |
| `packages/db/prisma/schema.prisma` | Copia sincronizada que vive junto a las migraciones (`packages/db/prisma/migrations/`) |

Prisma busca `./migrations` junto al esquema que se le pasa. Sin la copia,
`migrate deploy` no encuentra las migraciones ("No migration found in
prisma/migrations"). **Los dos archivos deben mantenerse byte-idénticos**:
cualquier cambio de modelo se hace en los dos (o se copia uno sobre otro
y se verifica con `diff`).

## 3. Migraciones

En `packages/db/prisma/migrations/` (9 hasta ahora):

| Migración | Qué trae |
| --- | --- |
| `20261121000000_init` | Tablas base (negocio, servicio, cita, pago, cuenta Google) |
| `20261123160000_auth_fase1` | `User` + `Session` y `Business.ownerId` |
| `20261124133600_business_owner_required` | `ownerId` pasa a NOT NULL |
| `20261126124500_pey_bank_account` | `PeyBankAccount` (cuenta de pagos por negocio) |
| `20261202103000_lealtad_v1` | `User.phone`, `Appointment.customerUserId` + `discountAmount`, `LoyaltyCampaign`, `LoyaltyRedemption` |
| `20261202110000_citas_reclamables` | `Appointment.customerUserId` con `IF NOT EXISTS` (aplica limpio en prod, donde la migración de lealtad ya creó la columna, y en bases nuevas) |
| `20261211160000_horario_servicio_periodos` | Horario de servicio y periodos en `Business` |
| `20261222154500_descripcion_servicio` | `Service.description` |
| `20261223110000_campanas_fidelidad_servicios` | Varias campañas por negocio: `LoyaltyCampaign.name`, fuera el único de `businessId`, tabla `LoyaltyCampaignService`, `Appointment.loyaltyCampaignId`; la campaña existente queda asignada a todos los servicios actuales de su negocio |

### Cómo se aplican

Desde `packages/db`:

```bash
prisma migrate deploy --schema prisma/schema.prisma
```

**Sin el `--schema`, Prisma no encuentra las migraciones**: usa por defecto
`./schema.prisma` (el vivo) y busca `./migrations` junto a él, que no
existe. El mismo `--schema` vale para `migrate status`. El comando es
idempotente (no hace nada si ya están aplicadas).

Render gratis no tiene pre-deploy commands, así que las migraciones se
corren **a mano desde la PC** cada vez que un PR trae una migración nueva,
antes del deploy (detalle en [`deploy-render.md`](deploy-render.md) paso
3b y en [`despliegue.md`](despliegue.md) §5).

> Ojo: el paso 3b de `deploy-render.md` escribe el comando sin `--schema`
> (`pnpm --filter @apartados/db exec prisma migrate deploy`). Sin el
> `--schema`, Prisma usa el esquema por defecto y busca `./migrations`
> junto a él, que no existe: hay que pasar `--schema prisma/schema.prisma`
> como arriba.

## 4. Los modelos y sus relaciones

Esquema en `packages/db/schema.prisma`. `Appointment` une todo: negocio,
servicio, cliente, pago, evento de Google y recompensa de lealtad.

| Modelo | Claves y relaciones |
| --- | --- |
| `User` | Identidad por `googleSub` (único); nunca el email. 1 dueño → N `Business`; N `Session`; N `LoyaltyRedemption`; N `Appointment` como cliente (`customerAppointments`) |
| `Session` | Sesión opaca: `tokenHash` SHA-256 (único) + `expiresAt`. `userId` con índice; borrado en cascada con el usuario |
| `Business` | `slug` único; `agendaVisibility` (`public`/`private`, default `public`); `ownerId` requerido. 1:1 con `GoogleAccount` y `PeyBankAccount`; 1:N con `Service`, `Appointment` y `LoyaltyCampaign` |
| `Service` | Nombre, `durationMin`, `depositAmount` (MXN). Pertenece a un negocio |
| `Appointment` | `status` (`hold`/`confirmed`/`released`/`cancelled`, texto libre), `startAt`/`endAt`, `numRef` único (7 dígitos), `googleEventId`, `peyQrId`, `transactionId`, `customerName`/`customerPhone`, `customerUserId` (null = sin cuenta; `onDelete: SetNull`, con índice), `discountAmount`, `loyaltyCampaignId` (campaña que dio el descuento; `onDelete: SetNull`), `expiresAt`. 1:N con `Payment`; 1:1 con `LoyaltyRedemption` |
| `Payment` | `appointmentId`, `amount`, `numRef` (la referencia de la cita), `transactionId`, `codiQrId`, `status` (`pending`/`paid`), `datePaid` |
| `GoogleAccount` | 1:1 con el negocio (`businessId` único): `calendarId`, `accessToken`, `refreshToken` cifrado (texto `v1:...`, ver [`google-calendar.md`](google-calendar.md) §3) |
| `PeyBankAccount` | 1:1 con el negocio: `peyBankAccountId` (ULID de Pey, único), `alias`, `status` (`PENDING`/`PROCESSING`/`ACTIVE`/`ERROR`), `holderName`, `clabeLast4`, `errorMessage`. La CLABE completa nunca se guarda (ver [`pagos-pey-codi.md`](pagos-pey-codi.md) §2) |
| `LoyaltyCampaign` | Varias por negocio (`businessId` con índice): `name`, `visitsRequired`, `rewardType` (solo `deposit_percent`), `rewardPercent`, `active`. Asignada a uno o varios servicios vía `LoyaltyCampaignService` (muchos a muchos, cascada en ambos lados) |
| `LoyaltyRedemption` | `campaignId`, `customerUserId` (con índice), `appointmentId` **único** (una redemption por cita: es lo que hace idempotente el registro al confirmar), `rewardType`, `amountDiscounted` |

Los borrados en cascada de Prisma (`onDelete: Cascade`) cubren sesiones,
campañas, redemptions y cuentas al borrar un usuario o negocio; el borrado
completo de un negocio (pagos → citas → servicios → cuentas) lo hace
`store.deleteBusiness` en una transacción (ver §5 y
[`guia-negocios.md`](guia-negocios.md) §6).

## 5. Los dos stores

La API no habla con Prisma directamente: habla con la interfaz
`AppointmentStore` (`apps/api/src/store.ts`), con dos implementaciones:

| Store | Cuándo se usa | Datos |
| --- | --- | --- |
| `store-prisma.ts` (Prisma + Supabase) | Con `DATABASE_URL` configurado | Sobreviven a reinicios y redeploys |
| `store.ts` (memoria) | Sin `DATABASE_URL` | Solo desarrollo local; se pierden al reiniciar |

El `PrismaClient` se importa de forma dinámica solo cuando hay
`DATABASE_URL`: sin él, la API no necesita el cliente generado (ni el
query engine). Si la base no responde al arrancar con `DATABASE_URL`, el
proceso falla rápido en vez de arrancar en memoria sin avisar y perder
datos en prod.

Mapeo: `BusinessRecord` junta `Business` + su `GoogleAccount` (los campos
de calendario son `null` sin cuenta conectada); `Payment` no tiene métodos
propios en el store (el webhook solo lee la cita por `numRef` y confirma);
las fechas se guardan como `Date` en Prisma y como strings ISO en los
records.

### Seed y negocio demo

Al crear el store, `ensureSeed` (`store-prisma.ts`) siembra la demo:

- `Business.ownerId` es NOT NULL desde la Fase 3, así que la demo no puede
  nacer sin dueño. Si `DEMO_OWNER_GOOGLE_SUB` está configurado, el seed
  crea (o reusa) un usuario "fantasma" con ese `googleSub` y email
  `demo-owner-<googleSub>@apartados.local`, y crea **barberia-demo** con
  ese dueño + su servicio (corte + barba, 60 min, anticipo $50 por defecto
  con `DEMO_DEPOSIT_MXN`) y su campaña demo (10% tras 3 visitas).
- En el primer login real, el upsert por `googleSub` encuentra ese mismo
  usuario (mismo id) y actualiza su email/nombre/avatar a los reales: el
  dueño ya es Axel desde el arranque y el reclamo de Fase 3 queda como red
  de seguridad (`apps/api/src/services/demo-owner.ts`, `claimDemoBusiness`
  en cada login).
- Si la variable no está puesta, la demo no se crea todavía: la crea el
  reclamo en el login. Si la variable cambia después de sembrar y el dueño
  actual es un fantasma (email `@apartados.local`, nunca entró), el seed
  reasigna la demo; un dueño real nunca se reasigna por cambiar la
  variable.

## 6. Conexión

`DATABASE_URL` es la connection string de Supabase (session pooler, puerto
5432): dashboard del proyecto → Connect → Direct → Session pooler, con la
contraseña en lugar de `[YOUR-DATABASE-PASSWORD]`. **Es un secreto: nunca
en chat, en el repo ni en logs**; llega como archivo y vive en `.env`
local y en el dashboard de Render.

Desde fuera (esta VM, tu PC) Prisma necesita parámetros extra en la URL:

```
?connect_timeout=30&sslmode=require&pool_timeout=60&connection_limit=3
```

Sin ellos, la conexión puede fallar por timeout de pool (P2024) o no
negociar SSL. El pooler de Supabase acepta TCP pero a veces no responde
al handshake de Postgres (P1001) desde ciertas redes: es un problema de
entorno/red, no del código; reintentar cuando vuelva la conectividad.

## 7. Qué NO hay

- Sin réplicas ni backups configurados: lo que Supabase gratis da por
  defecto.
- Sin migraciones automáticas en deploy (ver §3): son manuales.
- Sin datos de prueba en prod: el seed solo crea barberia-demo y su
  campaña; las citas de prueba se crean y se limpian a mano al verificar.
