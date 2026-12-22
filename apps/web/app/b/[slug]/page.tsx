// Página pública de reserva: servicio -> hora -> pago, o confirmación
// con el botón del cliente si el servicio no tiene anticipo. Un
// servicio con anticipo que el negocio no puede cobrar está
// deshabilitado: la página se lo dice al cliente y no le deja
// reservarlo (la API lo dice en /availability como serviceDisabled).
// La web NUNCA toca Pey ni Google directo: solo llama a apps/api.
// Si la agenda es privada, no muestra disponibilidad ni formulario:
// solo el negocio puede apartar huecos (desde /negocio/[slug]) y mandar
// el link de confirmación. Nota: la forma exacta de la respuesta del QR
// de Pey no está documentada en docs.pey.mx; la API extrae el payload
// (qr / qrText / image / url) y la página lo muestra como imagen
// escaneable (components/qr-code.tsx). Si Pey no trae ningún campo
// conocido, no se inventa un QR: se muestra el error y se reintenta.
"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import QrCodeImage from "../../../components/qr-code";
import PageShell from "../../../components/landing/PageShell";
import PhoneField from "../../../components/phone-field";
import styles from "../../../components/landing/secondary.module.css";
import { apiErrorMessage } from "../../../lib/api-error";
import { formatCitaFecha } from "../../../lib/format-fecha";
import {
  DEFAULT_PHONE_CODE,
  parseStoredPhone,
  phoneError,
  toInternational,
} from "../../../lib/phone";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

interface Service {
  id: string;
  name: string;
  description?: string;
  durationMin: number;
  depositAmount: number;
}
interface Business {
  id: string;
  slug: string;
  name: string;
  agendaVisibility: "public" | "private";
}
interface Appointment {
  id: string;
  status: string;
  startAt: string;
  depositAmount: number;
  expiresAt: string;
}

export default function BookingPage() {
  const params = useParams();
  const slug = params.slug as string;
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [business, setBusiness] = useState<Business | null>(null);
  const [service, setService] = useState<Service | null>(null);
  const [slots, setSlots] = useState<string[]>([]);
  const [google, setGoogle] = useState("");
  // Modo de anticipo del servicio: con cuenta de pagos activa se paga
  // anticipo con QR; sin anticipo, el cliente confirma con el botón;
  // con anticipo sin forma de cobrarlo, el servicio está deshabilitado
  // y no se puede reservar.
  const [requiresDeposit, setRequiresDeposit] = useState(true);
  const [serviceDisabled, setServiceDisabled] = useState(false);
  const [disabledReason, setDisabledReason] = useState<string | null>(null);
  const [disabledServices, setDisabledServices] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [name, setName] = useState("");
  // Teléfono con código de país (issue #45): +52 por defecto, el
  // número nacional a 10 dígitos; se guarda en formato internacional.
  const [phoneCode, setPhoneCode] = useState(DEFAULT_PHONE_CODE);
  const [phone, setPhone] = useState("");
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [qrPayload, setQrPayload] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  // Mientras se genera el QR, la hora YA está apartada: se muestra el
  // hold y el "Generando QR…" en vez de dejar la UI colgada sin feedback.
  // Pey tarda ~3 min en responder en pruebas reales; la API acota la
  // espera a PEY_TIMEOUT_MS (240 s por defecto) y la cita sigue en hold
  // para reintentar si el QR falla.
  const [qrLoading, setQrLoading] = useState(false);
  // La hora elegida todavía NO crea la cita: solo se marca como
  // seleccionada; la reserva se crea al tocar "Confirmar cita".
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  // Recompensa de lealtad aplicada al QR (viene en la respuesta de
  // POST /payments). null = sin descuento.
  const [reward, setReward] = useState<{
    percent: number;
    discountAmount: number;
    effectiveAmount: number;
  } | null>(null);

  // Lealtad v1: si el cliente ya entró con Google, su nombre y teléfono
  // vienen de su cuenta (re-agendar en un toque desde /cliente). Solo se
  // prellena si el campo sigue vacío: lo que escribe manda.
  useEffect(() => {
    fetch(`${API}/auth/me`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.user) return;
        setName((prev) => prev || d.user.name || "");
        if (d.user.phone) {
          // El teléfono guardado puede venir en formato internacional
          // (+52…) o en el formato libre de antes: se parte en código
          // + número nacional para el selector. Solo si sigue vacío.
          setPhone((prev) => {
            if (prev) return prev;
            const parsed = parseStoredPhone(d.user.phone);
            setPhoneCode(parsed.code);
            return parsed.national;
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch(`${API}/businesses/${slug}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.business) setBusiness(d.business);
        if (d.error) setError(apiErrorMessage(d, "No se pudo cargar el negocio."));
      })
      .catch(() => setError("No se pudo contactar a la API (¿corre en :3001?)"));
  }, [slug]);

  useEffect(() => {
    if (!business || business.agendaVisibility === "private") return;
    fetch(`${API}/availability?slug=${slug}&date=${date}`)
      .then((r) => r.json())
      .then((d) => {
        setService(d.service ?? null);
        setSlots(d.slots ?? []);
        setGoogle(d.google ?? "");
        setRequiresDeposit(d.requiresDeposit ?? true);
        setServiceDisabled(d.serviceDisabled ?? false);
        setDisabledReason(d.disabledReason ?? null);
        setDisabledServices(
          (d.services ?? []).filter(
            (s: { id: string; disabled?: boolean }) =>
              s.disabled && s.id !== d.service?.id,
          ),
        );
        if (d.error) setError(apiErrorMessage(d, "No se pudo cargar la disponibilidad."));
      })
      .catch(() => setError("No se pudo contactar a la API (¿corre en :3001?)"));
  }, [date, slug, business]);

  useEffect(() => {
    if (!appointment || appointment.status !== "hold") return;
    const t = setInterval(() => {
      fetch(`${API}/appointments/${appointment.id}`)
        .then((r) => r.json())
        .then((d) => {
          setStatus(d.appointment?.status ?? "");
          if (d.appointment?.status !== "hold") {
            setAppointment(d.appointment);
            clearInterval(t);
          }
        })
        .catch(() => {});
    }, 5000);
    return () => clearInterval(t);
  }, [appointment]);

  // Pide el QR de una cita que ya está en hold. Si falla (timeout de
  // Pey o error), la cita sigue apartada y se puede reintentar: no se
  // borra el appointment del estado, a diferencia de antes, que dejaba
  // una reserva muerta sin forma de pagarla.
  async function requestQr(appointmentId: string, testAmount?: number) {
    setError("");
    setQrLoading(true);
    try {
      const pRes = await fetch(`${API}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appointmentId,
          ...(testAmount ? { amount: testAmount } : {}),
        }),
      });
      const pData = await pRes.json();
      if (!pRes.ok) {
        setError(apiErrorMessage(pData, "No se pudo generar el QR."));
        return;
      }
      setAppointment(pData.appointment);
      setStatus(pData.appointment?.status ?? "hold");
      setReward(pData.reward ?? null);
      if (pData.appointment?.status === "confirmed") return;
      // Si Pey no devolvió un payload legible, no se inventa un QR con el
      // JSON crudo (un banco no lo podría cobrar): se muestra el error y
      // queda el botón de reintento.
      if (typeof pData.qrPayload === "string" && pData.qrPayload.length > 0) {
        setQrPayload(pData.qrPayload);
      } else {
        setError("Pey no devolvió un QR legible. Inténtalo de nuevo.");
      }
    } catch {
      setError("No se pudo contactar a la API (¿corre en :3001?)");
    } finally {
      setQrLoading(false);
    }
  }

  async function reserve(startAt: string, testAmount?: number) {
    setError("");
    if (!business || !service || !name) {
      setError("Escribe tu nombre y teléfono antes de elegir hora.");
      return;
    }
    const telError = phoneError(phoneCode, phone);
    if (telError) {
      setError(telError);
      return;
    }
    const bRes = await fetch(`${API}/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Con sesión, la cita queda vinculada a la cuenta del cliente
      // (lealtad v1: historial y progreso). Sin sesión, como hoy.
      credentials: "include",
      body: JSON.stringify({
        businessId: business.id,
        serviceId: service.id,
        startAt,
        customerName: name,
        customerPhone: toInternational(phoneCode, phone),
        source: "customer",
      }),
    });
    const bData = await bRes.json();
    if (!bRes.ok) {
      setError(apiErrorMessage(bData, "No se pudo apartar la hora."));
      return;
    }
    // La hora ya está apartada: guardarla ANTES de pedir el QR para que
    // se vea mientras Pey tarda, y para que sobreviva si el QR falla.
    // Sin anticipo, este toque de "Confirmar cita" ya confirmó la cita
    // y no se pide ningún QR.
    setAppointment(bData.appointment);
    setStatus(bData.appointment.status);
    if (bData.appointment.status === "confirmed") return;
    await requestQr(bData.appointment.id, testAmount);
  }

  // Mientras no se sabe si la agenda es pública, no se muestra el
  // formulario: si resultaba privada, parpadeaba un instante antes
  // del aviso. Primero carga (o el error, si el negocio no cargó).
  if (!business) {
    return (
      <PageShell>
        <div className={`${styles.app} ${styles.appNarrow}`}>
          <div className={styles.card}>
            <h1 className={styles.cardTitle}>Reserva — {slug}</h1>
            {error ? (
              <p className={styles.error}>{error}</p>
            ) : (
              <p>Cargando…</p>
            )}
          </div>
        </div>
      </PageShell>
    );
  }

  if (business.agendaVisibility === "private") {
    return (
      <PageShell>
        <div className={`${styles.app} ${styles.appNarrow}`}>
          <div className={styles.card}>
            <h1 className={styles.cardTitle}>Reserva — {business.name}</h1>
            <p>
              Esta agenda es privada. Para apartar tu cita, contacta directamente al
              negocio por WhatsApp o teléfono y te mandarán tu link de confirmación.
            </p>
          </div>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div className={styles.app}>
        <div className={styles.appTitleRow}>
          <h1 className={styles.appTitle}>Reserva — {slug}</h1>
          {service && (
            <p className={styles.appSubtitle}>
              {service.name} · {service.durationMin} min ·{" "}
              {serviceDisabled
                ? `anticipo $${service.depositAmount} MXN · no disponible por ahora`
                : requiresDeposit
                  ? `anticipo $${service.depositAmount} MXN`
                  : "sin anticipo, no pagas nada por adelantado"}
              {google === "not-configured" && " · (Google Calendar aún no conectado: huecos sin filtrar)"}
            </p>
          )}
          {service?.description && (
            <p className={styles.appSubtitle}>{service.description}</p>
          )}
        </div>
        {serviceDisabled ? (
          <div className={styles.card}>
            <h2 className={styles.cardTitle}>Este servicio no está disponible</h2>
            <p>
              {disabledReason ??
                "Este servicio no está disponible por ahora. Contacta al negocio para apartar tu cita."}
            </p>
          </div>
        ) : (
        <div className={styles.card}>
          {disabledServices.length > 0 && (
            <p className={styles.notice}>
              {disabledServices.map((s) => s.name).join(", ")} no está
              disponible por ahora.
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
              }}
            />
          </label>
          <div className={styles.fieldRow}>
            <label className={styles.field}>
              Tu nombre
              <input
                className={styles.input}
                placeholder="Tu nombre"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <PhoneField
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
                className={`${styles.slotBtn}${selectedSlot === s ? ` ${styles.slotBtnSelected}` : ""}`}
                onClick={() => setSelectedSlot(s)}
                disabled={qrLoading}
                aria-pressed={selectedSlot === s}
              >
                {s.slice(11, 16)}
              </button>
            ))}
          </div>
          <div className={styles.confirmRow}>
            <button
              className={styles.btn}
              onClick={() => selectedSlot && reserve(selectedSlot)}
              disabled={!selectedSlot || qrLoading}
            >
              {qrLoading ? "Confirmando…" : "Confirmar cita"}
            </button>
          </div>
        </div>
        )}
        {appointment && (
          <section className={`${styles.card} ${styles.qrCard}`}>
            <h2 className={styles.cardTitle}>
              {status === "confirmed"
                ? "✅ Cita confirmada"
                : status === "released"
                  ? "La hora se liberó (no llegó el pago en 10 min)"
                  : "Tu hora está apartada"}
            </h2>
            <p>
              {formatCitaFecha(appointment.startAt)} ·{" "}
              {appointment.depositAmount > 0
                ? `anticipo $${appointment.depositAmount} MXN`
                : "sin anticipo"}
            </p>
            {status === "confirmed" && appointment.depositAmount === 0 && (
              <p>Tu cita quedó confirmada sin anticipo: no pagaste nada por adelantado.</p>
            )}
            {reward && (
              <p className={`${styles.notice} ${styles.noticeOk}`}>
                Recompensa aplicada: {reward.percent}% de descuento — pagas $
                {reward.effectiveAmount} en vez de ${service?.depositAmount ?? reward.effectiveAmount + reward.discountAmount}.
              </p>
            )}
            {status === "hold" && !qrPayload && (
              <p>Tienes 10 minutos para pagar el anticipo y confirmar tu cita.</p>
            )}
            {status === "hold" && !qrPayload && qrLoading && (
              <p>
                Tu hora está apartada… Generando QR… Esto puede tardar unos
                minutos, no cierres la página.
              </p>
            )}
            {status === "hold" && !qrPayload && !qrLoading && (
              <p>
                <button className={styles.btn} onClick={() => requestQr(appointment.id)}>
                  Reintentar pago
                </button>
              </p>
            )}
            {status === "hold" && qrPayload && (
              <>
                <QrCodeImage payload={qrPayload} />
                <p>Escanea el QR con tu app bancaria (CoDi). Tienes 10 minutos.</p>
              </>
            )}
            {(status === "hold" || status === "confirmed") && (
              <p>
                <a
                  className={styles.btnLink}
                  href={`${API}/auth/google?mode=client&returnTo=${encodeURIComponent("/cliente")}`}
                >
                  Guarda tu cuenta con Google
                </a>{" "}
                para ver tu progreso y tus recompensas.
              </p>
            )}
          </section>
        )}
      </div>
    </PageShell>
  );
}
