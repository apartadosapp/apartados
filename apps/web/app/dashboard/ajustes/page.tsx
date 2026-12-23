// Ajustes (issue #49): la cuenta del dueño y la gestión de
// negocios (crear otro, ir a los ajustes de cada uno, cerrar sesión).
// Sin sesión, a /login. La web solo llama a apps/api.
"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import styles from "../../../components/landing/secondary.module.css";
import InstallApp from "../../../components/install-app";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

interface MeBusiness {
  id: string;
  slug: string;
  name: string;
}

interface Me {
  user: { id: string; email: string; name: string | null; avatarUrl: string | null };
  businesses: MeBusiness[];
}

function GeneralSettingsContent() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${API}/auth/me`, { credentials: "include" })
      .then((r) => {
        if (r.status === 401) {
          router.replace("/login?next=/dashboard/ajustes");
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

  async function logout() {
    await fetch(`${API}/auth/logout`, { method: "POST", credentials: "include" }).catch(
      () => undefined,
    );
    router.replace("/");
  }

  return (
    <>
      <div className={styles.app}>
        <h1 className={styles.appTitle}>Ajustes</h1>
        {loading && <p className={styles.appSubtitle}>Cargando…</p>}
        {!loading && !me && (
          <p className={styles.error}>No se pudo contactar a la API (¿corre en :3001?).</p>
        )}
        {me && (
          <>
            <section className={styles.card}>
              <h2 className={styles.cardTitle}>Tu cuenta</h2>
              <p className={styles.kv}>{me.user.name ?? me.user.email}</p>
              <p className={styles.kv}>{me.user.email}</p>
              <div className={styles.btnRow}>
                <button className={styles.btn} onClick={logout}>
                  Cerrar sesión
                </button>
              </div>
            </section>
            <section className={styles.card}>
              <h2 className={styles.cardTitle}>Tus negocios</h2>
              {me.businesses.length === 0 && <p>Aún no tienes negocios.</p>}
              {me.businesses.map((b) => (
                <p key={b.id} className={styles.kv}>
                  {b.name} — <Link href={`/negocio/${b.slug}/ajustes`}>Negocio</Link> ·{" "}
                  <Link href={`/negocio/${b.slug}/cita`}>Apartar</Link>
                </p>
              ))}
              <div className={styles.btnRow}>
                <Link className={`${styles.btnLink} ${styles.btnLinkAccent}`} href="/onboarding">
                  Crear otro negocio
                </Link>
              </div>
            </section>
            <InstallApp />
          </>
        )}
      </div>
    </>
  );
}

export default function GeneralSettingsPage() {
  return (
    <Suspense>
      <GeneralSettingsContent />
    </Suspense>
  );
}
