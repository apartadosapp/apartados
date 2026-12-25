import { Metadata } from "next";
import PageShell from "../../components/landing/PageShell";
import styles from "../../components/landing/secondary.module.css";

export const metadata: Metadata = {
  title: "Aviso de Privacidad — Apartados",
  description:
    "Aviso de privacidad de Apartados: qué datos recopilamos, para qué los usamos y cómo ejercer tus derechos ARCO.",
};

export default function Privacidad() {
  return (
    <PageShell>
      <div className={styles.legal}>
        <h1 className={styles.legalTitle}>Aviso de Privacidad</h1>
        <p className={styles.legalUpdated}>
          Última actualización: 25 de diciembre de 2026.
        </p>

        <h2>1. Responsable</h2>
        <p>
          Apartados es un servicio operado por Axel Gabriel Altamirano Riechers,
          con domicilio en Tuxtla Gutiérrez, Chiapas, México. Para cualquier
          asunto relacionado con este aviso puedes escribir a{" "}
          <a href="mailto:soporte@apartados.app">
            soporte@apartados.app
          </a>
          .
        </p>

        <h2>2. Qué es Apartados</h2>
        <p>
          Apartados permite a pequeños negocios (barberías, consultorios,
          talleres y otros servicios) recibir reservas confirmadas con un
          anticipo pagado por CoDi a través de Pey. El pago del anticipo
          confirma la cita y bloquea el horario en la agenda del negocio.
        </p>

        <h2>3. Datos que recopilamos</h2>
        <p>
          Solo recopilamos los datos necesarios para prestar el servicio:
        </p>
        <ul>
          <li>
            <strong>Dueños de negocio:</strong> nombre y correo electrónico de
            su cuenta de Google, que se usan para iniciar sesión («Entrar con
            Google»). No pedimos ni guardamos contraseñas de Google.
          </li>
          <li>
            <strong>Google Calendar:</strong> con tu autorización, Apartados
            accede a tu calendario con los permisos{" "}
            <code>calendar.freebusy</code> (consultar disponibilidad) y{" "}
            <code>calendar.events.owned</code> (crear y actualizar los eventos
            de las citas). Puedes revocar este acceso en cualquier momento desde
            tu cuenta de Google.
          </li>
          <li>
            <strong>Negocio y citas:</strong> nombre, servicios, horarios y las
            citas creadas (fecha, hora, servicio y estado).
          </li>
          <li>
            <strong>Clientes que reservan:</strong> nombre y teléfono, para
            identificar la reserva y contactarte si es necesario.
          </li>
          <li>
            <strong>Cuenta de pagos del negocio:</strong> alias, nombre del
            titular y los últimos 4 dígitos de la CLABE registrada para recibir
            los anticipos por CoDi. La CLABE completa nunca se guarda en
            Apartados: se envía una sola vez a Pey y solo conservamos el
            identificador que Pey devuelve.
          </li>
          <li>
            <strong>Pagos:</strong> los anticipos se pagan por CoDi a través de
            Pey. Apartados no recopila ni guarda datos de tarjetas ni cuentas
            bancarias completas.
          </li>
          <li>
            <strong>Sesión:</strong> usamos una cookie de sesión (httpOnly) para
            mantenerte conectado. No usamos tokens JWT ni publicidad
            personalizada.
          </li>
        </ul>

        <h2>4. Para qué usamos tus datos</h2>
        <ul>
          <li>Crear y gestionar tu cuenta de negocio y tu agenda.</li>
          <li>Mostrar disponibilidad real y registrar reservas.</li>
          <li>Confirmar citas con el anticipo y bloquear el horario.</li>
          <li>Enviar el dinero del anticipo directo a la cuenta del negocio.</li>
          <li>Atender solicitudes de acceso, corrección o eliminación.</li>
        </ul>
        <p>
          No vendemos tus datos ni los compartimos con fines publicitarios.
        </p>

        <h2>5. Con quién se comparten</h2>
        <p>
          Solo con los proveedores necesarios para operar el servicio, que
          actúan como encargados del tratamiento:
        </p>
        <ul>
          <li>Google, para el inicio de sesión y Google Calendar.</li>
          <li>Pey, para procesar los pagos por CoDi.</li>
          <li>
            Nuestros proveedores de infraestructura (alojamiento web, base de
            datos y analítica), que no pueden usar tus datos para otros fines.
          </li>
        </ul>

        <h2>6. Cuánto tiempo los guardamos</h2>
        <p>
          Guardamos tus datos mientras tu cuenta o tu negocio existan en
          Apartados. Cuando pidas la eliminación de tu cuenta, borramos tus
          datos personales en un plazo razonable, salvo la información que
          debamos conservar por obligación legal o para resolver disputas sobre
          pagos ya realizados.
        </p>

        <h2>7. Tus derechos (ARCO)</h2>
        <p>
          Conforme a la Ley Federal de Protección de Datos Personales en
          Posesión de los Particulares (LFPDPPP), tienes derecho a acceder,
          rectificar, cancelar u oponerte al tratamiento de tus datos
          personales, así como a revocar tu consentimiento. Para ejercer estos
          derechos escribe a{" "}
          <a href="mailto:soporte@apartados.app">
            soporte@apartados.app
          </a>{" "}
          indicando tu nombre, el negocio o la reserva relacionada y el derecho
          que quieres ejercer. Te responderemos en un máximo de 20 días hábiles.
        </p>

        <h2>8. Cookies y analítica</h2>
        <p>
          Usamos una cookie de sesión para mantenerte conectado y analítica
          agregada de visitas (Vercel Analytics), sin identificarte
          personalmente ni mostrarte anuncios.
        </p>

        <h2>9. Cambios a este aviso</h2>
        <p>
          Si cambiamos este aviso, publicaremos la versión actualizada en esta
          misma página e indicaremos la fecha de última actualización. Te
          recomendamos revisarla de vez en cuando.
        </p>

        <p className={styles.legalBack}>
          <a href="/">Volver a Apartados</a>
        </p>
      </div>
    </PageShell>
  );
}
