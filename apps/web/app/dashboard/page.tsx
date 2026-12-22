// Resumen del dueño (auth Fase 2; issue #49: dashboard por páginas con
// sidebar — esta es la página de overview). Layout persistente con
// selector rápido de negocio (OwnerNav, arriba) — NO una lista de
// negocios; la gestión vive en Ajustes.
// Sin sesión, a /login. Sin negocios, invita a crear el primero.
"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import styles from "../../components/landing/secondary.module.css";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

interface MeBusiness {
  id: string;
  slug: string;
  name: string;
  agendaVisibility: "public" | "private";
  calendarConnected: boolean;
  // Cuenta de pagos (CoDi): "none" = sin conectar, "pending" = en
  // validación con Banxico, "active" = recibe directo, "error" = rechazada.
  paymentAccountStatus: "none" | "pending" | "active" | "error";
  // Servicios con anticipo que no se pueden cobrar: están
  // deshabilitados y nadie puede reservarlos hasta resolverlo.
  disabledServices: Array<{
    id: string;
    name: string;
    depositAmount: number;
    reasonCode: string;
    reason: string;
  }>;
}

interface Me {
  user: { id: string; email: string; name: string | null; avatarUrl: string | null };
  businesses: MeBusiness[];
}

function DashboardContent() {
  const router = useRouter();
  const params = useSearchParams();
  const slugParam = params.get("slug") ?? "";
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [removingDepositId, setRemovingDepositId] = useState<string | null>(null);
  const [alertError, setAlertError] = useState("");

  // Quitar el anticipo habilita el servicio deshabilitado: pasa a
  // confirmarse con el botón del cliente, sin pago.
  async function removeDeposit(businessSlug: string, serviceId: string) {
    setAlertError("");
    setRemovingDepositId(serviceId);
    try {
      const res = await fetch(
        `${API}/businesses/${businessSlug}/services/${serviceId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ depositAmount: 0 }),
        },
      );
      if (!res.ok) {
        setAlertError("No se pudo quitar el anticipo. Inténtalo de nuevo.");
        return;
      }
      const meRes = await fetch(`${API}/auth/me`, { credentials: "include" });
      if (meRes.ok) setMe(await meRes.json());
    } catch {
      setAlertError("No se pudo contactar a la API (¿corre en :3001?)");
    } finally {
      setRemovingDepositId(null);
    }
  }

  useEffect(() => {
    fetch(`${API}/auth/me`, { credentials: "include" })
      .then((r) => {
        if (r.status === 401) {
          router.replace("/login?next=/dashboard");
          return null;
        }
        return r.json();
      })
      .then((d) => {
        if (d) setMe(d);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [router]);

  if (loading) {
    return (
      <div className={styles.app}>
        <p className={styles.appSubtitle}>Cargando…</p>
      </div>
    );
  }
  if (!me) {
    return (
      <div className={styles.app}>
        <p className={styles.error}>No se pudo contactar a la API (¿corre en :3001?).</p>
      </div>
    );
  }

  const active =
    me.businesses.find((b) => b.slug === slugParam) ?? me.businesses[0] ?? null;

  return (
    <>
      <div className={styles.app}>
        <h1 className={styles.appTitle}>Hola, {me.user.name ?? me.user.email}</h1>
        {active && active.disabledServices.length > 0 && (
          <section
            className={`${styles.card} ${styles.alertCard}`}
            role="alert"
          >
            <h2 className={styles.cardTitle}>
              {active.disabledServices.length === 1
                ? "Un servicio está deshabilitado"
                : `${active.disabledServices.length} servicios están deshabilitados`}
            </h2>
            <p>
              Nadie puede reservarlos hasta resolverlo: un servicio con
              anticipo no se confirma sin cobrarlo.
            </p>
            <ul>
              {active.disabledServices.map((s) => (
                <li key={s.id}>
                  <strong>{s.name}</strong> (anticipo ${s.depositAmount}{" "}
                  MXN): {s.reason}.
                  <div className={styles.btnRow}>
                    <Link
                      className={`${styles.btnLink} ${styles.btnLinkAccent}`}
                      href={`/negocio/${active.slug}/ajustes#cuenta-pagos`}
                    >
                      Conectar o activar mi cuenta de pagos
                    </Link>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnGhost}`}
                      onClick={() => removeDeposit(active.slug, s.id)}
                      disabled={removingDepositId === s.id}
                    >
                      {removingDepositId === s.id
                        ? "Quitando anticipo…"
                        : "Quitar el anticipo de este servicio"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {alertError && <p className={styles.error}>{alertError}</p>}
          </section>
        )}
        {!active && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Aún no tienes negocios.</h2>
            <p>Crea tu primer negocio y comparte tu link de reservas.</p>
            <div className={styles.btnRow}>
              <Link className={`${styles.btnLink} ${styles.btnLinkAccent}`} href="/onboarding">
                Crear mi primer negocio
              </Link>
            </div>
          </section>
        )}
        {active && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>{active.name}</h2>
            <p className={styles.kv}>
              Agenda:{" "}
              <span
                className={`${styles.chip} ${active.agendaVisibility === "public" ? styles.chipOk : ""}`}
              >
                {active.agendaVisibility === "public" ? "Pública" : "Privada"}
              </span>{" "}
              {active.agendaVisibility === "public"
                ? "(cualquiera reserva en /b/" + active.slug + ")"
                : "(solo tú apartas y mandas el link)"}
            </p>
            <p className={styles.kv}>
              Calendario:{" "}
              {active.calendarConnected ? (
                <span className={`${styles.chip} ${styles.chipOk}`}>Conectado ✓</span>
              ) : (
                <>
                  <span className={`${styles.chip} ${styles.chipWarn}`}>No conectado</span> —{" "}
                  <a href={`${API}/google/auth?slug=${active.slug}`}>Conectar Google Calendar</a>
                </>
              )}
            </p>
            <p className={styles.kv}>
              Cuenta de pagos:{" "}
              {active.paymentAccountStatus === "active" ? (
                <span className={`${styles.chip} ${styles.chipOk}`}>Conectada ✓</span>
              ) : active.paymentAccountStatus === "pending" ? (
                <span className={styles.chip}>En validación con Banxico</span>
              ) : active.paymentAccountStatus === "error" ? (
                <>
                  <span className={`${styles.chip} ${styles.chipWarn}`}>No se pudo validar</span> —{" "}
                  <Link href={`/negocio/${active.slug}/ajustes#cuenta-pagos`}>revisar en ajustes del negocio</Link>
                </>
              ) : (
                <>
                  <span className={styles.chip}>Sin conectar</span> —{" "}
                  <Link href={`/negocio/${active.slug}/ajustes#cuenta-pagos`}>conectar mi CLABE</Link>
                </>
              )}
            </p>
            <div className={styles.btnRow}>
              <Link
                className={`${styles.btnLink} ${styles.btnLinkAccent}`}
                href={`/negocio/${active.slug}/cita`}
              >
                Generar cita
              </Link>
              <Link className={styles.btnLink} href={`/negocio/${active.slug}/ajustes`}>
                Gestionar negocio
              </Link>
              {active.agendaVisibility === "public" && (
                <Link className={styles.btnLink} href={`/b/${active.slug}`}>
                  Ver página pública
                </Link>
              )}
            </div>
          </section>
        )}
      </div>
    </>
  );
}

export default function DashboardPage() {
  return (
    <Suspense>
      <DashboardContent />
    </Suspense>
  );
}
