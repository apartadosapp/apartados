// POST /bookings — crea la cita: en espera (hold) si el negocio cobra
// anticipo, o confirmada directo si no tiene cuenta de pagos activa
// (reserva sin adelanto, services/deposit.ts).
// source=customer: autoservicio, hold 10 min. source=business: flujo
// manual por WhatsApp (el negocio pone los datos del cliente), hold 60
// min. En agenda privada solo el negocio puede crear citas (403 si no).
// El QR NO se genera aquí: se genera bajo demanda en POST /payments
// cuando el cliente abre /confirmar/[id] y toca pagar, para que los
// 600 s de expiración del QR de Pey no se gasten en WhatsApp.
// GET /appointments/:id — consulta estado (la web lo usa para polling);
// devuelve también negocio y servicio para la página de confirmación.
import type { FastifyInstance } from "fastify";
import { createAppointmentSchema } from "@apartados/shared";
import { GoogleAuthExpiredError } from "@apartados/google-calendar";
import { createHold, type GoogleCtx } from "../services/hold";
import { googleCtxForBusiness } from "../services/google-auth";
import { syncPendingAppointmentsToCalendar } from "../services/calendar-sync";
import { businessRequiresDeposit } from "../services/deposit";
import { blockedEndAt, scheduleError, scheduleOf } from "../services/schedule";
import { isOriginAllowed, requireAuth, resolveOptionalAuth } from "../middleware/auth";
import type { AppointmentStore } from "../store";

// Normaliza un teléfono para compararlo: solo dígitos, últimos 10
// (así +52, 52 o lada no rompen la comparación).
function phoneKey(phone: string): string {
  return phone.replace(/\D/g, "").slice(-10);
}

export function bookingRoutes(app: FastifyInstance, store: AppointmentStore) {
  app.post("/bookings", { preHandler: resolveOptionalAuth(store) }, async (req, reply) => {
    const parsed = createAppointmentSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const { businessId, serviceId, startAt, customerName, customerPhone, source } =
      parsed.data;
    const business = await store.getBusiness(businessId);
    const service = await store.getService(serviceId);
    if (!business || !service) {
      return reply.status(404).send({ error: "Negocio o servicio no encontrado" });
    }
    if (source === "business") {
      // Cita manual (Fase 2): solo el dueño del businessId puede crearla.
      // El body no autoriza: lo decide la sesión. Sin sesión del dueño,
      // 403 aunque la agenda sea pública.
      if (!req.user || business.ownerId !== req.user.id) {
        return reply.status(403).send({
          error: "Solo el dueño del negocio puede apartar citas manuales",
        });
      }
      // Mutación autenticada: segunda barrera anti-CSRF además de SameSite.
      if (!isOriginAllowed(req)) {
        return reply.status(403).send({ error: "Origen no permitido" });
      }
    }
    if (business.agendaVisibility === "private" && source !== "business") {
      return reply.status(403).send({
        error: "Agenda privada: solo el negocio puede apartar citas",
        visibility: "private",
      });
    }
    // Horario de servicio (issue #47): la hora debe caer en un periodo
    // del negocio y su tramo apartado debe caber antes del cierre.
    // Aplica a la reserva pública y a la cita manual: en ambas la cita
    // ocupa periodos continuos según su duración.
    const schedule = scheduleOf(business);
    const fueraDeHorario = scheduleError(schedule, service.durationMin, startAt);
    if (fueraDeHorario) {
      return reply.status(400).send({ error: fueraDeHorario });
    }
    // Modo de anticipo: solo se aparta en espera de pago si el negocio
    // tiene cuenta de pagos activa. Sin ella, la cita se confirma
    // directo y el cliente no paga nada por adelantado. Aplica igual a
    // la reserva pública y a la cita manual del negocio.
    const requiresDeposit = await businessRequiresDeposit(
      store,
      business.id,
      service.depositAmount,
    );
    const google = googleCtxForBusiness(store, business);
    const holdWith = (ctx: GoogleCtx | null) =>
      createHold({
        store,
        google: ctx,
        businessId,
        serviceId,
        serviceName: service.name,
        durationMin: service.durationMin,
        depositAmount: service.depositAmount,
        startAt,
        // Tramo apartado: periodos que cubre la duración (issue #47).
        blockedEndAt: blockedEndAt(schedule, service.durationMin, startAt),
        customerName,
        customerPhone,
        // Lealtad v1: si la reserva la hace el propio cliente logueado,
        // la cita queda vinculada a su cuenta (historial y progreso).
        // La cita manual del negocio (source=business) nunca lo lleva:
        // ahí el dueño aparta para otro.
        customerUserId: source === "customer" ? (req.user?.id ?? null) : null,
        holdMinutes: source === "business" ? 60 : 10,
        confirmDirectly: !requiresDeposit,
      });
    try {
      let appointment;
      try {
        appointment = await holdWith(google);
      } catch (err) {
        // Token de Google caducado (7 días en modo Testing): la cita
        // se aparta igual solo en base de datos y queda pendiente de
        // sincronizar (issue #69); al reconectar Calendar aparece en
        // la agenda. No se le niega la cita al cliente por un token
        // que solo el dueño puede renovar.
        if (!(err instanceof GoogleAuthExpiredError) || !google) throw err;
        req.log.warn(
          `Calendario de ${business.slug} con token caducado: la cita se aparta en base de datos y queda pendiente de sincronizar`,
        );
        appointment = await holdWith(null);
      }
      // Sincronización DB → Calendar (issue #69): con Calendar
      // conectado, una cita nueva también pone al día las pendientes
      // anteriores. Best effort: un fallo aquí no tumba la cita
      // recién creada.
      if (google && appointment.googleEventId) {
        try {
          await syncPendingAppointmentsToCalendar({ store, google, business });
        } catch (err) {
          req.log.warn({ err }, "No se pudieron sincronizar las citas pendientes a Calendar");
        }
      }
      // requiresDeposit le dice a la web si sigue el pago con QR o si
      // la cita ya quedó confirmada sin adelanto.
      return reply.status(201).send({ appointment, requiresDeposit });
    } catch (err) {
      if ((err as Error).message === "SLOT_TAKEN") {
        return reply.status(409).send({ error: "Esa hora ya está ocupada, elige otra" });
      }
      throw err;
    }
  });

  app.get("/appointments/:id", async (req, reply) => {
    const appointment = await store.getAppointment((req.params as { id: string }).id);
    if (!appointment) return reply.status(404).send({ error: "Cita no encontrada" });
    const business = await store.getBusiness(appointment.businessId);
    const service = await store.getService(appointment.serviceId);
    // ¿Esta cita espera un anticipo? Solo un hold de un negocio con
    // cuenta activa. Una cita confirmada sin adelanto trae
    // depositAmount 0 y la web lo muestra como "sin anticipo".
    const requiresDeposit =
      appointment.status === "hold" &&
      (await businessRequiresDeposit(
        store,
        appointment.businessId,
        appointment.depositAmount,
      ));
    return {
      appointment,
      requiresDeposit,
      business: business
        ? {
            id: business.id,
            slug: business.slug,
            name: business.name,
            agendaVisibility: business.agendaVisibility,
          }
        : null,
      service: service
        ? {
            id: service.id,
            name: service.name,
            durationMin: service.durationMin,
            depositAmount: service.depositAmount,
          }
        : null,
    };
  });

  // POST /appointments/:id/claim — el cliente guarda la cita en su
  // cuenta (lealtad: historial y progreso). La cita manual del negocio
  // (source=business, flujo por WhatsApp) nace sin cuenta; aquí se
  // reclama. Opcional, nunca obligatorio para pagar.
  // Reglas: sesión obligatoria; en hold o ya confirmada (la cita manual
  // sin adelanto nace confirmada y el cliente igual debe poder guardarla
  // en su cuenta); si ya tiene dueño distinto
  // → 409; si el teléfono de la cita no coincide con el que confirma el
  // cliente → 409 ("esta cita es de otro número"); reclamar la propia
  // cita dos veces es idempotente. El dueño del negocio no puede
  // reclamar como cliente las citas de su propio negocio.
  app.post(
    "/appointments/:id/claim",
    { preHandler: requireAuth(store) },
    async (req, reply) => {
      const appointment = await store.getAppointment((req.params as { id: string }).id);
      if (!appointment) return reply.status(404).send({ error: "Cita no encontrada" });
      if (appointment.status !== "hold" && appointment.status !== "confirmed") {
        return reply.status(409).send({
          error: `La cita ya está ${appointment.status}, ya no se puede guardar en tu cuenta`,
        });
      }
      if (appointment.customerUserId && appointment.customerUserId !== req.user!.id) {
        return reply.status(409).send({ error: "Esta cita ya está guardada en otra cuenta" });
      }
      if (appointment.customerUserId === req.user!.id) {
        return { appointment };
      }
      const business = await store.getBusiness(appointment.businessId);
      if (business && business.ownerId === req.user!.id) {
        return reply.status(409).send({
          error: "El dueño del negocio no puede guardar la cita como cliente",
        });
      }
      const { phone } = (req.body ?? {}) as { phone?: string };
      if (appointment.customerPhone) {
        if (!phone || !phone.trim()) {
          return reply.status(400).send({
            error: "Confirma tu teléfono para guardar esta cita en tu cuenta",
          });
        }
        if (phoneKey(phone) !== phoneKey(appointment.customerPhone)) {
          return reply.status(409).send({
            error: "El teléfono no coincide con el de esta cita: esta cita es de otro número",
          });
        }
      }
      const updated = await store.updateAppointment(appointment.id, {
        customerUserId: req.user!.id,
      });
      return { appointment: updated ?? appointment };
    },
  );
}
