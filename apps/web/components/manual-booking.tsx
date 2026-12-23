// Formulario de cita manual del dueño ("Apartar cita para un cliente"):
// elige servicio, fecha y hora, confirma para apartar el hueco y entrega
// el link de confirmación para mandarlo por WhatsApp. El servicio se
// puede preseleccionar con ?servicio=<id> en la URL (botón de generar
// cita de las tarjetas de Servicios); un parámetro inválido cae al
// primer servicio habilitado. Sin anticipo, la cita queda
// apartada y el cliente la confirma con el botón del link; con
// anticipo sin forma de cobrarlo, el servicio está deshabilitado y no
// se puede apartar.
// Vive en su propia página
// (/negocio/[slug]/cita, issue #49) como componente claro y localizable.
// El QR NO se genera aquí: se genera cuando el cliente abre
// /confirmar/[id] y toca pagar (el QR de Pey expira en 600 s).
// La web NUNCA toca Pey ni Google directo: solo llama a apps/api.
"use client";

import { useEffect, useState } from "react";
import PhoneField from "./phone-field";
import styles from "./landing/secondary.module.css";
import { apiErrorMessage } from "../lib/api-error";
import { formatCitaFecha } from "../lib/format-fecha";
import { DEFAULT_PHONE_CODE, phoneError, toInternational } from "../lib/phone";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

interface Service {
  id: string;
  name: string;
  description?: string;
  durationMin: number;
  depositAmount: number;
  disabled?: boolean;
  disabledReason?: string | null;
}

function serviceOptionLabel(service: Service): string {
  const anticipo =
    service.depositAmount > 0
      ? `$${service.depositAmount} de anticipo`
      : "sin anticipo";
  const deshabilitado = service.disabled ? " · deshabilitado" : "";
  return `${service.name} · ${service.durationMin} min · ${anticipo}${deshabilitado}`;
}
interface Appointment {
  id: string;
  status: string;
  startAt: string;
  depositAmount: number;
  expiresAt: string;
}

export default function ManualBooking({
  slug,
  businessId,
  businessName,
  initialServiceId,
}: {
  slug: string;
  businessId: string;
  businessName: string;
  initialServiceId?: string | null;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [service, setService] = useState<Service | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  // Servicio pedido a /availability. null = el que elija la API (el
  // primer habilitado). Arranca con el ?servicio= de la URL si vino.
  const [requestedServiceId, setRequestedServiceId] = useState<string | null>(
    initialServiceId ?? null,
  );
  const [slots, setSlots] = useState<string[]>([]);
  // Modo de anticipo del servicio (lo dice /availability): con cuenta
  // activa el cliente paga el QR; sin anticipo confirma con el botón
  // del link; con anticipo sin forma de cobrarlo, deshabilitado.
  const [requiresDeposit, setRequiresDeposit] = useState(true);
  const [serviceDisabled, setServiceDisabled] = useState(false);
  const [disabledReason, setDisabledReason] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneCode, setPhoneCode] = useState(DEFAULT_PHONE_CODE);
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  // Servicio de la cita ya apartada: el texto de WhatsApp lo usa aunque
  // después se cambie el selector para otra cita.
  const [appointmentService, setAppointmentService] = useState<Service | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  // La hora elegida todavía NO crea la cita: solo se marca como
  // seleccionada. El hold y el evento en Calendar se crean al tocar
  // "Confirmar y apartar cita" (issue #50).
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [availabilityVersion, setAvailabilityVersion] = useState(0);

  // La selección vive también en la URL (?servicio=<id>) para que
  // recargar o compartir el link conserve el servicio. Replace sin
  // recargar: el estado local ya manda.
  function replaceServiceParam(serviceId: string | null) {
    const url = new URL(window.location.href);
    if (serviceId) url.searchParams.set("servicio", serviceId);
    else url.searchParams.delete("servicio");
    window.history.replaceState(null, "", url);
  }

  useEffect(() => {
    let cancelled = false;
    // Sin actor=business: la API decide por la sesión del dueño.
    const serviceParam = requestedServiceId
      ? `&serviceId=${encodeURIComponent(requestedServiceId)}`
      : "";
    fetch(`${API}/availability?slug=${slug}&date=${date}${serviceParam}`, {
      credentials: "include",
    })
      .then(async (r) => ({ status: r.status, data: await r.json().catch(() => null) }))
      .then(({ status, data: d }) => {
        if (cancelled) return;
        // ?servicio= inválido o de otro negocio: la API responde 404.
        // Se cae al comportamiento por defecto (primer habilitado) sin
        // mostrar el error crudo, y el parámetro sale de la URL.
        if (status === 404 && requestedServiceId) {
          replaceServiceParam(null);
          setRequestedServiceId(null);
          return;
        }
        const nextSlots: string[] = d?.slots ?? [];
        setService(d?.service ?? null);
        setServices(d?.services ?? []);
        setRequiresDeposit(d?.requiresDeposit ?? true);
        setServiceDisabled(d?.serviceDisabled ?? false);
        setDisabledReason(d?.disabledReason ?? null);
        setSlots(nextSlots);
        setSelectedSlot((prev) => (prev && nextSlots.includes(prev) ? prev : null));
        if (d?.error) setError(apiErrorMessage(d, "No se pudo cargar la disponibilidad."));
        else setError("");
      })
      .catch(() => {
        if (!cancelled) setError("No se pudo contactar a la API (¿corre en :3001?)");
      });
    return () => {
      cancelled = true;
    };
  }, [date, slug, availabilityVersion, requestedServiceId]);

  function handleServiceChange(serviceId: string) {
    // Los huecos dependen de la duración del servicio: la hora elegida
    // ya no vale y los huecos viejos no se ofrecen mientras recargan.
    setSelectedSlot(null);
    setSlots([]);
    setError("");
    replaceServiceParam(serviceId);
    setRequestedServiceId(serviceId);
  }

  async function createManual() {
    if (!selectedSlot || creating) return;
    setError("");
    setCopied(false);
    if (!service || !name.trim()) {
      setError("Escribe el nombre y teléfono del cliente antes de confirmar.");
      return;
    }
    const telError = phoneError(phoneCode, phone);
    if (telError) {
      setError(telError);
      return;
    }

    setCreating(true);
    try {
      const res = await fetch(`${API}/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          businessId,
          serviceId: service.id,
          startAt: selectedSlot,
          customerName: name.trim(),
          customerPhone: toInternational(phoneCode, phone),
          source: "business",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        // La API valida el traslape al confirmar: si la hora se ocupó
        // mientras se llenaba el formulario, su mensaje en español se
        // muestra tal cual y la selección queda para elegir otra hora.
        setError(apiErrorMessage(data, "No se pudo apartar la hora."));
        return;
      }
      setAppointment(data.appointment);
      setAppointmentService(service);
      setSelectedSlot(null);
      // Refresca los huecos: la hora apartada (y los periodos que
      // traslapa) ya no deben ofrecerse para otra cita manual.
      setAvailabilityVersion((prev) => prev + 1);
    } catch {
      setError("No se pudo contactar a la API (¿corre en :3001?)");
    } finally {
      setCreating(false);
    }
  }

  const confirmUrl = appointment
    ? `${typeof window !== "undefined" ? window.location.origin : ""}/confirmar/${appointment.id}`
    : "";
  const waText = appointment && appointmentService
    ? appointment.depositAmount > 0
      ? `Hola ${name}, te aparto tu cita en ${businessName}: ${appointmentService.name}, ${appointment.startAt.slice(0, 10)} a las ${appointment.startAt.slice(11, 16)}. Confirma y paga tu anticipo de $${appointment.depositAmount} MXN aquí: ${confirmUrl}`
      : `Hola ${name}, te aparto tu cita en ${businessName}: ${appointmentService.name}, ${appointment.startAt.slice(0, 10)} a las ${appointment.startAt.slice(11, 16)}. Sin anticipo: confirma tu cita aquí: ${confirmUrl}`
    : "";
  // wa.me pide el número con código de país, sin el +.
  const waUrl = `https://wa.me/${toInternational(phoneCode, phone).replace(/\D/g, "")}?text=${encodeURIComponent(waText)}`;

  return (
    <>
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Apartar cita para un cliente</h2>
        {services.length > 0 && (
          <label className={styles.field}>
            Servicio
            <select
              className={styles.input}
              value={service?.id ?? ""}
              onChange={(e) => handleServiceChange(e.target.value)}
              disabled={creating}
            >
              {services.map((s) => (
                <option key={s.id} value={s.id} disabled={s.disabled}>
                  {serviceOptionLabel(s)}
                </option>
              ))}
            </select>
          </label>
        )}
        {service && !serviceDisabled && !requiresDeposit && (
          <p>Sin anticipo: el cliente confirma con el botón del link.</p>
        )}
        {service?.description && <p>{service.description}</p>}
        {serviceDisabled && (
          <p className={styles.notice}>
            Este servicio está deshabilitado porque {disabledReason ?? "no se puede cobrar el anticipo"}.
            No se pueden apartar citas de este servicio hasta que conectes o
            actives tu cuenta de pagos, o quites el anticipo del servicio.
          </p>
        )}
        <label className={styles.field}>
          Fecha
          <input
            className={styles.input}
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              // Los huecos cambian con la fecha: la hora elegida ya no vale.
              setSelectedSlot(null);
              setError("");
            }}
          />
        </label>
        <div className={styles.fieldRow}>
          <label className={styles.field}>
            Nombre del cliente
            <input
              className={styles.input}
              placeholder="Nombre del cliente"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <PhoneField
            label="Teléfono del cliente"
            code={phoneCode}
            national={phone}
            onChange={(code, national) => {
              setPhoneCode(code);
              setPhone(national);
            }}
          />
        </div>
        {error && <p className={styles.error}>{error}</p>}
        <div className={styles.slotGrid}>
          {slots.map((s) => (
            <button
              key={s}
              type="button"
              className={`${styles.slotBtn}${selectedSlot === s ? ` ${styles.slotBtnSelected}` : ""}`}
              onClick={() => {
                setSelectedSlot(s);
                setError("");
              }}
              disabled={creating}
              aria-pressed={selectedSlot === s}
            >
              {s.slice(11, 16)}
            </button>
          ))}
        </div>
        <div className={styles.confirmRow}>
          <button
            type="button"
            className={styles.btn}
            onClick={() => void createManual()}
            disabled={!selectedSlot || creating}
          >
            {creating
              ? "Apartando cita…"
              : selectedSlot
                ? "Confirmar y apartar cita"
                : "Elige una hora para confirmar"}
          </button>
        </div>
      </section>
      {appointment && (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>
            Cita apartada — mándale este link al cliente
          </h2>
          <p>
            {formatCitaFecha(appointment.startAt)} ·{" "}
            {appointment.depositAmount > 0
              ? `anticipo $${appointment.depositAmount} MXN · el cliente tiene 60 minutos para confirmar y pagar.`
              : "sin anticipo · el cliente tiene 60 minutos para confirmar con el botón del link."}
          </p>
          <p className={styles.linkBox}>{confirmUrl}</p>
          <div className={styles.btnRow}>
            <button
              className={styles.btn}
              onClick={() => {
                void navigator.clipboard.writeText(confirmUrl).then(() => setCopied(true));
              }}
            >
              Copiar link
            </button>{" "}
            <a className={styles.btnLink} href={waUrl} target="_blank" rel="noreferrer">
              Mandar por WhatsApp
            </a>
          </div>
          {copied && <p className={`${styles.notice} ${styles.noticeOk}`}>Link copiado.</p>}
        </section>
      )}
    </>
  );
}
