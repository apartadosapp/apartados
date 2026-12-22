// GET /businesses/:slug — negocio con su visibilidad de agenda (público,
// solo campos de exhibición: nunca ownerId, email, calendarId ni tokens).
// POST /businesses — crear negocio + primer servicio (Fase 2, onboarding).
// Protegido: ownerId = usuario de la sesión. El slug debe ser único y con
// formato ^[a-z0-9-]+$; la visibilidad es obligatoria, sin default
// silencioso (decisión de Axel §10).
// PATCH /businesses/:slug { name?, agendaVisibility?, openMinutes?,
// closeMinutes?, slotMinutes? } — edita el nombre, la visibilidad y/o
// el horario de servicio (issue #47). Protegido (Fase 1): solo el
// dueño del negocio.
// barberia-demo se reclama en el login de su dueño (Fase 3,
// DEMO_OWNER_GOOGLE_SUB); hasta entonces su PATCH da 403 para todos.
// PATCH /businesses/:slug/services/:serviceId { depositAmount } —
// edita el anticipo de un servicio. Ponerlo en $0 es la salida de un
// servicio deshabilitado por no poder cobrar el anticipo
// (services/deposit.ts): pasa a confirmarse con el botón del cliente.
// Solo el dueño.
// DELETE /businesses/:slug — borra el negocio y sus dependientes
// (servicios, citas y sus pagos, cuenta de Google y cuenta de pagos).
// También borra los eventos de Google de las citas (best effort).
import type { FastifyInstance } from "fastify";
import { deleteEvent } from "@apartados/google-calendar";
import {
  createBusinessSchema,
  updateBusinessSchema,
  updateServiceDepositSchema,
} from "@apartados/shared";
import {
  isOriginAllowed,
  requireAuth,
  requireBusinessOwner,
} from "../middleware/auth";
import { googleCtxForBusiness } from "../services/google-auth";
import { DEFAULT_SCHEDULE } from "../services/schedule";
import type { AppointmentStore, BusinessRecord } from "../store";

function publicBusiness(business: BusinessRecord) {
  return {
    id: business.id,
    slug: business.slug,
    name: business.name,
    agendaVisibility: business.agendaVisibility,
    // Horario de servicio: es información pública (se refleja en los
    // huecos de /b/[slug]) y la página del negocio lo usa para
    // prellenar el formulario de configuración.
    openMinutes: business.openMinutes,
    closeMinutes: business.closeMinutes,
    slotMinutes: business.slotMinutes,
  };
}

export function businessRoutes(app: FastifyInstance, store: AppointmentStore) {
  app.get("/businesses/:slug", async (req, reply) => {
    const business = await store.getBusinessBySlug((req.params as { slug: string }).slug);
    if (!business) return reply.status(404).send({ error: "Negocio no encontrado" });
    return { business: publicBusiness(business) };
  });

  app.post("/businesses", { preHandler: requireAuth(store) }, async (req, reply) => {
    const parsed = createBusinessSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const { name, slug, agendaVisibility, service } = parsed.data;
    if (await store.getBusinessBySlug(slug)) {
      return reply.status(409).send({ error: "Ese slug ya está en uso, elige otro" });
    }
    const business = await store.createBusiness({
      slug,
      name,
      agendaVisibility,
      // Horario por defecto (10:00–18:00, periodos de 60 min): el
      // negocio lo ajusta después en /negocio/[slug].
      ...DEFAULT_SCHEDULE,
      ownerId: req.user!.id,
      calendarId: null,
      googleAccessToken: null,
      googleRefreshToken: null,
    });
    const createdService = await store.createService({
      businessId: business.id,
      name: service.name,
      durationMin: service.durationMin,
      depositAmount: service.depositAmount,
    });
    return reply.status(201).send({
      business: publicBusiness(business),
      service: createdService,
    });
  });

  app.patch(
    "/businesses/:slug",
    { preHandler: [requireAuth(store), requireBusinessOwner(store)] },
    async (req, reply) => {
      const parsed = updateBusinessSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: parsed.error.flatten() });
      }
      // requireBusinessOwner ya cargó el negocio y verificó la propiedad.
      const business = req.business!;
      const updated = {
        ...business,
        // Solo se aplica lo que vino: el toggle manda solo
        // agendaVisibility, la edición de nombre solo name y el
        // formulario de horario los tres campos de horario.
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.agendaVisibility !== undefined
          ? { agendaVisibility: parsed.data.agendaVisibility }
          : {}),
        ...(parsed.data.openMinutes !== undefined
          ? { openMinutes: parsed.data.openMinutes }
          : {}),
        ...(parsed.data.closeMinutes !== undefined
          ? { closeMinutes: parsed.data.closeMinutes }
          : {}),
        ...(parsed.data.slotMinutes !== undefined
          ? { slotMinutes: parsed.data.slotMinutes }
          : {}),
      };
      // Validación cruzada del horario ya mezclado con lo guardado: un
      // PATCH parcial no puede dejar el cierre antes de la apertura ni
      // un periodo más grande que todo el rango de servicio.
      if (updated.closeMinutes <= updated.openMinutes) {
        return reply
          .status(400)
          .send({ error: "La hora de cierre debe ser después de la de apertura" });
      }
      if (updated.slotMinutes > updated.closeMinutes - updated.openMinutes) {
        return reply.status(400).send({
          error: "El periodo no puede ser más grande que todo el horario de servicio",
        });
      }
      await store.saveBusiness(updated);
      return { business: publicBusiness(updated) };
    },
  );

  app.patch(
    "/businesses/:slug/services/:serviceId",
    { preHandler: [requireAuth(store), requireBusinessOwner(store)] },
    async (req, reply) => {
      const parsed = updateServiceDepositSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: parsed.error.flatten() });
      }
      // Mutación autenticada: segunda barrera anti-CSRF además de SameSite.
      if (!isOriginAllowed(req)) {
        return reply.status(403).send({ error: "Origen no permitido" });
      }
      const business = req.business!;
      const { serviceId } = req.params as { slug: string; serviceId: string };
      const service = await store.getService(serviceId);
      if (!service || service.businessId !== business.id) {
        return reply.status(404).send({ error: "Servicio no encontrado" });
      }
      const updated = await store.updateService(service.id, {
        depositAmount: parsed.data.depositAmount,
      });
      return { service: updated };
    },
  );

  app.delete(
    "/businesses/:slug",
    { preHandler: [requireAuth(store), requireBusinessOwner(store)] },
    async (req, reply) => {
      // requireBusinessOwner ya cargó el negocio y verificó la propiedad
      // (404 si no existe, 403 si no es dueño).
      const business = req.business!;
      // Borrar los eventos de Google de las citas ANTES de borrar la
      // base: si no, quedan eventos huérfanos en el calendario del
      // dueño. Best effort, como release-expired: si Google falla
      // (token caducado, evento ya borrado), el negocio se borra igual
      // y los eventos que queden son una limitación conocida.
      const appointments = await store.listAppointmentsByBusiness(business.id);
      const google = googleCtxForBusiness(store, business);
      if (google) {
        for (const appt of appointments) {
          if (!appt.googleEventId) continue;
          try {
            await deleteEvent(google.accessToken, google.calendarId, appt.googleEventId, {
              refreshAccessToken: google.refreshAccessToken,
            });
          } catch {
            // Evento ya borrado o Google no responde: se sigue con el resto.
          }
        }
      }
      await store.deleteBusiness(business.id);
      return { deleted: true };
    },
  );
}
