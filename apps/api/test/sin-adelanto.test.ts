// Reservas sin adelanto: sin cuenta de pagos activa, la cita se
// confirma directo (sin QR ni hold de pago); con cuenta activa, el
// flujo de anticipo sigue como hoy (hold esperando el pago).
// Se prueba contra las rutas reales con el store en memoria; Google se
// sustituye con un fetch falso y Pey no se llama (sin PEY_API_KEY, el
// refresco de una cuenta en validación falla y se decide con el estado
// guardado, como en producción si Pey no responde).
process.env.PEY_API_KEY = "";

import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { createMemoryStore, type AppointmentStore } from "../src/store";
import { availabilityRoutes } from "../src/routes/availability";
import { bookingRoutes } from "../src/routes/bookings";
import { paymentRoutes } from "../src/routes/payments";
import {
  businessRequiresDeposit,
  depositRequiredForStatus,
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

function bookingBody(startAt: string, source = "customer") {
  return {
    businessId: BUSINESS_ID,
    serviceId: SERVICE_ID,
    startAt,
    customerName: "Cliente Prueba",
    customerPhone: "9611234567",
    source,
  };
}

test("depositRequiredForStatus: solo cuenta ACTIVE con monto positivo", () => {
  assert.equal(depositRequiredForStatus("ACTIVE", 50), true);
  assert.equal(depositRequiredForStatus("ACTIVE", 0), false);
  assert.equal(depositRequiredForStatus("PENDING", 50), false);
  assert.equal(depositRequiredForStatus("PROCESSING", 50), false);
  assert.equal(depositRequiredForStatus("ERROR", 50), false);
  assert.equal(depositRequiredForStatus(null, 50), false);
  assert.equal(depositRequiredForStatus(undefined, 50), false);
});

test("sin cuenta de pagos: la reserva pública se confirma sin adelanto", async () => {
  const store = createMemoryStore();
  const app = buildApp(store);

  const availability = await app.inject({
    method: "GET",
    url: `/availability?slug=barberia-demo&date=${DATE}`,
  });
  assert.equal(availability.statusCode, 200);
  assert.equal(availability.json().requiresDeposit, false);
  assert.ok(availability.json().slots.includes(SLOT));

  const created = await app.inject({
    method: "POST",
    url: "/bookings",
    payload: bookingBody(SLOT),
  });
  assert.equal(created.statusCode, 201);
  const { appointment, requiresDeposit } = created.json();
  assert.equal(requiresDeposit, false);
  assert.equal(appointment.status, "confirmed");
  assert.equal(appointment.depositAmount, 0);
  assert.equal(appointment.peyQrId, null);

  // El hueco confirmado bloquea igual que uno pagado.
  const duplicate = await app.inject({
    method: "POST",
    url: "/bookings",
    payload: bookingBody(SLOT),
  });
  assert.equal(duplicate.statusCode, 409);

  // Ya confirmada: no hay QR que generar.
  const payment = await app.inject({
    method: "POST",
    url: "/payments",
    payload: { appointmentId: appointment.id },
  });
  assert.equal(payment.statusCode, 409);

  const detail = await app.inject({
    method: "GET",
    url: `/appointments/${appointment.id}`,
  });
  assert.equal(detail.json().requiresDeposit, false);
  assert.equal(detail.json().appointment.status, "confirmed");
});

test("con cuenta ACTIVE: la reserva sigue en hold esperando el anticipo", async () => {
  const store = createMemoryStore();
  await store.saveBankAccount({
    businessId: BUSINESS_ID,
    peyBankAccountId: "cuenta-activa",
    alias: "BBVA negocio",
    status: "ACTIVE",
    holderName: "Negocio",
    clabeLast4: "1234",
    errorMessage: null,
  });
  const app = buildApp(store);

  const availability = await app.inject({
    method: "GET",
    url: `/availability?slug=barberia-demo&date=${DATE}`,
  });
  assert.equal(availability.json().requiresDeposit, true);

  const created = await app.inject({
    method: "POST",
    url: "/bookings",
    payload: bookingBody(SLOT),
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().requiresDeposit, true);
  assert.equal(created.json().appointment.status, "hold");
  assert.equal(created.json().appointment.depositAmount, 50);
});

test("cuenta en validación: sin adelanto mientras Pey no la active", async () => {
  const store = createMemoryStore();
  await store.saveBankAccount({
    businessId: BUSINESS_ID,
    peyBankAccountId: "cuenta-en-validacion",
    alias: "BBVA negocio",
    status: "PROCESSING",
    holderName: "Negocio",
    clabeLast4: "1234",
    errorMessage: null,
  });
  // Sin PEY_API_KEY el refresco falla y manda el estado guardado.
  assert.equal(await businessRequiresDeposit(store, BUSINESS_ID, 50), false);

  const app = buildApp(store);
  const created = await app.inject({
    method: "POST",
    url: "/bookings",
    payload: bookingBody(SLOT),
  });
  assert.equal(created.json().appointment.status, "confirmed");
  assert.equal(created.json().appointment.depositAmount, 0);
});

test("cita manual sin adelanto nace confirmada y se puede reclamar", async () => {
  const store = createMemoryStore();
  const owner = await sessionCookie(store, "dueno");
  const business = await store.getBusiness(BUSINESS_ID);
  await store.saveBusiness({ ...business!, ownerId: owner.user.id });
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
  assert.equal(appointment.status, "confirmed");
  assert.equal(appointment.customerUserId, null);

  // El cliente guarda la cita confirmada en su cuenta (lealtad).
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

test("sin adelanto no se quema la recompensa de lealtad", async () => {
  const store = createMemoryStore();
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
  const before = await getApplicableReward(store, BUSINESS_ID, client.user.id, 50);
  assert.ok(before, "la recompensa ya es aplicable");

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
  assert.equal(created.json().appointment.customerUserId, client.user.id);

  // Sin redemption registrada: la recompensa sigue disponible para
  // cuando el negocio sí cobre anticipo.
  assert.equal((await store.listRedemptions(client.user.id)).length, 0);
  const after = await getApplicableReward(store, BUSINESS_ID, client.user.id, 50);
  assert.ok(after, "la recompensa no se quemó");
});

test("hold previo sin cuenta activa se confirma directo en /payments", async () => {
  const store = createMemoryStore();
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
  const app = buildApp(store);
  const payment = await app.inject({
    method: "POST",
    url: "/payments",
    payload: { appointmentId: hold.id },
  });
  assert.equal(payment.statusCode, 200);
  assert.equal(payment.json().requiresDeposit, false);
  assert.equal(payment.json().qrPayload, null);
  assert.equal(payment.json().appointment.status, "confirmed");
  assert.equal(payment.json().appointment.depositAmount, 0);
});

test("con Calendar conectado, el evento nace confirmado y dice sin anticipo", async () => {
  const store = createMemoryStore();
  const business = await store.getBusiness(BUSINESS_ID);
  await store.saveBusiness({
    ...business!,
    calendarId: "calendario-del-negocio",
    googleAccessToken: "token-de-prueba",
  });

  const inserted: Array<Record<string, unknown>> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const href = String(url);
    if (href.includes("/freeBusy")) {
      return Response.json({
        calendars: { "calendario-del-negocio": { busy: [] } },
      });
    }
    if (href.includes("/events")) {
      inserted.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ id: "evento-confirmado" });
    }
    throw new Error(`fetch no esperado en la prueba: ${href}`);
  }) as typeof fetch;
  try {
    const app = buildApp(store);
    const created = await app.inject({
      method: "POST",
      url: "/bookings",
      payload: bookingBody(SLOT),
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().appointment.status, "confirmed");
    assert.equal(created.json().appointment.googleEventId, "evento-confirmado");
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].status, "confirmed");
  assert.match(String(inserted[0].summary), /Cita confirmada/);
  assert.match(String(inserted[0].description), /Sin anticipo/);
});

test("cuenta ACTIVE pero Pey sin CoDi habilitado: se confirma sin adelanto, sin error de QR", async () => {
  // Caso real de Axel en beta (2026-12-22): servicio con anticipo y
  // cuenta que no puede cobrar CoDi de verdad; Pey responde 400
  // INVALID_STATE "API key does not have CoDi enabled". El cliente no
  // debe ver ese error: la cita se confirma sin adelanto.
  const store = createMemoryStore();
  await store.saveBankAccount({
    businessId: BUSINESS_ID,
    peyBankAccountId: "cuenta-sin-codi",
    alias: "BBVA negocio",
    status: "ACTIVE",
    holderName: "Negocio",
    clabeLast4: "1234",
    errorMessage: null,
  });
  const app = buildApp(store);
  const created = await app.inject({
    method: "POST",
    url: "/bookings",
    payload: bookingBody(SLOT),
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().appointment.status, "hold");

  const originalFetch = globalThis.fetch;
  const originalKey = process.env.PEY_API_KEY;
  process.env.PEY_API_KEY = "clave-de-prueba";
  globalThis.fetch = (async (url: string | URL) => {
    const href = String(url);
    if (href.includes("/codi/qr")) {
      return Response.json(
        {
          error: {
            message: "API key does not have CoDi enabled",
            type: "INVALID_STATE",
          },
        },
        { status: 400 },
      );
    }
    throw new Error(`fetch no esperado en la prueba: ${href}`);
  }) as typeof fetch;
  try {
    const payment = await app.inject({
      method: "POST",
      url: "/payments",
      payload: { appointmentId: created.json().appointment.id },
    });
    assert.equal(payment.statusCode, 200);
    assert.equal(payment.json().requiresDeposit, false);
    assert.equal(payment.json().qrPayload, null);
    assert.equal(payment.json().appointment.status, "confirmed");
    assert.equal(payment.json().appointment.depositAmount, 0);
  } finally {
    globalThis.fetch = originalFetch;
    process.env.PEY_API_KEY = originalKey;
  }
});
