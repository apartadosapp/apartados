// Generar cita (issue #49): página propia para la cita manual del dueño.
// El formulario vive en components/manual-booking.tsx. Auth Fase 2: sin
// sesión, a /login. La web NUNCA toca Pey ni Google directo: solo API.
"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import ManualBooking from "../../../../components/manual-booking";
import OwnerShell from "../../../../components/owner-shell";
import styles from "../../../../components/landing/secondary.module.css";
import { apiErrorMessage } from "../../../../lib/api-error";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

interface Business {
  id: string;
  slug: string;
  name: string;
}
interface MeBusiness {
  slug: string;
  // Sin cuenta de pagos activa no se pueden apartar citas (#46).
  paymentAccountStatus: "none" | "pending" | "active" | "error";
}

function ManualBookingPageContent() {
  const params = useParams();
  const router = useRouter();
  const slug = params.slug as string;
  const [business, setBusiness] = useState<Business | null>(null);
  const [paymentAccountStatus, setPaymentAccountStatus] =
    useState<MeBusiness["paymentAccountStatus"] | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    fetch(`${API}/auth/me`, { credentials: "include" }).then((r) => {
      if (r.status === 401)
        router.replace(`/login?next=${encodeURIComponent(`/negocio/${slug}/cita`)}`);
      if (r.ok) {
        r.json()
          .then((d) => {
            const mine = (d.businesses as MeBusiness[]).find((b) => b.slug === slug);
            if (mine) setPaymentAccountStatus(mine.paymentAccountStatus);
          })
          .catch(() => undefined);
      }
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
    <OwnerShell currentSlug={slug}>
      <div className={styles.app}>
        <h1 className={styles.appTitle}>Generar cita — {business?.name ?? slug}</h1>
        {loadError && <p className={styles.error}>{loadError}</p>}
        {business && (
          <ManualBooking
            slug={slug}
            businessId={business.id}
            businessName={business.name}
            paymentAccountStatus={paymentAccountStatus}
          />
        )}
      </div>
    </OwnerShell>
  );
}

export default function ManualBookingPage() {
  return (
    <Suspense>
      <ManualBookingPageContent />
    </Suspense>
  );
}
