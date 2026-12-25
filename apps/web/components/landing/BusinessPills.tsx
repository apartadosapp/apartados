import Heading from "./Heading";
import Pill, { PillAccent } from "./Pill";
import styles from "./landing.module.css";

const pills: { label: string; accent: PillAccent }[] = [
  { label: "Barbería", accent: "main" },
  { label: "Dentistas", accent: "secondary" },
  { label: "Talleres mecánicos", accent: "none" },
  { label: "Estéticas y spas", accent: "main" },
  { label: "Veterinarias", accent: "secondary" },
  { label: "Consultorios", accent: "none" },
  { label: "Fotógrafas", accent: "main" },
  { label: "Cualquier servicio con cita", accent: "secondary" },
];

/** "Para negocios que venden su tiempo": pills por giro + nota del anticipo. */
export default function BusinessPills() {
  return (
    <section className={styles.negocios}>
      <div className={styles.negociosWrap}>
        <Heading
          title="Para negocios que venden su tiempo"
          subtitle="Si cada hora vacía te cuesta dinero, Apartados es para ti."
        />
        <div className={styles.pills}>
          {pills.map((pill) => (
            <Pill key={pill.label} label={pill.label} accent={pill.accent} />
          ))}
        </div>
        <p className={styles.negociosNote}>
          Tú decides tus servicios, su duración y si llevan anticipo o no.
          Un corte no se aparta igual que una limpieza dental.
        </p>
      </div>
    </section>
  );
}
