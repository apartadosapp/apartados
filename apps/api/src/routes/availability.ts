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
// Con &serviceId= se ofrecen los huecos de ese servicio (selector de
// Generar cita); sin el parámetro se ofrece el primer servicio
// habilitado, como siempre en la página pública.
import type { FastifyInstance } from "fastify";
import { getFreeBusy, GoogleAuthExpiredError, overlaps } from "@apartados/google-calendar";
import { resolveOptionalAuth } from "../middleware/auth";
import { makeRefreshAccessToken } from "../services/google-auth";
import { appointmentBlocksSlot } from "../services/hold";
import { periodStarts, scheduleOf } from "../services/schedule";
import {
  depositStateForAccount,
  resolveBankAccount,
} from "../services/deposit";
import type { AppointmentStore } from "../store";

export function availabilityRoutes(app: FastifyInstance, store: AppointmentStore) {
  app.get("/availability", { preHandler: resolveOptionalAuth(store) }, async (req, reply) => {
    const { slug, date, serviceId } = req.query as {
      slug?: string;
      date?: string;
      serviceId?: string;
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
    // Servicio pedido explícitamente: tiene que ser de este negocio.
    // Uno inexistente o de otro negocio da el mismo 404, sin filtrar
    // si existe en otro lado.
    if (serviceId && !services.some((s) => s.id === serviceId)) {
      return reply.status(404).send({ error: "Servicio no encontrado" });
    }
    // Modo de anticipo por servicio (services/deposit.ts): un servicio
    // con anticipo que el negocio no puede cobrar queda deshabilitado
    // y no ofrece huecos; los demás servicios siguen reservables. Sin
    // serviceId se ofrece el primer servicio habilitado; si todos
    // están deshabilitados, se devuelve el primero con su aviso para
    // que la página pública se lo diga al cliente en vez de dejarlo
    // reservar. Con serviceId manda ese servicio, aunque esté
    // deshabilitado: se devuelve con su aviso y sin huecos.
    const account = services.some((s) => s.depositAmount > 0)
      ? await resolveBankAccount(store, business.id)
      : undefined;
    const serviceStates = services.map((s) => ({
      service: s,
      state: depositStateForAccount(account, s.depositAmount),
    }));
    const chosen = serviceId
      ? serviceStates.find(({ service: s }) => s.id === serviceId)!
      : (serviceStates.find(({ state }) => !state.disabled) ?? serviceStates[0]);
    const service = chosen.service;
    const requiresDeposit = chosen.state.requiresDeposit;
    const serviceDisabled = chosen.state.disabled;
    const disabledReasonCode = chosen.state.reasonCode;
    // Al dueño se le dice la razón exacta; al cliente, un mensaje claro
    // sin detalles de la cuenta del negocio.
    const disabledReason = serviceDisabled
      ? isOwner
        ? chosen.state.ownerReason
        : chosen.state.clientMessage
      : null;
    const servicesView = serviceStates.map(({ service: s, state }) => ({
      ...s,
      disabled: state.disabled,
      disabledReason: state.disabled
        ? isOwner
          ? state.ownerReason
          : state.clientMessage
        : null,
    }));
    if (serviceDisabled) {
      return {
        business: business.slug,
        visibility: business.agendaVisibility,
        service,
        services: servicesView,
        date,
        google:
          business.googleAccessToken && business.calendarId
            ? "connected"
            : "not-configured",
        requiresDeposit,
        serviceDisabled,
        disabledReason,
        disabledReasonCode,
        slots: [],
      };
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
        services: servicesView,
        date,
        google: "not-configured",
        requiresDeposit,
        serviceDisabled,
        disabledReason,
        disabledReasonCode,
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
      services: servicesView,
      date,
      google: "connected",
      requiresDeposit,
      serviceDisabled,
      disabledReason,
      disabledReasonCode,
      slots: free.map((c) => c.startAt),
    };
  });
}
