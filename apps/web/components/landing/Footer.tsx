import Logo from "./Logo";
import styles from "./landing.module.css";

/**
 * Pie de página. Conserva los links a /privacidad y /terminos del PR #20
 * (materiales para la verificación de Google), el acceso de negocio a
 * /login y el contacto: correo de soporte e Instagram.
 */
export default function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.footerWrap}>
        <div className={styles.footerBrand}>
          <Logo />
          <p className={styles.footerTagline}>
            Citas apartadas, con o sin anticipo
          </p>
        </div>
        <nav className={styles.footerLinks} aria-label="Enlaces del pie">
          <a href="mailto:soporte@apartados.app" className={styles.footerContact}>
            <svg
              className={styles.footerIcon}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m3 7 9 6 9-6" />
            </svg>
            soporte@apartados.app
          </a>
          <a
            href="https://www.instagram.com/apartados.app"
            target="_blank"
            rel="noopener noreferrer"
            className={styles.footerContact}
          >
            <svg
              className={styles.footerIcon}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="18" height="18" rx="5" />
              <circle cx="12" cy="12" r="4" />
              <circle cx="17.2" cy="6.8" r="0.6" fill="currentColor" stroke="none" />
            </svg>
            @apartados.app
          </a>
          <a href="/privacidad">Aviso de Privacidad</a>
          <a href="/terminos">Términos y Condiciones</a>
          <a href="/login">¿Eres el negocio? Entrar con Google</a>
        </nav>
        <p className={styles.footerCopy}>Apartados · © 2026</p>
      </div>
    </footer>
  );
}
