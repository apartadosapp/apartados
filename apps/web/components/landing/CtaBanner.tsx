import CtaButton from "./CtaButton";
import styles from "./landing.module.css";

/** Banner final naranja con CTA al inicio de sesión y contacto. */
export default function CtaBanner() {
  return (
    <section className={styles.ctaSection}>
      <div className={styles.ctaPanel}>
        <div className={styles.ctaPanelWrap}>
          <h2 className={styles.ctaTitle}>Que cada hora de tu agenda cuente</h2>
          <p className={styles.ctaSubtitle}>
            Publica tu página de reserva y deja que tus clientes aparten su
            hora —sin anticipo, o asegurada con uno— y vuelvan solos.
          </p>
          <CtaButton href="/login" variant="light">
            Aparta mi agenda
          </CtaButton>
          <p className={styles.ctaContact}>
            ¿Dudas? Escríbenos a{" "}
            <a href="mailto:soporte@apartados.app">soporte@apartados.app</a> o
            síguenos en Instagram{" "}
            <a
              href="https://www.instagram.com/apartados.app"
              target="_blank"
              rel="noopener noreferrer"
            >
              @apartados.app
            </a>
            .
          </p>
        </div>
      </div>
    </section>
  );
}
