import Heading from "./Heading";
import styles from "./landing.module.css";

/**
 * "Un sábado en la barbería": ejemplo ilustrativo de la reserva actual,
 * con selector de servicio. El Corte se aparta sin anticipo y el
 * Corte + barba lleva anticipo, como en la demo pública.
 */
const calendarRows = [
  { time: "10:00", booked: false },
  { time: "10:30", booked: true },
  { time: "11:00", booked: false },
];

export default function Example() {
  return (
    <section className={styles.ejemplo}>
      <div className={styles.ejemploPanel}>
        <div className={styles.ejemploWrap}>
          <Heading
            invert
            title="Un sábado en la barbería"
            subtitle="El cliente elige el servicio que quiere: unos se apartan sin anticipo y otros se aseguran con anticipo. El ejemplo es ilustrativo."
          />
          <div className={styles.ejemploCards}>
            <div className={styles.citaCard}>
              <div>
                <h3 className={styles.citaTitle}>Elige tu servicio</h3>
                <p className={styles.citaBusiness}>Barbería Demo</p>
              </div>
              <div className={styles.citaRows}>
                <div className={styles.citaRow}>
                  <span>Corte · 60 minutos</span>
                  <span>Sin anticipo</span>
                </div>
                <div className={styles.citaRow}>
                  <span>Corte + barba · 60 minutos</span>
                  <span>$50 MXN de anticipo</span>
                </div>
                <div className={styles.citaRow}>
                  <span>Día y hora</span>
                  <span>Sábado 11:00</span>
                </div>
              </div>
              <div className={styles.citaRow}>
                <span>Corte apartado</span>
                <span>Cita confirmada</span>
              </div>
            </div>
            <div className={styles.calendarCard}>
              <h3 className={styles.calendarTitle}>Calendario de la barbería</h3>
              <div className={styles.calendarRows}>
                {calendarRows.map((row) => (
                  <div key={row.time} className={styles.calendarRow}>
                    <span className={styles.calendarTime}>{row.time}</span>
                    {row.booked ? (
                      <div
                        className={`${styles.slotBox} ${styles.slotBoxBooked}`}
                      >
                        <span>Corte</span>
                        <span className={styles.slotBoxSub}>
                          Cita confirmada. Hora bloqueada.
                        </span>
                      </div>
                    ) : (
                      <div className={styles.slotBox}>Libre</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <a href="/b/barberia-demo" className={styles.demoLink}>
            Probar la reserva demo: Barbería Demo →
          </a>
        </div>
      </div>
    </section>
  );
}
