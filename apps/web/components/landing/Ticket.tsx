import styles from "./landing.module.css";

const slots = ["9:00", "10:00", "11:00", "12:00", "13:00", "16:00"];
const selectedSlot = "11:00";

/**
 * Ticket de la barbería, reconstruido de la captura de la landing
 * (el export de Figma trae solo un placeholder en este lugar).
 * Barbería Don Chuy, sábado, hora 11:00 apartada.
 */
export default function Ticket() {
  return (
    <div className={styles.ticket} aria-label="Ejemplo de cita apartada">
      <p className={styles.ticketName}>Barbería Don Chuy</p>
      <p className={styles.ticketSub}>Corte · sábado, elige tu hora</p>
      <div className={styles.slots}>
        {slots.map((slot) => (
          <span
            key={slot}
            className={`${styles.slot} ${slot === selectedSlot ? styles.slotSelected : ""}`}
          >
            {slot}
          </span>
        ))}
      </div>
      <div className={styles.ticketDivider} />
      <div className={styles.ticketFoot}>
        <p className={styles.ticketNote}>
          Cita confirmada, sin anticipo.
          <br />
          Tu hora ya es tuya
        </p>
        <span className={styles.stamp}>Hora apartada</span>
      </div>
    </div>
  );
}
