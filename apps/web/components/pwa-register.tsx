"use client";

import { useEffect } from "react";

// Registra el service worker que hace instalable la PWA. Solo en
// producción: en desarrollo estorbaría más de lo que ayuda.
export default function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Si el registro falla, la web sigue funcionando igual; solo no
      // se ofrece la instalación.
    });
  }, []);

  return null;
}
