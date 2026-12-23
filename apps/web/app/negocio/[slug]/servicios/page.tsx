// Servicios del negocio: cada servicio es una tarjeta expandible.
// Retraída muestra el overview (nombre, descripción, duración,
// anticipo y badge si está deshabilitado por no poder cobrar el
// anticipo); al tocarla se expande con el formulario completo y
// Guardar/Cancelar abajo. Junto al chevron, el botón de generar cita
// lleva a Generar cita con ese servicio preseleccionado
// (?servicio=<id>); si el servicio está deshabilitado, el botón va
// deshabilitado. El menú de tres puntos trae la edición rápida (solo
// nombre y descripción) y Borrar. Sin sesión, a /login.
// La web NUNCA toca Pey ni Google directo: solo llama a apps/api.
"use client";

import { Suspense, useEffect, useId, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import styles from "../../../../components/landing/secondary.module.css";
import { apiErrorMessage } from "../../../../lib/api-error";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

interface ServiceView {
  id: string;
  businessId: string;
  name: string;
  description: string;
  durationMin: number;
  depositAmount: number;
  disabled: boolean;
  disabledReason: string | null;
}

interface ServiceDraft {
  name: string;
  description: string;
  durationMin: string;
  depositAmount: string;
}

function draftOf(service: ServiceView): ServiceDraft {
  return {
    name: service.name,
    description: service.description,
    durationMin: String(service.durationMin),
    depositAmount: String(service.depositAmount),
  };
}

const EMPTY_DRAFT: ServiceDraft = {
  name: "",
  description: "",
  durationMin: "60",
  depositAmount: "0",
};

// Icono de generar cita (calendario con +), mismo trazo que el de la
// sidebar (owner-shell.tsx).
function BookIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="4" y="5.5" width="16" height="15" rx="2" />
      <path d="M4 10h16" />
      <path d="M8.5 3.5v4M15.5 3.5v4" />
      <path d="M12 13v4M10 15h4" />
    </svg>
  );
}

// Formulario de un servicio. En edición rápida solo se muestran
// nombre y descripción; el resto de campos no se tocan. onSave
// devuelve el mensaje de error a mostrar, o null si guardó.
function ServiceForm({
  initial,
  quick,
  saveLabel,
  onSave,
  onCancel,
}: {
  initial: ServiceDraft;
  quick?: boolean;
  saveLabel: string;
  onSave: (draft: ServiceDraft) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<ServiceDraft>(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const formId = useId();

  async function handleSave() {
    if (!draft.name.trim()) {
      setError("El nombre no puede estar vacío.");
      return;
    }
    if (!quick) {
      const duration = Number(draft.durationMin);
      if (!Number.isInteger(duration) || duration <= 0) {
        setError("La duración debe ser un número entero de minutos mayor a 0.");
        return;
      }
      const deposit = Number(draft.depositAmount);
      if (!Number.isInteger(deposit) || deposit < 0) {
        setError("El anticipo debe ser un monto entero mayor o igual a $0.");
        return;
      }
    }
    setError("");
    setSaving(true);
    const saveError = await onSave({
      ...draft,
      name: draft.name.trim(),
      description: draft.description.trim(),
    });
    setSaving(false);
    if (saveError) setError(saveError);
  }

  return (
    <div className={styles.serviceForm}>
      <label className={styles.field} htmlFor={`${formId}-nombre`}>
        Nombre
        <input
          id={`${formId}-nombre`}
          className={styles.input}
          value={draft.name}
          maxLength={100}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          placeholder="Corte + barba"
        />
      </label>
      <label className={styles.field} htmlFor={`${formId}-descripcion`}>
        Descripción
        <textarea
          id={`${formId}-descripcion`}
          className={styles.input}
          value={draft.description}
          maxLength={500}
          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          placeholder="Lo que verá tu cliente en la página de reserva (opcional)"
        />
      </label>
      {!quick && (
        <div className={styles.fieldRow}>
          <label className={styles.field} htmlFor={`${formId}-duracion`}>
            Duración (minutos)
            <input
              id={`${formId}-duracion`}
              className={styles.input}
              type="number"
              min={1}
              max={480}
              step={1}
              inputMode="numeric"
              value={draft.durationMin}
              onChange={(e) => setDraft({ ...draft, durationMin: e.target.value })}
            />
          </label>
          <label className={styles.field} htmlFor={`${formId}-anticipo`}>
            Anticipo (MXN)
            <input
              id={`${formId}-anticipo`}
              className={styles.input}
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              value={draft.depositAmount}
              onChange={(e) => setDraft({ ...draft, depositAmount: e.target.value })}
            />
            <span className={styles.inputHint}>
              $0 = sin anticipo: la cita se confirma con el botón del cliente.
            </span>
          </label>
        </div>
      )}
      {error && <p className={styles.error}>{error}</p>}
      <div className={styles.btnRow}>
        <button
          type="button"
          className={styles.btn}
          onClick={handleSave}
          disabled={saving}
        >
          {saving ? "Guardando…" : saveLabel}
        </button>
        <button
          type="button"
          className={`${styles.btn} ${styles.btnGhost}`}
          onClick={onCancel}
          disabled={saving}
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}

function ServiciosContent() {
  const params = useParams();
  const router = useRouter();
  const slug = params.slug as string;
  const [businessName, setBusinessName] = useState("");
  const [services, setServices] = useState<ServiceView[] | null>(null);
  const [loadError, setLoadError] = useState("");
  // Acordeón: una tarjeta expandida a la vez. La edición rápida y la
  // confirmación de borrado también son exclusivas entre sí.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [quickEditId, setQuickEditId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    fetch(`${API}/auth/me`, { credentials: "include" })
      .then((r) => {
        if (r.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(`/negocio/${slug}/servicios`)}`);
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((d) => {
        const business = d?.businesses?.find(
          (b: { slug: string; name: string }) => b.slug === slug,
        );
        if (business) setBusinessName(business.name);
      })
      .catch(() => undefined);
  }, [slug, router]);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API}/businesses/${slug}/services`, { credentials: "include" })
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (cancelled) return;
        if (!r.ok) {
          setLoadError(apiErrorMessage(d, "No se pudieron cargar los servicios."));
          setServices([]);
          return;
        }
        setServices(d.services ?? []);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError("No se pudo contactar a la API (¿corre en :3001?)");
          setServices([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // El menú de tres puntos se cierra con click fuera y con Escape.
  useEffect(() => {
    if (!menuOpenId) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest("[data-service-menu]")) {
        setMenuOpenId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpenId(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpenId]);

  function closeAllForms() {
    setExpandedId(null);
    setQuickEditId(null);
    setConfirmDeleteId(null);
    setMenuOpenId(null);
    setDeleteError("");
  }

  async function saveService(
    serviceId: string | null,
    draft: ServiceDraft,
    quick: boolean,
  ): Promise<string | null> {
    const body = quick
      ? { name: draft.name, description: draft.description }
      : {
        name: draft.name,
        description: draft.description,
        durationMin: Number(draft.durationMin),
        depositAmount: Number(draft.depositAmount),
      };
    try {
      const res = await fetch(
        serviceId
          ? `${API}/businesses/${slug}/services/${serviceId}`
          : `${API}/businesses/${slug}/services`,
        {
          method: serviceId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(body),
        },
      );
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        return apiErrorMessage(d, "No se pudo guardar el servicio. Inténtalo de nuevo.");
      }
      const saved = d.service as ServiceView;
      setServices((prev) =>
        serviceId
          ? (prev ?? []).map((s) => (s.id === saved.id ? saved : s))
          : [...(prev ?? []), saved],
      );
      setCreating(false);
      closeAllForms();
      return null;
    } catch {
      return "No se pudo contactar a la API (¿corre en :3001?)";
    }
  }

  async function deleteService(service: ServiceView) {
    setDeleteError("");
    setDeletingId(service.id);
    try {
      const res = await fetch(`${API}/businesses/${slug}/services/${service.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setDeleteError(apiErrorMessage(d, "No se pudo borrar el servicio. Inténtalo de nuevo."));
        return;
      }
      setServices((prev) => (prev ?? []).filter((s) => s.id !== service.id));
      closeAllForms();
    } catch {
      setDeleteError("No se pudo contactar a la API (¿corre en :3001?)");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className={styles.app}>
      <div className={styles.appTitleRow}>
        <p className={styles.appEyebrow}>{businessName || slug}</p>
        <h1 className={styles.appTitle}>Servicios</h1>
      </div>
      <p className={styles.appSubtitle}>
        Toca un servicio para gestionarlo. La descripción se muestra en tu
        página pública de reserva.
      </p>
      <div className={styles.btnRow}>
        <button
          type="button"
          className={styles.btn}
          onClick={() => {
            closeAllForms();
            setCreating(true);
          }}
          disabled={creating}
        >
          Agregar servicio
        </button>
      </div>
      {loadError && <p className={styles.error}>{loadError}</p>}
      {creating && (
        <section className={styles.card} aria-label="Servicio nuevo">
          <h2 className={styles.cardTitle}>Servicio nuevo</h2>
          <ServiceForm
            initial={EMPTY_DRAFT}
            saveLabel="Guardar servicio"
            onSave={(draft) => saveService(null, draft, false)}
            onCancel={() => setCreating(false)}
          />
        </section>
      )}
      {services === null && !loadError && (
        <p className={styles.appSubtitle}>Cargando…</p>
      )}
      {services !== null && services.length === 0 && !creating && !loadError && (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Este negocio aún no tiene servicios.</h2>
          <p>
            Agrega el primero para que tus clientes puedan reservar: nombre,
            duración y anticipo ($0 si no pides anticipo).
          </p>
        </section>
      )}
      {(services ?? []).map((service) => {
        const expanded = expandedId === service.id;
        const quickEditing = quickEditId === service.id;
        const confirmingDelete = confirmDeleteId === service.id;
        const menuOpen = menuOpenId === service.id;
        return (
          <section key={service.id} className={styles.card}>
            <div className={styles.serviceHeader}>
              <button
                type="button"
                className={styles.serviceOverview}
                aria-expanded={expanded}
                aria-label={`${expanded ? "Retraer" : "Expandir"} el servicio ${service.name}`}
                onClick={() => {
                  const next = expanded ? null : service.id;
                  closeAllForms();
                  setExpandedId(next);
                }}
              >
                <span className={styles.serviceName}>
                  {service.name}
                  {service.disabled && (
                    <span className={`${styles.chip} ${styles.chipWarn}`}>
                      Deshabilitado
                    </span>
                  )}
                </span>
                {service.description && (
                  <span className={styles.serviceDescription}>
                    {service.description}
                  </span>
                )}
                <span className={styles.serviceMeta}>
                  <b>
                    {service.disabled && service.disabledReason
                    ? `No se puede reservar: ${service.disabledReason}.`
                    : ""}
                  </b>
                </span>
                <span className={styles.serviceMeta}>
                  {service.durationMin} min ·{" "}
                  {service.depositAmount > 0
                    ? `$${service.depositAmount} de anticipo`
                    : "Sin anticipo"}
                </span>
              </button>
              {service.disabled ? (
                <button
                  type="button"
                  className={`${styles.serviceMenuBtn} ${styles.serviceBookBtnDisabled}`}
                  disabled
                  aria-label={`No se puede generar cita con el servicio ${service.name}: ${service.disabledReason ?? "está deshabilitado"}`}
                  title={`No se puede generar cita: ${service.disabledReason ?? "el servicio está deshabilitado"}`}
                >
                  <BookIcon />
                </button>
              ) : (
                <Link
                  href={`/negocio/${slug}/cita?servicio=${encodeURIComponent(service.id)}`}
                  className={styles.serviceMenuBtn}
                  aria-label={`Generar cita con el servicio ${service.name}`}
                  title="Generar cita con este servicio"
                >
                  <BookIcon />
                </Link>
              )}
              <span
                className={`${styles.serviceChevron} ${expanded ? styles.serviceChevronOpen : ""}`}
                aria-hidden="true"
              >
                ▾
              </span>
              <div className={styles.serviceMenuWrap} data-service-menu>
                <button
                  type="button"
                  className={styles.serviceMenuBtn}
                  aria-label={`Opciones del servicio ${service.name}`}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpenId(menuOpen ? null : service.id)}
                >
                  ⋯
                </button>
                {menuOpen && (
                  <div
                    className={styles.serviceMenu}
                    role="menu"
                    aria-label={`Opciones del servicio ${service.name}`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.serviceMenuItem}
                      onClick={() => {
                        closeAllForms();
                        setQuickEditId(service.id);
                      }}
                    >
                      Edición rápida
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={`${styles.serviceMenuItem} ${styles.serviceMenuItemDanger}`}
                      onClick={() => {
                        closeAllForms();
                        setConfirmDeleteId(service.id);
                      }}
                    >
                      Borrar
                    </button>
                  </div>
                )}
              </div>
            </div>
            {expanded && (
              <ServiceForm
                key={`completa-${service.id}`}
                initial={draftOf(service)}
                saveLabel="Guardar"
                onSave={(draft) => saveService(service.id, draft, false)}
                onCancel={() => setExpandedId(null)}
              />
            )}
            {quickEditing && (
              <ServiceForm
                key={`rapida-${service.id}`}
                initial={draftOf(service)}
                quick
                saveLabel="Guardar"
                onSave={(draft) => saveService(service.id, draft, true)}
                onCancel={() => setQuickEditId(null)}
              />
            )}
            {confirmingDelete && (
              <div className={styles.serviceDeleteConfirm}>
                <p>
                  ¿Borrar <strong>{service.name}</strong>? También se borran
                  las citas asociadas a este servicio, con sus pagos, y los
                  eventos de Google Calendar de esas citas. No se puede
                  deshacer.
                </p>
                {deleteError && <p className={styles.error}>{deleteError}</p>}
                <div className={styles.btnRow}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnDanger}`}
                    onClick={() => deleteService(service)}
                    disabled={deletingId === service.id}
                  >
                    {deletingId === service.id ? "Borrando…" : "Borrar servicio"}
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnGhost}`}
                    onClick={() => setConfirmDeleteId(null)}
                    disabled={deletingId === service.id}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

export default function ServiciosPage() {
  return (
    <Suspense>
      <ServiciosContent />
    </Suspense>
  );
}
