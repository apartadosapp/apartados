import { Metadata } from "next";
import PageShell from "../../components/landing/PageShell";
import styles from "../../components/landing/secondary.module.css";

export const metadata: Metadata = {
  title: "Términos y Condiciones — Apartados",
  description:
    "Términos y condiciones de Apartados: cómo funcionan las reservas, el anticipo por CoDi y las cancelaciones.",
};

export default function Terminos() {
  return (
    <PageShell>
      <div className={styles.legal}>
        <h1 className={styles.legalTitle}>Términos y Condiciones</h1>
        <p className={styles.legalUpdated}>
          Última actualización: 25 de diciembre de 2026.
        </p>

        <h2>1. El servicio</h2>
        <p>
          Apartados es un servicio operado por Axel Gabriel Altamirano Riechers
          (Tuxtla Gutiérrez, Chiapas, México) que permite a pequeños negocios
          (barberías, consultorios, talleres y otros servicios) recibir reservas
          confirmadas con un anticipo. El anticipo se paga por CoDi a través de
          Pey y confirma la cita: el horario queda bloqueado en la agenda del
          negocio.
        </p>
        <p>
          Apartados es un intermediario tecnológico entre el negocio y sus
          clientes. No presta el servicio reservado (corte, consulta,
          reparación, etc.): esa prestación es responsabilidad exclusiva del
          negocio.
        </p>

        <h2>2. Cómo funciona una reserva</h2>
        <ul>
          <li>
            El cliente elige un negocio, un servicio y un horario disponible.
          </li>
          <li>
            Al reservar, el horario queda apartado por 10 minutos para que el
            cliente pague el anticipo por CoDi. Si no se paga en ese plazo, el
            horario se libera automáticamente.
          </li>
          <li>
            Las reservas hechas manualmente por el negocio (por ejemplo, por
            WhatsApp) quedan apartadas por 60 minutos.
          </li>
          <li>
            Cuando el pago se confirma, la cita queda confirmada y el horario
            bloqueado en el calendario del negocio.
          </li>
        </ul>

        <h2>3. El anticipo</h2>
        <p>
          El monto del anticipo lo define cada negocio para cada servicio y se
          muestra antes de reservar. El pago se hace por CoDi, sin comisión
          para el cliente ni para el negocio, y el dinero llega directo a la
          cuenta bancaria registrada por el negocio. Apartados no retiene el
          dinero del anticipo.
        </p>

        <h2>4. Cancelaciones e inasistencias</h2>
        <p>
          El anticipo es la garantía del negocio por apartar el horario. Por
          eso:
        </p>
        <ul>
          <li>
            Si el cliente no se presenta a su cita o cancela fuera del plazo que
            el negocio haya indicado, el anticipo queda a favor del negocio y no
            se devuelve.
          </li>
          <li>
            Si el negocio cancela la cita, debe devolver el anticipo al cliente.
          </li>
          <li>
            Cada negocio puede definir su propio plazo de cancelación; si no lo
            indica, se entiende que el cliente puede cancelar sin perder el
            anticipo hasta 24 horas antes de la cita.
          </li>
        </ul>
        <p>
          Los desacuerdos sobre una cancelación o un reembolso se resuelven
          directamente entre el negocio y el cliente. Apartados puede mediar
          con la información de la reserva cuando se le solicite, pero no
          decide el reembolso.
        </p>

        <h2>5. Cuentas de negocio</h2>
        <ul>
          <li>
            Solo los dueños de negocio crean cuenta, iniciando sesión con
            Google. Los clientes no necesitan cuenta: entran con el enlace de
            confirmación de su cita.
          </li>
          <li>
            El negocio es responsable de que sus servicios, horarios y precios
            publicados sean correctos, y de atender las citas confirmadas.
          </li>
          <li>
            El negocio debe conectar su calendario de Google y, para recibir
            anticipos, registrar su cuenta bancaria con su CLABE.
          </li>
          <li>
            Apartados puede suspender una cuenta que use el servicio para
            engañar a clientes, publicar información falsa o incumplir estos
            términos de forma reiterada.
          </li>
        </ul>

        <h2>6. Uso aceptable</h2>
        <p>
          No está permitido usar Apartados para actividades ilegales, para
          suplantar a otro negocio o persona, ni para interferir con el servicio
          o con las reservas de otros usuarios.
        </p>

        <h2>7. Disponibilidad y responsabilidad</h2>
        <p>
          Apartados se ofrece «tal cual». Hacemos lo posible por mantener el
          servicio disponible, pero no garantizamos disponibilidad
          ininterrumpida. Apartados no es responsable de la calidad del
          servicio prestado por el negocio, de daños por inasistencias ni de
          pérdidas derivadas de fallos de terceros (CoDi, Pey, Google Calendar
          o la red). En ningún caso la responsabilidad de Apartados superará el
          monto del anticipo de la reserva en cuestión.
        </p>

        <h2>8. Cambios a estos términos</h2>
        <p>
          Podemos actualizar estos términos cuando el servicio cambie.
          Publicaremos la versión vigente en esta misma página con su fecha de
          última actualización, y los cambios importantes se comunicarán a los
          negocios registrados.
        </p>

        <h2>9. Ley aplicable y contacto</h2>
        <p>
          Estos términos se rigen por las leyes de México. Para cualquier duda
          o reclamación escribe a{" "}
          <a href="mailto:soporte@apartados.app">
            soporte@apartados.app
          </a>
          .
        </p>

        <p className={styles.legalBack}>
          <a href="/">Volver a Apartados</a>
        </p>
      </div>
    </PageShell>
  );
}
