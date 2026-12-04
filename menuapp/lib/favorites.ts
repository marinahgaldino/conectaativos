import { useCallback, useSyncExternalStore } from "react";

/**
 * Store local de favoritos (sem backend). Fica guardado no aparelho
 * (localStorage), então os favoritos continuam lá ao abrir o site/app de novo.
 */
const CHAVE = "conecta-favoritos-v1";
let favorites: string[] = [];
let carregado = false;
const listeners = new Set<() => void>();

function carregar() {
  if (carregado || typeof window === "undefined") return;
  carregado = true;
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE) ?? "[]");
    if (Array.isArray(salvo)) favorites = salvo.filter((x): x is string => typeof x === "string");
  } catch {
    /* ignora */
  }
}

function emit() {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(favorites));
  } catch {
    /* armazenamento bloqueado */
  }
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!carregado) {
    carregar();
    if (favorites.length) queueMicrotask(() => listener());
  }
  return () => listeners.delete(listener);
}

const getSnapshot = () => favorites;
const vazio: string[] = [];
const getServerSnapshot = () => vazio;

export function useFavorites() {
  const list = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const toggle = useCallback((id: string) => {
    carregar();
    favorites = favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id];
    emit();
  }, []);

  const isFavorite = useCallback((id: string) => list.includes(id), [list]);

  return { favorites: list, count: list.length, toggle, isFavorite };
}
