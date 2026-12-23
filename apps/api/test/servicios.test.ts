// Página de Servicios del dashboard: CRUD de servicios del negocio.
// - Crear, listar (con el estado de deshabilitado), editar completo,
//   edición rápida (solo nombre y descripción) y el PATCH de solo
//   anticipo que ya usaba la alerta de Resumen.
// - Solo el dueño: sin sesión 401, con sesión de otro 403.
// - Borrar un servicio borra también sus citas.
// Se prueba contra las rutas reales con el store en memoria.
process.env.PEY_API_KEY = process.env.PEY_API_KEY ?? "clave-de-prueba";

import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { createMemoryStore, type AppointmentStore } from "../src/store";
import { authRoutes } from "../src/routes/auth";
import { businessRoutes } from "../src/routes/businesses";
import { hashToken, SESSION_COOKIE } from "../src/services/session";

const BUSINESS_ID = "biz-barberia-demo";
const SERVICE_ID = "svc-corte-barba";
const BASE = "/businesses/barberia-demo/services";

function buildApp(store: AppointmentStore) {
  const app = Fastify();
  authRoutes(app, store);
  businessRoutes(app, store);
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

test("crear y listar servicios, con el deshabilitado marcado", async () => {
  const store = createMemoryStore();
  const owner = await ownerSession(store);
  const app = buildApp(store);

  // El servicio demo tiene anticipo $50 y no hay cuenta de pagos:
  // sale deshabilitado con su razón para el dueño.
  const list = await app.inject({
    method: "GET",
    url: BASE,
    headers: { cookie: owner.cookie },
  });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().services.length, 1);
  assert.equal(list.json().services[0].id, SERVICE_ID);
  assert.equal(list.json().services[0].description, "");
  assert.equal(list.json().services[0].disabled, true);
  assert.match(list.json().services[0].disabledReason, /cuenta de pagos/);

  // Crear uno sin anticipo y con descripción: nace habilitado.
  const created = await app.inject({
    method: "POST",
    url: BASE,
    headers: { cookie: owner.cookie },
    payload: {
      name: "  Barba  ",
      description: "Perfilado con navaja",
      durationMin: 30,
      depositAmount: 0,
    },
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().service.name, "Barba");
  assert.equal(created.json().service.description, "Perfilado con navaja");
  assert.equal(created.json().service.disabled, false);

  // Sin descripción en el cuerpo: queda vacía, no undefined.
  const sinDescripcion = await app.inject({
    method: "POST",
    url: BASE,
    headers: { cookie: owner.cookie },
    payload: { name: "Consulta", durationMin: 15, depositAmount: 0 },
  });
  assert.equal(sinDescripcion.statusCode, 201);
  assert.equal(sinDescripcion.json().service.description, "");

  const list2 = await app.inject({
    method: "GET",
    url: BASE,
    headers: { cookie: owner.cookie },
  });
  assert.equal(list2.json().services.length, 3);
});

test("editar completo, edición rápida y solo anticipo (compatibilidad)", async () => {
  const store = createMemoryStore();
  const owner = await ownerSession(store);
  const app = buildApp(store);
  const url = `${BASE}/${SERVICE_ID}`;

  // Edición completa de la tarjeta expandida.
  const full = await app.inject({
    method: "PATCH",
    url,
    headers: { cookie: owner.cookie },
    payload: {
      name: "Corte y barba premium",
      description: "Con toalla caliente",
      durationMin: 75,
      depositAmount: 80,
    },
  });
  assert.equal(full.statusCode, 200);
  assert.equal(full.json().service.name, "Corte y barba premium");
  assert.equal(full.json().service.description, "Con toalla caliente");
  assert.equal(full.json().service.durationMin, 75);
  assert.equal(full.json().service.depositAmount, 80);
  // Sigue deshabilitado: anticipo sin cuenta de pagos.
  assert.equal(full.json().service.disabled, true);

  // Edición rápida: solo nombre y descripción, lo demás no se toca.
  const quick = await app.inject({
    method: "PATCH",
    url,
    headers: { cookie: owner.cookie },
    payload: { name: "Corte + barba", description: "" },
  });
  assert.equal(quick.statusCode, 200);
  assert.equal(quick.json().service.name, "Corte + barba");
  assert.equal(quick.json().service.description, "");
  assert.equal(quick.json().service.durationMin, 75);
  assert.equal(quick.json().service.depositAmount, 80);

  // Solo anticipo, como lo manda la alerta de Resumen: quitarlo
  // habilita el servicio.
  const depositOnly = await app.inject({
    method: "PATCH",
    url,
    headers: { cookie: owner.cookie },
    payload: { depositAmount: 0 },
  });
  assert.equal(depositOnly.statusCode, 200);
  assert.equal(depositOnly.json().service.depositAmount, 0);
  assert.equal(depositOnly.json().service.disabled, false);
  assert.equal(depositOnly.json().service.durationMin, 75);
});

test("validaciones al crear y editar", async () => {
  const store = createMemoryStore();
  const owner = await ownerSession(store);
  const app = buildApp(store);
  const headers = { cookie: owner.cookie };

  for (const payload of [
    { name: "", durationMin: 30, depositAmount: 0 },
    { name: "   ", durationMin: 30, depositAmount: 0 },
    { name: "X", durationMin: 0, depositAmount: 0 },
    { name: "X", durationMin: -5, depositAmount: 0 },
    { name: "X", durationMin: 30.5, depositAmount: 0 },
    { name: "X", durationMin: 30, depositAmount: -1 },
    { name: "X", durationMin: 30 },
    { durationMin: 30, depositAmount: 0 },
  ]) {
    const res = await app.inject({ method: "POST", url: BASE, headers, payload });
    assert.equal(res.statusCode, 400, JSON.stringify(payload));
  }

  for (const payload of [
    {},
    { name: "" },
    { durationMin: 0 },
    { depositAmount: -10 },
    { description: "x".repeat(501) },
  ]) {
    const res = await app.inject({
      method: "PATCH",
      url: `${BASE}/${SERVICE_ID}`,
      headers,
      payload,
    });
    assert.equal(res.statusCode, 400, JSON.stringify(payload));
  }

  // Servicio inexistente: 404.
  const missing = await app.inject({
    method: "PATCH",
    url: `${BASE}/no-existe`,
    headers,
    payload: { name: "X" },
  });
  assert.equal(missing.statusCode, 404);
});

test("solo el dueño: sin sesión 401 y otro usuario 403", async () => {
  const store = createMemoryStore();
  const owner = await ownerSession(store);
  const otro = await sessionCookie(store, "otro");
  const app = buildApp(store);

  for (const method of ["GET", "POST"] as const) {
    const sinSesion = await app.inject({
      method,
      url: BASE,
      payload: method === "POST" ? { name: "X", durationMin: 30, depositAmount: 0 } : undefined,
    });
    assert.equal(sinSesion.statusCode, 401, method);
    const noDueno = await app.inject({
      method,
      url: BASE,
      headers: { cookie: otro.cookie },
      payload: method === "POST" ? { name: "X", durationMin: 30, depositAmount: 0 } : undefined,
    });
    assert.equal(noDueno.statusCode, 403, method);
  }

  const patchOtro = await app.inject({
    method: "PATCH",
    url: `${BASE}/${SERVICE_ID}`,
    headers: { cookie: otro.cookie },
    payload: { name: "Hackeado" },
  });
  assert.equal(patchOtro.statusCode, 403);

  const deleteOtro = await app.inject({
    method: "DELETE",
    url: `${BASE}/${SERVICE_ID}`,
    headers: { cookie: otro.cookie },
  });
  assert.equal(deleteOtro.statusCode, 403);

  // Nada cambió.
  const service = await store.getService(SERVICE_ID);
  assert.equal(service?.name, "Corte + barba");
  assert.ok(owner.cookie);
});

test("borrar un servicio borra también sus citas", async () => {
  const store = createMemoryStore();
  const owner = await ownerSession(store);
  const app = buildApp(store);

  const created = await app.inject({
    method: "POST",
    url: BASE,
    headers: { cookie: owner.cookie },
    payload: { name: "Temporal", durationMin: 30, depositAmount: 0 },
  });
  const serviceId = created.json().service.id as string;

  const startAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
  const appt = await store.createAppointment({
    businessId: BUSINESS_ID,
    serviceId,
    startAt,
    endAt: startAt,
    status: "confirmed",
    depositAmount: 0,
    googleEventId: null,
    peyQrId: null,
    transactionId: null,
    customerName: "Cliente",
    customerPhone: "+529611234567",
    customerUserId: null,
    discountAmount: null,
    expiresAt: startAt,
  });
  // Una cita de otro servicio no se toca.
  const otherAppt = await store.createAppointment({
    businessId: BUSINESS_ID,
    serviceId: SERVICE_ID,
    startAt,
    endAt: startAt,
    status: "confirmed",
    depositAmount: 50,
    googleEventId: null,
    peyQrId: null,
    transactionId: null,
    customerName: "Cliente",
    customerPhone: "+529611234567",
    customerUserId: null,
    discountAmount: null,
    expiresAt: startAt,
  });

  const deleted = await app.inject({
    method: "DELETE",
    url: `${BASE}/${serviceId}`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(deleted.statusCode, 200);
  assert.equal(deleted.json().deleted, true);
  assert.equal(await store.getService(serviceId), undefined);
  assert.equal(await store.getAppointment(appt.id), undefined);
  assert.ok(await store.getAppointment(otherAppt.id));

  // Borrar de nuevo: 404.
  const again = await app.inject({
    method: "DELETE",
    url: `${BASE}/${serviceId}`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(again.statusCode, 404);
});
