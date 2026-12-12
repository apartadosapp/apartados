// Destino tras el callback de Google (issue #51).
//
// El onboarding es solo para la cuenta que se acaba de crear en este
// login y que todavía no tiene negocio. Una cuenta que ya existía va
// al dashboard aunque no haya hecho onboarding: ahí se le pide crear
// su primer negocio. Un returnTo explícito y el modo cliente conservan
// su destino actual.
import { isSafeReturnTo } from "./oauth-state";

export function resolveLoginTarget(input: {
  returnTo: string;
  mode: "client" | "owner";
  accountCreated: boolean;
  businessCount: number;
}): string {
  if (isSafeReturnTo(input.returnTo) && input.returnTo !== "") {
    return input.returnTo;
  }
  if (input.mode === "client") return "/cliente";
  if (input.accountCreated && input.businessCount === 0) return "/onboarding";
  return "/dashboard";
}
