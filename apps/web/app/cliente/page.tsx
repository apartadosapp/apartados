// Tarjeta de fidelidad del cliente: su progreso en cada campaña
// activa, sus recompensas aplicables y su historial, por negocio. La
// primera cita
// sigue siendo sin cuenta; la cuenta es para el que vuelve.
// Sin sesión, a /login. Si falta el teléfono, primero se pide solo eso
// (nombre prellenado con el de Google, editable). Sin foto de perfil.
"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PageShell from "../../components/landing/PageShell";
import PhoneField from "../../components/phone-field";
import styles from "../../components/landing/secondary.module.css";
import { apiErrorMessage } from "../../lib/api-error";
import { formatCitaFecha } from "../../lib/format-fecha";
import { DEFAULT_PHONE_CODE, phoneError, toInternational } from "../../lib/phone";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

interface ClienteAppointment {
  id: string;
  startAt: string;
  status: string;
  depositAmount: number;
  serviceName: string;
}
interface ClienteCampaign {
  id: string;
  name: string;
  visitsRequired: number;
  rewardType: string;
  rewardPercent: number | null;
  active: boolean;
  serviceNames: string[];
  visits: number;
  rewardApplicable: boolean;
}
interface ClienteNegocio {
  business: { id: string; slug: string; name: string };
  campaigns: ClienteCampaign[];
  appointments: ClienteAppointment[];
}
interface ClienteData {
  user: { id: string; name: string | null; phone: string | null; email: string };
  negocios: ClienteNegocio[];
}

function estadoCita(status: string): string {
  if (status === "confirmed") return "Confirmada";
  if (status === "hold") return "Apartada";
  if (status === "released") return "Liberada";
  if (status === "cancelled") return "Cancelada";
  return status;
}

function ClienteContent() {
  const router = useRouter();
  const [data, setData] = useState<ClienteData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Completar el perfil: solo nombre y teléfono (nada de foto). El
  // teléfono lleva código de país (issue #45): +52 por defecto y se
  // guarda en formato internacional.
  const [name, setName] = useState("");
  const [phoneCode, setPhoneCode] = useState(DEFAULT_PHONE_CODE);
  const [phone, setPhone] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch(`${API}/cliente/citas`, { credentials: "include" });
      if (res.status === 401) {
        router.replace("/login?next=/cliente");
        return;
      }
      const d = await res.json();
      if (!res.ok) {
        setError(apiErrorMessage(d, "No se pudo cargar tu tarjeta."));
        return;
      }
      setData(d);
      setName(d.user.name ?? "");
    } catch {
      setError("No se pudo contactar a la API (¿corre en :3001?)");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // Solo al montar: se recarga tras guardar el teléfono.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveProfile() {
    setSaveError("");
    if (!name.trim()) {
      setSaveError("Escribe tu nombre y tu teléfono.");
      return;
    }
    const telError = phoneError(phoneCode, phone);
    if (telError) {
      setSaveError(telError);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`${API}/auth/me`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: name.trim(),
          phone: toInternational(phoneCode, phone),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          router.replace("/login?next=/cliente");
          return;
        }
        setSaveError(apiErrorMessage(d, "No se pudo guardar tu teléfono."));
        return;
      }
      await load();
    } catch {
      setSaveError("No se pudo contactar a la API, inténtalo de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <PageShell>
        <div className={styles.app}>
          <p className={styles.appSubtitle}>Cargando tu tarjeta…</p>
        </div>
      </PageShell>
    );
  }
  if (!data) {
    return (
      <PageShell>
        <div className={styles.app}>
          {error && <p className={styles.error}>{error}</p>}
        </div>
      </PageShell>
    );
  }

  // Primer login sin teléfono: solo se pide eso (nombre prellenado).
  if (!data.user.phone) {
    return (
      <PageShell>
        <div className={`${styles.app} ${styles.appNarrow}`}>
          <h1 className={styles.appTitle}>Completa tu cuenta</h1>
          <p className={styles.appSubtitle}>
            Solo falta tu teléfono para guardar tus citas y tus recompensas.
          </p>
          <div className={styles.card}>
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
            {saveError && <p className={styles.error}>{saveError}</p>}
            <p className={styles.btnRow}>
              <button className={styles.btn} disabled={saving} onClick={saveProfile}>
                {saving ? "Guardando…" : "Guardar y ver mi tarjeta"}
              </button>
            </p>
          </div>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div className={styles.app}>
        <h1 className={styles.appTitle}>Hola, {data.user.name ?? data.user.email}</h1>
        <p className={styles.appSubtitle}>Tu tarjeta de lealtad: progreso, recompensas e historial.</p>
        {error && <p className={styles.error}>{error}</p>}
        {data.negocios.length === 0 && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Aún no tienes citas con tu cuenta.</h2>
            <p>
              Reserva tu primera cita con esta cuenta y aquí verás tu progreso
              hacia tu primera recompensa.
            </p>
          </section>
        )}
        {data.negocios.map((n) => (
          <section key={n.business.id} className={styles.card}>
            <h2 className={styles.cardTitle}>{n.business.name}</h2>
            {n.campaigns.length > 0 ? (
              n.campaigns.map((campaign) => (
                <div key={campaign.id} className={styles.campaignProgress}>
                  <p className={styles.kv}>
                    <strong>{campaign.name}</strong>
                    {campaign.serviceNames.length > 0
                      ? ` · cuenta en: ${campaign.serviceNames.join(", ")}`
                      : ""}
                  </p>
                  <p className={styles.kv}>
                    Visitas:{" "}
                    <strong>
                      {campaign.visits} de {campaign.visitsRequired}
                    </strong>
                    {" · "}
                    {campaign.rewardApplicable
                      ? "¡Ya tienes recompensa!"
                      : `te faltan ${campaign.visitsRequired - campaign.visits} para tu recompensa`}
                  </p>
                  {campaign.rewardApplicable ? (
                    <p className={`${styles.notice} ${styles.noticeOk}`}>
                      ¡Tienes una recompensa! {campaign.rewardPercent}% de
                      descuento en el anticipo de tu próxima cita de{" "}
                      {campaign.serviceNames.length > 0
                        ? campaign.serviceNames.join(" o ")
                        : "este negocio"}
                      . Se aplica sola al reservar.
                    </p>
                  ) : (
                    <p>
                      Al llegar a {campaign.visitsRequired} visitas
                      confirmadas: {campaign.rewardPercent}% de descuento en
                      tu próximo anticipo.
                    </p>
                  )}
                </div>
              ))
            ) : (
              <p>Este negocio aún no tiene campaña de fidelidad.</p>
            )}
            <p className={styles.btnRow}>
              <a className={`${styles.btnLink} ${styles.btnLinkAccent}`} href={`/b/${n.business.slug}`}>
                Reservar otra vez
              </a>
            </p>
            <h3 className={styles.cardTitle}>Historial</h3>
            {n.appointments.length === 0 ? (
              <p>Sin citas todavía.</p>
            ) : (
              n.appointments.map((a) => (
                <p key={a.id} className={styles.kv}>
                  {a.serviceName} · {formatCitaFecha(a.startAt)} ·{" "}
                  {a.depositAmount > 0 ? `anticipo $${a.depositAmount} MXN` : "sin anticipo"} ·{" "}
                  <span
                    className={`${styles.chip} ${a.status === "confirmed" ? styles.chipOk : ""}`}
                  >
                    {estadoCita(a.status)}
                  </span>
                </p>
              ))
            )}
          </section>
        ))}
      </div>
    </PageShell>
  );
}

export default function ClientePage() {
  return (
    <Suspense>
      <ClienteContent />
    </Suspense>
  );
}
