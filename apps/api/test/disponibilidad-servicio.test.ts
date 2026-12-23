// Selector de servicio en Generar cita:
// - GET /availability?serviceId= ofrece los huecos de ese servicio,
//   con su duración y su estado de anticipo/deshabilitado.
// - Sin serviceId, el comportamiento de siempre: primer servicio
//   habilitado (la página pública usa la misma ruta).
// - serviceId inexistente o de otro negocio: 404 sin filtrar datos.
// - POST /bookings rechaza un servicio de otro negocio.
// Se prueba contra las rutas reales con el store en memoria. El
// negocio demo abre 10:00–18:00 con periodos de 60 min.
process.env.PEY_API_KEY = process.env.PEY_API_KEY ?? "clave-de-prueba";

import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { createMemoryStore, type AppointmentStore } from "../src/store";
import { availabilityRoutes } from "../src/routes/availability";
import { bookingRoutes } from "../src/routes/bookings";
import { hashToken, SESSION_COOKIE } from "../src/services/session";

const BUSINESS_ID = "biz-barberia-demo";
const DEMO_SERVICE_ID = "svc-corte-barba";

function futureDate(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return d.toISOString().slice(0, 10);
}
const DATE = futureDate(7);

function buildApp(store: AppointmentStore) {
  const app = Fastify();
  availabilityRoutes(app, store);
  bookingRoutes(app, store);
  return app;
}

// Negocio demo con dos servicios extra sin anticipo: uno corto y uno
// largo. El demo (60 min, anticipo $50, sin cuenta de pagos) queda
// deshabilitado y es el primero de la lista.
async function storeConServicios() {
  const store = createMemoryStore();
  const barba = await store.createService({
    id: "svc-barba",
    businessId: BUSINESS_ID,
    name: "Barba",
    description: "Perfilado con navaja",
    durationMin: 30,
    depositAmount: 0,
  });
  const largo = await store.createService({
    id: "svc-largo",
    businessId: BUSINESS_ID,
    name: "Servicio largo",
    description: "",
    durationMin: 120,
    depositAmount: 0,
  });
  return { store, barba, largo };
}

async function ownerCookie(store: AppointmentStore) {
  const { user } = await store.upsertUserByGoogleSub({
    googleSub: "dueno",
    email: "dueno@example.com",
    name: "Dueño",
    avatarUrl: null,
  });
  const business = await store.getBusiness(BUSINESS_ID);
  await store.saveBusiness({ ...business!, ownerId: user.id });
  const token = "token-dueno";
  const now = new Date();
  await store.createSession({
    userId: user.id,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + 86_400_000).toISOString(),
    lastUsedAt: now.toISOString(),
    userAgent: null,
  });
  return `${SESSION_COOKIE}=${token}`;
}

test("sin serviceId se ofrece el primer servicio habilitado, como siempre", async () => {
  const { store, barba } = await storeConServicios();
  const app = buildApp(store);

  const res = await app.inject({
    method: "GET",
    url: `/availability?slug=barberia-demo&date=${DATE}`,
  });
  assert.equal(res.statusCode, 200);
  // El demo está deshabilitado, así que manda Barba (30 min: aparta un
  // periodo de 60, último inicio 17:00).
  assert.equal(res.json().service.id, barba.id);
  assert.equal(res.json().serviceDisabled, false);
  assert.equal(res.json().requiresDeposit, false);
  assert.equal(res.json().slots.length, 8);
  assert.match(res.json().slots.at(-1), /T17:00/);
  // La lista completa viaja para poblar el selector, con el
  // deshabilitado marcado.
  assert.equal(res.json().services.length, 3);
  const demo = res.json().services.find((s: { id: string }) => s.id === DEMO_SERVICE_ID);
  assert.equal(demo.disabled, true);
});

test("con serviceId se ofrecen los huecos de ese servicio según su duración", async () => {
  const { store, largo } = await storeConServicios();
  const app = buildApp(store);

  const res = await app.inject({
    method: "GET",
    url: `/availability?slug=barberia-demo&date=${DATE}&serviceId=${largo.id}`,
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().service.id, largo.id);
  assert.equal(res.json().serviceDisabled, false);
  // 120 min apartan dos periodos: último inicio 16:00, 7 huecos.
  assert.equal(res.json().slots.length, 7);
  assert.match(res.json().slots.at(-1), /T16:00/);
});

test("serviceId de un servicio deshabilitado: aviso y sin huecos", async () => {
  const { store } = await storeConServicios();
  const app = buildApp(store);
  const cookie = await ownerCookie(store);

  const res = await app.inject({
    method: "GET",
    url: `/availability?slug=barberia-demo&date=${DATE}&serviceId=${DEMO_SERVICE_ID}`,
    headers: { cookie },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().service.id, DEMO_SERVICE_ID);
  assert.equal(res.json().serviceDisabled, true);
  assert.equal(res.json().disabledReasonCode, "sin-cuenta-pagos");
  // Al dueño se le dice la razón exacta.
  assert.match(res.json().disabledReason, /cuenta de pagos/);
  assert.deepEqual(res.json().slots, []);
});

test("serviceId inexistente o de otro negocio: 404 sin filtrar", async () => {
  const { store } = await storeConServicios();
  const otro = await store.createBusiness({
    id: "biz-otro",
    slug: "otro-negocio",
    name: "Otro negocio",
    agendaVisibility: "public",
    openMinutes: 600,
    closeMinutes: 1080,
    slotMinutes: 60,
    ownerId: null,
    calendarId: null,
    googleAccessToken: null,
    googleRefreshToken: null,
  });
  const ajeno = await store.createService({
    id: "svc-ajeno",
    businessId: otro.id,
    name: "Ajeno",
    description: "",
    durationMin: 30,
    depositAmount: 0,
  });
  const app = buildApp(store);

  for (const serviceId of ["no-existe", ajeno.id]) {
    const res = await app.inject({
      method: "GET",
      url: `/availability?slug=barberia-demo&date=${DATE}&serviceId=${serviceId}`,
    });
    assert.equal(res.statusCode, 404, serviceId);
    assert.equal(res.json().error, "Servicio no encontrado");
    assert.equal(res.json().service, undefined);
    assert.equal(res.json().services, undefined);
  }
});

test("POST /bookings rechaza un servicio de otro negocio", async () => {
  const { store } = await storeConServicios();
  const otro = await store.createBusiness({
    id: "biz-otro",
    slug: "otro-negocio",
    name: "Otro negocio",
    agendaVisibility: "public",
    openMinutes: 600,
    closeMinutes: 1080,
    slotMinutes: 60,
    ownerId: null,
    calendarId: null,
    googleAccessToken: null,
    googleRefreshToken: null,
  });
  const ajeno = await store.createService({
    id: "svc-ajeno",
    businessId: otro.id,
    name: "Ajeno",
    description: "",
    durationMin: 30,
    depositAmount: 0,
  });
  const app = buildApp(store);

  const res = await app.inject({
    method: "POST",
    url: "/bookings",
    payload: {
      businessId: BUSINESS_ID,
      serviceId: ajeno.id,
      startAt: `${DATE}T11:00:00-06:00`,
      customerName: "Cliente",
      customerPhone: "+529611234567",
      source: "customer",
    },
  });
  assert.equal(res.statusCode, 404);
  assert.equal(res.json().error, "Negocio o servicio no encontrado");
  assert.equal((await store.listAppointmentsByBusiness(BUSINESS_ID)).length, 0);
});
