/** Celular com compartilhamento de arquivos: abre o menu do sistema; senão baixa como sempre. */
export async function salvarArquivo(blob: Blob, nome: string): Promise<"compartilhado" | "cancelado" | "baixado"> {
  const celular = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  if (celular && typeof navigator.share === "function" && typeof navigator.canShare === "function") {
    const arquivo = new File([blob], nome, { type: blob.type });
    if (navigator.canShare({ files: [arquivo] })) {
      try {
        await navigator.share({ files: [arquivo] });
        return "compartilhado";
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return "cancelado";
        // Sem permissão (ex.: gesto expirado): cai no download normal.
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "baixado";
}
