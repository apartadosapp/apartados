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
// Fidelidad: si la cita es de un cliente con recompensa aplicable en
// una campaña asignada a ese servicio, el QR sale por el monto con
// descuento (la respuesta trae `reward` con la campaña aplicada) y el
// descuento + la campaña quedan guardados en la cita para que el
// webhook registre la redemption contra ella al confirmar. Todas las
// campañas tienen la misma prioridad: se aplica la de mayor descuento
// (services/loyalty.ts).
//
// Servicio deshabilitado: si el anticipo no se puede cobrar (sin
// cuenta de pagos activa), aquí NO se confirma sin cobro en silencio:
// se responde que el servicio no está disponible y la cita no se
// confirma (services/deposit.ts). Una cita sin anticipo tampoco se
// confirma aquí: la confirma el cliente con su botón en
// POST /appointments/:id/confirm. Si Pey rechaza el QR por CoDi no
// habilitado aunque la cuenta figure activa, el cliente ve el mismo
// mensaje claro (no el error crudo de Pey) y la cuenta queda marcada
// para que el servicio se deshabilite y el dashboard alerte al dueño.
//
// Citas reclamables: si el que paga trae sesión de cliente y la cita
// aún no tiene cuenta, se vincula aquí (mismo efecto que el botón de
// reclamo de /confirmar, sin pedir el teléfono de nuevo: el link de la
// cita ya es la credencial que autoriza pagarla). No se roba una cita
// ya reclamada por otro, y el dueño del negocio no se vincula como
// cliente de su propio negocio.
import type { FastifyInstance } from "fastify";
import { createPeyQr, extractQrPayload, PeyTimeoutError } from "@apartados/pey";
import { createChargeSchema } from "@apartados/shared";
import { getApplicableReward } from "../services/loyalty";
import {
  CODI_NOT_ENABLED_MARKER,
  serviceDepositState,
} from "../services/deposit";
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
    // Sin anticipo no hay QR que generar ni confirmación gratuita por
    // esta vía: la cita la confirma el cliente con su botón.
    if (appointment.depositAmount <= 0) {
      return reply.status(409).send({
        error:
          "Esta cita no tiene anticipo: confírmala con el botón de confirmación.",
        code: "sin_anticipo",
        appointment,
      });
    }
    // Anticipo sin forma de cobrarlo: servicio deshabilitado. Nada de
    // confirmar sin cobro en silencio; el cliente ve que el servicio
    // no está disponible y la cita no se confirma.
    const depositState = await serviceDepositState(
      store,
      appointment.businessId,
      appointment.depositAmount,
    );
    if (depositState.disabled) {
      return reply.status(403).send({
        error: depositState.clientMessage,
        code: "service_disabled",
        reasonCode: depositState.reasonCode,
        appointment,
      });
    }
    // Recompensa de lealtad: solo si el monto no viene explícito y la
    // cita es de un cliente con recompensa aplicable. El monto explícito
    // (prueba técnica $0.01) manda sobre el descuento.
    let reward: {
      campaignId: string;
      campaignName: string;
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
        appointment.serviceId,
      );
      if (applicable) {
        amount = applicable.effectiveAmount;
        reward = {
          campaignId: applicable.campaignId,
          campaignName: applicable.campaignName,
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
    // y puede cobrar (sin ella el servicio estaría deshabilitado
    // arriba), así que el QR se crea con su bankAccountId y el anticipo
    // cae directo en su cuenta, sin pasar por Apartados.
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
      // Pey rechaza el QR porque la cuenta no tiene CoDi habilitado:
      // el servicio no puede cobrar de verdad. Se marca la cuenta para
      // deshabilitar el servicio y alertar al dueño en el dashboard, y
      // al cliente se le dice claro que no está disponible, sin el
      // error crudo de Pey y sin confirmar la cita sin cobro.
      const errMessage = err instanceof Error ? err.message : "";
      if (/does not have CoDi enabled/i.test(errMessage)) {
        if (bankAccount) {
          await store.saveBankAccount({
            ...bankAccount,
            errorMessage: CODI_NOT_ENABLED_MARKER,
          });
        }
        return reply.status(503).send({
          error:
            "Este servicio no está disponible por ahora porque el negocio aún no puede cobrar el anticipo en línea. Tu cita no se confirmó; contacta al negocio.",
          code: "service_disabled",
          reasonCode: "cuenta-sin-codi",
          appointment: fresh,
        });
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
      ...(reward
        ? {
            discountAmount: reward.discountAmount,
            loyaltyCampaignId: reward.campaignId,
          }
        : {}),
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
      // Recompensa aplicada (fidelidad): la web la muestra junto al QR.
      reward,
      // El anticipo cae directo en la cuenta del negocio.
      requiresDeposit: true,
      bankAccountStatus: bankAccountActive ? "active" : "pending",
    });
  });
}
