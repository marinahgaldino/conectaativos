import { getPublicEquipment } from "@/lib/equipments.functions";

/**
 * Guarda por 1 minuto o anúncio já buscado, e permite começar a buscar
 * no instante em que o dedo encosta no cartão (antes de soltar).
 * Assim a página do anúncio abre mais rápido e "Voltar" + reabrir é imediato.
 */
type Resultado = Awaited<ReturnType<typeof getPublicEquipment>>;
const cache = new Map<string, { t: number; p: Promise<Resultado> }>();
const VALIDADE = 60 * 1000;

export function buscarEquipamento(id: string): Promise<Resultado> {
  if (typeof window === "undefined") return getPublicEquipment({ data: { id } });
  const atual = cache.get(id);
  if (atual && Date.now() - atual.t < VALIDADE) return atual.p;
  const p = getPublicEquipment({ data: { id } }).catch((e) => {
    cache.delete(id);
    throw e;
  });
  cache.set(id, { t: Date.now(), p });
  return p;
}
