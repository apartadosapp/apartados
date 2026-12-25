// Apartar hueco y liberar si no paga. holdMinutes: 10 por defecto
// (autoservicio) o 60 cuando la cita la crea el negocio (flujo manual
// por WhatsApp: el cliente no está delante en ese momento).
// Al elegir hueco: re-consultar freeBusy, crear evento en espera en
// Google + registrar la cita en hold. El cobro Pey se crea aparte
// (routes/payments.ts) con numRef = cita-numRef (7 dígitos).
// Si Google aún no está conectado (google = null), la cita se aparta
// solo en base de datos y googleEventId queda null: así el sábado puede
// avanzar el flujo de Pey aunque el OAuth de Google se atore.
//
// Sin anticipo (services/deposit.ts): la reserva pública ya trae el
// botón explícito del cliente y nace confirmada (confirmDirectly); la
// cita manual queda en hold hasta que el cliente confirme con el
// botón de /confirmar/[id]. En ambos casos sin QR y con
// depositAmount 0: nadie pagó nada por adelantado.
import {
  getFreeBusy,
  overlaps,
  createConfirmedEvent,
  createHoldEvent,
  type RefreshAccessToken,
} from "@apartados/google-calendar";
import type { AppointmentRecord, AppointmentStore } from "../store";

export interface GoogleCtx {
  accessToken: string;
  calendarId: string;
  // Renovar el access token si una llamada da 401 (dura 1 hora).
  // Lo construye googleCtxForBusiness (services/google-auth.ts).
  refreshAccessToken?: RefreshAccessToken;
}

// Una cita guardada bloquea el tramo [startAt, endAt) si está en hold
// vigente o confirmada. released/cancelled nunca bloquean; un hold
// vencido tampoco (lo libera release-expired, pero aunque el cron no
// haya corrido todavía, el hueco ya no es suyo: expiresAt manda).
// El solape es de intervalo semiabierto: una cita que termina a las
// 11:00 no bloquea el hueco de las 11:00. El endAt que se pasa es el
// fin del tramo apartado del candidato (periodos que cubre su
// duración, issue #47), no necesariamente su fin real.
export function appointmentBlocksSlot(
  a: AppointmentRecord,
  startAt: string,
  endAt: string,
  now: Date = new Date(),
): boolean {
  if (a.status !== "hold" && a.status !== "confirmed") return false;
  if (a.status === "hold" && new Date(a.expiresAt).getTime() <= now.getTime()) return false;
  const s = new Date(startAt).getTime();
  const e = new Date(endAt).getTime();
  return s < new Date(a.endAt).getTime() && e > new Date(a.startAt).getTime();
}

// ¿Alguna cita guardada del negocio solapa [startAt, endAt)?
// Respaldo en base de datos para cuando no hay freeBusy que consultar
// (o como segunda barrera cuando sí lo hay).
export async function hasStoredOverlap(
  store: AppointmentStore,
  businessId: string,
  startAt: string,
  endAt: string,
  now: Date = new Date(),
): Promise<boolean> {
  const list = await store.listAppointmentsByBusiness(businessId);
  return list.some((a) => appointmentBlocksSlot(a, startAt, endAt, now));
}

export async function createHold(input: {
  store: AppointmentStore;
  google: GoogleCtx | null;
  businessId: string;
  serviceId: string;
  serviceName: string;
  durationMin: number;
  depositAmount: number;
  startAt: string; // ISO
  // Fin del tramo apartado (issue #47): la cita ocupa periodos
  // continuos según su duración, así que el tramo bloqueado puede
  // terminar después que la cita (40 min con periodos de 30 aparta
  // hasta la hora en punto). Los traslapes y el evento de Google usan
  // este fin; la cita guardada conserva su fin real (startAt +
  // duración). Sin este campo, el tramo es la cita misma.
  blockedEndAt?: string; // ISO
  customerName: string;
  customerPhone: string;
  // Lealtad v1 / citas reclamables: cuenta del cliente que reservó
  // (null = cita sin cuenta). Solo se pone cuando la reserva la hace
  // el propio cliente logueado; la cita manual del negocio nunca lo
  // lleva: esa cita se reclama después en /confirmar.
  customerUserId?: string | null;
  holdMinutes?: number;
  // Reserva pública sin anticipo: el cliente ya tocó "Confirmar cita",
  // así que nace confirmada sin esperar pago. La cita manual sin
  // anticipo no lo lleva: espera el botón del cliente en el link.
  confirmDirectly?: boolean;
}): Promise<AppointmentRecord> {
  const start = new Date(input.startAt);
  const end = new Date(start.getTime() + input.durationMin * 60_000);
  // Normalizar a ISO Z: la reserva puede llegar con -06:00 (de
  // /availability) o con Z; se guarda siempre en el mismo formato.
  const startAt = start.toISOString();
  const endAt = end.toISOString();
  // Tramo apartado completo (periodos que cubre la duración): contra
  // este fin se revisan traslapes y se crea el evento en Google, para
  // que ningún periodo quede ofrecido dos veces.
  const blockedEndAt = input.blockedEndAt
    ? new Date(input.blockedEndAt).toISOString()
    : endAt;

  // Respaldo en base de datos, con o sin Google: dos citas del mismo
  // negocio no pueden solaparse. Sin Google no hay freeBusy que
  // consultar; con Google, esto cubre huecos apartados sin evento
  // (p. ej. creados mientras el calendario estaba desconectado).
  // Mismo error que el camino de Google (la ruta responde 409).
  if (await hasStoredOverlap(input.store, input.businessId, startAt, blockedEndAt)) {
    throw new Error("SLOT_TAKEN");
  }

  let googleEventId: string | null = null;
  if (input.google) {
    const busy = await getFreeBusy(
      input.google.accessToken,
      input.google.calendarId,
      startAt,
      blockedEndAt,
      { refreshAccessToken: input.google.refreshAccessToken },
    );
    if (overlaps(busy, startAt, blockedEndAt)) {
      throw new Error("SLOT_TAKEN");
    }
    const eventInput = {
      startAt,
      // El evento cubre los periodos apartados, no solo la duración
      // real: el calendario del dueño refleja lo que quedó bloqueado
      // y el freeBusy posterior coincide con la disponibilidad.
      endAt: blockedEndAt,
      serviceName: input.serviceName,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
    };
    googleEventId = input.confirmDirectly
      ? await createConfirmedEvent(
          input.google.accessToken,
          input.google.calendarId,
          // $0 = sin anticipo: la descripción del evento lo dice tal
          // cual, no inventa un pago que no existió.
          { ...eventInput, depositAmount: 0 },
          { refreshAccessToken: input.google.refreshAccessToken },
        )
      : await createHoldEvent(
          input.google.accessToken,
          input.google.calendarId,
          eventInput,
          { refreshAccessToken: input.google.refreshAccessToken },
        );
  }

  // Confirmada directo no hay hold que vencer: expiresAt queda en el
  // fin de la cita solo porque la columna es obligatoria;
  // release-expired únicamente libera citas en hold.
  const expiresAt = input.confirmDirectly
    ? endAt
    : new Date(Date.now() + (input.holdMinutes ?? 10) * 60_000).toISOString();
  return await input.store.createAppointment({
    businessId: input.businessId,
    serviceId: input.serviceId,
    startAt,
    endAt,
    status: input.confirmDirectly ? "confirmed" : "hold",
    depositAmount: input.confirmDirectly ? 0 : input.depositAmount,
    googleEventId,
    peyQrId: null,
    transactionId: null,
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    customerUserId: input.customerUserId ?? null,
    discountAmount: null,
    loyaltyCampaignId: null,
    expiresAt,
  });
}
