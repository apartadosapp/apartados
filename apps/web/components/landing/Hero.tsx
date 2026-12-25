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
            Tu página de reserva, lista para compartir: tus clientes eligen
            servicio y hora, apartan sin anticipo o aseguran su cita
            pagando por QR CoDi. La hora queda bloqueada en tu Google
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
