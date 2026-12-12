// Ruta vieja del negocio (antes concentraba todo; issue #49 la dividió
// en páginas con sidebar). Redirige para no romper links guardados ni el
// retorno de conectar Google Calendar (?calendar=connected → ajustes).
"use client";

import { Suspense, useEffect } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import PageShell from "../../../components/landing/PageShell";
import styles from "../../../components/landing/secondary.module.css";

function BusinessRedirectContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const slug = params.slug as string;
  const calendar = searchParams.get("calendar");

  useEffect(() => {
    router.replace(
      calendar
        ? `/negocio/${slug}/ajustes?calendar=${encodeURIComponent(calendar)}`
        : `/negocio/${slug}/cita`,
    );
  }, [slug, calendar, router]);

  return (
    <PageShell showNav={false}>
      <div className={styles.app}>
        <p className={styles.appSubtitle}>Cargando…</p>
      </div>
    </PageShell>
  );
}

export default function BusinessPage() {
  return (
    <Suspense>
      <BusinessRedirectContent />
    </Suspense>
  );
}
