// Enlace a la pestaña Fidelidad desde Gestionar negocio. Las campañas
// se gestionan en /negocio/[slug]/fidelidad (varias a la vez, cada una
// asignada a uno o varios servicios); aquí solo queda el acceso para
// quien llegue buscando la sección donde estaba antes.
"use client";

import Link from "next/link";
import styles from "./landing/secondary.module.css";

export default function LoyaltySection({ slug }: { slug: string }) {
  return (
    <>
      <p>
        Las campañas de fidelidad se gestionan en su propia pestaña: puedes
        tener varias a la vez y asignar cada una a uno o varios servicios.
      </p>
      <p className={styles.btnRow}>
        <Link
          className={`${styles.btnLink} ${styles.btnLinkAccent}`}
          href={`/negocio/${slug}/fidelidad`}
        >
          Ir a Fidelidad
        </Link>
      </p>
    </>
  );
}
