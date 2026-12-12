import CtaButton from "./CtaButton";
import styles from "./landing.module.css";

/** Banner final naranja con CTA al inicio de sesión. */
export default function CtaBanner() {
  return (
    <section className={styles.ctaSection}>
      <div className={styles.ctaPanel}>
        <div className={styles.ctaPanelWrap}>
          <h2 className={styles.ctaTitle}>Que cada hora de tu agenda cuente</h2>
          <p className={styles.ctaSubtitle}>
            Deja de esperar a clientes que no llegan. Empieza a apartar tus
            horas desde hoy.
          </p>
          <CtaButton href="/login" variant="light">
            Aparta mi agenda
          </CtaButton>
        </div>
      </div>
    </section>
  );
}
