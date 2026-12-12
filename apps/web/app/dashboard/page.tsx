// Resumen del dueño (auth Fase 2; issue #49: dashboard por páginas con
// sidebar — esta es la página de overview). Layout persistente con
// selector rápido de negocio (OwnerNav, arriba) — NO una lista de
// negocios; la gestión vive en Ajustes.
// Sin sesión, a /login. Sin negocios, invita a crear el primero.
"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import OwnerShell from "../../components/owner-shell";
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
      <OwnerShell>
        <div className={styles.app}>
          <p className={styles.appSubtitle}>Cargando…</p>
        </div>
      </OwnerShell>
    );
  }
  if (!me) {
    return (
      <OwnerShell>
        <div className={styles.app}>
          <p className={styles.error}>No se pudo contactar a la API (¿corre en :3001?).</p>
        </div>
      </OwnerShell>
    );
  }

  const active =
    me.businesses.find((b) => b.slug === slugParam) ?? me.businesses[0] ?? null;

  return (
    <OwnerShell currentSlug={active?.slug}>
      <div className={styles.app}>
        <h1 className={styles.appTitle}>Hola, {me.user.name ?? me.user.email}</h1>
        {!active && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Aún no tienes negocios.</h2>
            <p>Crea tu primer negocio y comparte tu link de reservas.</p>
            <div className={styles.btnRow}>
              <a className={`${styles.btnLink} ${styles.btnLinkAccent}`} href="/onboarding">
                Crear mi primer negocio
              </a>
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
                <>
                  <span className={styles.chip}>En validación con Banxico</span> — podrás
                  recibir citas cuando la cuenta quede activa
                </>
              ) : active.paymentAccountStatus === "error" ? (
                <>
                  <span className={`${styles.chip} ${styles.chipWarn}`}>No se pudo validar</span> — sin
                  cuenta de pagos activa no puedes recibir citas;{" "}
                  <a href={`/negocio/${active.slug}/ajustes#cuenta-pagos`}>revisar en Gestionar negocio</a>
                </>
              ) : (
                <>
                  <span className={`${styles.chip} ${styles.chipWarn}`}>Sin conectar</span> — sin
                  cuenta de pagos activa no puedes recibir citas;{" "}
                  <a href={`/negocio/${active.slug}/ajustes#cuenta-pagos`}>conectar mi CLABE</a>
                </>
              )}
            </p>
            <div className={styles.btnRow}>
              <a
                className={`${styles.btnLink} ${styles.btnLinkAccent}`}
                href={`/negocio/${active.slug}/cita`}
              >
                Generar cita
              </a>
              <a className={styles.btnLink} href={`/negocio/${active.slug}/ajustes`}>
                Gestionar negocio
              </a>
              {active.agendaVisibility === "public" && (
                <a className={styles.btnLink} href={`/b/${active.slug}`}>
                  Ver página pública
                </a>
              )}
            </div>
          </section>
        )}
      </div>
    </OwnerShell>
  );
}

export default function DashboardPage() {
  return (
    <Suspense>
      <DashboardContent />
    </Suspense>
  );
}
