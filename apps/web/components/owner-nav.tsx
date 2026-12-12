// Barra superior del dueño (issue #49): solo existe en móvil, con la
// hamburguesa que abre la sidebar como drawer. En desktop no hay
// header: el toggle de colapso vive dentro de la sidebar (OwnerShell)
// y la X de cierre del drawer también. El selector de negocio vive en
// la sidebar y la cuenta/sesión en la sección Ajustes.
"use client";

import styles from "./owner-nav.module.css";

export default function OwnerNav({
  onOpenSidebar,
  sidebarExpanded,
}: {
  onOpenSidebar?: () => void;
  sidebarExpanded?: boolean;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        {onOpenSidebar && (
          <button
            type="button"
            className={styles.toggleBtn}
            onClick={onOpenSidebar}
            aria-label="Mostrar el menú"
            aria-expanded={sidebarExpanded}
          >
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
              <path d="M4 6.5h16M4 12h16M4 17.5h16" />
            </svg>
          </button>
        )}
      </div>
    </header>
  );
}
