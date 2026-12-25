// Fidelidad del negocio: varias campañas a la vez, cada una asignada
// a uno o varios servicios y todas con la misma prioridad. Cada
// campaña es una tarjeta expandible como en Servicios: retraída
// muestra el overview (nombre, estado, meta y servicios asignados);
// al tocarla se expande con el formulario completo y Guardar/Cancelar
// abajo. El menú de tres puntos trae la edición rápida (solo nombre)
// y Borrar. Sin sesión, a /login.
// La web NUNCA toca Pey ni Google directo: solo llama a apps/api.
"use client";

import { Suspense, useEffect, useId, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import styles from "../../../../components/landing/secondary.module.css";
import { apiErrorMessage } from "../../../../lib/api-error";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

interface CampaignView {
  id: string;
  name: string;
  visitsRequired: number;
  rewardType: string;
  rewardPercent: number | null;
  active: boolean;
  serviceIds: string[];
}

interface ServiceOption {
  id: string;
  name: string;
  depositAmount: number;
  disabled: boolean;
}

interface CampaignDraft {
  name: string;
  visitsRequired: string;
  rewardPercent: string;
  active: boolean;
  serviceIds: string[];
}

function draftOf(campaign: CampaignView): CampaignDraft {
  return {
    name: campaign.name,
    visitsRequired: String(campaign.visitsRequired),
    rewardPercent: String(campaign.rewardPercent ?? 10),
    active: campaign.active,
    serviceIds: [...campaign.serviceIds],
  };
}

const EMPTY_DRAFT: CampaignDraft = {
  name: "",
  visitsRequired: "3",
  rewardPercent: "10",
  active: true,
  serviceIds: [],
};

// Formulario de una campaña. En edición rápida solo se muestra el
// nombre; el resto de campos no se tocan. onSave devuelve el mensaje
// de error a mostrar, o null si guardó.
function CampaignForm({
  initial,
  quick,
  services,
  slug,
  saveLabel,
  onSave,
  onCancel,
}: {
  initial: CampaignDraft;
  quick?: boolean;
  services: ServiceOption[];
  slug: string;
  saveLabel: string;
  onSave: (draft: CampaignDraft) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<CampaignDraft>(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const formId = useId();

  async function handleSave() {
    if (!draft.name.trim()) {
      setError("El nombre no puede estar vacío.");
      return;
    }
    if (!quick) {
      const visits = Number(draft.visitsRequired);
      if (!Number.isInteger(visits) || visits < 1 || visits > 20) {
        setError("Las visitas para la recompensa deben ser un entero entre 1 y 20.");
        return;
      }
      const percent = Number(draft.rewardPercent);
      if (!Number.isInteger(percent) || percent < 1 || percent > 90) {
        setError("El descuento debe ser un entero entre 1% y 90%.");
        return;
      }
      if (draft.serviceIds.length === 0) {
        setError("Asigna la campaña a al menos un servicio.");
        return;
      }
    }
    setError("");
    setSaving(true);
    const saveError = await onSave({ ...draft, name: draft.name.trim() });
    setSaving(false);
    if (saveError) setError(saveError);
  }

  function toggleService(serviceId: string, checked: boolean) {
    setDraft((prev) => ({
      ...prev,
      serviceIds: checked
        ? [...prev.serviceIds, serviceId]
        : prev.serviceIds.filter((id) => id !== serviceId),
    }));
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
          placeholder="Clientes frecuentes"
        />
      </label>
      {!quick && (
        <>
          <div className={styles.fieldRow}>
            <label className={styles.field} htmlFor={`${formId}-visitas`}>
              Visitas para la recompensa
              <input
                id={`${formId}-visitas`}
                className={styles.input}
                type="number"
                min={1}
                max={20}
                step={1}
                inputMode="numeric"
                value={draft.visitsRequired}
                onChange={(e) =>
                  setDraft({ ...draft, visitsRequired: e.target.value })
                }
              />
            </label>
            <label className={styles.field} htmlFor={`${formId}-descuento`}>
              Descuento en el anticipo (%)
              <input
                id={`${formId}-descuento`}
                className={styles.input}
                type="number"
                min={1}
                max={90}
                step={1}
                inputMode="numeric"
                value={draft.rewardPercent}
                onChange={(e) =>
                  setDraft({ ...draft, rewardPercent: e.target.value })
                }
              />
            </label>
          </div>
          <fieldset className={styles.campaignServices}>
            <legend className={styles.campaignServicesLegend}>
              Servicios asignados
            </legend>
            <p className={styles.inputHint}>
              Solo cuentan las visitas confirmadas de estos servicios, y la
              recompensa se aplica al pagar el anticipo de uno de ellos.
            </p>
            {services.length === 0 ? (
              <p className={styles.error}>
                Este negocio aún no tiene servicios.{" "}
                <Link href={`/negocio/${slug}/servicios`}>
                  Crea un servicio primero
                </Link>{" "}
                y vuelve a asignar la campaña.
              </p>
            ) : (
              services.map((service) => (
                <label key={service.id} className={styles.campaignServiceOption}>
                  <input
                    type="checkbox"
                    checked={draft.serviceIds.includes(service.id)}
                    onChange={(e) => toggleService(service.id, e.target.checked)}
                  />
                  <span>
                    {service.name}
                    <span className={styles.inputHint}>
                      {" · "}
                      {service.depositAmount > 0
                        ? `anticipo $${service.depositAmount}`
                        : "sin anticipo: la recompensa no se puede aplicar"}
                      {service.disabled ? " · deshabilitado por ahora" : ""}
                    </span>
                  </span>
                </label>
              ))
            )}
          </fieldset>
          <label className={styles.field}>
            <span>
              <input
                type="checkbox"
                checked={draft.active}
                onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
              />{" "}
              Campaña activa
            </span>
            <span className={styles.inputHint}>
              Pausada no acumula recompensas nuevas ni se aplica al pagar; el
              progreso de tus clientes se conserva.
            </span>
          </label>
          <p className={styles.kv}>
            El descuento lo absorbe el negocio: el anticipo con descuento cae
            en tu cuenta.
          </p>
        </>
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

function FidelidadContent() {
  const params = useParams();
  const router = useRouter();
  const slug = params.slug as string;
  const [businessName, setBusinessName] = useState("");
  const [campaigns, setCampaigns] = useState<CampaignView[] | null>(null);
  const [services, setServices] = useState<ServiceOption[] | null>(null);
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
          router.replace(
            `/login?next=${encodeURIComponent(`/negocio/${slug}/fidelidad`)}`,
          );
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
    Promise.all([
      fetch(`${API}/businesses/${slug}/campaigns`, { credentials: "include" }),
      fetch(`${API}/businesses/${slug}/services`, { credentials: "include" }),
    ])
      .then(async ([campaignsRes, servicesRes]) => {
        const campaignsData = await campaignsRes.json().catch(() => null);
        const servicesData = await servicesRes.json().catch(() => null);
        if (cancelled) return;
        if (!campaignsRes.ok || !servicesRes.ok) {
          setLoadError(
            apiErrorMessage(
              campaignsRes.ok ? servicesData : campaignsData,
              "No se pudieron cargar las campañas.",
            ),
          );
          setCampaigns([]);
          setServices([]);
          return;
        }
        setCampaigns(campaignsData.campaigns ?? []);
        setServices(servicesData.services ?? []);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError("No se pudo contactar a la API (¿corre en :3001?)");
          setCampaigns([]);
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
      if (!(e.target as HTMLElement).closest("[data-campaign-menu]")) {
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

  async function saveCampaign(
    campaignId: string | null,
    draft: CampaignDraft,
    quick: boolean,
  ): Promise<string | null> {
    const body = quick
      ? { name: draft.name }
      : {
          name: draft.name,
          visitsRequired: Number(draft.visitsRequired),
          rewardPercent: Number(draft.rewardPercent),
          active: draft.active,
          serviceIds: draft.serviceIds,
        };
    try {
      const res = await fetch(
        campaignId
          ? `${API}/businesses/${slug}/campaigns/${campaignId}`
          : `${API}/businesses/${slug}/campaigns`,
        {
          method: campaignId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(body),
        },
      );
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        return apiErrorMessage(
          d,
          "No se pudo guardar la campaña. Inténtalo de nuevo.",
        );
      }
      const saved = d.campaign as CampaignView;
      setCampaigns((prev) =>
        campaignId
          ? (prev ?? []).map((c) => (c.id === saved.id ? saved : c))
          : [...(prev ?? []), saved],
      );
      setCreating(false);
      closeAllForms();
      return null;
    } catch {
      return "No se pudo contactar a la API (¿corre en :3001?)";
    }
  }

  async function deleteCampaign(campaign: CampaignView) {
    setDeleteError("");
    setDeletingId(campaign.id);
    try {
      const res = await fetch(
        `${API}/businesses/${slug}/campaigns/${campaign.id}`,
        {
          method: "DELETE",
          credentials: "include",
        },
      );
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setDeleteError(
          apiErrorMessage(d, "No se pudo borrar la campaña. Inténtalo de nuevo."),
        );
        return;
      }
      setCampaigns((prev) => (prev ?? []).filter((c) => c.id !== campaign.id));
      closeAllForms();
    } catch {
      setDeleteError("No se pudo contactar a la API (¿corre en :3001?)");
    } finally {
      setDeletingId(null);
    }
  }

  const serviceNameById = new Map((services ?? []).map((s) => [s.id, s.name]));
  const sinServicios = services !== null && services.length === 0;

  return (
    <div className={styles.app}>
      <div className={styles.appTitleRow}>
        <p className={styles.appEyebrow}>{businessName || slug}</p>
        <h1 className={styles.appTitle}>Fidelidad</h1>
      </div>
      <p className={styles.appSubtitle}>
        Premia a quien vuelve: cada campaña se asigna a uno o varios
        servicios y el progreso de tus clientes es por campaña. Si al pagar
        un anticipo aplican varias, se usa la de mayor descuento.
      </p>
      <div className={styles.btnRow}>
        <button
          type="button"
          className={styles.btn}
          onClick={() => {
            closeAllForms();
            setCreating(true);
          }}
          disabled={creating || sinServicios}
        >
          Agregar campaña
        </button>
      </div>
      {loadError && <p className={styles.error}>{loadError}</p>}
      {sinServicios && !loadError && (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>
            Primero crea un servicio.
          </h2>
          <p>
            Cada campaña se asigna a uno o varios servicios, y este negocio
            aún no tiene ninguno.{" "}
            <Link href={`/negocio/${slug}/servicios`}>
              Ir a Servicios
            </Link>{" "}
            para crear el primero y después vuelve aquí.
          </p>
        </section>
      )}
      {creating && (
        <section className={styles.card} aria-label="Campaña nueva">
          <h2 className={styles.cardTitle}>Campaña nueva</h2>
          <CampaignForm
            initial={EMPTY_DRAFT}
            services={services ?? []}
            slug={slug}
            saveLabel="Guardar campaña"
            onSave={(draft) => saveCampaign(null, draft, false)}
            onCancel={() => setCreating(false)}
          />
        </section>
      )}
      {campaigns === null && !loadError && (
        <p className={styles.appSubtitle}>Cargando…</p>
      )}
      {campaigns !== null &&
        campaigns.length === 0 &&
        !creating &&
        !sinServicios &&
        !loadError && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>
              Este negocio aún no tiene campañas.
            </h2>
            <p>
              Agrega la primera para premiar a tus clientes frecuentes: por
              ejemplo, 10% de descuento en el anticipo tras 3 visitas
              confirmadas de un servicio.
            </p>
          </section>
        )}
      {(campaigns ?? []).map((campaign) => {
        const expanded = expandedId === campaign.id;
        const quickEditing = quickEditId === campaign.id;
        const confirmingDelete = confirmDeleteId === campaign.id;
        const menuOpen = menuOpenId === campaign.id;
        const assignedNames = campaign.serviceIds
          .map((id) => serviceNameById.get(id))
          .filter((name): name is string => Boolean(name));
        return (
          <section key={campaign.id} className={styles.card}>
            <div className={styles.serviceHeader}>
              <button
                type="button"
                className={styles.serviceOverview}
                aria-expanded={expanded}
                aria-label={`${expanded ? "Retraer" : "Expandir"} la campaña ${campaign.name}`}
                onClick={() => {
                  const next = expanded ? null : campaign.id;
                  closeAllForms();
                  setExpandedId(next);
                }}
              >
                <span className={styles.serviceName}>
                  {campaign.name}
                  <span
                    className={`${styles.chip} ${campaign.active ? styles.chipOk : ""}`}
                  >
                    {campaign.active ? "Activa" : "Pausada"}
                  </span>
                  {assignedNames.length === 0 && (
                    <span className={`${styles.chip} ${styles.chipWarn}`}>
                      Sin servicios
                    </span>
                  )}
                </span>
                <span className={styles.serviceMeta}>
                  {campaign.visitsRequired} visitas → {campaign.rewardPercent}%
                  de descuento en el anticipo
                </span>
                <span className={styles.serviceMeta}>
                  {assignedNames.length > 0
                    ? `Servicios: ${assignedNames.join(", ")}`
                    : "Sin servicios asignados: no aplica a ninguna cita hasta que le asignes uno."}
                </span>
              </button>
              <span
                className={`${styles.serviceChevron} ${expanded ? styles.serviceChevronOpen : ""}`}
                aria-hidden="true"
              >
                ▾
              </span>
              <div className={styles.serviceMenuWrap} data-campaign-menu>
                <button
                  type="button"
                  className={styles.serviceMenuBtn}
                  aria-label={`Opciones de la campaña ${campaign.name}`}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpenId(menuOpen ? null : campaign.id)}
                >
                  ⋯
                </button>
                {menuOpen && (
                  <div
                    className={styles.serviceMenu}
                    role="menu"
                    aria-label={`Opciones de la campaña ${campaign.name}`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.serviceMenuItem}
                      onClick={() => {
                        closeAllForms();
                        setQuickEditId(campaign.id);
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
                        setConfirmDeleteId(campaign.id);
                      }}
                    >
                      Borrar
                    </button>
                  </div>
                )}
              </div>
            </div>
            {expanded && (
              <CampaignForm
                key={`completa-${campaign.id}`}
                initial={draftOf(campaign)}
                services={services ?? []}
                slug={slug}
                saveLabel="Guardar"
                onSave={(draft) => saveCampaign(campaign.id, draft, false)}
                onCancel={() => setExpandedId(null)}
              />
            )}
            {quickEditing && (
              <CampaignForm
                key={`rapida-${campaign.id}`}
                initial={draftOf(campaign)}
                quick
                services={services ?? []}
                slug={slug}
                saveLabel="Guardar"
                onSave={(draft) => saveCampaign(campaign.id, draft, true)}
                onCancel={() => setQuickEditId(null)}
              />
            )}
            {confirmingDelete && (
              <div className={styles.serviceDeleteConfirm}>
                <p>
                  ¿Borrar <strong>{campaign.name}</strong>? Se borra también
                  el historial de recompensas usadas de esta campaña y tus
                  clientes pierden el progreso acumulado en ella. Las citas
                  ya hechas conservan su descuento. No se puede deshacer.
                </p>
                {deleteError && <p className={styles.error}>{deleteError}</p>}
                <div className={styles.btnRow}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnDanger}`}
                    onClick={() => deleteCampaign(campaign)}
                    disabled={deletingId === campaign.id}
                  >
                    {deletingId === campaign.id ? "Borrando…" : "Borrar campaña"}
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnGhost}`}
                    onClick={() => setConfirmDeleteId(null)}
                    disabled={deletingId === campaign.id}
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

export default function FidelidadPage() {
  return (
    <Suspense>
      <FidelidadContent />
    </Suspense>
  );
}
