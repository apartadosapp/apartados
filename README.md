<picture>
    <img src="assets/header.png" alt="Apartados: El anticipo que confirma la cita">
</picture>

# Apartados

**El anticipo que confirma la cita.**

Apartados es para negocios de servicios —barberías, dentistas, talleres, estudios de uñas o tatuaje— que pierden dinero cuando un cliente reserva y no llega. Con Apartados, la cita solo queda confirmada cuando el cliente paga un anticipo con CoDi, sin comisión. Esa hora ya no se vende dos veces.

## Cómo funciona

1. **El negocio conecta su Google Calendar.** No aprende otra agenda: su calendario ya es la agenda. Define sus servicios, duración y anticipo.
2. **El cliente elige servicio y hora en un link.** Paga el anticipo con un QR de CoDi desde su app bancaria.
3. **La cita queda bloqueada.** Al confirmarse el pago, la hora se aparta en Google Calendar. Si el cliente no paga en 10 minutos, la hora se libera sola y vuelve a estar disponible.

## Demo

Reserva demo en `/b/barberia-demo`: corte + barba, 60 minutos, anticipo de $50 MXN.

## Para correrlo en local

```bash
pnpm install
cp .env.example .env
pnpm dev
```

- Web: http://localhost:3000
- API: http://localhost:3001

Completa en `.env` tu API key de Pey y las credenciales de Google Cloud para conectar un calendario real.

## Estructura

Monorepo con Turborepo + pnpm + TypeScript:

- `apps/web` — Next.js: reserva pública, panel del negocio y alta.
- `apps/api` — Node + Fastify: disponibilidad, reservas, pagos y webhooks.
- `packages/pey` — Cliente de Pey / CoDi.
- `packages/google-calendar` — Cliente de Google Calendar.
- `packages/db` — Prisma + Postgres.
- `packages/shared`, `packages/ui`, `packages/config` — Tipos, componentes y configuración compartidas.

La web nunca habla directo con Pey ni con Google: solo llama a la API, que es la única que crea la cita, genera el QR y confirma el pago.

## Roadmap

Lo que sigue para Apartados, por fases y sin fechas, está en
[ROADMAP.md](ROADMAP.md). Lo más fuerte:

- **Ninguna cita sin cuenta de pagos activa**: si el anticipo no tiene a dónde caer, la cita no existe.
- **Confirmación de asistencia por QR**: el historial y la lealtad dejan de depender de la memoria del negocio.
- **Recordatorios, cancelación y reprogramación por el cliente**, con reembolso del anticipo según la política del negocio.
- **Horarios por día de semana y varios servicios por negocio**, como funciona un negocio real.
- **Calendario propio de Apartados**: vista día/semana dentro del panel para gestionar la agenda sin salir a Google, sincronizada con Calendar.
- **Fidelidad avanzada**: niveles de cliente, puntos canjeables, cumpleaños, campañas segmentadas, referidos y tarjeta de lealtad en el wallet del teléfono.
- **Personal y recursos múltiples, reportes y suscripción plana** sin comisión por cita.

## Hackatón México 2026

Apartados participa en Hackatón México 2026, con integración de Pey / CoDi. Dominio: https://apartados.app/
## Documentación

- [Guía para negocios y clientes](docs/users/01-primeros-pasos/01-introducción.md)
- [Documentación técnica](docs/dev/01-arquitectura.md)
- [Índice completo de documentación](docs/README.md)

Contacto: [soporte@apartados.app](mailto:soporte@apartados.app) · Instagram [@apartados.app](https://www.instagram.com/apartados.app).
