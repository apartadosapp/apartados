// Generar cita (issue #49): página propia para la cita manual del dueño.
// El formulario vive en components/manual-booking.tsx. Con
// ?servicio=<id> ese servicio viene preseleccionado (botón de generar
// cita de las tarjetas de Servicios). Auth Fase 2: sin sesión, a
// /login. La web NUNCA toca Pey ni Google directo: solo API.
"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import ManualBooking from "../../../../components/manual-booking";
import styles from "../../../../components/landing/secondary.module.css";
import { apiErrorMessage } from "../../../../lib/api-error";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

interface Business {
  id: string;
  slug: string;
  name: string;
}

function ManualBookingPageContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const slug = params.slug as string;
  const initialServiceId = searchParams.get("servicio");
  const [business, setBusiness] = useState<Business | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    fetch(`${API}/auth/me`, { credentials: "include" }).then((r) => {
      if (r.status === 401) {
        // El next conserva el servicio preseleccionado tras el login.
        const next = initialServiceId
          ? `/negocio/${slug}/cita?servicio=${encodeURIComponent(initialServiceId)}`
          : `/negocio/${slug}/cita`;
        router.replace(`/login?next=${encodeURIComponent(next)}`);
      }
    });
  }, [slug, router, initialServiceId]);

  useEffect(() => {
    fetch(`${API}/businesses/${slug}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.business) setBusiness(d.business);
        if (d.error) setLoadError(apiErrorMessage(d, "No se pudo cargar el negocio."));
      })
      .catch(() => setLoadError("No se pudo contactar a la API (¿corre en :3001?)"));
  }, [slug]);

  return (
    <>
      <div className={styles.app}>
        <div className={styles.appTitleRow}>
          <p className={styles.appEyebrow}>{business?.name ?? slug}</p>
          <h1 className={styles.appTitle}>Generar cita</h1>
        </div>
        {loadError && <p className={styles.error}>{loadError}</p>}
        {business && (
          <ManualBooking
            slug={slug}
            businessId={business.id}
            businessName={business.name}
            initialServiceId={initialServiceId}
          />
        )}
      </div>
    </>
  );
}

export default function ManualBookingPage() {
  return (
    <Suspense>
      <ManualBookingPageContent />
    </Suspense>
  );
}
