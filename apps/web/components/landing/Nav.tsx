"use client";

import { useEffect, useState } from "react";
import Logo from "./Logo";
import styles from "./landing.module.css";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

interface Me {
  user: { id: string; email: string; name: string | null };
}

/**
 * Barra superior: logo + acción de cuenta. Sin sesión, "Crear cuenta"
 * hacia el inicio de sesión; con sesión, el nombre del usuario con ícono y
 * enlace a su dashboard (issue #48). Mientras se resuelve la sesión
 * (/auth/me, el mismo mecanismo del dashboard) se reserva el espacio
 * sin mostrar ninguna de las dos opciones, para que no parpadee el
 * estado equivocado.
 */
export default function Nav() {
  // undefined = aún no se sabe si hay sesión; null = sin sesión.
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  useEffect(() => {
    fetch(`${API}/auth/me`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setMe(d ?? null))
      .catch(() => setMe(null));
  }, []);

  return (
    <header className={styles.nav}>
      <div className={styles.navWrap}>
        <a href="/" aria-label="Apartados — inicio">
          <Logo />
        </a>
        {me === undefined ? (
          <span className={styles.navPlaceholder} aria-hidden="true" />
        ) : me ? (
          <a href="/dashboard" className={styles.navUser}>
            <svg
              className={styles.navUserIcon}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" />
            </svg>
            <span className={styles.navUserName}>
              {me.user.name ?? me.user.email}
            </span>
          </a>
        ) : (
          <a href="/login" className={styles.crearCuenta}>
            Crear cuenta
          </a>
        )}
      </div>
    </header>
  );
}
