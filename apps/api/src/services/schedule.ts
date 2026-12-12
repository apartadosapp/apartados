// Horario de servicio y periodos (issue #47).
// Cada negocio configura un rango único para todos los días (apertura
// y cierre en minutos desde medianoche, hora de Ciudad de México) y el
// tamaño del periodo en que se ofrecen las citas. Una cita ocupa
// periodos continuos según su duración: un servicio de 40 min a las
// 11:00 en un negocio con periodos de 30 min aparta 11:00–11:30 y
// 11:30–12:00, aunque la cita en sí termine 11:40.
// Los defaults reproducen el comportamiento histórico (10:00–18:00,
// periodos de 60 min): un negocio sin configurar, como barberia-demo,
// se comporta igual que antes de este cambio.
// El offset es fijo -06:00, el mismo que ya usaba /availability.
export interface BusinessSchedule {
  openMinutes: number; // minutos desde medianoche (600 = 10:00)
  closeMinutes: number; // minutos desde medianoche (1080 = 18:00, máx. 1440)
  slotMinutes: number; // tamaño del periodo en minutos
}

export const DEFAULT_SCHEDULE: BusinessSchedule = {
  openMinutes: 600,
  closeMinutes: 1080,
  slotMinutes: 60,
};

// Horario de un negocio guardado. Los campos vienen de la base con
// default, pero si un registro viejo no los trae se cae al histórico.
export function scheduleOf(business: {
  openMinutes?: number | null;
  closeMinutes?: number | null;
  slotMinutes?: number | null;
}): BusinessSchedule {
  return {
    openMinutes: business.openMinutes ?? DEFAULT_SCHEDULE.openMinutes,
    closeMinutes: business.closeMinutes ?? DEFAULT_SCHEDULE.closeMinutes,
    slotMinutes: business.slotMinutes ?? DEFAULT_SCHEDULE.slotMinutes,
  };
}

// Minutos que una cita aparta de la agenda: su duración redondeada
// hacia arriba a periodos completos (40 min con periodos de 30 → 60).
export function blockedSpanMin(durationMin: number, slotMinutes: number): number {
  return Math.max(1, Math.ceil(durationMin / slotMinutes)) * slotMinutes;
}

export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export interface PeriodStart {
  startAt: string; // ISO con -06:00, listo para mandar a /bookings
  // Fin del tramo apartado (inicio + periodos que cubre la duración).
  // Es contra este tramo, no contra el fin real de la cita, que se
  // revisan los traslapes con citas existentes y con Google.
  blockedEndAt: string; // ISO Z
}

// Inicios ofrecidos para una fecha y duración: cada periodo desde la
// apertura cuyo tramo apartado completo cabe antes del cierre. Una
// cita que cruzaría el cierre no se ofrece.
export function periodStarts(
  date: string,
  schedule: BusinessSchedule,
  durationMin: number,
): PeriodStart[] {
  const span = blockedSpanMin(durationMin, schedule.slotMinutes);
  const starts: PeriodStart[] = [];
  for (
    let start = schedule.openMinutes;
    start + span <= schedule.closeMinutes;
    start += schedule.slotMinutes
  ) {
    const startAt = `${date}T${formatMinutes(start)}:00-06:00`;
    starts.push({
      startAt,
      blockedEndAt: new Date(new Date(startAt).getTime() + span * 60_000).toISOString(),
    });
  }
  return starts;
}

// Valida el inicio pedido en POST /bookings contra el horario del
// negocio: debe caer en un periodo (alineado desde la apertura) y su
// tramo apartado debe caber antes del cierre. Devuelve el mensaje de
// error en español, o null si la hora es válida. Aplica a la reserva
// pública y a la cita manual: en ambas la cita ocupa periodos.
export function scheduleError(
  schedule: BusinessSchedule,
  durationMin: number,
  startAt: string,
): string | null {
  const start = new Date(startAt);
  if (Number.isNaN(start.getTime())) return "La fecha de la cita no es válida";
  // Hora local de Ciudad de México con el offset fijo -06:00.
  const local = new Date(start.getTime() - 6 * 3_600_000);
  const startMinutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  const span = blockedSpanMin(durationMin, schedule.slotMinutes);
  if (
    startMinutes < schedule.openMinutes ||
    startMinutes + span > schedule.closeMinutes
  ) {
    return `Esa hora está fuera del horario de servicio (${formatMinutes(schedule.openMinutes)}–${formatMinutes(schedule.closeMinutes)})`;
  }
  if (
    local.getUTCSeconds() !== 0 ||
    local.getUTCMilliseconds() !== 0 ||
    (startMinutes - schedule.openMinutes) % schedule.slotMinutes !== 0
  ) {
    return `Las citas empiezan cada ${schedule.slotMinutes} min desde las ${formatMinutes(schedule.openMinutes)}: elige una hora de la lista`;
  }
  return null;
}

// Fin del tramo apartado de una cita que empieza en startAt.
export function blockedEndAt(
  schedule: BusinessSchedule,
  durationMin: number,
  startAt: string,
): string {
  const span = blockedSpanMin(durationMin, schedule.slotMinutes);
  return new Date(new Date(startAt).getTime() + span * 60_000).toISOString();
}
