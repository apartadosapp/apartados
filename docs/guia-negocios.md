# Guía para negocios — Apartados

> Para el dueño del negocio, sin tecnicismos. Si algo aquí te suena raro,
> los detalles técnicos están en los demás docs: el flujo de reserva en
> [`flujo-reserva.md`](flujo-reserva.md), los pagos en
> [`pagos-pey-codi.md`](pagos-pey-codi.md), el calendario en
> [`google-calendar.md`](google-calendar.md) y la lealtad en
> [`clientes-lealtad.md`](clientes-lealtad.md).

## 1. Crear un negocio

En `/onboarding`, con tu cuenta de Google. Son 3 pasos:

1. **Datos del negocio**: nombre y slug. El slug es la parte de la
   dirección web de tu negocio (`apartados.app/b/<slug>`): solo
   minúsculas, números y guiones, y no se puede cambiar después porque
   rompería los links que ya compartiste.
2. **Servicio**: nombre (p. ej. "Corte + barba"), duración en minutos
   (entre 15 y 480) y anticipo en pesos (el monto del QR de CoDi).
3. **Visibilidad**: ¿tu agenda es pública o privada? Se pregunta siempre,
   sin default. Pública: cualquiera puede reservar desde tu página.
   Privada: solo tú apartas horas y mandas el link por WhatsApp (ver §2).

Hay un paso más: registrar tu cuenta de pagos (ver §5). Puedes saltarlo
y hacerlo después desde `/negocio/[slug]`, pero ojo: **un servicio con
anticipo sin cuenta de pagos activa queda deshabilitado** y nadie podrá
reservarlo, para que no se confirmen citas sin cobrar el anticipo en
silencio. El dashboard te alerta con los servicios deshabilitados y la
razón; se resuelve conectando o activando tu cuenta, o quitando el
anticipo del servicio (sin anticipo, el cliente confirma su cita con un
botón y no paga nada por adelantado).

## 2. Agenda pública o privada

El interruptor está en `/negocio/[slug]`. Cambia en el momento, sin
esperar nada.

| | Pública | Privada |
| --- | --- | --- |
| Quién reserva | Cualquier visitante en `/b/[slug]` | Solo tú, desde `/negocio/[slug]` |
| Qué ve el visitante | Los huecos libres y el botón de reservar | Un aviso de agenda privada y tu contacto |
| Para qué sirve | Autoservicio: te llegan citas solas | Control total: tú decides a quién le apartas hora |

Si el interruptor no responde, el error aparece junto al botón (antes no
se veía). Si dice que no tienes permiso, casi seguro es que el negocio
todavía no tiene dueño asignado: entra con Google y vuelve a intentar.

## 3. Citas manuales por WhatsApp

En la sección "Apartar" del dashboard: elige el servicio, la
fecha y el hueco, pon el nombre y el teléfono del cliente, y aparta.
Los huecos se calculan con la duración del servicio elegido; un
servicio deshabilitado (anticipo sin forma de cobrarlo) sale marcado
en el selector y no se puede elegir. También puedes llegar con el
servicio ya elegido desde el botón de Apartar de su tarjeta en
la sección "Servicios". La hora queda **apartada 60 minutos** (la
reserva del cliente desde la web dura 10).

Al apartar, la página te da el link `/confirmar/[id]`: mándaselo al
cliente por WhatsApp. Ahí el cliente ve su cita y toca pagar para que se
genere el QR de CoDi (el QR expira en 10 minutos, así que no se genera
antes: se genera cuando el cliente abre el link y toca pagar).

La cita manual nace sin cuenta: el cliente la puede guardar en su cuenta
desde `/confirmar` entrando con Google, o queda vinculada sola cuando paga
con sesión. Sin reclamar, el pago funciona exactamente igual.

## 4. Conectar Google Calendar

Tu calendario de Google sigue siendo tu agenda de siempre: Apartados lee
ahí tus huecos libres y escribe ahí las citas. El botón "Conectar Google
Calendar" está en `/negocio/[slug]`.

- Al conectar, Google te pide permiso solo para ver tu disponibilidad y
  crear eventos de citas. Nada más.
- **"Conectado ✓"** significa que Apartados guardó tu conexión. Si el
  permiso caduca (pasa a los 7 días si no se publica la app en Google),
  la página te pedirá reconectar: con reconectar basta, y te da otros 7
  días.
- Sin calendario conectado, Apartados solo usa las citas que ya tiene
  guardadas para no ofrecer huecos ocupados. Con calendario, los huecos
  salen de tu agenda real.

## 5. Cuenta de pagos (para cobrar el anticipo)

En `/negocio/[slug]`, sección "Cuenta de pagos". Registras tu CLABE una
vez: alias para identificarla, nombre legal del titular, CLABE de 18
dígitos, si eres persona física o moral, y RFC opcional. Apartados valida
la CLABE antes de mandarla y **nunca la guarda completa**: solo se quedan
los últimos 4 dígitos para mostrarte cuál es.

Estados:

| Estado | Qué significa |
| --- | --- |
| En validación | Pey la está validando con Banxico; todavía no recibe pagos |
| Activa | Los anticipos caen directo en tu cuenta |
| Error | El registro fue rechazado (la página muestra el motivo) |

Mientras tu cuenta no está activa, tus reservas se confirman **sin
anticipo**: tus clientes apartan su cita sin pagar nada por adelantado y
la cita queda confirmada igual. En cuanto la cuenta se active, las
reservas nuevas vuelven a pedir el anticipo con QR y cae directo en tu
cuenta. No hay un plazo oficial de validación: la página dice
"en validación con Banxico" sin número de días.

## 6. Editar y eliminar

- **Servicios**: en la sección "Servicios" del dashboard, cada servicio
  es una tarjeta. Tócala para editar nombre, descripción, duración y
  anticipo, con Guardar y Cancelar abajo. La descripción se muestra en
  tu página pública de reserva. El botón de tres puntos de cada tarjeta
  trae la edición rápida (solo nombre y descripción) y Borrar; borrar un
  servicio también borra sus citas. Con "Agregar servicio" creas uno
  nuevo. El botón de calendario de cada tarjeta lleva a "Apartar"
  con ese servicio ya seleccionado; si el servicio está deshabilitado,
  ese botón también va deshabilitado. Un anticipo de $0 significa sin anticipo: el cliente confirma
  su cita con un botón y no paga nada por adelantado. Si un servicio
  sale como **Deshabilitado**, tiene anticipo pero tu cuenta de pagos
  aún no puede cobrarlo y nadie puede reservarlo (ver §1).
- **Editar el nombre** del negocio: en `/negocio/[slug]`, sección "Datos
  del negocio". El slug no se puede cambiar: rompería tus links.
- **Horario de servicio**: en la misma página, sección "Horario de
  servicio". Configuras apertura, cierre (el mismo rango todos los
  días) y cada cuánto se ofrecen las citas (el periodo: cada 15, 30,
  60 min…). Una cita aparta los periodos que cubre su duración: un
  servicio de 40 min con periodos de 30 aparta dos periodos. Si no
  configuras nada, tu horario es de 10:00 a 18:00 con citas cada hora.
- **Eliminar el negocio**: en la zona de peligro de la misma página, en
  dos pasos (botón → "¿Seguro?" → se borra). Borra servicios, citas y
  pagos, la conexión de Google, la cuenta de pagos y las campañas de
  fidelidad, y borra los eventos de Google de las citas (si Google
  falla, el negocio se borra igual). **No se puede deshacer.** La cuenta
  en Pey queda registrada allá (no hay baja en Pey), pero ya no se puede
  crear ningún QR con ella porque el negocio no existe.

## 7. Fidelidad: premia a quien vuelve

En la pestaña **Fidelidad** de tu negocio (`/negocio/[slug]/fidelidad`).
Puedes tener **varias campañas a la vez**; cada una lleva nombre, cuántas
visitas confirmadas hacen falta, qué % de descuento sobre el anticipo se
lleva el cliente (de 1 a 20 visitas, de 1 a 90%) y **a qué servicios se
asigna** (uno o varios). Toca una campaña para editarla; el menú de tres
puntos trae la edición rápida del nombre y Borrar.

- Solo cuentan las visitas confirmadas de los servicios asignados a cada
  campaña, y el progreso del cliente es **por campaña**: una visita puede
  contar para varias si comparten el servicio.
- El descuento se aplica solo en el anticipo, automático al pagar: con
  10% tras 3 visitas, un anticipo de $50 sale en $45. Si al pagar aplican
  varias campañas, se usa **la de mayor descuento** y solo esa se quema;
  las demás conservan su progreso. Sin anticipo no se aplica ni se quema
  ninguna recompensa.
- **El descuento lo absorbes tú como negocio**, salvo que Apartados mismo
  haga una promoción.
- Cuando el cliente usa una recompensa, el progreso de esa campaña vuelve
  a cero y empieza de nuevo.
- Una campaña pausada no se aplica ni se muestra al cliente, pero el
  progreso acumulado se conserva. Borrar una campaña borra también su
  historial de recompensas y el progreso acumulado en ella.
- El cliente ve su tarjeta en `/cliente`: el progreso de cada campaña
  activa, cuánto le falta y su historial. Solo ve los negocios donde ya
  tiene citas.

## 8. Qué ve el cliente

- **`/b/[slug]`**: tu página de reserva. Si tienes más de un servicio,
  el cliente elige cuál quiere (los deshabilitados salen marcados como
  no disponibles); también puedes compartir el link con
  `?servicio=<id>` para que ese servicio venga preseleccionado. Luego
  elige el hueco, pone nombre y teléfono, confirma y paga el QR de
  CoDi. Tienes 10 minutos para pagar; si no paga, la hora se libera
  sola.
- **`/confirmar/[id]`**: el link que le mandas por WhatsApp. Ahí paga,
  guarda la cita en su cuenta si quiere, y ve la confirmación.
- **`/cliente`**: su tarjeta de lealtad (entra con Google): visitas,
  progreso, recompensas e historial, con re-reserva en un toque.

## 9. Instalar Apartados en el teléfono

Apartados se puede instalar como app desde el navegador, sin pasar por
una tienda:

- **Android (Chrome)**: al entrar a Apartados, el navegador sugiere
  «Instalar app». También está el botón **Instalar app** en **Ajustes**
  del dashboard.
- **iPhone (Safari)**: toca **Compartir** y luego **Agregar a pantalla
  de inicio**.

Ya instalada, abre directo en tu dashboard (si no tienes sesión, te
pide entrar con Google primero) y se actualiza sola: siempre ves la
versión más reciente. Necesita conexión a internet para mostrar tu
agenda; no guarda datos del negocio en el teléfono.
