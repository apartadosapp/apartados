"use client";

import { useEffect, useState } from "react";
import styles from "./landing/secondary.module.css";

// Tarjeta discreta «Instalar app» para Ajustes. El navegador ya sugiere
// la instalación por su cuenta (manifest + service worker); esto solo
// da un lugar fijo desde donde hacerlo:
// - Chrome/Android: botón que dispara el aviso guardado de
//   beforeinstallprompt.
// - iOS: instrucción breve, porque Safari no tiene ese aviso.
// - Si ya está instalada o el navegador no soporta nada, no se muestra.

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function InstallApp() {
  const [promptEvent, setPromptEvent] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      // Safari en iOS expone esto en vez de display-mode.
      (window.navigator as { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    setIsIos(/iphone|ipad|ipod/i.test(window.navigator.userAgent));

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) return null;
  if (!promptEvent && !isIos) return null;

  async function install() {
    if (!promptEvent) return;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === "accepted") setInstalled(true);
    setPromptEvent(null);
  }

  return (
    <section className={styles.card}>
      <h2 className={styles.cardTitle}>Instalar app</h2>
      {promptEvent ? (
        <>
          <p className={styles.kv}>
            Instala Apartados en tu teléfono y ábrelo desde tu pantalla de
            inicio, sin pasar por el navegador.
          </p>
          <div className={styles.btnRow}>
            <button className={styles.btn} onClick={install}>
              Instalar app
            </button>
          </div>
        </>
      ) : (
        <p className={styles.kv}>
          En Safari, toca <strong>Compartir</strong> y luego{" "}
          <strong>Agregar a pantalla de inicio</strong> para tener Apartados
          como app en tu teléfono.
        </p>
      )}
    </section>
  );
}
