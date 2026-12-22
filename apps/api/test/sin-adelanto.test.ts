// Servicios deshabilitados y confirmación sin anticipo (corrección de
// Axel 2026-12-22 sobre el #79):
// - Servicio con anticipo sin forma de cobrarlo: deshabilitado en
//   reserva pública, cita manual y POST /payments. Nada de confirmar
//   sin cobro en silencio; el dashboard alerta al dueño con la razón y
//   la página pública se lo dice al cliente.
// - Servicio sin anticipo: el cliente confirma con un botón explícito
//   (en la página pública al reservar; en /confirmar/[id] para la cita
//   manual). Entrar al link no confirma nada.
// - Con cuenta activa, el flujo de anticipo sigue como hoy.
// Se prueba contra las rutas reales con el store en memoria; Google y
// Pey se sustituyen con fetch falso. Sin PEY_API_KEY, el refresco de
// una cuenta en validación falla y se decide con el estado guardado,
// como en producción si Pey no responde.
process.env.PEY_API_KEY = "";

import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { createMemoryStore, type AppointmentStore } from "../src/store";
import { availabilityRoutes } from "../src/routes/availability";
import { bookingRoutes } from "../src/routes/bookings";
import { paymentRoutes } from "../src/routes/payments";
import { authRoutes } from "../src/routes/auth";
import { businessRoutes } from "../src/routes/businesses";
import {
  CODI_NOT_ENABLED_MARKER,
  depositStateForAccount,
} from "../src/services/deposit";
import { getApplicableReward } from "../src/services/loyalty";
import { hashToken, SESSION_COOKIE } from "../src/services/session";

const BUSINESS_ID = "biz-barberia-demo";
const SERVICE_ID = "svc-corte-barba";

// Fecha futura dentro del horario demo (10:00–18:00, periodos de 60).
function futureDate(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return d.toISOString().slice(0, 10);
}
const DATE = futureDate(7);
const SLOT = `${DATE}T11:00:00-06:00`;
const SLOT2 = `${DATE}T12:00:00-06:00`;

function buildApp(store: AppointmentStore) {
  const app = Fastify();
  availabilityRoutes(app, store);
  bookingRoutes(app, store);
  paymentRoutes(app, store);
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

function bookingBody(startAt: string, source = "customer", serviceId = SERVICE_ID) {
  return {
    businessId: BUSINESS_ID,
    serviceId,
    startAt,
    customerName: "Cliente Prueba",
    customerPhone: "9611234567",
    source,
  };
}

async function saveAccount(
  store: AppointmentStore,
  status: "PENDING" | "PROCESSING" | "ACTIVE" | "ERROR",
  errorMessage: string | null = null,
) {
  await store.saveBankAccount({
    businessId: BUSINESS_ID,
    peyBankAccountId: `cuenta-${status.toLowerCase()}`,
    alias: "BBVA negocio",
    status,
    holderName: "Negocio",
    clabeLast4: "1234",
    errorMessage,
  });
}

test("depositStateForAccount: tres modos según anticipo y cuenta", () => {
  const account = (status: "PENDING" | "PROCESSING" | "ACTIVE" | "ERROR", errorMessage: string | null = null) =>
    ({
      id: "1",
      businessId: BUSINESS_ID,
      peyBankAccountId: "pey-1",
      alias: "BBVA",
      status,
      holderName: "Negocio",
      clabeLast4: "1234",
      errorMessage,
      createdAt: "",
      updatedAt: "",
    }) as const;

  // Sin anticipo: nunca deshabilitado, haya cuenta o no.
  assert.equal(depositStateForAccount(null, 0).disabled, false);
  assert.equal(depositStateForAccount(null, 0).requiresDeposit, false);
  // Con anticipo y cuenta activa: se cobra.
  assert.equal(depositStateForAccount(account("ACTIVE"), 50).requiresDeposit, true);
  assert.equal(depositStateForAccount(account("ACTIVE"), 50).disabled, false);
  // Con anticipo sin forma de cobrar: deshabilitado con su razón.
  assert.equal(depositStateForAccount(null, 50).reasonCode, "sin-cuenta-pagos");
  assert.equal(depositStateForAccount(account("PENDING"), 50).reasonCode, "cuenta-en-validacion");
  assert.equal(depositStateForAccount(account("PROCESSING"), 50).reasonCode, "cuenta-en-validacion");
  assert.equal(depositStateForAccount(account("ERROR"), 50).reasonCode, "cuenta-rechazada");
  assert.equal(
    depositStateForAccount(account("ACTIVE", CODI_NOT_ENABLED_MARKER), 50).reasonCode,
    "cuenta-sin-codi",
  );
  for (const state of [
    depositStateForAccount(null, 50),
    depositStateForAccount(account("ERROR"), 50),
  ]) {
    assert.equal(state.disabled, true);
    assert.equal(state.requiresDeposit, false);
    assert.ok(state.ownerReason);
    assert.match(state.clientMessage ?? "", /no está disponible/);
  }
});

test("sin cuenta: servicio con anticipo deshabilitado en público, manual y payments", async () => {
  const store = createMemoryStore();
  const owner = await ownerSession(store);
  const app = buildApp(store);

  // Página pública: sin huecos y con el aviso para el cliente.
  const availability = await app.inject({
    method: "GET",
    url: `/availability?slug=barberia-demo&date=${DATE}`,
  });
  assert.equal(availability.statusCode, 200);
  assert.equal(availability.json().serviceDisabled, true);
  assert.equal(availability.json().disabledReasonCode, "sin-cuenta-pagos");
  assert.match(availability.json().disabledReason, /no está disponible/);
  assert.deepEqual(availability.json().slots, []);

  // Al dueño, la disponibilidad le dice la razón exacta.
  const ownerAvailability = await app.inject({
    method: "GET",
    url: `/availability?slug=barberia-demo&date=${DATE}`,
    headers: { cookie: owner.cookie },
  });
  assert.match(ownerAvailability.json().disabledReason, /cuenta de pagos conectada/);

  // Reserva pública: rechazada, no confirmada sin cobro.
  const publicBooking = await app.inject({
    method: "POST",
    url: "/bookings",
    payload: bookingBody(SLOT),
  });
  assert.equal(publicBooking.statusCode, 403);
  assert.equal(publicBooking.json().code, "service_disabled");
  assert.match(publicBooking.json().error, /no está disponible/);

  // Cita manual: rechazada con la razón y cómo resolverlo.
  const manualBooking = await app.inject({
    method: "POST",
    url: "/bookings",
    headers: { cookie: owner.cookie },
    payload: bookingBody(SLOT, "business"),
  });
  assert.equal(manualBooking.statusCode, 403);
  assert.equal(manualBooking.json().code, "service_disabled");
  assert.match(manualBooking.json().error, /está deshabilitado/);
  assert.match(manualBooking.json().error, /quita el anticipo/);

  // Ninguna cita se creó.
  assert.equal((await store.listAppointmentsByBusiness(BUSINESS_ID)).length, 0);

  // Un hold previo con anticipo tampoco se confirma gratis en
  // /payments ni con el botón de confirmación.
  const hold = await store.createAppointment({
    businessId: BUSINESS_ID,
    serviceId: SERVICE_ID,
    startAt: new Date(SLOT).toISOString(),
    endAt: new Date(new Date(SLOT).getTime() + 3_600_000).toISOString(),
    status: "hold",
    depositAmount: 50,
    googleEventId: null,
    peyQrId: null,
    transactionId: null,
    customerName: "Cliente Prueba",
    customerPhone: "+529611234567",
    customerUserId: null,
    discountAmount: null,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  });
  const payment = await app.inject({
    method: "POST",
    url: "/payments",
    payload: { appointmentId: hold.id },
  });
  assert.equal(payment.statusCode, 403);
  assert.equal(payment.json().code, "service_disabled");
  assert.match(payment.json().error, /no está disponible/);

  const confirm = await app.inject({
    method: "POST",
    url: `/appointments/${hold.id}/confirm`,
  });
  assert.equal(confirm.statusCode, 403);
  assert.equal(confirm.json().code, "service_disabled");

  // La cita sigue en hold: nadie la confirmó sin cobro.
  assert.equal((await store.getAppointment(hold.id))?.status, "hold");

  // /confirmar se lo dice al cliente sin confirmar nada al entrar.
  const detail = await app.inject({ method: "GET", url: `/appointments/${hold.id}` });
  assert.equal(detail.json().serviceDisabled, true);
  assert.match(detail.json().disabledReason, /no está disponible/);
  assert.equal(detail.json().canConfirmWithoutDeposit, false);
  assert.equal((await store.getAppointment(hold.id))?.status, "hold");
});

test("cuenta en validación o rechazada: deshabilitado con su razón", async () => {
  for (const [status, reasonCode] of [
    ["PROCESSING", "cuenta-en-validacion"],
    ["ERROR", "cuenta-rechazada"],
  ] as const) {
    const store = createMemoryStore();
    await saveAccount(store, status);
    const app = buildApp(store);
    const availability = await app.inject({
      method: "GET",
      url: `/availability?slug=barberia-demo&date=${DATE}`,
    });
    assert.equal(availability.json().serviceDisabled, true, status);
    assert.equal(availability.json().disabledReasonCode, reasonCode, status);
    const created = await app.inject({
      method: "POST",
      url: "/bookings",
      payload: bookingBody(SLOT),
    });
    assert.equal(created.statusCode, 403, status);
  }
});

test("dashboard: alerta con servicios deshabilitados y quitar el anticipo lo habilita", async () => {
  const store = createMemoryStore();
  const owner = await ownerSession(store);
  const app = buildApp(store);

  const me = await app.inject({
    method: "GET",
    url: "/auth/me",
    headers: { cookie: owner.cookie },
  });
  assert.equal(me.statusCode, 200);
  const disabled = me.json().businesses[0].disabledServices;
  assert.equal(disabled.length, 1);
  assert.equal(disabled[0].name, "Corte + barba");
  assert.equal(disabled[0].depositAmount, 50);
  assert.equal(disabled[0].reasonCode, "sin-cuenta-pagos");
  assert.match(disabled[0].reason, /cuenta de pagos conectada/);

  // La acción de la alerta: quitar el anticipo.
  const patch = await app.inject({
    method: "PATCH",
    url: `/businesses/barberia-demo/services/${SERVICE_ID}`,
    headers: { cookie: owner.cookie },
    payload: { depositAmount: 0 },
  });
  assert.equal(patch.statusCode, 200);
  assert.equal(patch.json().service.depositAmount, 0);

  const meAfter = await app.inject({
    method: "GET",
    url: "/auth/me",
    headers: { cookie: owner.cookie },
  });
  assert.deepEqual(meAfter.json().businesses[0].disabledServices, []);

  // Y ya se puede reservar: sin anticipo, el botón público confirma.
  const created = await app.inject({
    method: "POST",
    url: "/bookings",
    payload: bookingBody(SLOT),
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().appointment.status, "confirmed");
  assert.equal(created.json().appointment.depositAmount, 0);
});

test("otro servicio habilitado sigue reservable aunque uno esté deshabilitado", async () => {
  const store = createMemoryStore();
  const free = await store.createService({
    businessId: BUSINESS_ID,
    name: "Consulta",
    description: "",
    durationMin: 60,
    depositAmount: 0,
  });
  const app = buildApp(store);

  const availability = await app.inject({
    method: "GET",
    url: `/availability?slug=barberia-demo&date=${DATE}`,
  });
  assert.equal(availability.json().serviceDisabled, false);
  assert.equal(availability.json().service.id, free.id);
  assert.ok(availability.json().slots.includes(SLOT));
  const listed = availability.json().services;
  assert.equal(listed.find((s: { id: string }) => s.id === SERVICE_ID).disabled, true);
  assert.equal(listed.find((s: { id: string }) => s.id === free.id).disabled, false);

  const created = await app.inject({
    method: "POST",
    url: "/bookings",
    payload: bookingBody(SLOT, "customer", free.id),
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().appointment.status, "confirmed");
});

test("con cuenta ACTIVE: la reserva sigue en hold esperando el anticipo", async () => {
  const store = createMemoryStore();
  await saveAccount(store, "ACTIVE");
  const app = buildApp(store);

  const availability = await app.inject({
    method: "GET",
    url: `/availability?slug=barberia-demo&date=${DATE}`,
  });
  assert.equal(availability.json().requiresDeposit, true);
  assert.equal(availability.json().serviceDisabled, false);
  assert.ok(availability.json().slots.includes(SLOT));

  const created = await app.inject({
    method: "POST",
    url: "/bookings",
    payload: bookingBody(SLOT),
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().requiresDeposit, true);
  assert.equal(created.json().appointment.status, "hold");
  assert.equal(created.json().appointment.depositAmount, 50);

  // El botón sin anticipo no confirma una cita con anticipo cobrable.
  const confirm = await app.inject({
    method: "POST",
    url: `/appointments/${created.json().appointment.id}/confirm`,
  });
  assert.equal(confirm.statusCode, 409);
  assert.equal(confirm.json().code, "requires_deposit");
});

test("cita manual sin anticipo: entrar al link no confirma, el botón sí", async () => {
  const store = createMemoryStore();
  await store.updateService(SERVICE_ID, { depositAmount: 0 });
  const owner = await ownerSession(store);
  const app = buildApp(store);

  const created = await app.inject({
    method: "POST",
    url: "/bookings",
    headers: { cookie: owner.cookie },
    payload: bookingBody(SLOT, "business"),
  });
  assert.equal(created.statusCode, 201);
  const { appointment, requiresDeposit } = created.json();
  assert.equal(requiresDeposit, false);
  // Nace apartada, NO confirmada: falta el botón del cliente.
  assert.equal(appointment.status, "hold");
  assert.equal(appointment.depositAmount, 0);

  // Entrar al link (consultar la cita) no confirma nada.
  const detail = await app.inject({ method: "GET", url: `/appointments/${appointment.id}` });
  assert.equal(detail.json().appointment.status, "hold");
  assert.equal(detail.json().canConfirmWithoutDeposit, true);
  assert.equal((await store.getAppointment(appointment.id))?.status, "hold");

  // /payments tampoco la confirma: no hay anticipo que cobrar.
  const payment = await app.inject({
    method: "POST",
    url: "/payments",
    payload: { appointmentId: appointment.id },
  });
  assert.equal(payment.statusCode, 409);
  assert.equal(payment.json().code, "sin_anticipo");
  assert.equal((await store.getAppointment(appointment.id))?.status, "hold");

  // El botón del cliente sí confirma. Doble toque: idempotente.
  const confirm = await app.inject({
    method: "POST",
    url: `/appointments/${appointment.id}/confirm`,
  });
  assert.equal(confirm.statusCode, 200);
  assert.equal(confirm.json().appointment.status, "confirmed");
  const again = await app.inject({
    method: "POST",
    url: `/appointments/${appointment.id}/confirm`,
  });
  assert.equal(again.statusCode, 200);
  assert.equal(again.json().appointment.status, "confirmed");

  // Y se puede reclamar a la cuenta del cliente (lealtad).
  const client = await sessionCookie(store, "cliente");
  const claim = await app.inject({
    method: "POST",
    url: `/appointments/${appointment.id}/claim`,
    headers: { cookie: client.cookie },
    payload: { phone: "9611234567" },
  });
  assert.equal(claim.statusCode, 200);
  assert.equal(claim.json().appointment.customerUserId, client.user.id);
});

test("sin anticipo no se quema la recompensa de lealtad", async () => {
  const store = createMemoryStore();
  await store.updateService(SERVICE_ID, { depositAmount: 0 });
  const client = await sessionCookie(store, "cliente-fiel");
  // Campaña demo: 10% tras 3 visitas confirmadas. Tres visitas previas.
  for (let i = 0; i < 3; i++) {
    const start = new Date(Date.now() - (i + 1) * 86_400_000);
    await store.createAppointment({
      businessId: BUSINESS_ID,
      serviceId: SERVICE_ID,
      startAt: start.toISOString(),
      endAt: new Date(start.getTime() + 3_600_000).toISOString(),
      status: "confirmed",
      depositAmount: 50,
      googleEventId: null,
      peyQrId: null,
      transactionId: "pago-previo",
      customerName: "Cliente Fiel",
      customerPhone: "+529611234567",
      customerUserId: client.user.id,
      discountAmount: null,
      expiresAt: start.toISOString(),
    });
  }
  assert.ok(await getApplicableReward(store, BUSINESS_ID, client.user.id, 50));

  const app = buildApp(store);
  const created = await app.inject({
    method: "POST",
    url: "/bookings",
    headers: { cookie: client.cookie },
    payload: bookingBody(SLOT2),
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().appointment.status, "confirmed");
  assert.equal(created.json().appointment.discountAmount, null);

  assert.equal((await store.listRedemptions(client.user.id)).length, 0);
  assert.ok(await getApplicableReward(store, BUSINESS_ID, client.user.id, 50));
});

test("Pey rechaza el QR por CoDi no habilitado: mensaje claro, sin confirmar y servicio deshabilitado", async () => {
  const store = createMemoryStore();
  const owner = await ownerSession(store);
  await saveAccount(store, "ACTIVE");
  const app = buildApp(store);

  const created = await app.inject({
    method: "POST",
    url: "/bookings",
    payload: bookingBody(SLOT),
  });
  assert.equal(created.json().appointment.status, "hold");
  const appointmentId = created.json().appointment.id;

  const originalFetch = globalThis.fetch;
  process.env.PEY_API_KEY = "llave-de-prueba";
  globalThis.fetch = (async () =>
    Response.json(
      {
        error: {
          message: "API key does not have CoDi enabled",
          type: "INVALID_STATE",
        },
      },
      { status: 400 },
    )) as typeof fetch;
  try {
    const payment = await app.inject({
      method: "POST",
      url: "/payments",
      payload: { appointmentId },
    });
    assert.equal(payment.statusCode, 503);
    assert.equal(payment.json().code, "service_disabled");
    assert.match(payment.json().error, /no está disponible/);
    assert.match(payment.json().error, /no se confirmó/);
    assert.doesNotMatch(payment.json().error, /CoDi enabled|INVALID_STATE/);
  } finally {
    globalThis.fetch = originalFetch;
    process.env.PEY_API_KEY = "";
  }

  // La cita no se confirmó sin cobro y la cuenta quedó marcada.
  assert.equal((await store.getAppointment(appointmentId))?.status, "hold");
  assert.equal(
    (await store.getBankAccount(BUSINESS_ID))?.errorMessage,
    CODI_NOT_ENABLED_MARKER,
  );

  // Desde ahí el servicio está deshabilitado y el dashboard alerta.
  const availability = await app.inject({
    method: "GET",
    url: `/availability?slug=barberia-demo&date=${DATE}`,
  });
  assert.equal(availability.json().serviceDisabled, true);
  assert.equal(availability.json().disabledReasonCode, "cuenta-sin-codi");

  const me = await app.inject({
    method: "GET",
    url: "/auth/me",
    headers: { cookie: owner.cookie },
  });
  const disabled = me.json().businesses[0].disabledServices;
  assert.equal(disabled.length, 1);
  assert.equal(disabled[0].reasonCode, "cuenta-sin-codi");
  assert.match(disabled[0].reason, /CoDi habilitado/);
});

test("con Calendar, la cita manual sin anticipo confirma el evento solo con el botón", async () => {
  const store = createMemoryStore();
  await store.updateService(SERVICE_ID, { depositAmount: 0 });
  const owner = await ownerSession(store);
  const business = await store.getBusiness(BUSINESS_ID);
  await store.saveBusiness({
    ...business!,
    calendarId: "calendario-del-negocio",
    googleAccessToken: "token-de-prueba",
  });

  const calls: Array<{ method: string; body: Record<string, unknown> }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const href = String(url);
    if (href.includes("/freeBusy")) {
      return Response.json({ calendars: { "calendario-del-negocio": { busy: [] } } });
    }
    if (href.includes("/events")) {
      calls.push({
        method: init?.method ?? "GET",
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return Response.json({ id: "evento-1" });
    }
    throw new Error(`fetch no esperado en la prueba: ${href}`);
  }) as typeof fetch;
  try {
    const app = buildApp(store);
    const created = await app.inject({
      method: "POST",
      url: "/bookings",
      headers: { cookie: owner.cookie },
      payload: bookingBody(SLOT, "business"),
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().appointment.status, "hold");
    // El evento nace en espera, no confirmado.
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, "POST");
    assert.doesNotMatch(String(calls[0].body.summary), /Cita confirmada/);

    const confirm = await app.inject({
      method: "POST",
      url: `/appointments/${created.json().appointment.id}/confirm`,
    });
    assert.equal(confirm.statusCode, 200);
    assert.equal(confirm.json().appointment.status, "confirmed");
    // El botón confirma el evento diciendo sin anticipo.
    const patch = calls.find((c) => c.method === "PATCH");
    assert.ok(patch);
    assert.match(String(patch.body.summary), /Cita confirmada/);
    assert.match(String(patch.body.description), /Sin anticipo/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
