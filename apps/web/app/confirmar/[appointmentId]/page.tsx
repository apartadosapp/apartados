// Página de confirmación para el cliente (flujo manual por WhatsApp).
// El cliente no llena formularios: ve el resumen y confirma con un
// botón explícito. Entrar al link no confirma nada por sí solo: con
// anticipo confirma pagando el QR; sin anticipo, tocando "Confirmar
// cita". Si el servicio quedó deshabilitado (anticipo sin forma de
// cobrarlo), se le dice claro y no se confirma sin cobro.
// La web NUNCA toca Pey ni Google directo: solo llama a apps/api.
// El QR se genera bajo demanda al tocar "Confirmar y pagar" (el QR de
// Pey expira en 600 s, así no se gasta mientras el link está en WhatsApp).
// El payload se muestra como imagen escaneable (components/qr-code.tsx);
// si Pey no trae un campo conocido, no se inventa un QR con el JSON: se
// muestra el error y se reintenta.
"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import PhoneField from "../../../components/phone-field";
import QrCodeImage from "../../../components/qr-code";
import PageShell from "../../../components/landing/PageShell";
import styles from "../../../components/landing/secondary.module.css";
import { apiErrorMessage } from "../../../lib/api-error";
import { formatCitaFecha } from "../../../lib/format-fecha";
import { DEFAULT_PHONE_CODE, phoneError, toInternational } from "../../../lib/phone";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

// Guard client-side para el QR: la API acota la creación del QR a
// PEY_TIMEOUT_MS (240 s por defecto), así que el error acotado de la API
// llega primero en el caso normal. Este guard es un poco mayor (270 s)
// y solo rescata la UI si la API misma se cuelga: sin él, el botón se
// quedaría en "Generando QR…" para siempre.
const WEB_QR_TIMEOUT_MS = 270_000;

interface Appointment {
  id: string;
  status: string;
  startAt: string;
  depositAmount: number;
  expiresAt: string;
  customerName: string;
  customerPhone: string;
  customerUserId: string | null;
}
interface Business {
  name: string;
  slug: string;
}
interface Service {
  name: string;
  durationMin: number;
  depositAmount: number;
}

export default function ConfirmPage() {
  const params = useParams();
  const appointmentId = params.appointmentId as string;
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [service, setService] = useState<Service | null>(null);
  const [qrPayload, setQrPayload] = useState<string | null>(null);
  // Modo de anticipo de la cita (lo dice GET /appointments/:id).
  const [canConfirmWithoutDeposit, setCanConfirmWithoutDeposit] = useState(false);
  const [serviceDisabled, setServiceDisabled] = useState(false);
  const [disabledReason, setDisabledReason] = useState<string | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  // Recompensa de fidelidad aplicada al QR (viene en la respuesta de
  // POST /payments, con la campaña que la dio). null = sin descuento.
  const [reward, setReward] = useState<{
    campaignName?: string;
    percent: number;
    discountAmount: number;
    effectiveAmount: number;
  } | null>(null);
  // Sesión (best effort): si el cliente entró con Google, puede guardar
  // la cita en su cuenta. 401 = sin sesión, no es error.
  const [meId, setMeId] = useState<string | null>(null);
  const [claimPhone, setClaimPhone] = useState("");
  const [claimPhoneCode, setClaimPhoneCode] = useState(DEFAULT_PHONE_CODE);
  const [claimLoading, setClaimLoading] = useState(false);
  const [claimError, setClaimError] = useState("");
  const [claimDone, setClaimDone] = useState(false);

  useEffect(() => {
    fetch(`${API}/auth/me`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user?.id) setMeId(d.user.id);
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    const res = await fetch(`${API}/appointments/${appointmentId}`);
    const data = await res.json();
    if (!res.ok) {
      setNotFound(true);
      setError(apiErrorMessage(data, "Cita no encontrada"));
      return;
    }
    setAppointment(data.appointment);
    setBusiness(data.business ?? null);
    setService(data.service ?? null);
    setCanConfirmWithoutDeposit(data.canConfirmWithoutDeposit ?? false);
    setServiceDisabled(data.serviceDisabled ?? false);
    setDisabledReason(data.disabledReason ?? null);
  }, [appointmentId]);

  useEffect(() => {
    load().catch(() => setError("No se pudo contactar a la API (¿corre en :3001?)"));
  }, [load]);

  useEffect(() => {
    if (!appointment || appointment.status !== "hold") return;
    const t = setInterval(() => {
      fetch(`${API}/appointments/${appointment.id}`)
        .then((r) => r.json())
        .then((d) => {
          if (d.appointment?.status !== "hold") {
            setAppointment(d.appointment);
            clearInterval(t);
          }
        })
        .catch(() => {});
    }, 5000);
    return () => clearInterval(t);
  }, [appointment]);

  async function pay() {
    if (!appointment) return;
    setError("");
    setLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WEB_QR_TIMEOUT_MS);
    try {
      const res = await fetch(`${API}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ appointmentId: appointment.id }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(apiErrorMessage(data, "No se pudo generar el QR."));
        return;
      }
      setAppointment(data.appointment);
      setReward(data.reward ?? null);
      if (data.appointment?.status === "confirmed") return;
      // Si Pey no devolvió un payload legible, no se inventa un QR con el
      // JSON crudo (un banco no lo podría cobrar): se muestra el error y
      // queda el botón para reintentar.
      if (typeof data.qrPayload === "string" && data.qrPayload.length > 0) {
        setQrPayload(data.qrPayload);
      } else {
        setError("Pey no devolvió un QR legible. Inténtalo de nuevo.");
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setError(
          "La generación del QR tardó demasiado. Tu cita sigue apartada, inténtalo de nuevo.",
        );
      } else {
        setError("No se pudo contactar a la API (¿corre en :3001?)");
      }
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }

  // Confirmación sin anticipo: solo este botón confirma la cita.
  // Abrir el link, recargar o volver después no confirma nada.
  async function confirmWithoutDeposit() {
    if (!appointment) return;
    setError("");
    setConfirmLoading(true);
    try {
      const res = await fetch(`${API}/appointments/${appointment.id}/confirm`, {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(apiErrorMessage(data, "No se pudo confirmar la cita."));
        return;
      }
      setAppointment(data.appointment);
      setCanConfirmWithoutDeposit(false);
    } catch {
      setError("No se pudo contactar a la API (¿corre en :3001?)");
    } finally {
      setConfirmLoading(false);
    }
  }

  // Reclamo: guarda la cita manual en la cuenta del cliente. El teléfono
  // debe coincidir con el que el negocio registró al apartarla; si no,
  // la API responde 409 ("esta cita es de otro número"). Opcional: sin
  // reclamo, el pago sigue igual.
  async function claim() {
    if (!appointment) return;
    const telError = phoneError(claimPhoneCode, claimPhone);
    if (telError) {
      setClaimError(telError);
      return;
    }
    setClaimError("");
    setClaimLoading(true);
    try {
      const res = await fetch(`${API}/appointments/${appointment.id}/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        // Formato internacional; la API compara los últimos 10 dígitos.
        body: JSON.stringify({ phone: toInternational(claimPhoneCode, claimPhone) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setClaimError(apiErrorMessage(data, "No se pudo guardar la cita."));
        return;
      }
      setAppointment(data.appointment);
      setClaimDone(true);
    } catch {
      setClaimError("No se pudo contactar a la API (¿corre en :3001?)");
    } finally {
      setClaimLoading(false);
    }
  }

  if (notFound) {
    return (
      <PageShell>
        <div className={`${styles.app} ${styles.appNarrow}`}>
          <div className={styles.card}>
            <h1 className={styles.cardTitle}>Link no válido</h1>
            <p>Esta cita no existe. Pídele otro link al negocio.</p>
            {error && <p className={styles.error}>{error}</p>}
          </div>
        </div>
      </PageShell>
    );
  }
  if (!appointment) {
    return (
      <PageShell>
        <div className={`${styles.app} ${styles.appNarrow}`}>
          <p className={styles.appSubtitle}>Cargando tu cita…</p>
        </div>
      </PageShell>
    );
  }

  const expired =
    appointment.status === "released" ||
    (appointment.status === "hold" && new Date(appointment.expiresAt) <= new Date());

  return (
    <PageShell>
      <div className={`${styles.app} ${styles.appNarrow}`}>
        <div className={styles.appTitleRow}>
          <h1 className={styles.appTitle}>{business?.name ?? "Tu cita"}</h1>
        </div>
        <div className={styles.card}>
          {appointment.status === "confirmed" ? (
            <>
              <h2 className={styles.cardTitle}>✅ Cita confirmada</h2>
              <p>
                ¡Listo! Tu cita está confirmada. Nos vemos ahí.
                {appointment.depositAmount === 0 &&
                  " No pagaste nada por adelantado."}
              </p>
            </>
          ) : expired ? (
            <>
              <h2 className={styles.cardTitle}>Este link expiró</h2>
              <p>El tiempo para confirmar y pagar se acabó y la hora se liberó. Pídele otro link al negocio.</p>
            </>
          ) : (
            <>
              <h2 className={styles.cardTitle}>Confirma tu cita</h2>
              <p>
                Hola {appointment.customerName}, tienes apartada esta cita:
              </p>
            </>
          )}
          <p>
            {service?.name ?? "Servicio"} · {service?.durationMin ?? ""} min
            <br />
            {formatCitaFecha(appointment.startAt)}
            <br />
            {appointment.depositAmount > 0
              ? `Anticipo: $${appointment.depositAmount} MXN`
              : "Sin anticipo: no pagas nada por adelantado"}
          </p>
          {(appointment.status === "hold" || appointment.status === "confirmed") &&
            !expired && (
            <div className={styles.claimBox}>
              {claimDone || (meId && appointment.customerUserId === meId) ? (
                <p>✅ Esta cita quedó guardada en tu cuenta.</p>
              ) : meId && appointment.customerUserId ? (
                <p>Esta cita ya está guardada en otra cuenta.</p>
              ) : meId ? (
                <>
                  <p>¿Es tu cita? Guárdala en tu cuenta para verla en tu historial.</p>
                  <PhoneField
                    label="Tu teléfono"
                    code={claimPhoneCode}
                    national={claimPhone}
                    onChange={(code, national) => {
                      setClaimPhoneCode(code);
                      setClaimPhone(national);
                    }}
                  />
                  <div className={styles.btnRow}>
                    <button
                      className={`${styles.btn} ${styles.btnSecondary}`}
                      onClick={claim}
                      disabled={claimLoading}
                    >
                      {claimLoading ? "Guardando…" : "Guardar esta cita en mi cuenta"}
                    </button>
                  </div>
                  {claimError && <p className={styles.error}>{claimError}</p>}
                </>
              ) : (
                <a
                  className={styles.btnLink}
                  href={`${API}/auth/google?returnTo=${encodeURIComponent(`/confirmar/${appointment.id}`)}`}
                >
                  Entrar con Google para guardar esta cita en tu cuenta
                </a>
              )}
            </div>
          )}
          {appointment.status === "hold" && !expired && serviceDisabled && (
            <p className={styles.notice}>
              {disabledReason ??
                "Este servicio no está disponible por ahora. Contacta al negocio para apartar tu cita."}
            </p>
          )}
          {appointment.status === "hold" &&
            !expired &&
            canConfirmWithoutDeposit && (
              <div className={styles.btnRow}>
                <button
                  className={styles.btn}
                  onClick={confirmWithoutDeposit}
                  disabled={confirmLoading}
                >
                  {confirmLoading ? "Confirmando…" : "Confirmar cita"}
                </button>
              </div>
            )}
          {appointment.status === "hold" &&
            !expired &&
            !serviceDisabled &&
            !canConfirmWithoutDeposit &&
            !qrPayload && (
            <>
              <div className={styles.btnRow}>
                <button className={styles.btn} onClick={pay} disabled={loading}>
                  {loading ? "Generando QR…" : "Confirmar y pagar"}
                </button>
              </div>
              {loading && (
                <p>
                  Tu hora sigue apartada mientras se genera el QR. Puede tardar
                  unos minutos, no cierres la página.
                </p>
              )}
            </>
          )}
          {error && <p className={styles.error}>{error}</p>}
          {appointment.status === "hold" && !expired && qrPayload && (
            <div className={styles.qrCard}>
              <h2 className={styles.cardTitle}>Paga tu anticipo</h2>
              {reward && (
                <p className={`${styles.notice} ${styles.noticeOk}`}>
                  Recompensa aplicada
                  {reward.campaignName ? ` (${reward.campaignName})` : ""}:{" "}
                  {reward.percent}% de descuento — pagas $
                  {reward.effectiveAmount} en vez de ${service?.depositAmount ?? reward.effectiveAmount + reward.discountAmount}.
                </p>
              )}
              <QrCodeImage payload={qrPayload} />
              <p>Escanea el QR con tu app bancaria (CoDi). Tienes 10 minutos para pagar este QR.</p>
            </div>
          )}
        </div>
      </div>
    </PageShell>
  );
}
