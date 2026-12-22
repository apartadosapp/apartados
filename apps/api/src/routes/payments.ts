// POST /payments — genera el QR Pey del anticipo.
// numRef = Appointment.numRef (7 dígitos): es lo que une pago y hueco.
// amount opcional: para la prueba técnica con $0.01 MXN (Pey no tiene
// sandbox). Si se pasa, el anticipo de la cita se actualiza a ese monto
// para que el webhook lo pueda conciliar.
//
// Si el QR falla (Pey 400, timeout), la cita SIGUE en hold y se puede
// reintentar el pago de esa misma cita: el error trae `code`
// ("pey_timeout" | "pey_error") y la cita, para que la web la siga
// mostrando y ofrezca reintentar en vez de dejar una reserva muerta.
// El QR tarda ~3 min en llegar en pruebas reales, así que el timeout
// de Pey es de 240 s por defecto (PEY_TIMEOUT_MS, ver @apartados/pey).
//
// El hold puede vencer mientras se genera el QR (10 min autoservicio):
// si al terminar la cita ya no está en hold, se devuelve 409
// "hold_expired" y NO se muestra un QR de una hora ya liberada.
//
// Lealtad v1: si la cita es de un cliente con recompensa aplicable, el
// QR sale por el monto con descuento (la respuesta trae `reward`) y el
// descuento queda guardado en la cita para que el webhook registre la
// redemption al confirmar.
//
// Sin adelanto: si el negocio no tiene cuenta de pagos activa, no hay
// QR que generar. Un hold que haya nacido antes de este modo (o con la
// cuenta aún en validación) se confirma directo aquí, sin pago y sin
// quemar la recompensa de lealtad: el descuento de anticipo no aplica
// cuando no hay anticipo.
//
// Citas reclamables: si el que paga trae sesión de cliente y la cita
// aún no tiene cuenta, se vincula aquí (mismo efecto que el botón de
// reclamo de /confirmar, sin pedir el teléfono de nuevo: el link de la
// cita ya es la credencial que autoriza pagarla). No se roba una cita
// ya reclamada por otro, y el dueño del negocio no se vincula como
// cliente de su propio negocio.
import type { FastifyInstance } from "fastify";
import {
  createPeyQr,
  extractQrPayload,
  isPeyCodiNotEnabled,
  PeyTimeoutError,
} from "@apartados/pey";
import { createChargeSchema } from "@apartados/shared";
import { getApplicableReward } from "../services/loyalty";
import { businessRequiresDeposit } from "../services/deposit";
import { confirmAppointment } from "../services/confirm";
import { googleCtxForBusiness } from "../services/google-auth";
import { syncPendingAppointmentsToCalendar } from "../services/calendar-sync";
import { GoogleAuthExpiredError } from "@apartados/google-calendar";
import { resolveOptionalAuth } from "../middleware/auth";
import type { AppointmentStore } from "../store";

export function paymentRoutes(app: FastifyInstance, store: AppointmentStore) {
  app.post("/payments", { preHandler: resolveOptionalAuth(store) }, async (req, reply) => {
    const body = req.body as { appointmentId?: string; amount?: number };
    if (!body?.appointmentId) {
      return reply.status(400).send({ error: "appointmentId requerido" });
    }
    let appointment = await store.getAppointment(body.appointmentId);
    if (!appointment) return reply.status(404).send({ error: "Cita no encontrada" });
    if (appointment.status !== "hold") {
      return reply.status(409).send({ error: `La cita está ${appointment.status}, no en espera` });
    }
    // Reclamo al confirmar: el cliente pagó con sesión y la cita era
    // manual (sin cuenta). Se vincula antes de generar el QR para que
    // la cita ya quede en su historial aunque el QR falle y reintente.
    // Va antes del descuento: una cita recién vinculada ya puede tener
    // recompensa aplicable.
    if (req.user && !appointment.customerUserId) {
      const business = await store.getBusiness(appointment.businessId);
      if (!business || business.ownerId !== req.user.id) {
        const linked = await store.updateAppointment(appointment.id, {
          customerUserId: req.user.id,
        });
        if (linked) appointment = linked;
      }
    }
    // Confirmación sin adelanto: la cita se confirma directo, sin QR.
    // Se usa cuando el negocio no tiene cuenta de pagos activa y
    // también cuando Pey rechaza el QR porque CoDi no está habilitado
    // en la cuenta/API key (la cuenta figura activa pero no puede
    // cobrar de verdad): en ambos casos el cliente no debe quedarse
    // frente a un QR que va a fallar siempre.
    const confirmSinAdelanto = async () => {
      const business = await store.getBusiness(appointment.businessId);
      const service = await store.getService(appointment.serviceId);
      const google = business ? googleCtxForBusiness(store, business) : null;
      let confirmed;
      try {
        confirmed = await confirmAppointment({
          store,
          google,
          appointment,
          serviceName: service?.name ?? "Servicio",
          transactionId: "",
          depositPaid: false,
        });
      } catch (err) {
        // Token de Google caducado: la cita se confirma igual en base
        // de datos y su evento se sincroniza al reconectar Calendar
        // (issue #69), igual que en el webhook de pago.
        if (!(err instanceof GoogleAuthExpiredError)) throw err;
        req.log.warn(
          `Cita ${appointment.id} confirmada sin anticipo pero el calendario no se pudo actualizar (token caducado, negocio ${business?.slug} debe reconectar)`,
        );
        confirmed = await store.updateAppointment(appointment.id, {
          status: "confirmed",
          transactionId: "",
        });
      }
      // depositAmount en 0: nadie pagó nada por adelantado, y así lo
      // muestran la web, el historial y el evento de Calendar. La
      // recompensa de lealtad no se registra: sigue disponible para
      // cuando el negocio sí cobre anticipo.
      const zeroed = confirmed
        ? await store.updateAppointment(confirmed.id, { depositAmount: 0 })
        : undefined;
      if (google && business) {
        try {
          await syncPendingAppointmentsToCalendar({ store, google, business });
        } catch (err) {
          req.log.warn({ err }, "No se pudieron sincronizar las citas pendientes a Calendar");
        }
      }
      const bankAccount = await store.getBankAccount(appointment.businessId);
      return reply.status(200).send({
        appointment: zeroed ?? confirmed,
        qr: null,
        qrPayload: null,
        reward: null,
        requiresDeposit: false,
        bankAccountStatus: bankAccount ? "pending" : "none",
      });
    };
    // Sin cuenta de pagos activa no hay anticipo que cobrar: la cita
    // se confirma directo. El monto explícito de prueba tampoco crea
    // QR en este modo; el QR vuelve cuando la cuenta esté activa.
    const requiresDeposit = await businessRequiresDeposit(
      store,
      appointment.businessId,
      appointment.depositAmount,
    );
    if (!requiresDeposit) {
      return confirmSinAdelanto();
    }
    // Recompensa de lealtad: solo si el monto no viene explícito y la
    // cita es de un cliente con recompensa aplicable. El monto explícito
    // (prueba técnica $0.01) manda sobre el descuento.
    let reward: {
      percent: number;
      discountAmount: number;
      effectiveAmount: number;
    } | null = null;
    let amount = body.amount ?? appointment.depositAmount;
    if (body.amount === undefined && appointment.customerUserId) {
      const applicable = await getApplicableReward(
        store,
        appointment.businessId,
        appointment.customerUserId,
        appointment.depositAmount,
      );
      if (applicable) {
        amount = applicable.effectiveAmount;
        reward = {
          percent: applicable.rewardPercent,
          discountAmount: applicable.discountAmount,
          effectiveAmount: applicable.effectiveAmount,
        };
      }
    }
    const parsed = createChargeSchema.safeParse({
      amount,
      concept: `Anticipo cita ${appointment.startAt}`,
      expiration: 600,
      numRef: appointment.numRef,
    });
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    // Cuenta de pagos del negocio (CoDi): aquí la cuenta ya está ACTIVE
    // (sin ella la cita se confirmó directo arriba), así que el QR se
    // crea con su bankAccountId y el anticipo cae directo en su cuenta,
    // sin pasar por Apartados.
    const bankAccount = await store.getBankAccount(appointment.businessId);
    const bankAccountActive = bankAccount?.status === "ACTIVE";
    let qr;
    try {
      qr = await createPeyQr({
        ...parsed.data,
        ...(bankAccountActive ? { bankAccountId: bankAccount.peyBankAccountId } : {}),
      });
    } catch (err) {
      req.log.error(err);
      // ¿La hora se liberó mientras Pey tardaba? Entonces el error no es
      // de Pey: la cita ya no existe como hold y no hay nada que reintentar.
      const fresh = await store.getAppointment(appointment.id);
      if (fresh?.status !== "hold") {
        return reply.status(409).send({
          error: "La hora se liberó mientras se generaba el QR. Aparta otra hora.",
          code: "hold_expired",
        });
      }
      // CoDi no habilitado en la cuenta/API key de Pey (cuenta aún sin
      // activar): reintentar va a fallar igual, así que la cita se
      // confirma sin adelanto en vez de dejar al cliente con el error
      // crudo de Pey. El anticipo vuelve cuando la cuenta se active.
      if (isPeyCodiNotEnabled(err)) {
        req.log.warn(
          `Pey no tiene CoDi habilitado para el negocio ${appointment.businessId}; la cita ${appointment.id} se confirma sin adelanto`,
        );
        return confirmSinAdelanto();
      }
      if (err instanceof PeyTimeoutError) {
        return reply.status(503).send({
          error: `Pey tardó demasiado en responder al crear el QR (timeout ${Math.round(err.timeoutMs / 1000)} s). Tu cita sigue apartada, inténtalo de nuevo.`,
          code: "pey_timeout",
          appointment: fresh,
        });
      }
      // Falta de configuración o fallo de Pey: 503 con mensaje visible en la
      // web, no un 500 genérico (la cita sigue en hold y se libera sola).
      const message = err instanceof Error ? err.message : "Error al generar el QR";
      return reply.status(503).send({
        error: `No se pudo generar el QR de pago: ${message}`,
        code: "pey_error",
        appointment: fresh,
      });
    }
    // El QR llegó, pero ¿la hora sigue apartada? Si venció mientras Pey
    // respondía, no se muestra un QR de una hora ya liberada.
    const fresh = await store.getAppointment(appointment.id);
    if (fresh?.status !== "hold") {
      return reply.status(409).send({
        error: "La hora se liberó mientras se generaba el QR. Aparta otra hora.",
        code: "hold_expired",
      });
    }
    const updated = await store.updateAppointment(appointment.id, {
      depositAmount: amount,
      ...(reward ? { discountAmount: reward.discountAmount } : {}),
      peyQrId:
        typeof qr.id === "string"
          ? qr.id
          : typeof qr.codiQrId === "string"
            ? qr.codiQrId
            : null,
    });
    return reply.status(201).send({
      appointment: updated,
      qr,
      qrPayload: extractQrPayload(qr),
      // Recompensa aplicada (lealtad v1): la web la muestra junto al QR.
      reward,
      // El anticipo cae directo en la cuenta del negocio.
      requiresDeposit: true,
      bankAccountStatus: bankAccountActive ? "active" : "pending",
    });
  });
}
