import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Heart, MapPin, Play } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { fabricanteInformado, formatLocation, statusLabel, type Equipment } from "@/data/equipment";
import { temaDoAnuncio } from "@/lib/themes";
import { EquipmentPrice, PromotionBadge } from "@/components/site/EquipmentPrice";
import { PhotoWatermark } from "@/components/site/PhotoWatermark";
import { EquipmentDetailsDialog } from "@/components/site/EquipmentDetailsDialog";
import { useFavorites } from "@/lib/favorites";
import { getPublicEquipment } from "@/lib/equipments.functions";
import { cn } from "@/lib/utils";
import { useAppNativo } from "@/lib/app-nativo";
import { equipmentLinkParam } from "@/lib/equipment-link";
import { buscarEquipamento } from "@/lib/equipamento-cache";

export function EquipmentCard({ equipment }: { equipment: Equipment }) {
  const { isFavorite, toggle } = useFavorites();
  const favorito = isFavorite(equipment.id);
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const noApp = useAppNativo();
  const navigate = useNavigate();
  // No app, "Ver detalhes" abre direto a página completa do anúncio.
  const abrirDetalhes = () => {
    if (noApp) {
      void navigate({ to: "/equipamento/$id", params: { id: equipmentLinkParam(equipment) } });
      return;
    }
    setDetailsOpen(true);
  };
  // No app: começa a buscar o anúncio assim que o dedo encosta (abre mais rápido).
  const adiantar = () => {
    if (noApp) void buscarEquipamento(equipmentLinkParam(equipment)).catch(() => {});
  };

  // No catálogo (/marketplace) o cartão chega só com a capa: ao abrir os
  // detalhes, busca a galeria completa e a descrição daquele anúncio
  // (uma chamada pequena).
  const temGaleria = Boolean(equipment.galeria && equipment.galeria.length > 0);
  const detalhes = useQuery({
    queryKey: ["equipamento-detalhes", equipment.id],
    queryFn: () => getPublicEquipment({ data: { id: equipment.id } }),
    enabled: detailsOpen,
    staleTime: 5 * 60 * 1000,
  });
  const completo = detalhes.data?.equipment ?? equipment;
  const descricao = detalhes.data?.descricao ?? "";

  return (
    <article className="group flex h-full min-w-0 flex-col overflow-hidden rounded-3xl border border-border bg-surface shadow-soft transition-all duration-200 active:scale-[0.99] md:hover:-translate-y-1 md:hover:shadow-lift">
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-background md:aspect-[4/3]">
        <button
          type="button"
          onClick={abrirDetalhes}
          onPointerDown={adiantar}
          aria-label={`Ver detalhes de ${equipment.titulo}`}
          className="block h-full w-full cursor-pointer"
        >
          {equipment.imagemThumb || equipment.imagem ? (
            <img
              src={equipment.imagemThumb || equipment.imagem}
              alt={`${equipment.fabricante} ${equipment.modelo} usado à venda em ${formatLocation(equipment.cidade, equipment.estado)}`}
              width={1024}
              height={768}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
            />
          ) : (
            // Anúncio sem foto (ex.: só vídeo): sem imagem quebrada.
            <span className="flex h-full w-full flex-col items-center justify-center gap-2 bg-graphite/90 text-white/80">
              {equipment.galeria?.some((m) => m.tipo !== "foto") ? (
                <>
                  <Play className="h-10 w-10 fill-current" />
                  <span className="text-xs font-medium">Ver vídeo</span>
                </>
              ) : (
                <span className="text-xs font-medium">Sem foto</span>
              )}
            </span>
          )}
        </button>
        <PhotoWatermark
          source={equipment.imagem}
          opacity={equipment.watermarkOpacity}
          size={equipment.watermarkSize}
          legacyWatermark={equipment.legacyWatermark}
        />

        <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
          <PromotionBadge equipment={equipment} />
          {(equipment.destaque || equipment.novo) && (
            <span className="inline-flex items-center rounded-full bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground">
              {equipment.destaque ? "Destaque" : "Novo"}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => toggle(equipment.id)}
          aria-label={favorito ? "Remover dos favoritos" : "Adicionar aos favoritos"}
          aria-pressed={favorito}
          className="absolute right-2.5 top-2.5 grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface/95 backdrop-blur transition-transform duration-200 hover:scale-110 active:scale-95"
        >
          <Heart
            className={cn(
              "h-4 w-4 shrink-0 transition-all duration-200",
              favorito ? "scale-110 fill-primary text-primary" : "text-metal",
            )}
          />
        </button>
      </div>

      <div className="flex min-w-0 flex-1 flex-col p-4 max-md:p-2.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <p className="truncate text-xs font-semibold uppercase tracking-wide text-primary">
            {fabricanteInformado(equipment.fabricante)
              ? equipment.fabricante
              : temaDoAnuncio(equipment.setores) || "Equipamento industrial"}
          </p>
          <span
            className={cn(
              "shrink-0 text-[11px] font-medium",
              equipment.status === "disponivel" ? "text-success" : "text-muted-foreground",
            )}
          >
            {statusLabel[equipment.status]}
          </span>
        </div>
        {equipment.setores && equipment.setores.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1 max-md:flex-nowrap max-md:overflow-hidden">
            {equipment.setores.slice(0, 3).map((s) => (
              <span
                key={s}
                className="rounded-full border border-border px-2 py-0.5 text-[10px] text-metal max-md:min-w-0 max-md:truncate max-md:px-1.5 max-md:py-0 max-md:text-[9.5px] max-md:[&:not(:first-child)]:hidden"
              >
                {s}
              </span>
            ))}
          </div>
        )}

        <h3 className="mt-1 text-base font-semibold text-graphite md:truncate max-md:line-clamp-2 max-md:min-h-[2.5em] max-md:text-[13px] max-md:leading-[1.25]">{equipment.titulo}</h3>

        <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs text-metal">
          <MapPin className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{formatLocation(equipment.cidade, equipment.estado)}</span>
          {equipment.ano ? (
            <>
              <span className="shrink-0 text-border">|</span>
              <span className="shrink-0">{equipment.ano}</span>
            </>
          ) : null}
        </p>

        <div className="mt-3 rounded-2xl bg-primary-soft/60 px-3 py-2 max-md:mb-2.5 max-md:mt-2 max-md:flex max-md:h-[66px] max-md:flex-col max-md:justify-center max-md:rounded-xl max-md:px-2.5 max-md:py-1.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-metal">Valor</p>
          <p className="text-xl font-bold tracking-tight text-primary md:truncate max-md:whitespace-nowrap max-md:text-[15px] max-md:leading-tight">
            <EquipmentPrice equipment={equipment} />
          </p>
        </div>

        <Button
          variant="outline"
          onClick={abrirDetalhes}
          onPointerDown={adiantar}
          className="mt-4 h-11 w-full rounded-2xl border-border transition-transform max-md:mt-auto max-md:h-[30px] max-md:rounded-xl max-md:text-xs max-md:shadow-none duration-200 hover:bg-primary-soft hover:text-primary-deep active:scale-[0.98]"
        >
          Ver detalhes
        </Button>

        {detailsOpen && (
          <EquipmentDetailsDialog
            equipment={completo}
            descricao={descricao}
            open={detailsOpen}
            onOpenChange={setDetailsOpen}
          />
        )}
      </div>
    </article>
  );
}
