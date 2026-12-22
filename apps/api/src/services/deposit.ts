// Modo de anticipo del negocio.
//
// Decisión de Axel (2026-12-22): si el negocio no tiene una cuenta de
// pagos activa, la reserva se confirma directo, sin adelanto. Apartados
// no puede depender de que Pey active la cuenta para que un negocio
// empiece a recibir citas; el anticipo vuelve cuando haya cuenta activa
// (hoy Pey/CoDi, mañana Stripe). Esto supera el criterio del issue #46
// (PR #65, en backlog): sin cuenta activa ya no se bloquea la cita, se
// reserva sin anticipo.
//
// Solo se pide anticipo cuando se cumplen las dos cosas:
// - el servicio tiene un anticipo mayor a $0, y
// - la cuenta de pagos del negocio está ACTIVE (puede recibirlo).
// Sin cuenta, en validación (PENDING/PROCESSING) o rechazada (ERROR),
// la cita se confirma sin pago y el cliente no paga nada por adelantado.
//
// El estado guardado puede ir atrás de Pey (la validación con Banxico
// termina sin webhook), así que una cuenta no final se refresca al
// decidir, igual que en GET /businesses/:slug/bank-account. Si Pey no
// responde, se decide con el estado guardado: una cuenta en validación
// reserva sin anticipo en vez de romper la reserva con un QR que no
// puede cobrar a la cuenta del negocio.
import { getBankAccount } from "@apartados/pey";
import type { AppointmentStore, PeyBankAccountStatus } from "../store";

// ACTIVE y ERROR son finales: ya no cambian. PENDING/PROCESSING se
// refrescan en Pey al decidir.
const FINAL_STATUSES: PeyBankAccountStatus[] = ["ACTIVE", "ERROR"];

/** ¿Este anticipo se cobra? Solo con monto positivo y cuenta activa. */
export function depositRequiredForStatus(
  status: PeyBankAccountStatus | null | undefined,
  depositAmount: number,
): boolean {
  return depositAmount > 0 && status === "ACTIVE";
}

/**
 * ¿La reserva de este negocio exige anticipo para confirmarse?
 * Refresca en Pey una cuenta en validación y persiste el estado nuevo,
 * para que el negocio pase a cobrar anticipo en cuanto su cuenta se
 * active, sin esperar a que el dueño abra el dashboard.
 */
export async function businessRequiresDeposit(
  store: AppointmentStore,
  businessId: string,
  depositAmount: number,
): Promise<boolean> {
  if (depositAmount <= 0) return false;
  const stored = await store.getBankAccount(businessId);
  if (!stored) return false;
  if (FINAL_STATUSES.includes(stored.status)) {
    return depositRequiredForStatus(stored.status, depositAmount);
  }
  try {
    const fresh = await getBankAccount(stored.peyBankAccountId);
    const status = (fresh.codiStatus ?? stored.status) as PeyBankAccountStatus;
    const errorMessage = fresh.errorMessage ?? null;
    if (status !== stored.status || errorMessage !== stored.errorMessage) {
      await store.saveBankAccount({ ...stored, status, errorMessage });
    }
    return depositRequiredForStatus(status, depositAmount);
  } catch {
    // Pey no responde: se decide con el estado guardado (en validación
    // = sin anticipo), sin tumbar la reserva ni la disponibilidad.
    return depositRequiredForStatus(stored.status, depositAmount);
  }
}
