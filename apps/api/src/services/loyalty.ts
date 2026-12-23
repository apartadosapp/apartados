// Fidelidad — lógica de progreso y recompensas por campaña.
// Un negocio puede tener varias campañas a la vez; cada una se asigna
// a uno o varios servicios y todas tienen la misma prioridad.
// El progreso es DERIVADO, sin contadores, y es POR CAMPAÑA: visitas =
// citas `confirmed` del cliente en los servicios asignados a esa
// campaña desde su última redemption (o todas, si nunca usó una). Una
// visita puede contar para varias campañas si comparten el servicio.
// La cita donde se usó la recompensa se creó antes que la redemption,
// así que no cuenta para el siguiente ciclo de esa campaña.
import type {
  AppointmentRecord,
  AppointmentStore,
  LoyaltyCampaignRecord,
  LoyaltyRedemptionRecord,
} from "../store";

export interface CampaignProgress {
  campaign: LoyaltyCampaignRecord;
  visits: number; // confirmadas de sus servicios desde su última redemption
  visitsRequired: number;
  rewardApplicable: boolean;
  lastRedemption: LoyaltyRedemptionRecord | null;
}

export interface ApplicableReward {
  campaignId: string;
  campaignName: string;
  rewardType: string;
  rewardPercent: number;
  visits: number;
  visitsRequired: number;
  discountAmount: number; // MXN que se descuentan del anticipo
  effectiveAmount: number; // MXN a cobrar con el descuento
}

function progressOf(
  campaign: LoyaltyCampaignRecord,
  appointments: AppointmentRecord[],
  redemptions: LoyaltyRedemptionRecord[],
): CampaignProgress {
  const own = redemptions.filter((r) => r.campaignId === campaign.id);
  const lastRedemption = own.length > 0 ? own[own.length - 1] : null;
  const since = lastRedemption ? new Date(lastRedemption.createdAt).getTime() : 0;
  const serviceIds = new Set(campaign.serviceIds);
  const visits = appointments.filter(
    (a) =>
      a.status === "confirmed" &&
      serviceIds.has(a.serviceId) &&
      new Date(a.createdAt).getTime() > since,
  ).length;
  return {
    campaign,
    visits,
    visitsRequired: campaign.visitsRequired,
    rewardApplicable:
      campaign.active &&
      campaign.visitsRequired > 0 &&
      visits >= campaign.visitsRequired,
    lastRedemption,
  };
}

/** Progreso del cliente en cada campaña del negocio (activas y pausadas). */
export async function getCampaignsProgress(
  store: AppointmentStore,
  businessId: string,
  customerUserId: string,
): Promise<CampaignProgress[]> {
  const [campaigns, redemptions, appointments] = await Promise.all([
    store.listCampaigns(businessId),
    store.listRedemptions(customerUserId, businessId),
    store.listAppointmentsByCustomer(customerUserId, businessId),
  ]);
  return campaigns.map((campaign) =>
    progressOf(campaign, appointments, redemptions),
  );
}

/**
 * ¿El cliente tiene una recompensa aplicable para este anticipo, y
 * cuánto se descuenta? Candidatas: campañas activas asignadas al
 * servicio de la cita cuyo progreso ya alcanzó su meta. Todas tienen
 * la misma prioridad, así que se aplica UNA sola: la de mayor
 * descuento efectivo; en empate, la que pide menos visitas, luego la
 * más antigua y luego el id (desempate determinista). Solo se quema
 * la campaña aplicada; las demás conservan su progreso.
 * Sin anticipo no hay recompensa que aplicar ni quemar.
 * serviceId es opcional por compatibilidad con llamadores que no
 * conocen el servicio: sin él, candidatan todas las campañas del
 * negocio. POST /payments siempre lo pasa.
 * null = ninguna candidata. El monto efectivo siempre es positivo y
 * el descuento también: un % que redondea a $0 no quema la campaña.
 */
export async function getApplicableReward(
  store: AppointmentStore,
  businessId: string,
  customerUserId: string,
  depositAmount: number,
  serviceId?: string,
): Promise<ApplicableReward | null> {
  if (depositAmount <= 0) return null;
  const progresses = await getCampaignsProgress(store, businessId, customerUserId);
  const candidates: ApplicableReward[] = [];
  for (const progress of progresses) {
    const { campaign } = progress;
    if (!progress.rewardApplicable) continue;
    if (serviceId !== undefined && !campaign.serviceIds.includes(serviceId)) {
      continue;
    }
    // El único tipo es deposit_percent (el anticipo gratis quedó fuera).
    if (campaign.rewardType !== "deposit_percent") continue;
    const percent = campaign.rewardPercent ?? 0;
    if (percent <= 0) continue;
    const discountAmount = Math.round((depositAmount * percent) / 100);
    const effectiveAmount = depositAmount - discountAmount;
    if (discountAmount <= 0 || effectiveAmount <= 0) continue;
    candidates.push({
      campaignId: campaign.id,
      campaignName: campaign.name,
      rewardType: campaign.rewardType,
      rewardPercent: percent,
      visits: progress.visits,
      visitsRequired: progress.visitsRequired,
      discountAmount,
      effectiveAmount,
    });
  }
  if (candidates.length === 0) return null;
  const createdAtOf = new Map(
    progresses.map((p) => [p.campaign.id, p.campaign.createdAt]),
  );
  candidates.sort(
    (a, b) =>
      b.discountAmount - a.discountAmount ||
      a.visitsRequired - b.visitsRequired ||
      (createdAtOf.get(a.campaignId) ?? "").localeCompare(
        createdAtOf.get(b.campaignId) ?? "",
      ) ||
      a.campaignId.localeCompare(b.campaignId),
  );
  return candidates[0];
}

/**
 * Al confirmarse una cita con descuento, registra la redemption contra
 * la campaña guardada en la cita (Appointment.loyaltyCampaignId, lo
 * pone POST /payments) y con ella se reinicia el progreso de esa
 * campaña; las demás no se tocan. Idempotente: si el webhook llega dos
 * veces, la segunda no duplica nada (appointmentId único + chequeo
 * previo). La cita tiene que traer discountAmount.
 * Citas viejas con descuento pero sin campaña guardada (anteriores a
 * las campañas por servicio): solo se atribuyen si el negocio tiene
 * exactamente una campaña, que es la que les dio el descuento. Si hay
 * varias y la cita no dice cuál, no se quema ninguna.
 */
export async function recordRedemptionForConfirmedAppointment(
  store: AppointmentStore,
  appointment: AppointmentRecord,
): Promise<LoyaltyRedemptionRecord | null> {
  if (!appointment.customerUserId) return null;
  if (!appointment.discountAmount || appointment.discountAmount <= 0) return null;
  const existing = await store.getRedemptionByAppointmentId(appointment.id);
  if (existing) return existing;
  let campaign: LoyaltyCampaignRecord | undefined;
  if (appointment.loyaltyCampaignId) {
    campaign = await store.getCampaignById(appointment.loyaltyCampaignId);
  } else {
    const campaigns = await store.listCampaigns(appointment.businessId);
    if (campaigns.length === 1) campaign = campaigns[0];
  }
  if (!campaign || campaign.businessId !== appointment.businessId) return null;
  return store.createRedemption({
    campaignId: campaign.id,
    customerUserId: appointment.customerUserId,
    appointmentId: appointment.id,
    rewardType: campaign.rewardType,
    amountDiscounted: appointment.discountAmount,
  });
}

/**
 * Resumen de fidelidad de un cliente en un negocio (para
 * /cliente/citas): el progreso de cada campaña ACTIVA. Las pausadas
 * no se muestran al cliente; sin campañas activas, lista vacía y la
 * tarjeta se ve como cuando el negocio no tenía campaña.
 */
export async function getBusinessLoyaltySummary(
  store: AppointmentStore,
  businessId: string,
  customerUserId: string,
): Promise<{ campaigns: CampaignProgress[] }> {
  const progresses = await getCampaignsProgress(store, businessId, customerUserId);
  return { campaigns: progresses.filter((p) => p.campaign.active) };
}
