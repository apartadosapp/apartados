// Campañas de fidelidad por servicio:
// - CRUD de varias campañas por negocio, asignadas a uno o varios
//   servicios, solo para el dueño y con validaciones en español.
// - Progreso por campaña: cuentan solo las visitas de sus servicios y
//   una visita puede contar para varias campañas que comparten
//   servicio (solape).
// - Misma prioridad: al pagar un anticipo se aplica la campaña de
//   mayor descuento y solo esa se quema; sin anticipo no se quema.
// - La campaña existente (demo) nace asignada a su servicio y un
//   servicio nuevo no se asigna solo.
// Se prueba contra las rutas reales con el store en memoria; Pey se
// sustituye con fetch falso.
process.env.PEY_API_KEY = "prueba";

import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { createMemoryStore, type AppointmentStore } from "../src/store";
import { loyaltyRoutes } from "../src/routes/loyalty";
import { clienteRoutes } from "../src/routes/cliente";
import { paymentRoutes } from "../src/routes/payments";
import {
  getApplicableReward,
  getCampaignsProgress,
  recordRedemptionForConfirmedAppointment,
} from "../src/services/loyalty";
import { hashToken, SESSION_COOKIE } from "../src/services/session";

const BUSINESS_ID = "biz-barberia-demo";
const SERVICE_ID = "svc-corte-barba";
const BASE = "/businesses/barberia-demo/campaigns";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function buildApp(store: AppointmentStore) {
  const app = Fastify();
  loyaltyRoutes(app, store);
  clienteRoutes(app, store);
  paymentRoutes(app, store);
  return app;
}

async function sessionCookie(store: AppointmentStore, googleSub: string) {
  const { user } = await store.upsertUserByGoogleSub({
    googleSub,
    email: `${googleSub}@example.com`,
    name: googleSub,
    avatarUrl: null,
  });
  const token = `token-${googleSub}`;
  const now = new Date();
  await store.createSession({
    userId: user.id,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + 86_400_000).toISOString(),
    lastUsedAt: now.toISOString(),
    userAgent: null,
  });
  return { user, cookie: `${SESSION_COOKIE}=${token}` };
}

async function ownerSession(store: AppointmentStore) {
  const owner = await sessionCookie(store, "dueno");
  const business = await store.getBusiness(BUSINESS_ID);
  await store.saveBusiness({ ...business!, ownerId: owner.user.id });
  return owner;
}

async function addService(store: AppointmentStore, name: string, depositAmount = 50) {
  return store.createService({
    businessId: BUSINESS_ID,
    name,
    description: "",
    durationMin: 30,
    depositAmount,
  });
}

async function addVisits(
  store: AppointmentStore,
  customerUserId: string,
  serviceId: string,
  count: number,
) {
  for (let i = 0; i < count; i++) {
    const start = new Date(Date.now() - (i + 1) * 86_400_000);
    await store.createAppointment({
      businessId: BUSINESS_ID,
      serviceId,
      startAt: start.toISOString(),
      endAt: new Date(start.getTime() + 1_800_000).toISOString(),
      status: "confirmed",
      depositAmount: 50,
      googleEventId: null,
      peyQrId: null,
      transactionId: "pago-previo",
      customerName: "Cliente Fiel",
      customerPhone: "+529611234567",
      customerUserId,
      discountAmount: null,
      loyaltyCampaignId: null,
      expiresAt: start.toISOString(),
    });
  }
}

test("la campaña demo nace asignada a su servicio y un servicio nuevo no se asigna solo", async () => {
  const store = createMemoryStore();
  const campaigns = await store.listCampaigns(BUSINESS_ID);
  assert.equal(campaigns.length, 1);
  assert.equal(campaigns[0].name, "Campaña de fidelidad");
  assert.deepEqual(campaigns[0].serviceIds, [SERVICE_ID]);

  const nuevo = await addService(store, "Barba");
  const despues = await store.listCampaigns(BUSINESS_ID);
  assert.deepEqual(despues[0].serviceIds, [SERVICE_ID]);
  assert.ok(!despues[0].serviceIds.includes(nuevo.id));
});

test("CRUD de campañas con servicios asignados, solo el dueño", async () => {
  const store = createMemoryStore();
  const owner = await ownerSession(store);
  const otro = await sessionCookie(store, "otro");
  const barba = await addService(store, "Barba");
  const app = buildApp(store);

  // Sin sesión 401, con sesión de otro 403.
  assert.equal((await app.inject({ method: "GET", url: BASE })).statusCode, 401);
  const ajeno = await app.inject({
    method: "GET",
    url: BASE,
    headers: { cookie: otro.cookie },
  });
  assert.equal(ajeno.statusCode, 403);

  // Lista inicial: la campaña demo con su servicio.
  const list = await app.inject({
    method: "GET",
    url: BASE,
    headers: { cookie: owner.cookie },
  });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().campaigns.length, 1);
  assert.deepEqual(list.json().campaigns[0].serviceIds, [SERVICE_ID]);

  // Crear una segunda campaña asignada a dos servicios (con duplicado
  // en el cuerpo: se deduplica).
  const created = await app.inject({
    method: "POST",
    url: BASE,
    headers: { cookie: owner.cookie },
    payload: {
      name: "  Frecuentes  ",
      visitsRequired: 5,
      rewardPercent: 20,
      serviceIds: [SERVICE_ID, barba.id, barba.id],
    },
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().campaign.name, "Frecuentes");
  assert.equal(created.json().campaign.active, true);
  assert.deepEqual(
    [...created.json().campaign.serviceIds].sort(),
    [SERVICE_ID, barba.id].sort(),
  );
  const campaignId = created.json().campaign.id;

  // Edición rápida: solo el nombre.
  const quick = await app.inject({
    method: "PATCH",
    url: `${BASE}/${campaignId}`,
    headers: { cookie: owner.cookie },
    payload: { name: "Muy frecuentes" },
  });
  assert.equal(quick.statusCode, 200);
  assert.equal(quick.json().campaign.name, "Muy frecuentes");
  assert.equal(quick.json().campaign.visitsRequired, 5);

  // Edición completa: meta, %, pausa y reasignación a un servicio.
  const full = await app.inject({
    method: "PATCH",
    url: `${BASE}/${campaignId}`,
    headers: { cookie: owner.cookie },
    payload: {
      name: "Muy frecuentes",
      visitsRequired: 4,
      rewardPercent: 15,
      active: false,
      serviceIds: [barba.id],
    },
  });
  assert.equal(full.statusCode, 200);
  assert.equal(full.json().campaign.active, false);
  assert.deepEqual(full.json().campaign.serviceIds, [barba.id]);

  // Borrar: desaparece de la lista y la demo queda intacta.
  const deleted = await app.inject({
    method: "DELETE",
    url: `${BASE}/${campaignId}`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(deleted.statusCode, 200);
  const list2 = await app.inject({
    method: "GET",
    url: BASE,
    headers: { cookie: owner.cookie },
  });
  assert.equal(list2.json().campaigns.length, 1);
  assert.equal(list2.json().campaigns[0].id, "cmp-barberia-demo");

  // Borrar de nuevo: 404.
  const again = await app.inject({
    method: "DELETE",
    url: `${BASE}/${campaignId}`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(again.statusCode, 404);
});

test("validaciones: sin servicios, servicio ajeno, rangos y nombre vacío", async () => {
  const store = createMemoryStore();
  const owner = await ownerSession(store);
  const app = buildApp(store);
  // Servicio de otro negocio: no se puede asignar ni se filtra de quién es.
  const otroNegocio = await store.createBusiness({
    slug: "otro-negocio",
    name: "Otro",
    agendaVisibility: "public",
    openMinutes: 600,
    closeMinutes: 1080,
    slotMinutes: 60,
    ownerId: owner.user.id,
    calendarId: null,
    googleAccessToken: null,
    googleRefreshToken: null,
  });
  const servicioAjeno = await store.createService({
    businessId: otroNegocio.id,
    name: "Ajeno",
    description: "",
    durationMin: 30,
    depositAmount: 50,
  });

  const sinServicios = await app.inject({
    method: "POST",
    url: BASE,
    headers: { cookie: owner.cookie },
    payload: { name: "X", visitsRequired: 3, rewardPercent: 10, serviceIds: [] },
  });
  assert.equal(sinServicios.statusCode, 400);

  const ajeno = await app.inject({
    method: "POST",
    url: BASE,
    headers: { cookie: owner.cookie },
    payload: {
      name: "X",
      visitsRequired: 3,
      rewardPercent: 10,
      serviceIds: [servicioAjeno.id],
    },
  });
  assert.equal(ajeno.statusCode, 400);
  assert.match(ajeno.json().error, /no pertenece a este negocio/);

  const inexistente = await app.inject({
    method: "POST",
    url: BASE,
    headers: { cookie: owner.cookie },
    payload: {
      name: "X",
      visitsRequired: 3,
      rewardPercent: 10,
      serviceIds: ["no-existe"],
    },
  });
  assert.equal(inexistente.statusCode, 400);
  assert.match(inexistente.json().error, /no pertenece a este negocio/);

  for (const payload of [
    { name: "   ", visitsRequired: 3, rewardPercent: 10, serviceIds: [SERVICE_ID] },
    { name: "X", visitsRequired: 0, rewardPercent: 10, serviceIds: [SERVICE_ID] },
    { name: "X", visitsRequired: 21, rewardPercent: 10, serviceIds: [SERVICE_ID] },
    { name: "X", visitsRequired: 3, rewardPercent: 0, serviceIds: [SERVICE_ID] },
    { name: "X", visitsRequired: 3, rewardPercent: 91, serviceIds: [SERVICE_ID] },
  ]) {
    const res = await app.inject({
      method: "POST",
      url: BASE,
      headers: { cookie: owner.cookie },
      payload,
    });
    assert.equal(res.statusCode, 400, JSON.stringify(payload));
  }

  // PATCH de campaña de otro negocio: 404 sin filtrar.
  const campanaAjena = await store.createCampaign({
    businessId: otroNegocio.id,
    name: "Ajena",
    visitsRequired: 3,
    rewardType: "deposit_percent",
    rewardPercent: 10,
    active: true,
    serviceIds: [servicioAjeno.id],
  });
  const patchAjeno = await app.inject({
    method: "PATCH",
    url: `${BASE}/${campanaAjena.id}`,
    headers: { cookie: owner.cookie },
    payload: { name: "Robada" },
  });
  assert.equal(patchAjeno.statusCode, 404);
});

test("progreso por campaña: solo cuentan sus servicios y el solape cuenta para varias", async () => {
  const store = createMemoryStore();
  const client = await sessionCookie(store, "cliente-fiel");
  const barba = await addService(store, "Barba");
  // Campaña de barba: 2 visitas → 20%. La demo (corte+barba): 3 → 10%.
  const campanaBarba = await store.createCampaign({
    businessId: BUSINESS_ID,
    name: "Barba fiel",
    visitsRequired: 2,
    rewardType: "deposit_percent",
    rewardPercent: 20,
    active: true,
    serviceIds: [barba.id],
  });
  // Campaña solapada con la demo sobre el mismo servicio.
  const campanaSolapada = await store.createCampaign({
    businessId: BUSINESS_ID,
    name: "Solapada",
    visitsRequired: 3,
    rewardType: "deposit_percent",
    rewardPercent: 5,
    active: true,
    serviceIds: [SERVICE_ID],
  });

  await addVisits(store, client.user.id, SERVICE_ID, 3);
  await addVisits(store, client.user.id, barba.id, 1);

  const progresses = await getCampaignsProgress(store, BUSINESS_ID, client.user.id);
  const byId = new Map(progresses.map((p) => [p.campaign.id, p]));
  // La demo y la solapada cuentan las 3 visitas de su servicio; la de
  // barba solo su visita, aunque el cliente tiene 4 en el negocio.
  assert.equal(byId.get("cmp-barberia-demo")?.visits, 3);
  assert.equal(byId.get("cmp-barberia-demo")?.rewardApplicable, true);
  assert.equal(byId.get(campanaSolapada.id)?.visits, 3);
  assert.equal(byId.get(campanaBarba.id)?.visits, 1);
  assert.equal(byId.get(campanaBarba.id)?.rewardApplicable, false);

  // Para el servicio barba no aplica ninguna todavía; para corte+barba
  // aplica la de mayor descuento entre demo (10%) y solapada (5%).
  assert.equal(
    await getApplicableReward(store, BUSINESS_ID, client.user.id, 50, barba.id),
    null,
  );
  const reward = await getApplicableReward(
    store,
    BUSINESS_ID,
    client.user.id,
    50,
    SERVICE_ID,
  );
  assert.equal(reward?.campaignId, "cmp-barberia-demo");
  assert.equal(reward?.discountAmount, 5);
  assert.equal(reward?.effectiveAmount, 45);
});

test("misma prioridad: mayor descuento, empate por menos visitas y solo se quema la aplicada", async () => {
  const store = createMemoryStore();
  const client = await sessionCookie(store, "cliente-fiel");
  // Dos campañas sobre el mismo servicio con el mismo %: gana la que
  // pide menos visitas.
  const exigente = await store.createCampaign({
    businessId: BUSINESS_ID,
    name: "Exigente",
    visitsRequired: 5,
    rewardType: "deposit_percent",
    rewardPercent: 10,
    active: true,
    serviceIds: [SERVICE_ID],
  });
  await addVisits(store, client.user.id, SERVICE_ID, 5);

  const reward = await getApplicableReward(
    store,
    BUSINESS_ID,
    client.user.id,
    50,
    SERVICE_ID,
  );
  // Demo: 3 visitas 10% ($5). Exigente: 5 visitas 10% ($5). Empate de
  // descuento → gana la demo por pedir menos visitas.
  assert.equal(reward?.campaignId, "cmp-barberia-demo");

  // Se confirma una cita con ese descuento: se quema solo la demo.
  await sleep(5);
  const cita = await store.createAppointment({
    businessId: BUSINESS_ID,
    serviceId: SERVICE_ID,
    startAt: new Date(Date.now() + 86_400_000).toISOString(),
    endAt: new Date(Date.now() + 90_000_000).toISOString(),
    status: "confirmed",
    depositAmount: 45,
    googleEventId: null,
    peyQrId: "qr-1",
    transactionId: "pago-1",
    customerName: "Cliente Fiel",
    customerPhone: "+529611234567",
    customerUserId: client.user.id,
    discountAmount: 5,
    loyaltyCampaignId: "cmp-barberia-demo",
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  const redemption = await recordRedemptionForConfirmedAppointment(store, cita);
  assert.equal(redemption?.campaignId, "cmp-barberia-demo");
  // Idempotente.
  const otra = await recordRedemptionForConfirmedAppointment(store, cita);
  assert.equal(otra?.id, redemption?.id);
  assert.equal((await store.listRedemptions(client.user.id)).length, 1);

  const progresses = await getCampaignsProgress(store, BUSINESS_ID, client.user.id);
  const byId = new Map(progresses.map((p) => [p.campaign.id, p]));
  // La demo reinició su progreso; la exigente conserva el suyo (la
  // cita con descuento también cuenta como visita para ella).
  assert.equal(byId.get("cmp-barberia-demo")?.visits, 0);
  assert.equal(byId.get("cmp-barberia-demo")?.rewardApplicable, false);
  assert.equal(byId.get(exigente.id)?.visits, 6);
  assert.equal(byId.get(exigente.id)?.rewardApplicable, true);

  // La siguiente recompensa ya es la de la exigente.
  const reward2 = await getApplicableReward(
    store,
    BUSINESS_ID,
    client.user.id,
    50,
    SERVICE_ID,
  );
  assert.equal(reward2?.campaignId, exigente.id);
});

test("sin anticipo no se aplica ni se quema la recompensa; pausada tampoco aplica", async () => {
  const store = createMemoryStore();
  const client = await sessionCookie(store, "cliente-fiel");
  await addVisits(store, client.user.id, SERVICE_ID, 3);

  assert.equal(
    await getApplicableReward(store, BUSINESS_ID, client.user.id, 0, SERVICE_ID),
    null,
  );
  assert.equal((await store.listRedemptions(client.user.id)).length, 0);
  // El progreso sigue ahí para cuando haya anticipo.
  assert.ok(
    await getApplicableReward(store, BUSINESS_ID, client.user.id, 50, SERVICE_ID),
  );

  await store.updateCampaign("cmp-barberia-demo", { active: false });
  assert.equal(
    await getApplicableReward(store, BUSINESS_ID, client.user.id, 50, SERVICE_ID),
    null,
  );
});

test("POST /payments aplica la campaña del servicio y guarda cuál fue en la cita", async () => {
  const store = createMemoryStore();
  const client = await sessionCookie(store, "cliente-fiel");
  const barba = await addService(store, "Barba");
  const campanaBarba = await store.createCampaign({
    businessId: BUSINESS_ID,
    name: "Barba fiel",
    visitsRequired: 2,
    rewardType: "deposit_percent",
    rewardPercent: 20,
    active: true,
    serviceIds: [barba.id],
  });
  await store.saveBankAccount({
    businessId: BUSINESS_ID,
    peyBankAccountId: "cuenta-activa",
    alias: "BBVA negocio",
    status: "ACTIVE",
    holderName: "Negocio",
    clabeLast4: "1234",
    errorMessage: null,
  });
  await addVisits(store, client.user.id, barba.id, 2);
  await addVisits(store, client.user.id, SERVICE_ID, 3);

  const start = new Date(Date.now() + 86_400_000);
  const cita = await store.createAppointment({
    businessId: BUSINESS_ID,
    serviceId: barba.id,
    startAt: start.toISOString(),
    endAt: new Date(start.getTime() + 1_800_000).toISOString(),
    status: "hold",
    depositAmount: 50,
    googleEventId: null,
    peyQrId: null,
    transactionId: null,
    customerName: "Cliente Fiel",
    customerPhone: "+529611234567",
    customerUserId: client.user.id,
    discountAmount: null,
    loyaltyCampaignId: null,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    Response.json({ id: "qr-1", qrString: "payload" }, { status: 201 })) as typeof fetch;
  try {
    const app = buildApp(store);
    const res = await app.inject({
      method: "POST",
      url: "/payments",
      payload: { appointmentId: cita.id },
    });
    assert.equal(res.statusCode, 201);
    // Aplica Barba fiel (20% de $50 = $10), no la demo del otro servicio.
    assert.equal(res.json().reward.campaignId, campanaBarba.id);
    assert.equal(res.json().reward.campaignName, "Barba fiel");
    assert.equal(res.json().reward.discountAmount, 10);
    assert.equal(res.json().reward.effectiveAmount, 40);
    const guardada = await store.getAppointment(cita.id);
    assert.equal(guardada?.discountAmount, 10);
    assert.equal(guardada?.loyaltyCampaignId, campanaBarba.id);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("borrar una campaña borra sus redemptions y la cita conserva su descuento", async () => {
  const store = createMemoryStore();
  const client = await sessionCookie(store, "cliente-fiel");
  await addVisits(store, client.user.id, SERVICE_ID, 3);
  await sleep(5);
  const cita = await store.createAppointment({
    businessId: BUSINESS_ID,
    serviceId: SERVICE_ID,
    startAt: new Date(Date.now() + 86_400_000).toISOString(),
    endAt: new Date(Date.now() + 90_000_000).toISOString(),
    status: "confirmed",
    depositAmount: 45,
    googleEventId: null,
    peyQrId: "qr-1",
    transactionId: "pago-1",
    customerName: "Cliente Fiel",
    customerPhone: "+529611234567",
    customerUserId: client.user.id,
    discountAmount: 5,
    loyaltyCampaignId: "cmp-barberia-demo",
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  await recordRedemptionForConfirmedAppointment(store, cita);
  assert.equal((await store.listRedemptions(client.user.id)).length, 1);

  await store.deleteCampaign("cmp-barberia-demo");
  assert.equal((await store.listRedemptions(client.user.id)).length, 0);
  const guardada = await store.getAppointment(cita.id);
  assert.equal(guardada?.discountAmount, 5);
  assert.equal(guardada?.loyaltyCampaignId, null);
});

test("cita vieja con descuento sin campaña: solo se atribuye si hay una sola campaña", async () => {
  const store = createMemoryStore();
  const client = await sessionCookie(store, "cliente-fiel");
  const citaVieja = await store.createAppointment({
    businessId: BUSINESS_ID,
    serviceId: SERVICE_ID,
    startAt: new Date(Date.now() + 86_400_000).toISOString(),
    endAt: new Date(Date.now() + 90_000_000).toISOString(),
    status: "confirmed",
    depositAmount: 45,
    googleEventId: null,
    peyQrId: "qr-1",
    transactionId: "pago-1",
    customerName: "Cliente Fiel",
    customerPhone: "+529611234567",
    customerUserId: client.user.id,
    discountAmount: 5,
    loyaltyCampaignId: null,
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  // Una sola campaña (la demo): es la que dio el descuento.
  const redemption = await recordRedemptionForConfirmedAppointment(store, citaVieja);
  assert.equal(redemption?.campaignId, "cmp-barberia-demo");

  // Con varias campañas y sin campaña guardada, no se quema ninguna.
  const store2 = createMemoryStore();
  const client2 = await sessionCookie(store2, "cliente-fiel");
  await store2.createCampaign({
    businessId: BUSINESS_ID,
    name: "Otra",
    visitsRequired: 2,
    rewardType: "deposit_percent",
    rewardPercent: 20,
    active: true,
    serviceIds: [SERVICE_ID],
  });
  const citaAmbigua = await store2.createAppointment({
    businessId: BUSINESS_ID,
    serviceId: SERVICE_ID,
    startAt: new Date(Date.now() + 86_400_000).toISOString(),
    endAt: new Date(Date.now() + 90_000_000).toISOString(),
    status: "confirmed",
    depositAmount: 45,
    googleEventId: null,
    peyQrId: "qr-1",
    transactionId: "pago-1",
    customerName: "Cliente Fiel",
    customerPhone: "+529611234567",
    customerUserId: client2.user.id,
    discountAmount: 5,
    loyaltyCampaignId: null,
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  assert.equal(
    await recordRedemptionForConfirmedAppointment(store2, citaAmbigua),
    null,
  );
  assert.equal((await store2.listRedemptions(client2.user.id)).length, 0);
});

test("/cliente/citas trae el progreso de cada campaña activa con sus servicios", async () => {
  const store = createMemoryStore();
  const client = await sessionCookie(store, "cliente-fiel");
  const barba = await addService(store, "Barba");
  await store.createCampaign({
    businessId: BUSINESS_ID,
    name: "Barba fiel",
    visitsRequired: 2,
    rewardType: "deposit_percent",
    rewardPercent: 20,
    active: true,
    serviceIds: [barba.id],
  });
  await store.createCampaign({
    businessId: BUSINESS_ID,
    name: "Pausada",
    visitsRequired: 2,
    rewardType: "deposit_percent",
    rewardPercent: 30,
    active: false,
    serviceIds: [SERVICE_ID],
  });
  await addVisits(store, client.user.id, SERVICE_ID, 3);
  await addVisits(store, client.user.id, barba.id, 1);

  const app = buildApp(store);
  const res = await app.inject({
    method: "GET",
    url: "/cliente/citas",
    headers: { cookie: client.cookie },
  });
  assert.equal(res.statusCode, 200);
  const negocio = res.json().negocios[0];
  // Solo activas: la demo y Barba fiel; la pausada no se muestra.
  assert.equal(negocio.campaigns.length, 2);
  const demo = negocio.campaigns.find(
    (c: { id: string }) => c.id === "cmp-barberia-demo",
  );
  assert.equal(demo.visits, 3);
  assert.equal(demo.rewardApplicable, true);
  assert.deepEqual(demo.serviceNames, ["Corte + barba"]);
  const barbaFiel = negocio.campaigns.find(
    (c: { name: string }) => c.name === "Barba fiel",
  );
  assert.equal(barbaFiel.visits, 1);
  assert.equal(barbaFiel.rewardApplicable, false);
  assert.deepEqual(barbaFiel.serviceNames, ["Barba"]);
});
