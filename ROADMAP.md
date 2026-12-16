# Roadmap de Apartados

**El anticipo que confirma la cita.** Apartados existe para que un negocio de
servicios —barbería, dentista, taller, estudio de uñas o tatuaje— deje de
perder dinero por clientes que reservan y no llegan: la cita solo queda
confirmada cuando el cliente paga un anticipo con CoDi, directo a la cuenta
del negocio y sin comisión, y esa hora se bloquea en el Google Calendar que el
negocio ya usa. El dinero nunca pasa por Apartados.

Hoy ya funciona la reserva pública con anticipo CoDi vía Pey, el bloqueo de la
hora en Google Calendar (con sincronización de las citas que se apartaron sin
calendario conectado), el panel del negocio con horarios y periodos
configurables, agenda pública o privada, citas manuales que el negocio genera
por WhatsApp, cuentas de cliente con Google y lealtad v1 con descuento sobre
el anticipo.

Este documento ordena lo que sigue por fases, sin fechas: cada fase entra
cuando la anterior está probada con negocios reales. El orden responde a una
pregunta simple: ¿qué hace que la cita confirmada valga más, para el negocio y
para el cliente, sin romper la idea central?

## En curso / siguiente

- **Ninguna cita sin cuenta de pagos activa** ([#46](https://github.com/apartadosapp/apartados/issues/46), con PR listo en backlog: [#65](https://github.com/apartadosapp/apartados/pull/65)). Si el anticipo no tiene a dónde caer, la cita no debería existir; hoy un negocio sin cuenta validada en Pey puede recibir reservas imposibles de confirmar por pago.
- **Publicar la pantalla de consentimiento de Google.** Mientras la app siga en modo Testing, el permiso de Calendar caduca a los 7 días y el negocio tiene que reconectar a mano; publicarla elimina esa fricción para cualquier negocio que no sea cuenta de prueba.
- **Confirmación de asistencia por QR** ([#29](https://github.com/apartadosapp/apartados/issues/29)). El cliente muestra un QR al llegar y el negocio lo escanea: el historial de asistencias —del que dependen la lealtad y las métricas— deja de depender de que el dueño se acuerde de marcarlo.

## Corto plazo

- **Recordatorios al cliente.** Avisos antes de la cita (confirmación, recordatorio y «tu hora se liberó» si no pagó el anticipo), porque el anticipo reduce las inasistencias pero el olvido sigue existiendo.
- **Cancelar y reprogramar desde el link del cliente.** Hoy el cliente no puede mover su cita solo; hacerlo con reglas claras del negocio (anticipación mínima, qué pasa con el anticipo) evita mensajes sueltos por WhatsApp.
- **Reembolsos del anticipo.** Devolver el anticipo cuando el negocio cancela o cuando el cliente cancela a tiempo, con la política visible antes de pagar: la confianza en el anticipo es lo que hace que el cliente pague.
- **Horarios por día de semana y días de descanso.** Hoy el horario de servicio es un solo rango para todos los días; un negocio real cierra los domingos, abre tarde los sábados y se toma vacaciones.
- **Varios servicios por negocio.** Cada servicio con su duración y su anticipo (corte, barba, tinte), para que el link público refleje el menú real del negocio y no un solo servicio.
- **Sincronización Calendar → Apartados.** Hoy la sincronización va de la base de datos hacia Calendar; si el negocio borra o mueve un evento a mano en Calendar, Apartados debe enterarse y reflejarlo, para que el calendario siga siendo la fuente de verdad en ambos sentidos.

## Mediano plazo

- **Lealtad v2.** Anticipo gratis como recompensa (confirmación directa sin QR), porcentaje de descuento sobre el servicio, puntos, varias campañas por negocio y promociones visibles para clientes nuevos: la v1 solo descuenta el anticipo tras cierto número de visitas, y la lealtad es el motivo para que el cliente vuelva al mismo negocio.
- **Personal y recursos múltiples.** Varios barberos, sillones o consultorios por negocio, cada uno con su agenda y su calendario, porque el negocio que crece deja de ser una sola persona con una sola agenda.
- **Reportes del negocio.** Inasistencias evitadas, anticipos cobrados, horas liberadas por falta de pago y clientes frecuentes: el negocio debe ver en números lo que Apartados le ahorra.
- **Suscripción plana.** El modelo es suscripción fija por negocio, sin comisión por cita (el dinero va directo a su cuenta); gratis mientras se prueba con negocios reales y con precio cuando el valor esté demostrado.

## Visión

- **Gestión de finanzas, facturación y CRM ligeros.** Una vez que Apartados conoce las citas, los anticipos y los clientes, el paso natural es ayudar al negocio a cobrar el resto del servicio, facturar y dar seguimiento a sus clientes sin otra herramienta.
- **Sitio de documentación y paquete de componentes.** Documentación pública para negocios y desarrolladores, y los componentes de la interfaz como paquete reutilizable (`@apartadosapp/ui`), para que integrar Apartados sea tan fácil como usarlo.
- **La agenda que se defiende sola.** La meta de fondo: que ningún negocio de servicios vuelva a guardar una hora «de palabra». Cada hora apartada está pagada, bloqueada en su calendario y respaldada por un historial que premia al cliente que sí llega.
