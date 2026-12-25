import Heading from "./Heading";
import styles from "./landing.module.css";

const benefits = [
  {
    accent: "main" as const,
    title: "Tu página de reserva",
    body: "Cada negocio tiene su enlace, apartados.app/b/tu-negocio, con sus servicios, duraciones y anticipos. Si prefieres, tu agenda puede ser privada y mostrar solo tu contacto.",
  },
  {
    accent: "secondary" as const,
    title: "Tú decides el anticipo",
    body: "El cliente confirma sin anticipo con un botón, o asegura su cita pagando el anticipo con QR CoDi desde la app de su banco. Tú decides qué servicio lleva anticipo y de cuánto.",
  },
  {
    accent: "main" as const,
    title: "Google Calendar manda",
    body: "Tu disponibilidad sale de tu calendario de Google y cada cita apartada bloquea su hora ahí. Nadie más puede tomar ese espacio.",
  },
  {
    accent: "secondary" as const,
    title: "Un dashboard para tu negocio",
    body: "Resumen, Apartar citas a mano, Servicios, Fidelidad y Negocio en un solo lugar, con horarios configurables y varios negocios en la misma cuenta.",
  },
  {
    accent: "main" as const,
    title: "Fidelidad que regresa clientes",
    body: "Crea varias campañas a la vez, cada una para los servicios que quieras: tras cierto número de visitas, el cliente gana un descuento en su anticipo y ve su progreso en su cuenta.",
  },
  {
    accent: "secondary" as const,
    title: "Cuenta del cliente, app en el teléfono",
    body: "Tu cliente entra con Google, ve su tarjeta de fidelidad e historial y vuelve a apartar en segundos. Y Apartados se instala como app desde el navegador, en Android y iOS.",
  },
];

/** "Todo lo que ya hace Apartados": funciones actuales con acento lateral. */
export default function Benefits() {
  return (
    <section className={styles.ventajas}>
      <div className={styles.ventajasWrap}>
        <Heading
          title="Todo lo que ya hace Apartados"
          subtitle="Sin sorpresas ni intermediarios raros: tu página de reserva, tu agenda y tus clientes frecuentes, en un solo lugar."
        />
        <div className={styles.funciones}>
          {benefits.map((benefit) => (
            <div
              key={benefit.title}
              className={`${styles.funcion} ${benefit.accent === "secondary" ? styles.funcionSecondary : ""}`}
            >
              <h3 className={styles.funcionTitle}>{benefit.title}</h3>
              <p className={styles.funcionBody}>{benefit.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
