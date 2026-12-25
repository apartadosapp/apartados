import Heading from "./Heading";
import styles from "./landing.module.css";

const steps = [
  {
    number: "1",
    accent: "accent" as const,
    title: "Elige servicio y hora",
    body: "En tu página de reserva (apartados.app/b/tu-negocio) ve cada servicio con su duración y su anticipo, y solo los horarios que de verdad tienes libres.",
  },
  {
    number: "2",
    accent: "secondary" as const,
    title: "Confirma a tu manera",
    body: "Sin anticipo, confirma su cita con un botón. Con anticipo, paga el QR CoDi desde la app de su banco y la hora se aparta mientras paga.",
  },
  {
    number: "3",
    accent: "accent" as const,
    title: "Queda en tu agenda",
    body: "La cita se bloquea en tu Google Calendar y aparece en tu dashboard. Él llega tranquilo y tú sabes que viene.",
  },
];

/** "Así de sencillo es apartar": tres pasos en tarjetas. */
export default function Steps() {
  return (
    <section className={styles.sequencia}>
      <div className={styles.stepsWrap}>
        <Heading
          title="Así de sencillo es apartar"
          subtitle="Tres pasos para el cliente, cero mensajes de ida y vuelta para ti. Tú decides qué servicios llevan anticipo y cuáles no."
        />
        <div className={styles.cards}>
          {steps.map((step) => (
            <article key={step.number} className={styles.card}>
              <div className={styles.cardHead}>
                <span
                  className={`${styles.num} ${step.accent === "secondary" ? styles.numSecondary : styles.numAccent}`}
                >
                  {step.number}
                </span>
                <h3 className={styles.cardTitle}>{step.title}</h3>
              </div>
              <p className={styles.cardBody}>{step.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
