/**
 * Inventário sem internet: cada item coletado fica guardado no próprio celular (IndexedDB)
 * até conseguir enviar. Nada se perde se o sinal cair ou o app fechar.
 */

export interface ItemGuardado {
  chave?: number;
  inventarioId: string;
  areaId: string | null;
  fotos: Blob[];
  /** Foto inteira (sem o recorte do site), na mesma posição de `fotos`; serve para story/feed. */
  originais?: (Blob | null)[];
  audio: Blob | null;
  fala: string;
  /** Preenchido na coleta (toques e "Preencher dados"): situação, quantidade e dados técnicos. */
  extra?: { estado?: string | null; quantidade?: number | null; campos?: Record<string, string> };
  /** Vídeo do item (vai para o YouTube da Conecta Ativos). */
  video?: Blob | null;
  /** Item já criado no servidor; falta só enviar o vídeo. */
  itemId?: string;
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
export interface DadosEmpresa {
  empresa?: string | null;
  cep?: string | null;
  endereco?: string | null;
  cidade?: string | null;
  estado?: string | null;
  responsavel?: string | null;
  telefone?: string | null;
  data_visita?: string | null;
}
export interface InventarioCache extends DadosEmpresa {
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
      (reg.active ?? navigator.serviceWorker.controller)?.postMessage({ guardar: [location.pathname, ...extras, "/manifest.webmanifest", ...arquivos] });
    })
    .catch(() => undefined);
}

/* ───────────── Acesso no celular sem internet ───────────── */

/**
 * Quem está logado neste celular, lido direto da sessão guardada pelo Supabase.
 * Funciona sem internet (não valida o token; o envio valida quando o sinal voltar).
 */
export function sessaoGuardada(): { userId: string; email: string } | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? "";
      if (!/^sb-.+-auth-token$/.test(k)) continue;
      const s = JSON.parse(localStorage.getItem(k) ?? "null") as { user?: { id?: string; email?: string }; refresh_token?: string } | null;
      if (s?.user?.id && s.refresh_token) return { userId: s.user.id, email: s.user.email ?? "" };
    }
  } catch {
    /* sem acesso ao armazenamento */
  }
  return null;
}

/** Lista de inventários da pessoa, guardada para abrir o app sem sinal. */
export interface ListaCache {
  userId: string;
  nome: string;
  papel: string;
  atualizadoEm: number;
  inventarios: (DadosEmpresa & {
    id: string;
    nome: string;
    empresa: string | null;
    cidade: string | null;
    estado: string | null;
    data_visita: string | null;
    itens: number;
    areas: { id: string; nome: string }[];
  })[];
}
const CHAVE_LISTA = "conecta-inv-lista";
export function salvarListaCache(l: ListaCache) {
  try {
    localStorage.setItem(CHAVE_LISTA, JSON.stringify(l));
    for (const i of l.inventarios) {
      const { itens: _itens, ...resto } = i;
      salvarCache(resto);
    }
  } catch {
    /* sem espaço */
  }
}
export function lerListaCache(userId: string): ListaCache | null {
  try {
    const l = JSON.parse(localStorage.getItem(CHAVE_LISTA) ?? "null") as ListaCache | null;
    return l && l.userId === userId ? l : null;
  } catch {
    return null;
  }
}
export function limparListaCache() {
  try {
    localStorage.removeItem(CHAVE_LISTA);
  } catch {
    /* nada */
  }
}

/** Pede ao celular para não apagar as fotos guardadas quando faltar espaço; devolve o espaço livre estimado (MB). */
export async function protegerArmazenamento(): Promise<{ protegido: boolean; livreMb: number | null }> {
  try {
    const protegido = (await navigator.storage?.persist?.()) ?? false;
    const e = await navigator.storage?.estimate?.();
    const livreMb = e?.quota != null && e.usage != null ? Math.round((e.quota - e.usage) / 1048576) : null;
    return { protegido, livreMb };
  } catch {
    return { protegido: false, livreMb: null };
  }
}
