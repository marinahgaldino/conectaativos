/** Novos uploads preservam a foto sem logo; caminhos antigos podem ter a marca gravada. */
export function photoMayHaveBakedWatermark(source: string): boolean {
  const path = source.split("?")[0] ?? source;
  const storedPhoto = /(?:^|\/)equipamentos\//.test(path) || /^[\da-f-]{36}\//i.test(path);
  const original = /\/original-\d+-[\da-f-]+\.[a-z\d]+$/i.test(path);
  return storedPhoto && !original;
}