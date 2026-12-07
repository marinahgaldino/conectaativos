import { useSyncExternalStore } from "react";

/**
 * Site aberto dentro do app (iPhone/Android, Capacitor).
 * A marca "app-nativo" é colocada no <html> por um script no <head>
 * (antes de aparecer qualquer coisa), então o CSS já sabe na hora.
 */
export const CLASSE_APP = "app-nativo";

export const scriptDetectarApp = `try{var c=window.Capacitor;if(c&&(typeof c.isNativePlatform==="function"?c.isNativePlatform():c.platform&&c.platform!=="web")){document.documentElement.classList.add("${CLASSE_APP}");if(typeof c.getPlatform==="function"&&c.getPlatform()==="android"){document.documentElement.classList.add("app-android")}}}catch(e){}`;

export function estaNoApp(): boolean {
  if (typeof document === "undefined") return false;
  if (document.documentElement.classList.contains(CLASSE_APP)) return true;
  try {
    const c = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } }).Capacitor;
    if (c?.isNativePlatform?.()) {
      document.documentElement.classList.add(CLASSE_APP);
      if (c.getPlatform?.() === "android") document.documentElement.classList.add("app-android");
      return true;
    }
  } catch {
    /* ignora */
  }
  return false;
}

const nada = () => () => {};

export function useAppNativo(): boolean {
  return useSyncExternalStore(nada, estaNoApp, () => false);
}
