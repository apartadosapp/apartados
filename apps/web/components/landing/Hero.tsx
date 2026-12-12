import CtaButton from "./CtaButton";
import Ticket from "./Ticket";
import styles from "./landing.module.css";

/** Hero: titular, subtítulo, CTA al inicio de sesión y el ticket de ejemplo. */
export default function Hero() {
  return (
    <section className={styles.hero}>
      <div className={styles.heroWrap}>
        <div className={styles.heroCopy}>
          <h1 className={styles.heroTitle}>El anticipo que confirma la cita</h1>
          <p className={styles.heroSubtitle}>
            Tus clientes aparten su cita con un pequeño anticipo por CoDi. La
            hora queda confirmada y bloqueada en tu calendario de Google, y se
            acabaron los plantones.
          </p>
          <CtaButton href="/login">Aparta mi agenda</CtaButton>
        </div>
        <div className={styles.heroVisual}>
          <Ticket />
        </div>
      </div>
    </section>
  );
}
