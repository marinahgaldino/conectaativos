import { temPrecoReduzido } from "@/lib/preco-reduzido";
import { registrarEvento } from "@/lib/analytics";
import { Check, MapPin, MessageCircle, Share2 } from "lucide-react";
import { useState } from "react";

import { Link } from "@tanstack/react-router";

import {
  EquipmentPrice,
  PromotionBadge,
  equipmentPriceData,
  ReducedPriceBlock,
} from "@/components/site/EquipmentPrice";
import { MediaGallery } from "@/components/site/MediaGallery";
import { MobileDialogClose } from "@/components/site/MobileDialogClose";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  CONTATO,
  fabricanteInformado,
  formatLocation,
  statusLabel,
  type Equipment,
  valorPreenchido,
} from "@/data/equipment";
import { cn } from "@/lib/utils";
import { announcementWhatsappMessage } from "@/lib/whatsapp";
import { supabase } from "@/integrations/supabase/client";
import { equipmentLink, equipmentLinkParam } from "@/lib/equipment-link";
import { compartilharNoApp } from "@/lib/app-nativo";

export function EquipmentDetailsDialog({
  equipment,
  descricao,
  open,
  onOpenChange,
}: {
  equipment: Equipment;
  descricao?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const titulo = equipment.titulo;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        closeClassName="hidden md:block"
        className="h-[100dvh] max-h-[100dvh] w-full max-w-none content-start gap-4 overflow-x-hidden overflow-y-auto rounded-none border-0 px-5 pb-[calc(56px+env(safe-area-inset-bottom))] pt-0 md:h-auto md:max-h-[90dvh] md:w-[92vw] md:max-w-3xl md:rounded-3xl md:border md:px-8 md:pb-10 md:pt-14 lg:max-w-5xl lg:px-10"
      >
        {/* Celular: faixa no topo só para o X, sem cobrir o conteúdo */}
        <MobileDialogClose bleed />
        <DialogHeader className="text-left">
          <DialogTitle className="break-words text-lg font-semibold text-graphite md:text-xl">
            {titulo}
          </DialogTitle>
          {equipment.setores && equipment.setores.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {equipment.setores.map((setor) => (
                <span
                  key={setor}
                  className="rounded-full border border-border px-2.5 py-0.5 text-xs text-metal"
                >
                  {setor}
                </span>
              ))}
            </div>
          )}
        </DialogHeader>

        <EquipmentDetailsContent equipment={equipment} />
        {descricao && descricao.trim() && (
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-metal">Descrição</h3>
            <p className="mt-2 whitespace-pre-line text-sm leading-6 text-graphite">{descricao}</p>
          </section>
        )}
        <Link
          to="/equipamento/$id"
          params={{ id: equipmentLinkParam(equipment) }}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-2xl border border-border text-sm font-medium text-primary transition-colors hover:border-primary"
        >
          Abrir página completa
        </Link>
      </DialogContent>
    </Dialog>
  );
}

/** Galeria + informações + contato. Usado no modal e na página do anúncio. */
export function EquipmentDetailsContent({ equipment }: { equipment: Equipment }) {
  const titulo = equipment.titulo;
  const mensagem = announcementWhatsappMessage(equipment);
  const whatsappUrl = `${CONTATO.whatsappUrl}?text=${encodeURIComponent(mensagem)}`;
  const registrarClique = () => {
    registrarEvento("contato_whatsapp", {
      equipamento_id: equipment.id,
      equipamento: equipment.titulo,
    });
    // Não aguarda a gravação nem interfere na abertura nativa do link.
    void supabase
      .from("whatsapp_cliques")
      .insert({ equipment_id: equipment.id })
      .then(
        () => {},
        () => {},
      );
  };
  const semAcento = (valor: string) =>
    valor
      .trim()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  // "Itens inclusos" vira a seção "O que acompanha", abaixo das especificações.
  // "Capacidade" e "Material" (ou nomes parecidos) sobem para as caixas do topo.
  const todasEspecs = Object.entries(equipment.especificacoes ?? {}).filter(
    ([campo, valor]) => semAcento(campo) !== "itens inclusos" && Boolean(valor),
  );
  const destaquesTopo = ["capacidade", "material"]
    .map((chave) => todasEspecs.find(([campo]) => semAcento(campo).startsWith(chave)))
    .filter((e): e is [string, string] => Boolean(e));
  const especificacoes = todasEspecs.filter((e) => !destaquesTopo.includes(e as [string, string]));
  const galeria =
    equipment.galeria && equipment.galeria.length > 0
      ? equipment.galeria
      : equipment.imagem
        ? [
            {
              tipo: "foto" as const,
              url: equipment.imagem,
              ...(equipment.legacyWatermark === undefined
                ? {}
                : { legacyWatermark: equipment.legacyWatermark }),
            },
          ]
        : [];

  return (
    // <768px: empilhado. 768–1023px: foto à esquerda ~52/48. ≥1024px: foto maior, ~62/38.
    <div className="min-w-0 md:grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:items-start md:gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-8">
      <div className="min-w-0 md:sticky md:top-0">
        <MediaGallery
          itens={galeria}
          titulo={titulo}
          watermarkOpacity={equipment.watermarkOpacity}
          watermarkSize={equipment.watermarkSize}
        />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <PromotionBadge equipment={equipment} />
          {(equipment.destaque || equipment.novo) && (
            <span className="inline-flex items-center rounded-full bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground">
              {equipment.destaque ? "Destaque" : "Novo"}
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 space-y-4 md:mt-0 md:min-w-0">
        {/* Valor em destaque, separado da ficha da máquina. */}
        {temPrecoReduzido(equipmentPriceData(equipment)) ? (
          <ReducedPriceBlock equipment={equipment} />
        ) : (
          <section className="rounded-2xl border border-primary/30 bg-primary-soft px-4 py-3 app:rounded-xl app:py-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-primary-deep">Valor</p>
            <div className="mt-0.5 text-2xl font-bold leading-tight text-graphite app:text-lg [&_del]:text-sm">
              <EquipmentPrice equipment={equipment} />
            </div>
          </section>
        )}
        <dl className="grid grid-cols-2 gap-3 text-sm">
          {fabricanteInformado(equipment.fabricante) && (
            <div className="rounded-2xl bg-background p-3 min-w-0">
              <dt className="text-[11px] font-medium uppercase tracking-wide text-metal">
                Fabricante
              </dt>
              <dd className="mt-0.5 font-semibold break-words text-graphite">
                {equipment.fabricante}
              </dd>
            </div>
          )}
          {valorPreenchido(equipment.modelo) && (
            <div className="rounded-2xl bg-background p-3 min-w-0">
              <dt className="text-[11px] font-medium uppercase tracking-wide text-metal">
                Modelo / Tipo
              </dt>
              <dd className="mt-0.5 font-semibold break-words text-graphite">
                {valorPreenchido(equipment.modelo)}
              </dd>
            </div>
          )}
          {destaquesTopo.map(([campo, valor]) => (
            <div key={campo} className="rounded-2xl bg-background p-3 min-w-0">
              <dt className="text-[11px] font-medium uppercase tracking-wide text-metal break-words">
                {campo}
              </dt>
              <dd className="mt-0.5 font-semibold break-words text-graphite">{valor}</dd>
            </div>
          ))}
          {equipment.ano ? (
            <div className="rounded-2xl bg-background p-3 min-w-0">
              <dt className="text-[11px] font-medium uppercase tracking-wide text-metal">Ano</dt>
              <dd className="mt-0.5 font-semibold break-words text-graphite">{equipment.ano}</dd>
            </div>
          ) : null}
          <div className="rounded-2xl bg-background p-3 min-w-0">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-metal">
              Localização
            </dt>
            <dd className="mt-0.5 flex min-w-0 items-center gap-1 font-semibold text-graphite break-words">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-metal" />
              {formatLocation(equipment.cidade, equipment.estado)}
            </dd>
          </div>
          <div className="rounded-2xl bg-background p-3 min-w-0">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-metal">Status</dt>
            <dd
              className={cn(
                "mt-0.5 font-semibold break-words",
                equipment.status === "disponivel" ? "text-success" : "text-muted-foreground",
              )}
            >
              {statusLabel[equipment.status]}
            </dd>
          </div>
        </dl>

        {/* Celular: botão logo após a ficha, sem flutuar sobre o conteúdo. */}
        <Button asChild className="min-h-[52px] w-full rounded-2xl text-sm font-semibold md:hidden">
          <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" onClick={registrarClique}>
            <MessageCircle className="mr-2 h-4 w-4" /> Falar no WhatsApp
          </a>
        </Button>

        <CompartilharAnuncio equipment={equipment} className="md:hidden" />

        {especificacoes.length > 0 && (
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-metal">
              Especificações técnicas
            </h3>
            <dl className="mt-2 divide-y divide-border rounded-2xl border border-border">
              {especificacoes.map(([campo, valor]) => (
                // Celular estreito (<480px): nome em cima, valor embaixo.
                // A partir de 480px: lado a lado; o nome quebra linha e o
                // valor nunca quebra no meio da palavra.
                <div
                  key={campo}
                  className="flex min-w-0 flex-col gap-0.5 px-4 py-2.5 text-sm min-[480px]:flex-row min-[480px]:items-center min-[480px]:justify-between min-[480px]:gap-3"
                >
                  <dt className="min-w-0 break-words text-xs text-metal min-[480px]:flex-1 min-[480px]:text-sm">
                    {campo}
                  </dt>
                  <dd className="shrink-0 text-left font-medium break-normal text-graphite min-[480px]:max-w-[60%] min-[480px]:text-right">
                    {valor}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {equipment.itensInclusos && (
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-metal">
              O que acompanha
            </h3>
            <p className="mt-2 whitespace-pre-line break-words text-sm leading-6 text-graphite">
              {equipment.itensInclusos}
            </p>
          </section>
        )}

        <Button
          asChild
          className="hidden h-12 w-full rounded-2xl text-sm font-semibold transition-transform duration-200 active:scale-[0.98] md:inline-flex"
        >
          <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" onClick={registrarClique}>
            <MessageCircle className="mr-2 h-4 w-4" /> Falar no WhatsApp
          </a>
        </Button>
        <CompartilharAnuncio equipment={equipment} className="hidden md:inline-flex" />
      </div>
    </div>
  );
}

/**
 * Compartilhar o anúncio: no celular abre a tela de compartilhar do aparelho; onde ela não existe
 * (ex.: app Android) abre o WhatsApp com o link; no computador copia o link.
 */
function CompartilharAnuncio({ equipment, className }: { equipment: Equipment; className?: string }) {
  const [copiado, setCopiado] = useState(false);
  const compartilhar = async () => {
    const url = equipmentLink(equipment);
    const texto = `Oportunidade na Conecta Ativos: ${equipment.titulo}`;
    if (await compartilharNoApp(equipment.titulo, texto, url)) return;
    const nav = typeof navigator !== "undefined" ? navigator : null;
    if (nav?.share) {
      try { await nav.share({ title: equipment.titulo, text: texto, url }); return; }
      catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    const toque = typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)").matches || document.documentElement.classList.contains("app-nativo"));
    if (toque) { window.open(`https://wa.me/?text=${encodeURIComponent(`${texto}\n${url}`)}`, "_blank", "noopener"); return; }
    try { await nav?.clipboard?.writeText(url); setCopiado(true); window.setTimeout(() => setCopiado(false), 2500); }
    catch { window.prompt("Copie o link do anúncio:", url); }
  };
  return (
    <Button type="button" variant="outline" onClick={() => void compartilhar()}
      className={cn("min-h-[48px] w-full rounded-2xl text-sm font-semibold", className)}>
      {copiado ? <><Check className="mr-2 h-4 w-4" /> Link copiado</> : <><Share2 className="mr-2 h-4 w-4" /> Compartilhar anúncio</>}
    </Button>
  );
}
