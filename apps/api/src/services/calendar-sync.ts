// Sincronización base de datos → Google Calendar (issue #69).
// Una cita puede nacer sin evento en Calendar: el negocio aún no
// conectaba su calendario, o el token había caducado al apartarla.
// Antes esa cita nunca aparecía en Calendar, ni siquiera al conectar
// después. Esta sincronización se pone al día en cuanto se puede:
// al conectar (o reconectar) Calendar, al crear una cita nueva y al
// confirmarse un pago.
// Reglas:
// - Solo citas futuras en estado válido: confirmadas y holds vigentes
//   (no vencidos). Pasadas, canceladas, liberadas y holds vencidos
//   no se suben.
// - Idempotente: una cita con googleEventId no se vuelve a subir, y
//   el id se guarda apenas Google crea el evento. Si una creación
//   falla a la mitad, esa cita queda pendiente (googleEventId null)
//   y el siguiente intento la completa sin duplicar las ya creadas.
// - Un candado por negocio evita que dos sincronizaciones simultáneas
//   (p. ej. conectar Calendar justo cuando entra una cita) creen el
//   mismo evento dos veces.
// - Nunca tumba al llamador por un evento fallido: cuenta pendientes
//   y sigue. Con token caducado se detiene (todas fallarían igual) y
//   las citas quedan pendientes para cuando el dueño reconecte.
// Alcance: solo DB → Calendar. Los borrados hechos a mano en
// Calendar no se reflejan en la base.
import {
  createConfirmedEvent,
  createHoldEvent,
  GoogleAuthExpiredError,
} from "@apartados/google-calendar";
import type { AppointmentRecord, AppointmentStore, BusinessRecord } from "../store";
import type { GoogleCtx } from "./hold";
import { blockedEndAt, scheduleOf } from "./schedule";

export interface CalendarSyncResult {
  synced: number; // eventos creados en esta corrida
  pending: number; // citas que siguen sin evento
}

// Candado por negocio: las sincronizaciones del mismo negocio se
// encolan en vez de correr en paralelo.
const syncChains = new Map<string, Promise<unknown>>();

function isPendingSync(a: AppointmentRecord, now: Date): boolean {
  if (a.googleEventId) return false;
  if (new Date(a.startAt).getTime() < now.getTime()) return false;
  if (a.status === "confirmed") return true;
  if (a.status === "hold") return new Date(a.expiresAt).getTime() > now.getTime();
  return false;
}

async function syncPending(
  store: AppointmentStore,
  google: GoogleCtx,
  business: BusinessRecord,
  now: Date,
): Promise<CalendarSyncResult> {
  const schedule = scheduleOf(business);
  const pending = (await store.listAppointmentsByBusiness(business.id))
    .filter((a) => isPendingSync(a, now))
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  let synced = 0;
  let stillPending = 0;
  for (const appt of pending) {
    const service = await store.getService(appt.serviceId);
    const durationMin =
      service?.durationMin ??
      Math.max(
        1,
        Math.round(
          (new Date(appt.endAt).getTime() - new Date(appt.startAt).getTime()) / 60_000,
        ),
      );
    // El evento cubre los periodos apartados (issue #47), igual que el
    // evento en espera que crea createHold.
    const eventEndAt = blockedEndAt(schedule, durationMin, appt.startAt);
    const input = {
      startAt: appt.startAt,
      endAt: eventEndAt > appt.endAt ? eventEndAt : appt.endAt,
      serviceName: service?.name ?? "Servicio",
      customerName: appt.customerName,
      customerPhone: appt.customerPhone,
    };
    try {
      const eventId =
        appt.status === "confirmed"
          ? await createConfirmedEvent(google.accessToken, google.calendarId, {
              ...input,
              depositAmount: appt.depositAmount,
            }, { refreshAccessToken: google.refreshAccessToken })
          : await createHoldEvent(google.accessToken, google.calendarId, input, {
              refreshAccessToken: google.refreshAccessToken,
            });
      await store.updateAppointment(appt.id, { googleEventId: eventId });
      synced += 1;
    } catch (err) {
      stillPending += 1;
      if (err instanceof GoogleAuthExpiredError) {
        // Token caducado: las demás fallarían igual. Quedan pendientes
        // y se sincronizan cuando el dueño reconecte Calendar.
        stillPending += pending.length - synced - stillPending;
        break;
      }
      // Otro fallo (red, Google 5xx): esta cita queda pendiente y se
      // sigue con las demás; el siguiente disparador reintenta.
    }
  }
  return { synced, pending: stillPending };
}

export function syncPendingAppointmentsToCalendar(input: {
  store: AppointmentStore;
  google: GoogleCtx;
  business: BusinessRecord;
  now?: Date;
}): Promise<CalendarSyncResult> {
  const previous = syncChains.get(input.business.id) ?? Promise.resolve();
  const run = previous.then(() =>
    syncPending(input.store, input.google, input.business, input.now ?? new Date()),
  );
  // La cadena no debe romperse si una corrida falla: el siguiente
  // disparador corre igual.
  syncChains.set(
    input.business.id,
    run.catch(() => undefined),
  );
  return run;
}
