import { z } from "zod";

// Teléfono con código de país (issue #45): se guarda siempre en
// formato internacional (+52 + 10 dígitos para México). La web manda
// ya ese formato (selector de código, +52 por defecto); la cita
// manual del negocio puede seguir escribiendo el número libre
// (10 dígitos, con espacios, con el 52 pegado) y aquí se normaliza.
// La comparación al reclamar una cita usa los últimos 10 dígitos
// (phoneKey en bookings.ts), así que el formato internacional no la
// rompe. La web duplica esta lógica en apps/web/lib/phone.ts porque
// no depende de @apartados/shared (igual que isValidClabe).
export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  let international: string;
  if (trimmed.startsWith("+")) {
    // +521… (formato móvil viejo de México) → +52 + 10 dígitos.
    international =
      digits.length === 13 && digits.startsWith("521")
        ? `+52${digits.slice(3)}`
        : `+${digits}`;
  } else if (digits.length === 10) {
    international = `+52${digits}`;
  } else if (digits.length === 12 && digits.startsWith("52")) {
    international = `+${digits}`;
  } else if (digits.length === 11 && digits.startsWith("1")) {
    international = `+${digits}`;
  } else if (
    digits.length === 13 &&
    (digits.startsWith("044") || digits.startsWith("045"))
  ) {
    // Marcación vieja de México (044/045 + 10 dígitos).
    international = `+52${digits.slice(3)}`;
  } else {
    return null;
  }
  const totalDigits = international.length - 1;
  if (totalDigits < 7 || totalDigits > 15) return null;
  // México y EE. UU./Canadá: número nacional de 10 dígitos exactos.
  if (international.startsWith("+52") && totalDigits !== 12) return null;
  if (international.startsWith("+1") && totalDigits !== 11) return null;
  return international;
}

const phoneSchema = z.string().transform((raw, ctx) => {
  const normalized = normalizePhone(raw);
  if (!normalized) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message:
        "Teléfono inválido: escribe tu número a 10 dígitos (con código de país si no es de México)",
    });
    return z.NEVER;
  }
  return normalized;
});

export const createAppointmentSchema = z.object({
  businessId: z.string(),
  serviceId: z.string(),
  // offset: true — /availability devuelve huecos con -06:00 y la web los
  // manda tal cual; sin esto, .datetime() solo acepta Z y la reserva fallaba.
  startAt: z.string().datetime({ offset: true }),
  customerName: z.string().min(1),
  customerPhone: phoneSchema,
  // Quién crea la cita: el cliente (autoservicio, hold 10 min) o el
  // negocio (flujo manual por WhatsApp, hold 60 min).
  source: z.enum(["customer", "business"]).optional().default("customer"),
});

// PATCH /businesses/:slug — editar negocio. Todos los campos son
// opcionales, pero al menos uno debe venir (el toggle de visibilidad
// manda solo agendaVisibility y debe seguir funcionando). El slug NO
// se edita: rompería los links existentes (/b/[slug], /negocio/[slug]).
// Horario de servicio (issue #47): minutos desde medianoche hora de
// Ciudad de México y tamaño del periodo. La validación cruzada
// (cierre después de apertura, periodo que cabe en el rango) va en la
// ruta, porque un PATCH parcial se valida contra los valores guardados.
export const updateBusinessSchema = z
  .object({
    // Nombre: con trim; vacío tras trim = inválido.
    name: z.string().trim().min(1).max(100).optional(),
    agendaVisibility: z.enum(["public", "private"]).optional(),
    openMinutes: z.number().int().min(0).max(1439).optional(),
    closeMinutes: z.number().int().min(1).max(1440).optional(),
    slotMinutes: z.number().int().min(5).max(240).optional(),
  })
  .refine(
    (d) =>
      d.name !== undefined ||
      d.agendaVisibility !== undefined ||
      d.openMinutes !== undefined ||
      d.closeMinutes !== undefined ||
      d.slotMinutes !== undefined,
    {
      message: "Nada que actualizar",
    },
  );

// Auth Fase 2 — crear negocio + primer servicio (POST /businesses).
// agendaVisibility es OBLIGATORIA, sin default: al crear un negocio se
// pregunta siempre si la agenda es pública o privada (decisión de Axel §10).
// slug: minúsculas, números y guiones; único (la API responde 409 si existe).
export const createBusinessSchema = z.object({
  name: z.string().min(1).max(100),
  slug: z.string().regex(/^[a-z0-9-]+$/).min(1).max(60),
  agendaVisibility: z.enum(["public", "private"]),
  service: z.object({
    name: z.string().min(1).max(100),
    durationMin: z.number().int().min(15).max(480),
    depositAmount: z.number().int().min(0).max(100000),
  }),
});

// Editar el anticipo de un servicio (PATCH
// /businesses/:slug/services/:serviceId). Ponerlo en $0 habilita un
// servicio deshabilitado por no poder cobrar el anticipo: la cita se
// confirma con el botón del cliente, sin pago.
export const updateServiceDepositSchema = z.object({
  depositAmount: z.number().int().min(0).max(100000),
});

// Servicios del negocio (página Servicios del dashboard):
// POST /businesses/:slug/services crea uno y PATCH
// /businesses/:slug/services/:serviceId lo edita. La descripción es
// opcional y se muestra en la página pública de reserva; vacía = no
// se muestra. El anticipo en $0 significa «sin anticipo»: la cita se
// confirma con el botón del cliente.
const serviceNameSchema = z.string().trim().min(1).max(100);
const serviceDescriptionSchema = z.string().trim().max(500);
const serviceDurationSchema = z.number().int().min(1).max(480);
const serviceDepositSchema = z.number().int().min(0).max(100000);

export const createServiceSchema = z.object({
  name: serviceNameSchema,
  description: serviceDescriptionSchema.optional().default(""),
  durationMin: serviceDurationSchema,
  depositAmount: serviceDepositSchema,
});

// Edición parcial: todos los campos opcionales, pero al menos uno
// debe venir. Cubre la edición completa de la tarjeta expandida, la
// edición rápida (solo nombre y descripción) y el uso anterior de
// solo anticipo desde la alerta de Resumen.
export const updateServiceSchema = z
  .object({
    name: serviceNameSchema.optional(),
    description: serviceDescriptionSchema.optional(),
    durationMin: serviceDurationSchema.optional(),
    depositAmount: serviceDepositSchema.optional(),
  })
  .refine(
    (d) =>
      d.name !== undefined ||
      d.description !== undefined ||
      d.durationMin !== undefined ||
      d.depositAmount !== undefined,
    {
      message: "Nada que actualizar",
    },
  );

export const createChargeSchema = z.object({
  amount: z.number().positive(),
  concept: z.string(),
  expiration: z.literal(600),
  numRef: z.string(), // = Appointment.numRef (numérico, máx. 7 dígitos)
});

// Lealtad v1 — PATCH /auth/me: completar el perfil del cliente tras el
// primer login (nombre y teléfono). Ambos opcionales, al menos uno.
export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    phone: phoneSchema.optional(),
  })
  .refine((d) => d.name !== undefined || d.phone !== undefined, {
    message: "Nada que actualizar",
  });

// Fidelidad — campañas por servicio: un negocio puede tener varias a
// la vez y cada una se asigna a uno o varios servicios (serviceIds,
// validados contra los servicios del negocio en la ruta). El único
// tipo es deposit_percent (% sobre el anticipo), así que el rewardType
// no se pide: siempre es ese. rewardPercent 1–90: el monto efectivo
// debe seguir siendo positivo.
const campaignServiceIdsSchema = z
  .array(z.string().min(1))
  .min(1, "Asigna la campaña a al menos un servicio")
  // Sin duplicados: la asignación es un conjunto.
  .transform((ids) => [...new Set(ids)]);

export const createCampaignSchema = z.object({
  name: z.string().trim().min(1, "El nombre no puede estar vacío").max(100),
  visitsRequired: z.number().int().min(1).max(20),
  rewardPercent: z.number().int().min(1).max(90),
  active: z.boolean().optional().default(true),
  serviceIds: campaignServiceIdsSchema,
});

// PATCH /businesses/:slug/campaigns/:campaignId — edición parcial: la
// completa de la tarjeta manda todo; la rápida, solo el nombre.
export const updateCampaignSchema = z
  .object({
    name: z.string().trim().min(1, "El nombre no puede estar vacío").max(100).optional(),
    visitsRequired: z.number().int().min(1).max(20).optional(),
    rewardPercent: z.number().int().min(1).max(90).optional(),
    active: z.boolean().optional(),
    serviceIds: campaignServiceIdsSchema.optional(),
  })
  .refine(
    (d) =>
      d.name !== undefined ||
      d.visitsRequired !== undefined ||
      d.rewardPercent !== undefined ||
      d.active !== undefined ||
      d.serviceIds !== undefined,
    { message: "Nada que actualizar" },
  );

// CLABE (18 dígitos): el dígito 18 es verificador. Pesos 3-7-1 repetidos
// sobre los primeros 17 dígitos; cada producto se toma módulo 10 y el
// verificador es (10 - suma % 10) % 10. Pey también lo valida en su API
// (400 INVALID_CLABE) y además exige que el banco tenga CoDi habilitado,
// pero validar aquí evita un viaje a Pey con una CLABE mal escrita.
// La web usa el mismo algoritmo (apps/web/components/bank-account-section.tsx):
// la web no depende de @apartados/shared, así que va duplicado a propósito.
export function isValidClabe(clabe: string): boolean {
  if (!/^[0-9]{18}$/.test(clabe)) return false;
  const weights = [3, 7, 1];
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    sum += (Number(clabe[i]) * weights[i % 3]) % 10;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(clabe[17]);
}

// Cuenta de pagos del negocio (Pey): POST /bank-account en el OpenAPI
// oficial de Pey (CoDi API v2026-10-20, re-confirmado 2026-11-26).
// Campos: alias, name (nombre legal del titular), clabe (18 dígitos),
// entity (BUSINESS = persona moral, PERSON = persona física) y taxId
// opcional (RFC: 12 caracteres moral, 13 física). La CLABE completa se
// manda una vez a Pey y NUNCA se guarda en Apartados: solo se conserva
// el id de Pey + los últimos 4 dígitos (ver PeyBankAccount).
export const registerBankAccountSchema = z.object({
  alias: z.string().min(1).max(255),
  name: z.string().min(1).max(255),
  clabe: z
    .string()
    .regex(/^[0-9]{18}$/, "la CLABE debe tener 18 dígitos")
    .refine(isValidClabe, "CLABE inválida: revisa los 18 dígitos"),
  entity: z.enum(["BUSINESS", "PERSON"]),
  taxId: z
    .string()
    .regex(/^[A-Za-z0-9]{12,13}$/, "el RFC debe tener 12 o 13 caracteres")
    .optional(),
});

export const peyWebhookSchema = z.object({
  type: z.string(),
  amount: z.number(),
  numRef: z.string(),
  transactionId: z.string().optional(),
  codiQrId: z.string().optional(),
  // docs.pey.mx muestra datePaid como unix seconds (p. ej. 1790724818).
  datePaid: z.number().optional(),
  apiKeyId: z.string().optional(),
  concept: z.string().optional(),
});
