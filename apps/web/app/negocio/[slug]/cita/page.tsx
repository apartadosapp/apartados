// Generar cita (issue #49): página propia para la cita manual del dueño.
// El formulario vive en components/manual-booking.tsx. Auth Fase 2: sin
// sesión, a /login. La web NUNCA toca Pey ni Google directo: solo API.
"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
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
  const slug = params.slug as string;
  const [business, setBusiness] = useState<Business | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    fetch(`${API}/auth/me`, { credentials: "include" }).then((r) => {
      if (r.status === 401)
        router.replace(`/login?next=${encodeURIComponent(`/negocio/${slug}/cita`)}`);
    });
  }, [slug, router]);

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
        <h1 className={styles.appTitle}>Generar cita — {business?.name ?? slug}</h1>
        {loadError && <p className={styles.error}>{loadError}</p>}
        {business && (
          <ManualBooking slug={slug} businessId={business.id} businessName={business.name} />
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
