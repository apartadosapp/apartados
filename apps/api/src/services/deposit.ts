// Modo de anticipo de un servicio.
//
// Corrección de Axel (2026-12-22, sobre el #79): un servicio con
// anticipo mayor a $0 cuyo negocio no puede cobrarlo queda
// DESHABILITADO. Confirmar esas citas sin cobro en silencio es un
// error para el negocio: si no se da cuenta, pierde el dinero de los
// adelantos. Solo hay tres modos posibles:
//
// - sin anticipo: el servicio tiene anticipo $0; la cita se confirma
//   sin pago, pero con un botón explícito del cliente (en la página
//   pública al reservar, o en /confirmar/[id] para la cita manual).
//   Entrar al link nunca confirma nada por sí solo.
// - con anticipo: anticipo > $0 y cuenta de pagos ACTIVE que puede
//   generar el QR; flujo de siempre (hold → QR → webhook confirma).
// - deshabilitado: anticipo > $0 sin forma de cobrarlo (sin cuenta de
//   pagos conectada, en validación, rechazada, o Pey ya rechazó un QR
//   por CoDi no habilitado). No se aceptan citas de ese servicio en
//   ninguna superficie; el dashboard alerta al dueño con la razón y
//   la página pública se lo dice al cliente.
//
// Esto revive parte del espíritu del issue #46 (PR #65, en backlog),
// pero solo para servicios con adelanto: un servicio sin anticipo
// nunca se bloquea por la cuenta de pagos.
//
// El estado guardado puede ir atrás de Pey (la validación con Banxico
// termina sin webhook), así que una cuenta no final se refresca al
// decidir, igual que en GET /businesses/:slug/bank-account. Si Pey no
// responde, se decide con el estado guardado: una cuenta en validación
// deshabilita el servicio en vez de dejar reservar con un QR que no
// puede cobrar a la cuenta del negocio.
import { getBankAccount } from "@apartados/pey";
import type {
  AppointmentStore,
  PeyBankAccountRecord,
  PeyBankAccountStatus,
  ServiceRecord,
} from "../store";

// ACTIVE y ERROR son finales: ya no cambian. PENDING/PROCESSING se
// refrescan en Pey al decidir.
const FINAL_STATUSES: PeyBankAccountStatus[] = ["ACTIVE", "ERROR"];

/**
 * Marca que POST /payments guarda en errorMessage cuando Pey rechaza
 * el QR por CoDi no habilitado aunque la cuenta figure ACTIVE: la
 * cuenta no puede cobrar de verdad, así que el servicio queda
 * deshabilitado (con alerta en el dashboard) hasta que el dueño
 * vuelva a conectar su cuenta de pagos.
 */
export const CODI_NOT_ENABLED_MARKER =
  "Pey rechazó el QR: la cuenta no tiene CoDi habilitado";

export type ServiceDisabledReasonCode =
  | "sin-cuenta-pagos"
  | "cuenta-en-validacion"
  | "cuenta-rechazada"
  | "cuenta-sin-codi";

export interface ServiceDepositState {
  /** true solo en modo con anticipo (se cobra QR para confirmar). */
  requiresDeposit: boolean;
  /** true si el servicio tiene anticipo y el negocio no puede cobrarlo. */
  disabled: boolean;
  reasonCode: ServiceDisabledReasonCode | null;
  /** Razón para el dueño (dashboard y cita manual). */
  ownerReason: string | null;
  /** Mensaje para el cliente (página pública y /confirmar). */
  clientMessage: string | null;
}

const CLIENT_DISABLED_MESSAGE =
  "Este servicio no está disponible por ahora porque el negocio aún no puede cobrar el anticipo en línea. Contacta al negocio para apartar tu cita.";

const OWNER_REASONS: Record<ServiceDisabledReasonCode, string> = {
  "sin-cuenta-pagos": "no tienes una cuenta de pagos conectada",
  "cuenta-en-validacion": "tu cuenta de pagos sigue en validación con Banxico",
  "cuenta-rechazada": "tu cuenta de pagos fue rechazada",
  "cuenta-sin-codi":
    "Pey rechazó el QR porque la cuenta no tiene CoDi habilitado",
};

function disabledState(reasonCode: ServiceDisabledReasonCode): ServiceDepositState {
  return {
    requiresDeposit: false,
    disabled: true,
    reasonCode,
    ownerReason: OWNER_REASONS[reasonCode],
    clientMessage: CLIENT_DISABLED_MESSAGE,
  };
}

/** Estado de anticipo a partir del estado de la cuenta ya resuelto. */
export function depositStateForAccount(
  account: PeyBankAccountRecord | null | undefined,
  depositAmount: number,
): ServiceDepositState {
  if (depositAmount <= 0) {
    return {
      requiresDeposit: false,
      disabled: false,
      reasonCode: null,
      ownerReason: null,
      clientMessage: null,
    };
  }
  if (!account) return disabledState("sin-cuenta-pagos");
  if (account.status === "ACTIVE") {
    if (account.errorMessage === CODI_NOT_ENABLED_MARKER) {
      return disabledState("cuenta-sin-codi");
    }
    return {
      requiresDeposit: true,
      disabled: false,
      reasonCode: null,
      ownerReason: null,
      clientMessage: null,
    };
  }
  if (account.status === "ERROR") return disabledState("cuenta-rechazada");
  return disabledState("cuenta-en-validacion");
}

/** ¿Este anticipo se cobra? Solo con monto positivo y cuenta activa. */
export function depositRequiredForStatus(
  status: PeyBankAccountStatus | null | undefined,
  depositAmount: number,
): boolean {
  return depositAmount > 0 && status === "ACTIVE";
}

/**
 * Cuenta de pagos del negocio con el estado al día: una cuenta en
 * validación se refresca en Pey y se persiste, para que el servicio
 * se habilite solo en cuanto Banxico la active, sin esperar a que el
 * dueño abra el dashboard. Si Pey no responde, manda el estado
 * guardado.
 */
export async function resolveBankAccount(
  store: AppointmentStore,
  businessId: string,
): Promise<PeyBankAccountRecord | undefined> {
  const stored = await store.getBankAccount(businessId);
  if (!stored || FINAL_STATUSES.includes(stored.status)) return stored;
  try {
    const fresh = await getBankAccount(stored.peyBankAccountId);
    const status = (fresh.codiStatus ?? stored.status) as PeyBankAccountStatus;
    const errorMessage = fresh.errorMessage ?? null;
    if (status !== stored.status || errorMessage !== stored.errorMessage) {
      return await store.saveBankAccount({ ...stored, status, errorMessage });
    }
    return stored;
  } catch {
    return stored;
  }
}

/** Modo de anticipo de un servicio del negocio (ver cabecera). */
export async function serviceDepositState(
  store: AppointmentStore,
  businessId: string,
  depositAmount: number,
): Promise<ServiceDepositState> {
  if (depositAmount <= 0) return depositStateForAccount(null, depositAmount);
  const account = await resolveBankAccount(store, businessId);
  return depositStateForAccount(account, depositAmount);
}

/**
 * Servicios deshabilitados del negocio, con su razón: lo que el
 * dashboard le alerta al dueño. La cuenta se resuelve una sola vez.
 */
export async function disabledServicesForBusiness(
  store: AppointmentStore,
  businessId: string,
): Promise<
  Array<{
    service: ServiceRecord;
    reasonCode: ServiceDisabledReasonCode;
    ownerReason: string;
  }>
> {
  const services = await store.listServices(businessId);
  if (!services.some((s) => s.depositAmount > 0)) return [];
  const account = await resolveBankAccount(store, businessId);
  return services.flatMap((service) => {
    const state = depositStateForAccount(account, service.depositAmount);
    return state.disabled && state.reasonCode && state.ownerReason
      ? [{ service, reasonCode: state.reasonCode, ownerReason: state.ownerReason }]
      : [];
  });
}

/** Mensaje de error para el dueño al intentar apartar un servicio deshabilitado. */
export function ownerDisabledMessage(
  serviceName: string,
  depositAmount: number,
  state: ServiceDepositState,
): string {
  return `El servicio "${serviceName}" está deshabilitado: tiene un anticipo de $${depositAmount} MXN y ${state.ownerReason}. Conecta o activa tu cuenta de pagos, o quita el anticipo del servicio.`;
}
