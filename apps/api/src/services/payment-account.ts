// Cuenta de pagos del negocio (CoDi/Pey): ¿puede recibir citas?
// Regla del issue #46: sin cuenta de pagos ACTIVA en Pey no se generan
// citas, ni por la reserva pública ni por la cita manual del negocio.
// Sin cuenta activa el anticipo no tiene a dónde caer y la cita quedaría
// apartada pero imposible de confirmar por pago.
import { getBankAccount } from "@apartados/pey";
import type {
  AppointmentStore,
  PeyBankAccountRecord,
  PeyBankAccountStatus,
} from "../store";

// ACTIVE y ERROR son finales: ya no cambian. PENDING/PROCESSING se
// refrescan en Pey al leer (no hay webhooks de Pey para cuentas).
const FINAL_STATUSES: PeyBankAccountStatus[] = ["ACTIVE", "ERROR"];

// Devuelve la cuenta con el estado al día: si está en validación, se
// consulta Pey y se guarda el cambio. Si Pey no responde, se sirve el
// estado guardado (sin tumbar la petición).
export async function refreshBankAccount(
  store: AppointmentStore,
  stored: PeyBankAccountRecord,
  log?: { warn: (obj: unknown, msg: string) => void },
): Promise<PeyBankAccountRecord> {
  if (FINAL_STATUSES.includes(stored.status)) return stored;
  try {
    const fresh = await getBankAccount(stored.peyBankAccountId);
    const status = (fresh.codiStatus ?? stored.status) as PeyBankAccountStatus;
    const errorMessage = fresh.errorMessage ?? null;
    if (status !== stored.status || errorMessage !== stored.errorMessage) {
      return await store.saveBankAccount({ ...stored, status, errorMessage });
    }
  } catch (err) {
    log?.warn(
      { err },
      "Pey bank-account status refresh failed, serving stored status",
    );
  }
  return stored;
}

// true solo si el negocio tiene cuenta de pagos ACTIVE. El refresco
// importa aquí: una cuenta que Banxico ya activó no debe seguir
// bloqueando citas solo porque el dueño no ha abierto su página.
export async function hasActivePaymentAccount(
  store: AppointmentStore,
  businessId: string,
  log?: { warn: (obj: unknown, msg: string) => void },
): Promise<boolean> {
  const stored = await store.getBankAccount(businessId);
  if (!stored) return false;
  const account = await refreshBankAccount(store, stored, log);
  return account.status === "ACTIVE";
}

// Error compartido del bloqueo (403, como la agenda privada). El mensaje
// cambia según quién lo ve: al cliente no se le habla de CLABE ni de
// Pey; al dueño se le dice qué le falta.
export function paymentAccountNotConfiguredError(forOwner: boolean) {
  return {
    error: forOwner
      ? "Configura tu cuenta de pagos antes de apartar citas: sin una cuenta activa en Pey el anticipo no tiene a dónde caer."
      : "Este negocio aún no puede recibir citas en línea porque no ha configurado su cuenta de pagos. Contacta directamente al negocio para apartar tu cita.",
    code: "payment_account_not_configured",
  };
}
