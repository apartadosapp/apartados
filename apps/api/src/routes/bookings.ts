// POST /bookings — crea la cita según el modo de anticipo del servicio
// (services/deposit.ts): con anticipo y cuenta activa, en espera
// (hold) hasta que el cliente pague el QR; sin anticipo, la reserva
// pública se confirma con el botón del cliente en la página y la cita
// manual queda en espera de que el cliente confirme con el botón de
// /confirmar/[id] (entrar al link no confirma nada); con anticipo sin
// forma de cobrarlo, el servicio está deshabilitado y se rechaza.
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
import {
  ownerDisabledMessage,
  serviceDepositState,
} from "../services/deposit";
import { confirmAppointment } from "../services/confirm";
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
    // El servicio tiene que ser del negocio: uno de otro negocio da el
    // mismo 404 que uno inexistente, sin filtrar si existe en otro lado.
    if (!business || !service || service.businessId !== business.id) {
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
    // Modo de anticipo (services/deposit.ts). Servicio con anticipo sin
    // forma de cobrarlo: deshabilitado en ambas superficies, nada de
    // confirmar sin cobro en silencio. Al dueño se le dice la razón y
    // cómo resolverlo; al cliente, que el servicio no está disponible.
    const depositState = await serviceDepositState(
      store,
      business.id,
      service.depositAmount,
    );
    if (depositState.disabled) {
      return reply.status(403).send({
        error:
          source === "business"
            ? ownerDisabledMessage(service.name, service.depositAmount, depositState)
            : depositState.clientMessage,
        code: "service_disabled",
        reasonCode: depositState.reasonCode,
      });
    }
    const requiresDeposit = depositState.requiresDeposit;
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
        // Sin anticipo, la reserva pública ya trae el botón explícito
        // del cliente ("Confirmar cita" en la página): nace confirmada.
        // La cita manual NO: queda en hold y el cliente la confirma con
        // el botón de /confirmar/[id]; abrir el link no confirma nada.
        confirmDirectly: !requiresDeposit && source === "customer",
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
      // requiresDeposit le dice a la web si sigue el pago con QR, si la
      // cita ya quedó confirmada sin adelanto (pública) o si espera el
      // botón de confirmación del cliente (manual sin anticipo).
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
    // Modo de anticipo de esta cita: un hold con anticipo cobrable
    // espera el QR; un hold con anticipo sin forma de cobrarlo es de un
    // servicio deshabilitado y la web se lo dice al cliente (no se
    // confirma sin cobro); un hold sin anticipo espera el botón de
    // confirmación del cliente. Solo consultar la cita no confirma
    // nada: entrar al link nunca confirma.
    const depositState =
      appointment.status === "hold" && appointment.depositAmount > 0
        ? await serviceDepositState(
            store,
            appointment.businessId,
            appointment.depositAmount,
          )
        : null;
    const requiresDeposit = !!depositState?.requiresDeposit;
    const serviceDisabled = !!depositState?.disabled;
    return {
      appointment,
      requiresDeposit,
      serviceDisabled,
      disabledReason: serviceDisabled ? depositState.clientMessage : null,
      canConfirmWithoutDeposit:
        appointment.status === "hold" && appointment.depositAmount === 0,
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

  // POST /appointments/:id/confirm — el cliente confirma con un botón
  // explícito una cita sin anticipo (la manual que el negocio apartó y
  // le mandó por WhatsApp). Entrar al link no confirma nada: solo este
  // POST, que la web dispara al tocar "Confirmar cita". Una cita con
  // anticipo no se confirma aquí: se paga el QR (POST /payments) o, si
  // el servicio quedó deshabilitado, no se confirma sin cobro.
  // Idempotente si ya está confirmada (doble toque del botón). El link
  // de la cita es la credencial, igual que en POST /payments; si el
  // cliente trae sesión, la cita queda vinculada a su cuenta.
  app.post(
    "/appointments/:id/confirm",
    { preHandler: resolveOptionalAuth(store) },
    async (req, reply) => {
      const appointment = await store.getAppointment(
        (req.params as { id: string }).id,
      );
      if (!appointment) return reply.status(404).send({ error: "Cita no encontrada" });
      if (appointment.status === "confirmed") {
        return { appointment, requiresDeposit: false };
      }
      if (appointment.status !== "hold") {
        return reply.status(409).send({
          error: `La cita está ${appointment.status}, ya no se puede confirmar`,
        });
      }
      const service = await store.getService(appointment.serviceId);
      if (appointment.depositAmount > 0 || (service?.depositAmount ?? 0) > 0) {
        const depositState = await serviceDepositState(
          store,
          appointment.businessId,
          appointment.depositAmount > 0
            ? appointment.depositAmount
            : (service?.depositAmount ?? 0),
        );
        if (depositState.disabled) {
          return reply.status(403).send({
            error: depositState.clientMessage,
            code: "service_disabled",
            reasonCode: depositState.reasonCode,
          });
        }
        return reply.status(409).send({
          error: "Esta cita requiere anticipo: confírmala pagando el QR.",
          code: "requires_deposit",
        });
      }
      if (new Date(appointment.expiresAt).getTime() <= Date.now()) {
        return reply.status(409).send({
          error: "El tiempo para confirmar se acabó y la hora se liberó. Pídele otro link al negocio.",
          code: "hold_expired",
        });
      }
      let current = appointment;
      if (req.user && !current.customerUserId) {
        const business = await store.getBusiness(current.businessId);
        if (!business || business.ownerId !== req.user.id) {
          const linked = await store.updateAppointment(current.id, {
            customerUserId: req.user.id,
          });
          if (linked) current = linked;
        }
      }
      const business = await store.getBusiness(current.businessId);
      const google = business ? googleCtxForBusiness(store, business) : null;
      let confirmed;
      try {
        confirmed = await confirmAppointment({
          store,
          google,
          appointment: current,
          serviceName: service?.name ?? "Servicio",
          transactionId: "",
          depositPaid: false,
        });
      } catch (err) {
        // Token de Google caducado: la cita se confirma igual en base
        // de datos y su evento se sincroniza al reconectar Calendar
        // (issue #69).
        if (!(err instanceof GoogleAuthExpiredError)) throw err;
        req.log.warn(
          `Cita ${current.id} confirmada sin anticipo pero el calendario no se pudo actualizar (token caducado, negocio ${business?.slug} debe reconectar)`,
        );
        confirmed = await store.updateAppointment(current.id, {
          status: "confirmed",
          transactionId: "",
        });
      }
      if (google && business) {
        try {
          await syncPendingAppointmentsToCalendar({ store, google, business });
        } catch (err) {
          req.log.warn({ err }, "No se pudieron sincronizar las citas pendientes a Calendar");
        }
      }
      // Sin anticipo no hay recompensa que quemar: el descuento de
      // anticipo no aplica y sigue disponible para cuando sí se cobre.
      return { appointment: confirmed, requiresDeposit: false };
    },
  );

  // POST /appointments/:id/claim — el cliente guarda la cita en su
  // cuenta (lealtad: historial y progreso). La cita manual del negocio
  // (source=business, flujo por WhatsApp) nace sin cuenta; aquí se
  // reclama. Opcional, nunca obligatorio para pagar.
  // Reglas: sesión obligatoria; en hold o ya confirmada (la cita manual
  // sin anticipo espera el botón del cliente y este igual debe poder
  // guardarla en su cuenta antes o después de confirmar); si ya tiene
  // dueño distinto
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
