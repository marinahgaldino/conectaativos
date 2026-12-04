import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { novoItem, processarItem, salvarColeta } from "@/lib/inventario.functions";
import { atualizarGuardado, listarGuardados, removerGuardado } from "@/lib/inventario-offline";

let enviando = false;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

const extensaoAudio = (b: Blob) => (b.type.includes("mp4") ? "mp4" : b.type.includes("ogg") ? "ogg" : "webm");

/**
 * Envia, em ordem, os itens guardados no celular. Roda sozinho ao abrir a tela,
 * quando a internet volta e a cada 20 s. Item que falha fica guardado para a próxima vez.
 */
export function useEnvioInventario(aoEnviar?: () => void) {
  const fnNovo = useServerFn(novoItem);
  const fnSalvar = useServerFn(salvarColeta);
  const fnIA = useServerFn(processarItem);
  const [pendentes, setPendentes] = useState(0);
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [ocupado, setOcupado] = useState(false);

  const contar = useCallback(async () => {
    try {
      setPendentes((await listarGuardados()).length);
    } catch {
      /* navegador sem IndexedDB */
    }
  }, []);

  const drenar = useCallback(async () => {
    if (enviando || !navigator.onLine) return;
    enviando = true;
    setOcupado(true);
    try {
      for (const g of await listarGuardados()) {
        if (!navigator.onLine) break;
        try {
          const r = await fnNovo({
            data: { inventario_id: g.inventarioId, area_id: g.areaId, fotos: g.fotos.length, audio: g.audio ? extensaoAudio(g.audio) : null },
          });
          const fotos: string[] = [];
          let audio: string | null = null;
          for (const [i, u] of r.uploads.entries()) {
            const arq = i < g.fotos.length ? g.fotos[i]! : g.audio!;
            if (u.url) {
              // Direto para o R2 (sem custo de tráfego e sem limite de espaço do Supabase).
              const resp = await fetch(u.url, { method: "PUT", body: arq, headers: { "Content-Type": arq.type || "application/octet-stream" } });
              if (!resp.ok) throw new Error("Falha ao enviar arquivo (" + resp.status + ")");
            } else {
              const { error } = await supabase.storage.from("inventario").uploadToSignedUrl(u.path, u.token!, arq);
              if (error) throw new Error(error.message);
            }
            if (i < g.fotos.length) fotos.push(u.path);
            else audio = u.path;
          }
          await fnSalvar({ data: { id: r.id, fotos, audio_path: audio, fala: g.fala } });
          await removerGuardado(g.chave!);
          void fnIA({ data: { id: r.id } }).finally(() => aoEnviar?.());
          aoEnviar?.();
        } catch (e) {
          await atualizarGuardado({ ...g, tentativas: g.tentativas + 1, erro: (e as Error).message.slice(0, 200) });
          break; // tenta de novo no próximo ciclo
        } finally {
          avisar();
        }
      }
    } finally {
      enviando = false;
      setOcupado(false);
      avisar();
    }
  }, [fnNovo, fnSalvar, fnIA, aoEnviar]);

  useEffect(() => {
    const atualizar = () => void contar();
    ouvintes.add(atualizar);
    const on = () => {
      setOnline(true);
      void drenar();
    };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    void contar().then(() => drenar());
    const t = setInterval(() => void drenar(), 20_000);
    return () => {
      ouvintes.delete(atualizar);
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      clearInterval(t);
    };
  }, [contar, drenar]);

  return { pendentes, online, ocupado, drenar, contar };
}
