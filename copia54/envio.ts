import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import { supabase } from "@/integrations/supabase/client";
import { continuarVideos, enviarVideo, novoItem, prepararVideo, salvarColeta, videoRecebido } from "@/lib/inventario.functions";
import { atualizarGuardado, listarGuardados, removerGuardado } from "@/lib/inventario-offline";

let enviando = false;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

const extensaoAudio = (b: Blob) => (b.type.includes("mp4") ? "mp4" : b.type.includes("ogg") ? "ogg" : "webm");
const extensaoVideo = (b: Blob) => (b.type.includes("quicktime") ? "mov" : b.type.includes("webm") ? "webm" : "mp4");
let ultimaFilaYoutube = 0;

/**
 * Envia, em ordem, os itens guardados no celular. Roda sozinho ao abrir a tela,
 * quando a internet volta e a cada 20 s. Item que falha fica guardado para a próxima vez.
 */
export function useEnvioInventario(aoEnviar?: () => void) {
  const fnNovo = useServerFn(novoItem);
  const fnSalvar = useServerFn(salvarColeta);
  const fnPrepVideo = useServerFn(prepararVideo);
  const fnVideoOk = useServerFn(videoRecebido);
  const fnYoutube = useServerFn(enviarVideo);
  const fnFila = useServerFn(continuarVideos);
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
      // Itens (fotos e fala) primeiro; vídeos, que são pesados, por último.
      const fila = (await listarGuardados()).sort((x, y) => Number(Boolean(x.itemId)) - Number(Boolean(y.itemId)));
      for (const g of fila) {
        if (!navigator.onLine) break;
        try {
          // Item já criado: falta só o vídeo (ele vai depois das fotos para não segurar a fila).
          if (g.itemId) {
            if (g.video) {
              const v = await fnPrepVideo({ data: { id: g.itemId, ext: extensaoVideo(g.video) } });
              const resp = await fetch(v.url, { method: "PUT", body: g.video, headers: { "Content-Type": g.video.type || "video/mp4" } });
              if (!resp.ok) throw new Error("Falha ao enviar o vídeo (" + resp.status + ")");
              await fnVideoOk({ data: { id: g.itemId, path: v.path } });
              void fnYoutube({ data: { id: g.itemId } }).catch(() => {}).finally(() => aoEnviar?.());
            }
            await removerGuardado(g.chave!);
            aoEnviar?.();
            continue;
          }
          const r = await fnNovo({
            data: {
              inventario_id: g.inventarioId,
              area_id: g.areaId,
              fotos: g.fotos.length,
              audio: g.audio ? extensaoAudio(g.audio) : null,
              originais: (g.originais ?? []).flatMap((o, i) => (o && i < g.fotos.length ? [i] : [])),
            },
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
          // Fotos inteiras (story/feed), na mesma posição das fotos do site.
          const fotosOriginais: (string | null)[] = fotos.map(() => null);
          for (const u of r.originais ?? []) {
            const arq = g.originais?.[u.i];
            if (!arq) continue;
            if (u.url) {
              const resp = await fetch(u.url, { method: "PUT", body: arq, headers: { "Content-Type": arq.type || "image/jpeg" } });
              if (!resp.ok) throw new Error("Falha ao enviar arquivo (" + resp.status + ")");
            } else {
              const { error } = await supabase.storage.from("inventario").uploadToSignedUrl(u.path, u.token!, arq);
              if (error) throw new Error(error.message);
            }
            fotosOriginais[u.i] = u.path;
          }
          await fnSalvar({ data: { id: r.id, fotos, fotos_originais: fotosOriginais, audio_path: audio, fala: g.fala, extra: g.extra } });
          // Com vídeo: o item fica guardado só com o vídeo, que sobe na sequência.
          if (g.video) await atualizarGuardado({ ...g, fotos: [], audio: null, fala: "", itemId: r.id, tentativas: 0, erro: undefined });
          else await removerGuardado(g.chave!);
          aoEnviar?.();
        } catch (e) {
          await atualizarGuardado({ ...g, tentativas: g.tentativas + 1, erro: (e as Error).message.slice(0, 200) });
          break; // tenta de novo no próximo ciclo
        } finally {
          avisar();
        }
      }
      // Fila do YouTube: vídeos que ficaram para depois (limite diário, sinal caiu). Um a cada 3 min.
      if (navigator.onLine && Date.now() - ultimaFilaYoutube > 3 * 60_000) {
        ultimaFilaYoutube = Date.now();
        void fnFila().catch(() => {});
      }
    } finally {
      enviando = false;
      setOcupado(false);
      avisar();
    }
  }, [fnNovo, fnSalvar, fnPrepVideo, fnVideoOk, fnYoutube, fnFila, aoEnviar]);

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
