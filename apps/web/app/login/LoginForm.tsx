"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Logo from "../../components/landing/Logo";
import CtaButton from "../../components/landing/CtaButton";
import styles from "../../components/landing/secondary.module.css";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

/** Formulario de login (client component): lee ?next y ?error de la URL. */
export default function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") ?? "";
  const error = params.get("error");
  const returnTo = next.startsWith("/") && !next.startsWith("//") ? next : "";
  const href = returnTo
    ? `${API}/auth/google?returnTo=${encodeURIComponent(returnTo)}`
    : `${API}/auth/google`;

  // Sesión ya iniciada: directo al destino pedido (?next válido), al
  // dashboard del dueño o a la tarjeta del cliente, sin dejar /login en
  // el historial. Una sesión existente nunca cae en onboarding: ese
  // destino es solo para la cuenta recién creada en el callback.
  // Sin sesión se muestra el login normal.
  useEffect(() => {
    let cancelado = false;
    if (returnTo !== "") {
      fetch(`${API}/auth/me`, { credentials: "include" })
        .then((r) => {
          if (!cancelado && r.ok) router.replace(returnTo);
        })
        .catch(() => {});
      return () => {
        cancelado = true;
      };
    }
    fetch(`${API}/auth/me`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then(async (d) => {
        if (cancelado || !d) return;
        // Dueño (tiene negocios) → su dashboard. Cliente (tiene
        // historial, sin negocios) → su tarjeta. Cuenta existente sin
        // negocios ni historial → dashboard, donde se le pide crear su
        // primer negocio; no se le manda otra vez al onboarding.
        if (d.businesses?.length > 0) {
          router.replace("/dashboard");
          return;
        }
        const cRes = await fetch(`${API}/cliente/citas`, { credentials: "include" }).catch(
          () => null,
        );
        const cData = cRes?.ok ? await cRes.json().catch(() => null) : null;
        if (!cancelado) {
          router.replace(cData?.negocios?.length > 0 ? "/cliente" : "/dashboard");
        }
      })
      .catch(() => {});
    return () => {
      cancelado = true;
    };
  }, [router, returnTo]);

  return (
    <div className={styles.login}>
      <div className={styles.loginCard}>
        <Logo />
        <h1 className={styles.loginTitle}>Iniciar Sesión</h1>
        <p className={styles.loginSubtitle}>
          Dueños y clientes entran con su cuenta de Google.
        </p>
        {error === "google" && (
          <p className={styles.loginError}>
            No se pudo completar el login con Google, inténtalo de nuevo.
          </p>
        )}
        {error === "state" && (
          <p className={styles.loginError}>
            La sesión de login expiró o no es válida, inténtalo de nuevo.
          </p>
        )}
        <div className={styles.loginCta}>
          <CtaButton href={href}>Entrar con Google</CtaButton>
        </div>
      </div>
    </div>
  );
}
