import CtaButton from "./CtaButton";
import Ticket from "./Ticket";
import styles from "./landing.module.css";

/** Hero: titular, subtítulo, CTA al inicio de sesión y el ticket de ejemplo. */
export default function Hero() {
  return (
    <section className={styles.hero}>
      <div className={styles.heroWrap}>
        <div className={styles.heroCopy}>
          <h1 className={styles.heroTitle}>Citas apartadas, con o sin anticipo</h1>
          <p className={styles.heroSubtitle}>
            Tu negocio tiene su propia página de reserva: el cliente elige
            servicio y hora, confirma sin anticipo o asegura su cita con un
            anticipo por CoDi, y la hora queda bloqueada en tu Google
            Calendar.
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
