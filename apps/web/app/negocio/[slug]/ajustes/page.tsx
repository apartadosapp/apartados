// Gestionar negocio (issue #49): agenda pública/privada, calendario,
// datos, horario de servicio, cuenta de pagos, enlace a Fidelidad y
// eliminar. Las campañas se gestionan en /negocio/[slug]/fidelidad.
// La cita manual vive en /negocio/[slug]/cita (ManualBooking).
// La web NUNCA toca Pey ni Google directo: solo llama a apps/api.
// Auth Fase 2: con sesión (redirect a /login en 401, mensaje de negocio
// ajeno en 403).
"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import BankAccountSection from "../../../../components/bank-account-section";
import LoyaltySection from "../../../../components/loyalty-section";
import styles from "../../../../components/landing/secondary.module.css";
import { apiErrorMessage } from "../../../../lib/api-error";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

// Horario de servicio (issue #47): la API guarda minutos desde
// medianoche; el formulario usa inputs de hora "HH:MM".
function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
function timeToMinutes(time: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}
const SLOT_OPTIONS = [15, 20, 30, 45, 60, 90, 120];

interface Business {
  id: string;
  slug: string;
  name: string;
  agendaVisibility: "public" | "private";
  // Horario de servicio (issue #47): minutos desde medianoche.
  openMinutes: number;
  closeMinutes: number;
  slotMinutes: number;
}
interface MeBusiness {
  slug: string;
  calendarConnected: boolean;
}

function BusinessSettingsContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const slug = params.slug as string;
  const calendarStatus = searchParams.get("calendar");
  const [business, setBusiness] = useState<Business | null>(null);
  // Error y carga solo del toggle de visibilidad: el error general vive en
  // la sección de apartar cita, lejos del botón (en móvil, fuera de
  // pantalla), así que un fallo del toggle no se veía.
  const [visibilityError, setVisibilityError] = useState("");
  const [visibilityBusy, setVisibilityBusy] = useState(false);
  // Edición del nombre: businessName es el valor del input (name ya es el
  // nombre del cliente en "Apartar cita"). Error y carga junto al botón,
  // como el toggle.
  const [businessName, setBusinessName] = useState("");
  const [saveNameError, setSaveNameError] = useState("");
  const [saveNameBusy, setSaveNameBusy] = useState(false);
  // Horario de servicio: apertura/cierre como "HH:MM" y periodo en
  // minutos. Error, carga y confirmación junto al botón, como el resto.
  const [openTime, setOpenTime] = useState("10:00");
  const [closeTime, setCloseTime] = useState("18:00");
  const [slotMinutes, setSlotMinutes] = useState(60);
  const [scheduleError, setScheduleError] = useState("");
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleSaved, setScheduleSaved] = useState(false);
  // Eliminar: confirmación en dos pasos (botón → "¿Seguro?" → DELETE).
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [calendarConnected, setCalendarConnected] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState("");

  // Auth Fase 1: sin sesión, a /login. La API es la que decide (401/403);
  // la web solo redirige. Los fetch con auth llevan credentials: "include"
  // para que viaje la cookie httpOnly. Aquí también se lee si el
  // calendario está conectado (viene en /auth/me).
  useEffect(() => {
    fetch(`${API}/auth/me`, { credentials: "include" }).then((r) => {
      if (r.status === 401) router.replace(`/login?next=${encodeURIComponent(`/negocio/${slug}/ajustes`)}`);
      if (r.ok) {
        r.json().then((d) => {
          const mine = (d.businesses as MeBusiness[]).find((b) => b.slug === slug);
          if (mine) setCalendarConnected(mine.calendarConnected);
        }).catch(() => undefined);
      }
    });
  }, [slug, router]);

  useEffect(() => {
    fetch(`${API}/businesses/${slug}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.business) {
          setBusiness(d.business);
          setBusinessName(d.business.name);
          setOpenTime(minutesToTime(d.business.openMinutes ?? 600));
          setCloseTime(minutesToTime(d.business.closeMinutes ?? 1080));
          setSlotMinutes(d.business.slotMinutes ?? 60);
        }
        if (d.error) setLoadError(apiErrorMessage(d, "No se pudo cargar el negocio."));
      })
      .catch(() => setLoadError("No se pudo contactar a la API (¿corre en :3001?)"));
  }, [slug]);


  async function toggleVisibility(next: "public" | "private") {
    setVisibilityError("");
    setVisibilityBusy(true);
    try {
      const res = await fetch(`${API}/businesses/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ agendaVisibility: next }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(`/negocio/${slug}/ajustes`)}`);
          return;
        }
        if (res.status === 403) {
          setVisibilityError("Este negocio pertenece a otra cuenta. ¿Entraste con el Google correcto?");
          return;
        }
        setVisibilityError(apiErrorMessage(data, "No se pudo cambiar la visibilidad."));
        return;
      }
      setBusiness(data.business);
    } catch {
      // El API en Render gratis se duerme y el primer PATCH puede colgar o
      // fallar sin respuesta: antes la promesa quedaba sin manejar y el
      // toggle parecía no hacer nada.
      setVisibilityError("No se pudo contactar a la API, inténtalo de nuevo.");
    } finally {
      setVisibilityBusy(false);
    }
  }

  async function saveBusinessName() {
    setSaveNameError("");
    if (!business || !businessName.trim()) {
      setSaveNameError("El nombre no puede estar vacío.");
      return;
    }
    setSaveNameBusy(true);
    try {
      const res = await fetch(`${API}/businesses/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: businessName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(`/negocio/${slug}/ajustes`)}`);
          return;
        }
        if (res.status === 403) {
          setSaveNameError("Este negocio pertenece a otra cuenta. ¿Entraste con el Google correcto?");
          return;
        }
        setSaveNameError(apiErrorMessage(data, "No se pudo guardar el nombre."));
        return;
      }
      setBusiness(data.business);
    } catch {
      setSaveNameError("No se pudo contactar a la API, inténtalo de nuevo.");
    } finally {
      setSaveNameBusy(false);
    }
  }

  async function saveSchedule() {
    setScheduleError("");
    setScheduleSaved(false);
    const openMinutes = timeToMinutes(openTime);
    const closeMinutes = timeToMinutes(closeTime);
    if (openMinutes === null || closeMinutes === null) {
      setScheduleError("Escribe la hora de apertura y la de cierre.");
      return;
    }
    if (closeMinutes <= openMinutes) {
      setScheduleError("La hora de cierre debe ser después de la de apertura.");
      return;
    }
    if (slotMinutes > closeMinutes - openMinutes) {
      setScheduleError("El periodo no puede ser más grande que todo el horario de servicio.");
      return;
    }
    setScheduleBusy(true);
    try {
      const res = await fetch(`${API}/businesses/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ openMinutes, closeMinutes, slotMinutes }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(`/negocio/${slug}/ajustes`)}`);
          return;
        }
        if (res.status === 403) {
          setScheduleError("Este negocio pertenece a otra cuenta. ¿Entraste con el Google correcto?");
          return;
        }
        setScheduleError(apiErrorMessage(data, "No se pudo guardar el horario."));
        return;
      }
      setBusiness(data.business);
      setScheduleSaved(true);
    } catch {
      setScheduleError("No se pudo contactar a la API, inténtalo de nuevo.");
    } finally {
      setScheduleBusy(false);
    }
  }

  async function deleteBusiness() {
    setDeleteError("");
    setDeleteBusy(true);
    try {
      const res = await fetch(`${API}/businesses/${slug}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        router.replace("/dashboard");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace(`/login?next=${encodeURIComponent(`/negocio/${slug}/ajustes`)}`);
        return;
      }
      if (res.status === 403) {
        setDeleteError("Este negocio pertenece a otra cuenta. ¿Entraste con el Google correcto?");
        return;
      }
      setDeleteError(apiErrorMessage(data, "No se pudo eliminar el negocio."));
    } catch {
      setDeleteError("No se pudo contactar a la API, inténtalo de nuevo.");
    } finally {
      setDeleteBusy(false);
    }
  }



  return (
    <>
      <div className={styles.app}>
        <div className={styles.appTitleRow}>
          <p className={styles.appEyebrow}>{business?.name ?? slug}</p>
          <h1 className={styles.appTitle}>Gestionar negocio</h1>
        </div>
        {loadError && <p className={styles.error}>{loadError}</p>}
        {calendarStatus === "connected" && (
          <p className={`${styles.notice} ${styles.noticeOk}`}>Calendario conectado ✓</p>
        )}
        {calendarStatus === "error" && (
          <p className={styles.error}>No se pudo conectar el calendario, inténtalo de nuevo.</p>
        )}
        {business && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Agenda</h2>
            <p className={styles.kv}>
              Agenda:{" "}
              <span
                className={`${styles.chip} ${business.agendaVisibility === "public" ? styles.chipOk : ""}`}
              >
                {business.agendaVisibility === "public" ? "Pública" : "Privada"}
              </span>{" "}
              {business.agendaVisibility === "public"
                ? "(cualquiera ve disponibilidad y reserva en /b/" + slug + ")"
                : "(nadie ve disponibilidad; tú apartas y mandas el link)"}
            </p>
            <p className={styles.btnRow}>
              <button
                className={styles.btn}
                disabled={visibilityBusy}
                onClick={() =>
                  toggleVisibility(business.agendaVisibility === "public" ? "private" : "public")
                }
              >
                {visibilityBusy
                  ? "Cambiando…"
                  : business.agendaVisibility === "public"
                    ? "Hacer agenda privada"
                    : "Hacer agenda pública"}
              </button>
            </p>
            {visibilityError && <p className={styles.error}>{visibilityError}</p>}
            <p className={styles.kv}>
              Calendario:{" "}
              {calendarConnected ? (
                <span className={`${styles.chip} ${styles.chipOk}`}>Conectado ✓</span>
              ) : (
                <a href={`${API}/google/auth?slug=${slug}`}>Conectar Google Calendar</a>
              )}
            </p>
          </section>
        )}
        {business && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Datos del negocio</h2>
            <label className={styles.field}>
              Nombre del negocio
              <input
                className={styles.input}
                placeholder="Nombre del negocio"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
              />
            </label>
            <p className={styles.kv}>El slug ({slug}) no se puede cambiar: rompería los links de reserva.</p>
            <p className={styles.btnRow}>
              <button
                className={styles.btn}
                disabled={saveNameBusy || businessName.trim() === business.name}
                onClick={saveBusinessName}
              >
                {saveNameBusy ? "Guardando…" : "Guardar nombre"}
              </button>
            </p>
            {saveNameError && <p className={styles.error}>{saveNameError}</p>}
          </section>
        )}
        {business && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Horario de servicio</h2>
            <p className={styles.kv}>
              Las citas se ofrecen cada periodo dentro de este horario, todos los días. Una cita
              aparta los periodos que cubre su duración: un servicio de 40 min con periodos de 30
              aparta dos periodos.
            </p>
            <div className={styles.fieldRow}>
              <label className={styles.field}>
                Apertura
                <input
                  className={styles.input}
                  type="time"
                  value={openTime}
                  onChange={(e) => {
                    setOpenTime(e.target.value);
                    setScheduleSaved(false);
                  }}
                />
              </label>
              <label className={styles.field}>
                Cierre
                <input
                  className={styles.input}
                  type="time"
                  value={closeTime}
                  onChange={(e) => {
                    setCloseTime(e.target.value);
                    setScheduleSaved(false);
                  }}
                />
              </label>
              <label className={styles.field}>
                Periodo
                <select
                  className={styles.input}
                  value={slotMinutes}
                  onChange={(e) => {
                    setSlotMinutes(Number(e.target.value));
                    setScheduleSaved(false);
                  }}
                >
                  {SLOT_OPTIONS.map((min) => (
                    <option key={min} value={min}>
                      cada {min} min
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className={styles.btnRow}>
              <button
                className={styles.btn}
                disabled={
                  scheduleBusy ||
                  (timeToMinutes(openTime) === business.openMinutes &&
                    timeToMinutes(closeTime) === business.closeMinutes &&
                    slotMinutes === business.slotMinutes)
                }
                onClick={saveSchedule}
              >
                {scheduleBusy ? "Guardando…" : "Guardar horario"}
              </button>
            </p>
            {scheduleError && <p className={styles.error}>{scheduleError}</p>}
            {scheduleSaved && (
              <p className={`${styles.notice} ${styles.noticeOk}`}>Horario guardado ✓</p>
            )}
          </section>
        )}
        {business && (
          <section className={styles.card} id="cuenta-pagos">
            <h2 className={styles.cardTitle}>Cuenta de pagos</h2>
            <BankAccountSection slug={slug} />
          </section>
        )}
        {business && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Fidelidad</h2>
            <LoyaltySection slug={slug} />
          </section>
        )}
        {business && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Eliminar negocio</h2>
            <p>
              Se eliminan el negocio, sus servicios, sus citas y su cuenta de pagos. Esta acción no se
              puede deshacer.
            </p>
            {!confirmDelete ? (
              <p className={styles.btnRow}>
                <button
                  className={`${styles.btn} ${styles.btnDanger}`}
                  onClick={() => setConfirmDelete(true)}
                >
                  Eliminar negocio
                </button>
              </p>
            ) : (
              <>
                <p>¿Seguro? Se eliminan el negocio, sus servicios y sus citas.</p>
                <p className={styles.btnRow}>
                  <button
                    className={`${styles.btn} ${styles.btnDanger}`}
                    disabled={deleteBusy}
                    onClick={deleteBusiness}
                  >
                    {deleteBusy ? "Eliminando…" : "Sí, eliminar"}
                  </button>
                  <button
                    className={`${styles.btn} ${styles.btnGhost}`}
                    disabled={deleteBusy}
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancelar
                  </button>
                </p>
              </>
            )}
            {deleteError && <p className={styles.error}>{deleteError}</p>}
          </section>
        )}
      </div>
    </>
  );
}

export default function BusinessSettingsPage() {
  return (
    <Suspense>
      <BusinessSettingsContent />
    </Suspense>
  );
}
