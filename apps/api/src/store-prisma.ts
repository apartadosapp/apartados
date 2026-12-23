// Store Prisma + Supabase/Postgres (producción).
// Mismo contrato que el store en memoria (store.ts): rutas y servicios
// no distinguen qué store hay detrás.
//
// Mapeo de modelos (packages/db/prisma/schema.prisma):
// - BusinessRecord ↔ Business + su GoogleAccount (tabla aparte, 1:1):
//   calendarId/accessToken/refreshToken del record viven en GoogleAccount.
//   En BusinessRecord esos campos son null cuando no hay cuenta conectada.
// - User/Session/Service/Appointment/Payment: 1:1 con sus modelos.
//   (Payment no tiene métodos propios en la interfaz: el webhook solo
//   lee la cita por numRef y confirma; los pagos se crean en el flujo
//   de Pey, no en el store.)
// - Fechas: Prisma usa Date, los records usan strings ISO.
//
// Seed (ensureSeed, corre al crear el store):
// - Business.ownerId es NOT NULL desde la Fase 3, así que la demo NO
//   puede nacer sin dueño en la base como nacía en memoria. La solución:
//   si DEMO_OWNER_GOOGLE_SUB está configurado, el seed crea (o reusa)
//   un usuario "fantasma" con ese googleSub y email
//   demo-owner-<googleSub>@apartados.local, y crea barberia-demo con
//   ese dueño + su servicio. En el primer login real, el upsert por
//   googleSub encuentra ese mismo usuario (mismo id) y actualiza su
//   email/nombre/avatar a los reales: el dueño ya es Axel desde el
//   arranque y el reclamo de Fase 3 queda como red de seguridad.
// - Si la variable no está puesta o el usuario dueño aún no existe (no
//   ha entrado nunca), la demo NO se crea todavía: la crea el reclamo
//   en el login (services/demo-owner.ts, rama "demo no existe").
// - Si la variable cambia después de sembrar y el dueño actual es un
//   fantasma (email @apartados.local, nunca entró), el seed reasigna
//   la demo al fantasma del nuevo googleSub. Un dueño REAL nunca se
//   reasigna por cambiar la variable (diseño Fase 3: el dueño actual
//   manda).
import { PrismaClient } from "@apartados/db";
import type {
  PrismaAppointment,
  PrismaBusiness,
  PrismaGoogleAccount,
  PrismaLoyaltyCampaign,
  PrismaLoyaltyRedemption,
  PrismaPeyBankAccount,
  PrismaService,
  PrismaSession,
  PrismaUser,
} from "@apartados/db";
import { demoOwnerGoogleSub, DEMO_BUSINESS_ID, DEMO_BUSINESS_SLUG } from "./services/demo-owner";
import type {
  AgendaVisibility,
  AppointmentRecord,
  AppointmentStatus,
  AppointmentStore,
  BusinessRecord,
  LoyaltyCampaignRecord,
  LoyaltyRedemptionRecord,
  PeyBankAccountRecord,
  PeyBankAccountStatus,
  ServiceRecord,
  SessionRecord,
  UserRecord,
} from "./store";

type BusinessWithGoogle = PrismaBusiness & {
  googleAccount: PrismaGoogleAccount | null;
};

/** Email del usuario fantasma del seed: marca inequívoca de "sin login real". */
const PLACEHOLDER_EMAIL_DOMAIN = "@apartados.local";
function placeholderEmail(googleSub: string): string {
  return `demo-owner-${googleSub}${PLACEHOLDER_EMAIL_DOMAIN}`;
}
function isPlaceholderUser(user: PrismaUser): boolean {
  return user.email.endsWith(PLACEHOLDER_EMAIL_DOMAIN);
}

function toBusinessRecord(b: BusinessWithGoogle): BusinessRecord {
  return {
    id: b.id,
    slug: b.slug,
    name: b.name,
    agendaVisibility: b.agendaVisibility as AgendaVisibility,
    openMinutes: b.openMinutes,
    closeMinutes: b.closeMinutes,
    slotMinutes: b.slotMinutes,
    ownerId: b.ownerId,
    calendarId: b.googleAccount?.calendarId ?? null,
    googleAccessToken: b.googleAccount?.accessToken ?? null,
    googleRefreshToken: b.googleAccount?.refreshToken ?? null,
  };
}

function toServiceRecord(s: PrismaService): ServiceRecord {
  return {
    id: s.id,
    businessId: s.businessId,
    name: s.name,
    description: s.description,
    durationMin: s.durationMin,
    depositAmount: s.depositAmount,
  };
}

function toPeyBankAccountRecord(a: PrismaPeyBankAccount): PeyBankAccountRecord {
  return {
    id: a.id,
    businessId: a.businessId,
    peyBankAccountId: a.peyBankAccountId,
    alias: a.alias,
    status: a.status as PeyBankAccountStatus,
    holderName: a.holderName,
    clabeLast4: a.clabeLast4,
    errorMessage: a.errorMessage,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

function toAppointmentRecord(a: PrismaAppointment): AppointmentRecord {
  return {
    id: a.id,
    businessId: a.businessId,
    serviceId: a.serviceId,
    startAt: a.startAt.toISOString(),
    endAt: a.endAt.toISOString(),
    status: a.status as AppointmentStatus,
    depositAmount: a.depositAmount,
    numRef: a.numRef,
    googleEventId: a.googleEventId,
    peyQrId: a.peyQrId,
    transactionId: a.transactionId,
    customerName: a.customerName ?? "",
    customerPhone: a.customerPhone ?? "",
    customerUserId: a.customerUserId,
    discountAmount: a.discountAmount,
    loyaltyCampaignId: a.loyaltyCampaignId,
    expiresAt: a.expiresAt.toISOString(),
    createdAt: a.createdAt.toISOString(),
  };
}

type CampaignWithServices = PrismaLoyaltyCampaign & {
  services: { serviceId: string }[];
};

function toLoyaltyCampaignRecord(c: CampaignWithServices): LoyaltyCampaignRecord {
  return {
    id: c.id,
    businessId: c.businessId,
    name: c.name,
    visitsRequired: c.visitsRequired,
    rewardType: c.rewardType,
    rewardPercent: c.rewardPercent,
    active: c.active,
    serviceIds: c.services.map((s) => s.serviceId),
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

const CAMPAIGN_INCLUDE = {
  services: { select: { serviceId: true }, orderBy: { serviceId: "asc" } },
} as const;

function toLoyaltyRedemptionRecord(r: PrismaLoyaltyRedemption): LoyaltyRedemptionRecord {
  return {
    id: r.id,
    campaignId: r.campaignId,
    customerUserId: r.customerUserId,
    appointmentId: r.appointmentId,
    rewardType: r.rewardType,
    amountDiscounted: r.amountDiscounted,
    createdAt: r.createdAt.toISOString(),
  };
}

function toUserRecord(u: PrismaUser): UserRecord {
  return {
    id: u.id,
    googleSub: u.googleSub,
    email: u.email,
    name: u.name,
    avatarUrl: u.avatarUrl,
    phone: u.phone,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
  };
}

function toSessionRecord(s: PrismaSession): SessionRecord {
  return {
    id: s.id,
    userId: s.userId,
    tokenHash: s.tokenHash,
    expiresAt: s.expiresAt.toISOString(),
    lastUsedAt: s.lastUsedAt.toISOString(),
    userAgent: s.userAgent,
    createdAt: s.createdAt.toISOString(),
  };
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string }).code === "P2002";
}
function isNotFound(err: unknown): boolean {
  return (err as { code?: string }).code === "P2025";
}

const BUSINESS_INCLUDE = { googleAccount: true } as const;

/**
 * Campaña demo de fidelidad: 10% de descuento en el anticipo tras 3
 * visitas confirmadas, asignada a todos los servicios actuales de la
 * demo. Solo se crea si el negocio aún no tiene ninguna campaña: si el
 * dueño ya gestiona las suyas, el seed no las pisa ni agrega otra.
 */
async function ensureDemoCampaign(prisma: PrismaClient, businessId: string): Promise<void> {
  const existing = await prisma.loyaltyCampaign.findFirst({ where: { businessId } });
  if (existing) return;
  const services = await prisma.service.findMany({
    where: { businessId },
    select: { id: true },
  });
  await prisma.loyaltyCampaign.create({
    data: {
      businessId,
      name: "Campaña de fidelidad",
      visitsRequired: 3,
      rewardType: "deposit_percent",
      rewardPercent: 10,
      active: true,
      services: {
        create: services.map((s) => ({ serviceId: s.id })),
      },
    },
  });
}

/**
 * Seed de la demo en base. Idempotente; se puede correr en cada arranque.
 * Ver el comentario del encabezado para el porqué del usuario fantasma.
 */
export async function ensureSeed(prisma: PrismaClient): Promise<void> {
  const configuredSub = demoOwnerGoogleSub();
  let owner: PrismaUser | null = null;
  if (configuredSub) {
    owner = await prisma.user.findUnique({ where: { googleSub: configuredSub } });
    if (!owner) {
      owner = await prisma.user.create({
        data: {
          googleSub: configuredSub,
          email: placeholderEmail(configuredSub),
          name: "Dueño demo",
          avatarUrl: null,
        },
      });
    }
  }

  const demo = await prisma.business.findUnique({
    where: { slug: DEMO_BUSINESS_SLUG },
    include: BUSINESS_INCLUDE,
  });
  if (!demo) {
    // Sin dueño configurado (o sin usuario todavía): no se crea. La crea
    // el reclamo en el primer login del googleSub configurado.
    if (!owner) return;
    await prisma.business.create({
      data: {
        id: DEMO_BUSINESS_ID,
        slug: DEMO_BUSINESS_SLUG,
        name: "Barbería Demo",
        agendaVisibility: "public",
        ownerId: owner.id,
        services: {
          create: {
            id: "svc-corte-barba",
            name: "Corte + barba",
            durationMin: 60,
            depositAmount: Number(process.env.DEMO_DEPOSIT_MXN ?? 50),
          },
        },
        ...(process.env.GOOGLE_TEST_CALENDAR_ID
          ? {
              googleAccount: {
                create: {
                  calendarId: process.env.GOOGLE_TEST_CALENDAR_ID,
                  accessToken: process.env.GOOGLE_TEST_ACCESS_TOKEN ?? null,
                },
              },
            }
          : {}),
      },
    });
    await ensureDemoCampaign(prisma, DEMO_BUSINESS_ID);
    return;
  }

  // La demo ya existe: solo se reasigna si su dueño actual es un
  // fantasma del seed y la variable ahora apunta a otro googleSub.
  // Un dueño real nunca se toca.
  if (configuredSub && owner) {
    const currentOwner = await prisma.user.findUnique({ where: { id: demo.ownerId } });
    if (
      currentOwner &&
      isPlaceholderUser(currentOwner) &&
      currentOwner.googleSub !== configuredSub
    ) {
      await prisma.business.update({
        where: { id: demo.id },
        data: { ownerId: owner.id },
      });
    }
  }
  // La demo ya existía (caso de prod): su campaña por defecto se crea
  // aquí si aún no tiene ninguna.
  await ensureDemoCampaign(prisma, demo.id);
}

export async function createPrismaStore(prisma: PrismaClient): Promise<AppointmentStore> {
  await prisma.$connect();
  await ensureSeed(prisma);

  const store: AppointmentStore = {
    getBusinessBySlug: async (slug) => {
      const b = await prisma.business.findUnique({
        where: { slug },
        include: BUSINESS_INCLUDE,
      });
      return b ? toBusinessRecord(b) : undefined;
    },
    getBusiness: async (id) => {
      const b = await prisma.business.findUnique({
        where: { id },
        include: BUSINESS_INCLUDE,
      });
      return b ? toBusinessRecord(b) : undefined;
    },
    getBankAccount: async (businessId) => {
      const a = await prisma.peyBankAccount.findUnique({ where: { businessId } });
      return a ? toPeyBankAccountRecord(a) : undefined;
    },
    saveBankAccount: async (a) => {
      // Upsert por businessId (1:1): re-registrar reemplaza la cuenta
      // anterior. El id interno se conserva si ya existía una.
      const saved = await prisma.peyBankAccount.upsert({
        where: { businessId: a.businessId },
        create: {
          ...(a.id ? { id: a.id } : {}),
          businessId: a.businessId,
          peyBankAccountId: a.peyBankAccountId,
          alias: a.alias,
          status: a.status,
          holderName: a.holderName,
          clabeLast4: a.clabeLast4,
          errorMessage: a.errorMessage,
        },
        update: {
          peyBankAccountId: a.peyBankAccountId,
          alias: a.alias,
          status: a.status,
          holderName: a.holderName,
          clabeLast4: a.clabeLast4,
          errorMessage: a.errorMessage,
        },
      });
      return toPeyBankAccountRecord(saved);
    },
    saveBusiness: async (b) => {
      await prisma.business.update({
        where: { id: b.id },
        data: {
          slug: b.slug,
          name: b.name,
          agendaVisibility: b.agendaVisibility,
          openMinutes: b.openMinutes,
          closeMinutes: b.closeMinutes,
          slotMinutes: b.slotMinutes,
          // ownerId null nunca se guarda: en Prisma es NOT NULL desde
          // Fase 3 y ningún llamador limpia el dueño (el reclamo solo
          // lo asigna). Si llega null, se conserva el dueño actual.
          ...(b.ownerId ? { ownerId: b.ownerId } : {}),
        },
      });
      const hasGoogle =
        b.calendarId !== null || b.googleAccessToken !== null || b.googleRefreshToken !== null;
      if (hasGoogle) {
        await prisma.googleAccount.upsert({
          where: { businessId: b.id },
          create: {
            businessId: b.id,
            calendarId: b.calendarId ?? "primary",
            accessToken: b.googleAccessToken,
            refreshToken: b.googleRefreshToken,
          },
          update: {
            calendarId: b.calendarId ?? "primary",
            accessToken: b.googleAccessToken,
            refreshToken: b.googleRefreshToken,
          },
        });
      } else {
        await prisma.googleAccount.deleteMany({ where: { businessId: b.id } });
      }
    },
    deleteBusiness: async (id) => {
      // Todo en una transacción: si algo falla, no queda el negocio a
      // medias. Hijos primero (pagos → redenciones → citas → servicios →
      // cuentas) y el negocio al final. Los pagos se borran aunque hoy la API no
      // escriba en esa tabla: el modelo existe y no tiene onDelete:
      // Cascade, así que sin esto un pago huérfano bloquearía el borrado.
      // Las redenciones se borran antes que las citas por su FK única a
      // Appointment (el borrado en cascada de Prisma también las quitaría,
      // pero explícito es más claro).
      await prisma.$transaction([
        prisma.payment.deleteMany({ where: { appointment: { businessId: id } } }),
        prisma.loyaltyRedemption.deleteMany({ where: { campaign: { businessId: id } } }),
        prisma.appointment.deleteMany({ where: { businessId: id } }),
        prisma.loyaltyCampaignService.deleteMany({
          where: { campaign: { businessId: id } },
        }),
        prisma.service.deleteMany({ where: { businessId: id } }),
        prisma.googleAccount.deleteMany({ where: { businessId: id } }),
        prisma.peyBankAccount.deleteMany({ where: { businessId: id } }),
        prisma.loyaltyCampaign.deleteMany({ where: { businessId: id } }),
        prisma.business.delete({ where: { id } }),
      ]);
    },
    createBusiness: async (b) => {
      if (!b.ownerId) {
        throw new Error("createBusiness requiere ownerId (NOT NULL desde Fase 3)");
      }
      const created = await prisma.business.create({
        data: {
          ...(b.id ? { id: b.id } : {}),
          slug: b.slug,
          name: b.name,
          agendaVisibility: b.agendaVisibility,
          openMinutes: b.openMinutes,
          closeMinutes: b.closeMinutes,
          slotMinutes: b.slotMinutes,
          ownerId: b.ownerId,
        },
        include: BUSINESS_INCLUDE,
      });
      return toBusinessRecord(created);
    },
    createService: async (s) => {
      const created = await prisma.service.create({
        data: {
          ...(s.id ? { id: s.id } : {}),
          businessId: s.businessId,
          name: s.name,
          description: s.description,
          durationMin: s.durationMin,
          depositAmount: s.depositAmount,
        },
      });
      return toServiceRecord(created);
    },
    listBusinessesByOwner: async (ownerId) => {
      const list = await prisma.business.findMany({
        where: { ownerId },
        include: BUSINESS_INCLUDE,
      });
      return list.map(toBusinessRecord);
    },
    getService: async (id) => {
      const s = await prisma.service.findUnique({ where: { id } });
      return s ? toServiceRecord(s) : undefined;
    },
    listServices: async (businessId) => {
      const list = await prisma.service.findMany({ where: { businessId } });
      return list.map(toServiceRecord);
    },
    updateService: async (id, patch) => {
      try {
        const updated = await prisma.service.update({
          where: { id },
          data: {
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.description !== undefined
              ? { description: patch.description }
              : {}),
            ...(patch.durationMin !== undefined
              ? { durationMin: patch.durationMin }
              : {}),
            ...(patch.depositAmount !== undefined
              ? { depositAmount: patch.depositAmount }
              : {}),
          },
        });
        return toServiceRecord(updated);
      } catch (err) {
        if (isNotFound(err)) return undefined;
        throw err;
      }
    },
    deleteService: async (id) => {
      // Todo en una transacción, hijos primero (pagos → redenciones →
      // citas → servicio), igual que deleteBusiness: sin onDelete:
      // Cascade, un pago o una redención huérfanos bloquearían el
      // borrado por FK.
      await prisma.$transaction([
        prisma.payment.deleteMany({ where: { appointment: { serviceId: id } } }),
        prisma.loyaltyRedemption.deleteMany({
          where: { appointment: { serviceId: id } },
        }),
        prisma.appointment.deleteMany({ where: { serviceId: id } }),
        // Asignaciones a campañas: la cascada también las quitaría,
        // explícito es más claro. Una campaña puede quedar sin
        // servicios y deja de aplicar hasta reasignarla.
        prisma.loyaltyCampaignService.deleteMany({ where: { serviceId: id } }),
        prisma.service.delete({ where: { id } }),
      ]);
    },
    createAppointment: async (a) => {
      // numRef secuencial de 7 dígitos (Pey lo exige numérico). Se calcula
      // como max+1; si dos reservas chocan en el unique, se reintenta.
      if (a.numRef) {
        const created = await prisma.appointment.create({
          data: {
            ...(a.id ? { id: a.id } : {}),
            businessId: a.businessId,
            serviceId: a.serviceId,
            startAt: new Date(a.startAt),
            endAt: new Date(a.endAt),
            status: a.status,
            depositAmount: a.depositAmount,
            numRef: a.numRef,
            googleEventId: a.googleEventId,
            peyQrId: a.peyQrId,
            transactionId: a.transactionId,
            customerName: a.customerName,
            customerPhone: a.customerPhone,
            customerUserId: a.customerUserId ?? null,
            discountAmount: a.discountAmount ?? null,
            loyaltyCampaignId: a.loyaltyCampaignId ?? null,
            expiresAt: new Date(a.expiresAt),
          },
        });
        return toAppointmentRecord(created);
      }
      for (let attempt = 0; attempt < 5; attempt++) {
        const max = await prisma.appointment.aggregate({ _max: { numRef: true } });
        const nextNumRef = max._max.numRef
          ? String(Number.parseInt(max._max.numRef, 10) + 1)
          : "1000001";
        try {
          const created = await prisma.appointment.create({
            data: {
              ...(a.id ? { id: a.id } : {}),
              businessId: a.businessId,
              serviceId: a.serviceId,
              startAt: new Date(a.startAt),
              endAt: new Date(a.endAt),
              status: a.status,
              depositAmount: a.depositAmount,
              numRef: nextNumRef,
              googleEventId: a.googleEventId,
              peyQrId: a.peyQrId,
              transactionId: a.transactionId,
              customerName: a.customerName,
              customerPhone: a.customerPhone,
              customerUserId: a.customerUserId ?? null,
              discountAmount: a.discountAmount ?? null,
            loyaltyCampaignId: a.loyaltyCampaignId ?? null,
              expiresAt: new Date(a.expiresAt),
            },
          });
          return toAppointmentRecord(created);
        } catch (err) {
          if (isUniqueViolation(err) && attempt < 4) continue;
          throw err;
        }
      }
      throw new Error("No se pudo asignar numRef tras varios intentos");
    },
    getAppointment: async (id) => {
      const a = await prisma.appointment.findUnique({ where: { id } });
      return a ? toAppointmentRecord(a) : undefined;
    },
    getAppointmentByNumRef: async (numRef) => {
      const a = await prisma.appointment.findUnique({ where: { numRef } });
      return a ? toAppointmentRecord(a) : undefined;
    },
    updateAppointment: async (id, patch) => {
      const data: Record<string, unknown> = {};
      if (patch.status !== undefined) data.status = patch.status;
      if (patch.depositAmount !== undefined) data.depositAmount = patch.depositAmount;
      if (patch.googleEventId !== undefined) data.googleEventId = patch.googleEventId;
      if (patch.peyQrId !== undefined) data.peyQrId = patch.peyQrId;
      if (patch.transactionId !== undefined) data.transactionId = patch.transactionId;
      if (patch.discountAmount !== undefined) data.discountAmount = patch.discountAmount;
      if (patch.loyaltyCampaignId !== undefined) {
        data.loyaltyCampaignId = patch.loyaltyCampaignId;
      }
      if (patch.customerUserId !== undefined) data.customerUserId = patch.customerUserId;
      if (patch.startAt !== undefined) data.startAt = new Date(patch.startAt);
      if (patch.endAt !== undefined) data.endAt = new Date(patch.endAt);
      if (patch.expiresAt !== undefined) data.expiresAt = new Date(patch.expiresAt);
      try {
        const updated = await prisma.appointment.update({ where: { id }, data });
        return toAppointmentRecord(updated);
      } catch (err) {
        if (isNotFound(err)) return undefined;
        throw err;
      }
    },
    listExpiredHolds: async (now) => {
      const list = await prisma.appointment.findMany({
        where: { status: "hold", expiresAt: { lte: now } },
      });
      return list.map(toAppointmentRecord);
    },
    listAppointmentsByBusiness: async (businessId) => {
      const list = await prisma.appointment.findMany({ where: { businessId } });
      return list.map(toAppointmentRecord);
    },
    upsertUserByGoogleSub: async (u) => {
      try {
        const user = await prisma.user.create({
          data: {
            googleSub: u.googleSub,
            email: u.email,
            name: u.name,
            avatarUrl: u.avatarUrl,
          },
        });
        return { user: toUserRecord(user), created: true };
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        const user = await prisma.user.update({
          where: { googleSub: u.googleSub },
          data: { email: u.email, name: u.name, avatarUrl: u.avatarUrl },
        });
        return { user: toUserRecord(user), created: false };
      }
    },
    getUserById: async (id) => {
      const u = await prisma.user.findUnique({ where: { id } });
      return u ? toUserRecord(u) : undefined;
    },
    updateUser: async (id, patch) => {
      const data: Record<string, unknown> = {};
      if (patch.name !== undefined) data.name = patch.name;
      if (patch.phone !== undefined) data.phone = patch.phone;
      try {
        const updated = await prisma.user.update({ where: { id }, data });
        return toUserRecord(updated);
      } catch (err) {
        if (isNotFound(err)) return undefined;
        throw err;
      }
    },
    listCampaigns: async (businessId) => {
      const list = await prisma.loyaltyCampaign.findMany({
        where: { businessId },
        include: CAMPAIGN_INCLUDE,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      return list.map(toLoyaltyCampaignRecord);
    },
    getCampaignById: async (id) => {
      const c = await prisma.loyaltyCampaign.findUnique({
        where: { id },
        include: CAMPAIGN_INCLUDE,
      });
      return c ? toLoyaltyCampaignRecord(c) : undefined;
    },
    createCampaign: async (c) => {
      const created = await prisma.loyaltyCampaign.create({
        data: {
          ...(c.id ? { id: c.id } : {}),
          businessId: c.businessId,
          name: c.name,
          visitsRequired: c.visitsRequired,
          rewardType: c.rewardType,
          rewardPercent: c.rewardPercent,
          active: c.active,
          services: {
            create: [...new Set(c.serviceIds)].map((serviceId) => ({ serviceId })),
          },
        },
        include: CAMPAIGN_INCLUDE,
      });
      return toLoyaltyCampaignRecord(created);
    },
    updateCampaign: async (id, patch) => {
      const existing = await prisma.loyaltyCampaign.findUnique({ where: { id } });
      if (!existing) return undefined;
      // Campos y asignaciones en una transacción: si algo falla, la
      // campaña no queda a medias (p. ej. sin servicios).
      const updated = await prisma.$transaction(async (tx) => {
        if (patch.serviceIds !== undefined) {
          await tx.loyaltyCampaignService.deleteMany({ where: { campaignId: id } });
          await tx.loyaltyCampaignService.createMany({
            data: [...new Set(patch.serviceIds)].map((serviceId) => ({
              campaignId: id,
              serviceId,
            })),
          });
        }
        return tx.loyaltyCampaign.update({
          where: { id },
          data: {
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.visitsRequired !== undefined
              ? { visitsRequired: patch.visitsRequired }
              : {}),
            ...(patch.rewardType !== undefined ? { rewardType: patch.rewardType } : {}),
            ...(patch.rewardPercent !== undefined
              ? { rewardPercent: patch.rewardPercent }
              : {}),
            ...(patch.active !== undefined ? { active: patch.active } : {}),
          },
          include: CAMPAIGN_INCLUDE,
        });
      });
      return toLoyaltyCampaignRecord(updated);
    },
    deleteCampaign: async (id) => {
      // Redenciones y asignaciones mueren con la campaña; las citas
      // conservan discountAmount y su loyaltyCampaignId pasa a null
      // por la FK SET NULL.
      await prisma.$transaction([
        prisma.loyaltyRedemption.deleteMany({ where: { campaignId: id } }),
        prisma.loyaltyCampaignService.deleteMany({ where: { campaignId: id } }),
        prisma.loyaltyCampaign.deleteMany({ where: { id } }),
      ]);
    },
    listAppointmentsByCustomer: async (customerUserId, businessId) => {
      const list = await prisma.appointment.findMany({
        where: { customerUserId, ...(businessId ? { businessId } : {}) },
        orderBy: { createdAt: "asc" },
      });
      return list.map(toAppointmentRecord);
    },
    listRedemptions: async (customerUserId, businessId) => {
      const list = await prisma.loyaltyRedemption.findMany({
        where: {
          customerUserId,
          ...(businessId ? { campaign: { businessId } } : {}),
        },
        orderBy: { createdAt: "asc" },
      });
      return list.map(toLoyaltyRedemptionRecord);
    },
    getRedemptionByAppointmentId: async (appointmentId) => {
      const r = await prisma.loyaltyRedemption.findUnique({ where: { appointmentId } });
      return r ? toLoyaltyRedemptionRecord(r) : undefined;
    },
    createRedemption: async (r) => {
      const created = await prisma.loyaltyRedemption.create({
        data: {
          ...(r.id ? { id: r.id } : {}),
          campaignId: r.campaignId,
          customerUserId: r.customerUserId,
          appointmentId: r.appointmentId,
          rewardType: r.rewardType,
          amountDiscounted: r.amountDiscounted,
        },
      });
      return toLoyaltyRedemptionRecord(created);
    },
    createSession: async (s) => {
      const created = await prisma.session.create({
        data: {
          userId: s.userId,
          tokenHash: s.tokenHash,
          expiresAt: new Date(s.expiresAt),
          lastUsedAt: new Date(s.lastUsedAt),
          userAgent: s.userAgent,
        },
      });
      return toSessionRecord(created);
    },
    getSessionByTokenHash: async (tokenHash) => {
      const s = await prisma.session.findUnique({ where: { tokenHash } });
      return s ? toSessionRecord(s) : undefined;
    },
    updateSession: async (id, patch) => {
      const data: Record<string, unknown> = {};
      if (patch.tokenHash !== undefined) data.tokenHash = patch.tokenHash;
      if (patch.expiresAt !== undefined) data.expiresAt = new Date(patch.expiresAt);
      if (patch.lastUsedAt !== undefined) data.lastUsedAt = new Date(patch.lastUsedAt);
      if (patch.userAgent !== undefined) data.userAgent = patch.userAgent;
      try {
        const updated = await prisma.session.update({ where: { id }, data });
        return toSessionRecord(updated);
      } catch (err) {
        if (isNotFound(err)) return undefined;
        throw err;
      }
    },
    deleteSession: async (id) => {
      await prisma.session.deleteMany({ where: { id } });
    },
    deleteSessionsByUserId: async (userId) => {
      await prisma.session.deleteMany({ where: { userId } });
    },
  };

  return store;
}
