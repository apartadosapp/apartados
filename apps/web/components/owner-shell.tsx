// Layout persistente del dueño (issue #49, ajuste de layout tras probar
// el PR #60): sidebar de altura completa con iconos y etiquetas, tipo
// Brevo en estructura (la identidad crema/terroso y serif es la de
// Apartados). La sidebar es desplegable en ambas plataformas: en
// desktop se colapsa a un riel de solo iconos y en móvil se esconde
// fuera de pantalla y se abre como drawer con el botón hamburguesa.
// El selector rápido de negocio vive arriba de la navegación en la
// sidebar, con el logo junto al título y el toggle de colapso dentro
// de la sidebar, pegado a su borde derecho; Ajustes va hasta abajo,
// separado de la navegación principal. En móvil el header solo trae
// la hamburguesa que abre el drawer (OwnerNav) y la X vive dentro de
// la sidebar. Sin lista de negocios en el resumen (decisión 2026-11-23).
// Se monta una sola vez desde el layout raíz (DashboardShell), así
// que persiste entre secciones: el negocio actual se deriva de la
// ruta (/negocio/[slug]/…) o del ?slug= de Resumen, y los enlaces
// usan next/link para navegar sin recargar la página.
"use client";

import { ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import OwnerNav from "./owner-nav";
import PageShell from "./landing/PageShell";
import styles from "./owner-shell.module.css";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const COLLAPSED_KEY = "apartados:sidebar-colapsada";

// Color del icono de negocio (riel colapsado): hash de 24 bits del slug
// como color RGB, estable por negocio. El texto va claro u oscuro según
// cuál contraste más contra ese fondo (razón de contraste WCAG), para
// que la inicial se siga leyendo con cualquier color que salga.
function businessAvatarColors(slug: string): { background: string; color: string } {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) {
    hash = (Math.imul(hash, 31) + slug.charCodeAt(i)) >>> 0;
  }
  const rgb = hash & 0xffffff;
  const [r, g, b] = [(rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff];
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const luminance = 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const contrast = (other: number) =>
    (Math.max(luminance, other) + 0.05) / (Math.min(luminance, other) + 0.05);
  // Luminancias de los candidatos: crema #fdfbf6 y café #402e2c.
  const color = contrast(0.95) >= contrast(0.03) ? "#fdfbf6" : "#402e2c";
  return { background: `rgb(${r}, ${g}, ${b})`, color };
}

// Iconos SVG inline, trazo simple en currentColor (sin librería nueva).
function Icon({ d }: { d: ReactNode }) {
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
      {d}
    </svg>
  );
}

const ICONS = {
  resumen: (
    <Icon
      d={
        <>
          <path d="M4 11.5 12 4l8 7.5" />
          <path d="M6.5 10v9.5h11V10" />
          <path d="M10 19.5v-5h4v5" />
        </>
      }
    />
  ),
  cita: (
    <Icon
      d={
        <>
          <rect x="4" y="5.5" width="16" height="15" rx="2" />
          <path d="M4 10h16" />
          <path d="M8.5 3.5v4M15.5 3.5v4" />
          <path d="M12 13v4M10 15h4" />
        </>
      }
    />
  ),
  servicios: (
    <Icon
      d={
        <>
          <path d="M4 4h7.5L20 12.5a2 2 0 0 1 0 2.8l-4.7 4.7a2 2 0 0 1-2.8 0L4 11.5Z" />
          <circle cx="8.5" cy="8.5" r="1.6" />
        </>
      }
    />
  ),
  fidelidad: (
    <Icon
      d={
        <>
          <path d="M12 20.5 4.8 13.3a4.6 4.6 0 0 1 0-6.5 4.7 4.7 0 0 1 6.6 0l.6.6.6-.6a4.7 4.7 0 0 1 6.6 0 4.6 4.6 0 0 1 0 6.5Z" />
        </>
      }
    />
  ),
  negocio: (
    <Icon
      d={
        <>
          <path d="M4.5 9.5 6 4h12l1.5 5.5" />
          <path d="M4.5 9.5a2.6 2.6 0 0 0 5.2 0 2.6 2.6 0 0 0 5.1 0 2.6 2.6 0 0 0 4.7 1.2V20h-15V10.7A2.6 2.6 0 0 0 4.5 9.5Z" />
          <path d="M9.5 20v-5h5v5" />
        </>
      }
    />
  ),
  // Engrane típico de ajustes (antes parecía un sol).
  ajustes: (
    <Icon
      d={
        <>
          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
          <circle cx="12" cy="12" r="3" />
        </>
      }
    />
  ),
  // Toggle de colapso (panel lateral), dentro de la sidebar.
  panel: (
    <Icon
      d={
        <>
          <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
          <path d="M9.5 4.5v15" />
        </>
      }
    />
  ),
  cerrar: (
    <Icon
      d={
        <>
          <path d="M6 6l12 12M18 6L6 18" />
        </>
      }
    />
  ),
};

export default function OwnerShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [businesses, setBusinesses] = useState<{ id: string; slug: string; name: string }[]>([]);
  // Negocio seleccionado: se conserva al navegar entre secciones. La
  // ruta manda (/negocio/[slug]/…); en Resumen viene del ?slug= y en
  // Ajustes queda el último seleccionado.
  const [selectedSlug, setSelectedSlug] = useState<string | undefined>(undefined);
  // Colapso en desktop (riel de iconos) y drawer en móvil. El estado
  // inicial es expandido/cerrado para que el render del servidor y el
  // primer render del cliente coincidan; la preferencia guardada se
  // aplica ya montado el componente.
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(COLLAPSED_KEY) === "1");
    } catch {
      // Sin localStorage (modo privado estricto) el colapso vive en memoria.
    }
  }, []);

  // Al navegar, el drawer móvil se cierra solo.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  // Sincroniza el negocio seleccionado con la URL: slug de la ruta en
  // /negocio/[slug]/… o ?slug= en Resumen. popstate cubre atrás/
  // adelante cuando solo cambia el ?slug= (pathname no cambia).
  useEffect(() => {
    const sync = () => {
      const fromPath = window.location.pathname.match(/^\/negocio\/([^/]+)\//)?.[1];
      if (fromPath) {
        try {
          setSelectedSlug(decodeURIComponent(fromPath));
        } catch {
          setSelectedSlug(fromPath);
        }
        return;
      }
      const fromSearch = new URLSearchParams(window.location.search).get("slug");
      if (fromSearch) setSelectedSlug(fromSearch);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [pathname]);

  // Escape cierra el drawer y, mientras está abierto, el fondo no scrollea.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerOpen]);

  // Negocios del dueño para el selector de la sidebar. Sin negocio
  // seleccionado todavía (p. ej. entrar directo a Ajustes), la
  // navegación apunta al primer negocio para que Generar cita /
  // Gestionar negocio sigan a mano.
  useEffect(() => {
    fetch(`${API}/auth/me`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.businesses) setBusinesses(d.businesses);
      })
      .catch(() => undefined);
  }, []);

  function toggleCollapsed() {
    // Toggle dentro de la sidebar (solo desktop; en móvil está oculto
    // y el drawer se abre con la hamburguesa del header).
    setCollapsed((v) => {
      try {
        window.localStorage.setItem(COLLAPSED_KEY, v ? "0" : "1");
      } catch {
        // Ver arriba: sin persistencia no pasa nada.
      }
      return !v;
    });
  }

  const slugFromPathRaw = pathname.match(/^\/negocio\/([^/]+)\//)?.[1];
  let slugFromPath: string | undefined;
  try {
    slugFromPath = slugFromPathRaw ? decodeURIComponent(slugFromPathRaw) : undefined;
  } catch {
    slugFromPath = slugFromPathRaw;
  }
  const slug =
    slugFromPath ??
    (selectedSlug &&
    (businesses.length === 0 || businesses.some((b) => b.slug === selectedSlug))
      ? selectedSlug
      : businesses[0]?.slug);
  const activeBusiness = businesses.find((b) => b.slug === slug);
  const avatarColors = slug ? businessAvatarColors(slug) : undefined;
  const links = [
    {
      href: slug ? `/dashboard?slug=${slug}` : "/dashboard",
      label: "Resumen",
      icon: ICONS.resumen,
      active: pathname === "/dashboard",
    },
    ...(slug
      ? [
          {
            href: `/negocio/${slug}/cita`,
            label: "Generar cita",
            icon: ICONS.cita,
            active: pathname === `/negocio/${slug}/cita`,
          },
          {
            href: `/negocio/${slug}/servicios`,
            label: "Servicios",
            icon: ICONS.servicios,
            active: pathname === `/negocio/${slug}/servicios`,
          },
          {
            href: `/negocio/${slug}/fidelidad`,
            label: "Fidelidad",
            icon: ICONS.fidelidad,
            active: pathname === `/negocio/${slug}/fidelidad`,
          },
          {
            href: `/negocio/${slug}/ajustes`,
            label: "Gestionar negocio",
            icon: ICONS.negocio,
            active: pathname === `/negocio/${slug}/ajustes`,
          },
        ]
      : []),
  ];
  // Ajustes va hasta abajo de la sidebar, separado de la navegación
  // principal (tipo Brevo, Settings al fondo).
  const ajustesLink = {
    href: "/dashboard/ajustes",
    label: "Ajustes",
    icon: ICONS.ajustes,
    active: pathname === "/dashboard/ajustes",
  };
  const renderLink = (l: (typeof links)[number]) => (
    <Link
      key={l.href}
      href={l.href}
      className={`${styles.link} ${l.active ? styles.linkActive : ""}`}
      aria-current={l.active ? "page" : undefined}
      title={collapsed ? l.label : undefined}
      aria-label={l.label}
    >
      <span className={styles.linkIcon}>{l.icon}</span>
      <span className={styles.linkLabel}>{l.label}</span>
    </Link>
  );

  return (
    <PageShell showNav={false}>
      <div className={styles.shell}>
        <aside
          className={`${styles.sidebar} ${collapsed ? styles.collapsed : ""} ${
            drawerOpen ? styles.drawerOpen : ""
          }`}
          aria-label="Secciones del dashboard"
        >
          <div className={styles.brandRow}>
            <Link href="/dashboard" className={styles.brand} title="Apartados">
              {/* Marca recortada del logo real (header-logo.svg es
                  marca + wordmark; el contenedor deja ver solo la
                  marca). Al colapsar queda solo el logo, sin texto. */}
              <span className={styles.brandMark} aria-hidden="true">
                <img src="/header-logo.svg" alt="" width={982} height={188} />
              </span>
              <span className={styles.brandText}>Apartados</span>
            </Link>
            {/* Toggle de colapso dentro de la sidebar, pegado a la
                derecha (solo desktop). En el riel colapsado desaparece
                y se revela al hover/focus sobre el logo, reemplazándolo. */}
            <button
              type="button"
              className={styles.toggleSidebar}
              onClick={toggleCollapsed}
              aria-label={collapsed ? "Expandir el menú" : "Colapsar el menú"}
              aria-expanded={!collapsed}
              title={collapsed ? "Expandir el menú" : "Colapsar el menú"}
            >
              {ICONS.panel}
            </button>
            {/* X de cierre del drawer (solo móvil), dentro de la sidebar. */}
            <button
              type="button"
              className={styles.closeDrawer}
              onClick={() => setDrawerOpen(false)}
              aria-label="Cerrar menú"
            >
              {ICONS.cerrar}
            </button>
          </div>
          {businesses.length > 0 && (
            <div className={styles.switcherWrap}>
              <label className={styles.switcher}>
                <span className={styles.switcherLabel}>Negocio</span>
                <select
                  value={slug ?? ""}
                  onChange={(e) => {
                    // Cambiar de negocio conserva la sección actual (#49).
                    const next = e.target.value;
                    const section = pathname.endsWith("/cita")
                      ? `/negocio/${next}/cita`
                      : pathname.endsWith("/servicios") &&
                          pathname.startsWith("/negocio/")
                        ? `/negocio/${next}/servicios`
                        : pathname.endsWith("/fidelidad") &&
                            pathname.startsWith("/negocio/")
                          ? `/negocio/${next}/fidelidad`
                          : pathname.endsWith("/ajustes") &&
                              pathname.startsWith("/negocio/")
                            ? `/negocio/${next}/ajustes`
                            : `/dashboard?slug=${next}`;
                    setSelectedSlug(next);
                    setDrawerOpen(false);
                    router.push(section);
                  }}
                >
                  {businesses.map((b) => (
                    <option key={b.id} value={b.slug}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              {/* En el riel de iconos el selector se reduce a la inicial
                  del negocio, con fondo derivado del hash del slug; al
                  tocarla la sidebar se expande. */}
              <button
                type="button"
                className={styles.switcherAvatar}
                style={
                  avatarColors
                    ? {
                        backgroundColor: avatarColors.background,
                        color: avatarColors.color,
                      }
                    : undefined
                }
                onClick={() => setCollapsed(false)}
                title={activeBusiness ? `Negocio: ${activeBusiness.name}` : "Negocio"}
                aria-label={
                  activeBusiness
                    ? `Negocio actual: ${activeBusiness.name}. Expandir para cambiar`
                    : "Expandir para elegir negocio"
                }
              >
                {(activeBusiness?.name ?? "?").trim().charAt(0).toUpperCase()}
              </button>
            </div>
          )}
          <nav className={styles.nav}>
            {links.map(renderLink)}
            <div className={styles.navBottom}>{renderLink(ajustesLink)}</div>
          </nav>
        </aside>
        <button
          type="button"
          className={`${styles.backdrop} ${drawerOpen ? styles.backdropVisible : ""}`}
          onClick={() => setDrawerOpen(false)}
          aria-label="Cerrar menú"
          tabIndex={drawerOpen ? 0 : -1}
        />
        <div className={styles.mainColumn}>
          <OwnerNav
            onOpenSidebar={() => setDrawerOpen(true)}
            sidebarExpanded={drawerOpen}
          />
          <div className={styles.content}>{children}</div>
        </div>
      </div>
    </PageShell>
  );
}
