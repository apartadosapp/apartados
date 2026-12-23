// GET /cliente/citas — tarjeta de fidelidad del cliente.
// Solo sus citas, agrupadas por negocio, con el progreso de cada
// campaña activa de ese negocio (nombre, visitas, servicios que
// cuentan y si ya tiene recompensa). El negocio nunca ve el email del
// cliente: aquí solo sale nombre, teléfono y visitas del lado del
// negocio (en su propia vista).
// 401 sin sesión (la web redirige a /login?next=/cliente).
import type { FastifyInstance } from "fastify";
import { requireAuth } from "../middleware/auth";
import { getBusinessLoyaltySummary } from "../services/loyalty";
import type { AppointmentStore } from "../store";

export function clienteRoutes(app: FastifyInstance, store: AppointmentStore) {
  app.get("/cliente/citas", { preHandler: requireAuth(store) }, async (req) => {
    const user = req.user!;
    const mine = await store.listAppointmentsByCustomer(user.id);
    // Negocios donde el cliente tiene historial, en el orden de su
    // primera cita. Solo aparecen esos: las promos de negocios donde
    // aún no tiene visitas no se muestran en v1 (pregunta 8 del brief).
    const businessIds = [...new Set(mine.map((a) => a.businessId))];
    const negocios = [];
    for (const businessId of businessIds) {
      const business = await store.getBusiness(businessId);
      if (!business) continue;
      const summary = await getBusinessLoyaltySummary(store, businessId, user.id);
      const serviceNameById = new Map(
        (await store.listServices(businessId)).map((s) => [s.id, s.name]),
      );
      const appointments = mine
        .filter((a) => a.businessId === businessId)
        .sort((a, b) => b.startAt.localeCompare(a.startAt));
      const withService = [];
      for (const a of appointments) {
        const service = await store.getService(a.serviceId);
        withService.push({
          id: a.id,
          startAt: a.startAt,
          status: a.status,
          depositAmount: a.depositAmount,
          serviceName: service?.name ?? "Servicio",
        });
      }
      negocios.push({
        business: { id: business.id, slug: business.slug, name: business.name },
        // Una entrada por campaña activa, con su propio progreso. Sin
        // campañas activas va vacía y la tarjeta no muestra progreso.
        campaigns: summary.campaigns.map((progress) => ({
          id: progress.campaign.id,
          name: progress.campaign.name,
          visitsRequired: progress.campaign.visitsRequired,
          rewardType: progress.campaign.rewardType,
          rewardPercent: progress.campaign.rewardPercent,
          active: progress.campaign.active,
          serviceNames: progress.campaign.serviceIds
            .map((id) => serviceNameById.get(id))
            .filter((name): name is string => Boolean(name)),
          visits: progress.visits,
          rewardApplicable: progress.rewardApplicable,
        })),
        appointments: withService,
      });
    }
    return {
      user: { id: user.id, name: user.name, phone: user.phone, email: user.email },
      negocios,
    };
  });
}
