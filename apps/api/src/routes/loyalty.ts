// Campañas de fidelidad del negocio, asignadas a servicios.
// Un negocio puede tener varias a la vez, todas con la misma
// prioridad; cada una se asigna a uno o varios de sus servicios.
// GET    /businesses/:slug/campaigns — lista en orden de creación.
// POST   /businesses/:slug/campaigns — crea una campaña.
// PATCH  /businesses/:slug/campaigns/:campaignId — edición parcial
//        (la completa de la tarjeta o la rápida de solo nombre).
// DELETE /businesses/:slug/campaigns/:campaignId — borra la campaña,
//        sus redemptions y sus asignaciones; las citas conservan su
//        descuento histórico.
// Solo el dueño; 404 si no existe el negocio o la campaña no es suya,
// 403 si el negocio es de otro. El único rewardType es
// deposit_percent (% sobre el anticipo), así que no se pide en el
// body: siempre es ese.
import type { FastifyInstance } from "fastify";
import { createCampaignSchema, updateCampaignSchema } from "@apartados/shared";
import { isOriginAllowed, requireAuth, requireBusinessOwner } from "../middleware/auth";
import type { AppointmentStore, LoyaltyCampaignRecord } from "../store";

function publicCampaign(c: LoyaltyCampaignRecord) {
  return {
    id: c.id,
    name: c.name,
    visitsRequired: c.visitsRequired,
    rewardType: c.rewardType,
    rewardPercent: c.rewardPercent,
    active: c.active,
    serviceIds: c.serviceIds,
  };
}

/**
 * Los servicios asignados tienen que ser del propio negocio. Un id
 * ajeno o inexistente da el mismo error, sin filtrar de quién es.
 */
async function serviceIdsValidos(
  store: AppointmentStore,
  businessId: string,
  serviceIds: string[],
): Promise<boolean> {
  const own = new Set((await store.listServices(businessId)).map((s) => s.id));
  return serviceIds.every((id) => own.has(id));
}

const ERROR_SERVICIOS =
  "Uno de los servicios no pertenece a este negocio. Elige servicios de tu negocio.";

export function loyaltyRoutes(app: FastifyInstance, store: AppointmentStore) {
  const ownerOnly = [requireAuth(store), requireBusinessOwner(store)];

  app.get(
    "/businesses/:slug/campaigns",
    { preHandler: ownerOnly },
    async (req) => {
      const business = req.business!;
      const campaigns = await store.listCampaigns(business.id);
      return { campaigns: campaigns.map(publicCampaign) };
    },
  );

  app.post(
    "/businesses/:slug/campaigns",
    { preHandler: ownerOnly },
    async (req, reply) => {
      const parsed = createCampaignSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: parsed.error.flatten() });
      }
      if (!isOriginAllowed(req)) {
        return reply.status(403).send({ error: "Origen no permitido" });
      }
      const business = req.business!;
      if (!(await serviceIdsValidos(store, business.id, parsed.data.serviceIds))) {
        return reply.status(400).send({ error: ERROR_SERVICIOS });
      }
      const campaign = await store.createCampaign({
        businessId: business.id,
        name: parsed.data.name,
        visitsRequired: parsed.data.visitsRequired,
        rewardType: "deposit_percent",
        rewardPercent: parsed.data.rewardPercent,
        active: parsed.data.active,
        serviceIds: parsed.data.serviceIds,
      });
      return reply.status(201).send({ campaign: publicCampaign(campaign) });
    },
  );

  app.patch(
    "/businesses/:slug/campaigns/:campaignId",
    { preHandler: ownerOnly },
    async (req, reply) => {
      const parsed = updateCampaignSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: parsed.error.flatten() });
      }
      if (!isOriginAllowed(req)) {
        return reply.status(403).send({ error: "Origen no permitido" });
      }
      const business = req.business!;
      const { campaignId } = req.params as { slug: string; campaignId: string };
      const campaign = await store.getCampaignById(campaignId);
      if (!campaign || campaign.businessId !== business.id) {
        return reply.status(404).send({ error: "Campaña no encontrada" });
      }
      if (
        parsed.data.serviceIds !== undefined &&
        !(await serviceIdsValidos(store, business.id, parsed.data.serviceIds))
      ) {
        return reply.status(400).send({ error: ERROR_SERVICIOS });
      }
      const updated = await store.updateCampaign(campaign.id, parsed.data);
      if (!updated) {
        return reply.status(404).send({ error: "Campaña no encontrada" });
      }
      return { campaign: publicCampaign(updated) };
    },
  );

  app.delete(
    "/businesses/:slug/campaigns/:campaignId",
    { preHandler: ownerOnly },
    async (req, reply) => {
      if (!isOriginAllowed(req)) {
        return reply.status(403).send({ error: "Origen no permitido" });
      }
      const business = req.business!;
      const { campaignId } = req.params as { slug: string; campaignId: string };
      const campaign = await store.getCampaignById(campaignId);
      if (!campaign || campaign.businessId !== business.id) {
        return reply.status(404).send({ error: "Campaña no encontrada" });
      }
      await store.deleteCampaign(campaign.id);
      return { deleted: true };
    },
  );
}
