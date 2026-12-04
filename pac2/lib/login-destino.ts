/**
 * Depois de entrar: cada pessoa vai para o seu lugar.
 * Administradora e vendedoras → painel (/admin). Equipe de inventário → app de inventário (/app).
 */
export async function destinoDepoisDoLogin(): Promise<"/admin" | "/app"> {
  try {
    const { getMyAccess } = await import("@/lib/equipments.functions");
    const a = await getMyAccess();
    return a.isAdmin || a.vendedora ? "/admin" : "/app";
  } catch {
    return "/app";
  }
}

/* "Lembrar meu acesso neste aparelho": desmarcado, a pessoa sai ao fechar o app/navegador. */
const SAIR_AO_FECHAR = "conecta-sair-ao-fechar";
const SESSAO_VIVA = "conecta-sessao-viva";

export function definirLembrar(lembrar: boolean) {
  try {
    if (lembrar) localStorage.removeItem(SAIR_AO_FECHAR);
    else localStorage.setItem(SAIR_AO_FECHAR, "1");
    sessionStorage.setItem(SESSAO_VIVA, "1");
  } catch {
    /* armazenamento bloqueado */
  }
}

/** Ao abrir: se a pessoa pediu para não lembrar e o app foi fechado, sai da conta. */
export async function sairSeNaoLembrar(): Promise<boolean> {
  try {
    if (localStorage.getItem(SAIR_AO_FECHAR) !== "1" || sessionStorage.getItem(SESSAO_VIVA) === "1") {
      sessionStorage.setItem(SESSAO_VIVA, "1");
      return false;
    }
    // Itens do inventário ainda não enviados: não sai (precisa da conta para enviar).
    const { listarGuardados } = await import("@/lib/inventario-offline");
    const pendentes = await listarGuardados().catch(() => []);
    if (pendentes.length) return false;
    const { supabase } = await import("@/integrations/supabase/client");
    await supabase.auth.signOut();
    localStorage.removeItem(SAIR_AO_FECHAR);
    localStorage.removeItem("conecta-inv-lista");
    return true;
  } catch {
    return false;
  }
}
