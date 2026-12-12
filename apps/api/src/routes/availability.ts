// GET /availability?slug=barberia-demo&date=2026-11-21
// Periodos del horario de servicio del negocio (issue #47): inicios
// cada slotMinutes desde la apertura, cuyo tramo apartado (duración
// redondeada a periodos) cabe antes del cierre, menos lo ocupado por
// citas guardadas (hold vigente o confirmada) y por freeBusy de
// Google. Sin configurar, el horario es el histórico: periodos de
// 1 h entre 10:00 y 18:00 (hora de Ciudad de México).
// Sin Google conectado, la única fuente son las citas guardadas y se
// devuelve google: "not-configured" (no se inventa disponibilidad).
// Agenda privada: solo el dueño (sesión) ve los huecos. El query param
// ?actor=business YA NO autoriza por sí solo (Fase 2): antes cualquiera
// podía pasarlo y saltarse la agenda privada; ahora lo decide la sesión
// y el param se ignora.
// Sin cuenta de pagos activa tampoco hay disponibilidad que mostrar
// (403 payment_account_not_configured, #46): la página pública avisa en
// vez de dejar llenar el formulario para fallar al confirmar, y al
// dueño se le dice qué le falta configurar.
import type { FastifyInstance } from "fastify";
import { getFreeBusy, GoogleAuthExpiredError, overlaps } from "@apartados/google-calendar";
import { resolveOptionalAuth } from "../middleware/auth";
import { makeRefreshAccessToken } from "../services/google-auth";
import { appointmentBlocksSlot } from "../services/hold";
import {
  hasActivePaymentAccount,
  paymentAccountNotConfiguredError,
} from "../services/payment-account";
import { periodStarts, scheduleOf } from "../services/schedule";
import type { AppointmentStore } from "../store";

export function availabilityRoutes(app: FastifyInstance, store: AppointmentStore) {
  app.get("/availability", { preHandler: resolveOptionalAuth(store) }, async (req, reply) => {
    const { slug, date } = req.query as {
      slug?: string;
      date?: string;
    };
    if (!slug || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return reply.status(400).send({ error: "slug y date=YYYY-MM-DD requeridos" });
    }
    const business = await store.getBusinessBySlug(slug);
    if (!business) return reply.status(404).send({ error: "Negocio no encontrado" });
    const isOwner = !!req.user && business.ownerId === req.user.id;
    if (business.agendaVisibility === "private" && !isOwner) {
      return reply.status(403).send({
        error: "Agenda privada: contacta al negocio para apartar tu cita",
        visibility: "private",
      });
    }
    const services = await store.listServices(business.id);
    if (services.length === 0) return reply.status(404).send({ error: "Sin servicios" });
    const service = services[0];

    if (!(await hasActivePaymentAccount(store, business.id, req.log))) {
      return reply.status(403).send({
        ...paymentAccountNotConfiguredError(isOwner),
        business: business.slug,
        visibility: business.agendaVisibility,
        service,
        slots: [],
      });
    }

    // Inicios posibles según el horario configurado. Un hueco apartado
    // (hold vigente o confirmado) deja de ofrecerse como libre;
    // liberado, cancelado o vencido vuelve a ofrecerse
    // (appointmentBlocksSlot decide). El traslape se revisa contra el
    // tramo apartado completo del candidato (los periodos que cubre
    // su duración), no solo contra su duración real.
    const candidates = periodStarts(date, scheduleOf(business), service.durationMin);
    const now = new Date();
    const stored = await store.listAppointmentsByBusiness(business.id);
    const freeByStored = candidates.filter(
      (c) => !stored.some((a) => appointmentBlocksSlot(a, c.startAt, c.blockedEndAt, now)),
    );

    if (!business.googleAccessToken || !business.calendarId) {
      return {
        business: business.slug,
        visibility: business.agendaVisibility,
        service,
        date,
        google: "not-configured",
        slots: freeByStored.map((c) => c.startAt),
      };
    }
    let busy;
    try {
      busy = await getFreeBusy(
        business.googleAccessToken,
        business.calendarId,
        `${date}T00:00:00-06:00`,
        `${date}T23:59:59-06:00`,
        { refreshAccessToken: makeRefreshAccessToken(store, business.id) },
      );
    } catch (err) {
      // El access token caducó y el refresh no pudo renovarlo: error
      // claro de reconexión (503), no un 500 genérico. La web lo
      // muestra tal cual en vez de "Internal Server Error".
      if (err instanceof GoogleAuthExpiredError) {
        return reply.status(503).send({
          error:
            "El calendario del negocio necesita reconectarse: el acceso de Google caducó. Pídele al negocio que vuelva a conectar su Google Calendar.",
          code: "google_auth_expired",
          google: "auth-expired",
        });
      }
      throw err;
    }
    // Con Google se quitan además los periodos que traslapan eventos
    // del calendario; las citas guardadas ya se quitaron arriba (cubre
    // citas apartadas sin evento, p. ej. creadas con el calendario
    // desconectado).
    const free = freeByStored.filter((c) => !overlaps(busy, c.startAt, c.blockedEndAt));
    return {
      business: business.slug,
      visibility: business.agendaVisibility,
      service,
      date,
      google: "connected",
      slots: free.map((c) => c.startAt),
    };
  });
}
