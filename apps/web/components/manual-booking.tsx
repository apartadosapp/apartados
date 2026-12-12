// Formulario de cita manual del dueño ("Apartar cita para un cliente"):
// elige fecha y hora, aparta el hueco y entrega el link de
// confirmación/pago para mandarlo por WhatsApp. Vive en su propia página
// (/negocio/[slug]/cita, issue #49) como componente claro y localizable.
// El QR NO se genera aquí: se genera cuando el cliente abre
// /confirmar/[id] y toca pagar (el QR de Pey expira en 600 s).
// Sin cuenta de pagos activa no se apartan citas (#46): se avisa aquí
// y se enlaza a la cuenta de pagos en Gestionar negocio.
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
  durationMin: number;
  depositAmount: number;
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
  paymentAccountStatus,
}: {
  slug: string;
  businessId: string;
  businessName: string;
  paymentAccountStatus: "none" | "pending" | "active" | "error" | null;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [service, setService] = useState<Service | null>(null);
  const [slots, setSlots] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneCode, setPhoneCode] = useState(DEFAULT_PHONE_CODE);
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [error, setError] = useState("");
  const [paymentBlocked, setPaymentBlocked] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // Sin actor=business: la API decide por la sesión del dueño.
    fetch(`${API}/availability?slug=${slug}&date=${date}`, {
      credentials: "include",
    })
      .then((r) => r.json())
      .then((d) => {
        setService(d.service ?? null);
        setSlots(d.slots ?? []);
        // Sin cuenta activa no hay huecos (#46): el aviso de arriba lo
        // explica, no se duplica como error genérico.
        if (d.code === "payment_account_not_configured") {
          setPaymentBlocked(true);
          setError("");
        } else if (d.error) {
          setPaymentBlocked(false);
          setError(apiErrorMessage(d, "No se pudo cargar la disponibilidad."));
        } else {
          setPaymentBlocked(false);
          setError("");
        }
      })
      .catch(() => setError("No se pudo contactar a la API (¿corre en :3001?)"));
  }, [date, slug]);

  async function createManual(startAt: string) {
    setError("");
    setCopied(false);
    if (!service || !name) {
      setError("Escribe el nombre y teléfono del cliente antes de elegir hora.");
      return;
    }
    const telError = phoneError(phoneCode, phone);
    if (telError) {
      setError(telError);
      return;
    }
    const res = await fetch(`${API}/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        businessId,
        serviceId: service.id,
        startAt,
        customerName: name,
        customerPhone: toInternational(phoneCode, phone),
        source: "business",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.code === "payment_account_not_configured") setPaymentBlocked(true);
      setError(apiErrorMessage(data, "No se pudo apartar la hora."));
      return;
    }
    setAppointment(data.appointment);
  }

  const confirmUrl = appointment
    ? `${typeof window !== "undefined" ? window.location.origin : ""}/confirmar/${appointment.id}`
    : "";
  const waText = appointment && service
    ? `Hola ${name}, te aparto tu cita en ${businessName}: ${service.name}, ${appointment.startAt.slice(0, 10)} a las ${appointment.startAt.slice(11, 16)}. Confirma y paga tu anticipo de $${appointment.depositAmount} MXN aquí: ${confirmUrl}`
    : "";
  // wa.me pide el número con código de país, sin el +.
  const waUrl = `https://wa.me/${toInternational(phoneCode, phone).replace(/\D/g, "")}?text=${encodeURIComponent(waText)}`;

  return (
    <>
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Apartar cita para un cliente</h2>
        {((paymentAccountStatus !== null && paymentAccountStatus !== "active") ||
          paymentBlocked) && (
          <p className={styles.notice}>
            {paymentAccountStatus === "pending"
              ? "Tu cuenta de pagos está en validación con Banxico: podrás apartar citas cuando quede activa."
              : "Configura tu cuenta de pagos antes de apartar citas: sin una cuenta activa el anticipo no tiene a dónde caer."}{" "}
            <a href={`/negocio/${slug}/ajustes#cuenta-pagos`}>
              Ir a cuenta de pagos en Gestionar negocio
            </a>
          </p>
        )}
        {service && (
          <p>
            {service.name} · {service.durationMin} min · anticipo ${service.depositAmount} MXN
          </p>
        )}
        <label className={styles.field}>
          Fecha
          <input
            className={styles.input}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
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
            <button key={s} className={styles.slotBtn} onClick={() => createManual(s)}>
              {s.slice(11, 16)}
            </button>
          ))}
        </div>
      </section>
      {appointment && (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Cita apartada — mándale este link al cliente</h2>
          <p>
            {formatCitaFecha(appointment.startAt)} · anticipo ${appointment.depositAmount} MXN · el cliente tiene
            60 minutos para confirmar y pagar.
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
