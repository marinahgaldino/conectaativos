/**
 * Inventário sem internet: cada item coletado fica guardado no próprio celular (IndexedDB)
 * até conseguir enviar. Nada se perde se o sinal cair ou o app fechar.
 */

export interface ItemGuardado {
  chave?: number;
  inventarioId: string;
  areaId: string | null;
  fotos: Blob[];
  audio: Blob | null;
  fala: string;
  criadoEm: number;
  tentativas: number;
  erro?: string;
}

const BANCO = "conecta-inventario";
const FILA = "fila";

function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, falha) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains(FILA)) r.result.createObjectStore(FILA, { keyPath: "chave", autoIncrement: true });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error);
  });
}

async function tx<T>(modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await abrir();
  return new Promise((ok, falha) => {
    const t = db.transaction(FILA, modo);
    const req = fn(t.objectStore(FILA));
    req.onsuccess = () => ok(req.result);
    req.onerror = () => falha(req.error);
    t.oncomplete = () => db.close();
  });
}

export const guardarItem = (i: Omit<ItemGuardado, "chave">) => tx("readwrite", (s) => s.add(i)) as Promise<IDBValidKey>;
export const listarGuardados = () => tx<ItemGuardado[]>("readonly", (s) => s.getAll() as IDBRequest<ItemGuardado[]>);
export const removerGuardado = (chave: number) => tx("readwrite", (s) => s.delete(chave));
export const atualizarGuardado = (i: ItemGuardado) => tx("readwrite", (s) => s.put(i));

/** Dados mínimos do inventário para abrir a coleta sem internet. */
export interface InventarioCache {
  id: string;
  nome: string;
  areas: { id: string; nome: string }[];
}
const CHAVE_CACHE = (id: string) => `conecta-inv-${id}`;
export function salvarCache(c: InventarioCache) {
  try {
    localStorage.setItem(CHAVE_CACHE(c.id), JSON.stringify(c));
  } catch {
    /* sem espaço: segue sem cache */
  }
}
export function lerCache(id: string): InventarioCache | null {
  try {
    const s = localStorage.getItem(CHAVE_CACHE(id));
    return s ? (JSON.parse(s) as InventarioCache) : null;
  } catch {
    return null;
  }
}

/** Liga o "modo app": guarda as telas do inventário para abrir sem internet. */
export function registrarModoOffline(extras: string[] = []) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register("/sw-inventario.js")
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => {
      // Guarda esta tela, as telas extras (ex.: a coleta) e os arquivos que ela carregou.
      const arquivos = performance
        .getEntriesByType("resource")
        .map((e) => e.name)
        .filter((u) => /\.(js|css|woff2?)(\?|$)/.test(u));
      reg.active?.postMessage({ guardar: [location.pathname, ...extras, "/manifest.webmanifest", ...arquivos] });
    })
    .catch(() => undefined);
}
