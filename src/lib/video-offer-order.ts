import { getVideoBillingUnit, getVideoTargetDurationOptions, readVideoTokenPublicPricing, resolveVideoCharge, type VideoModelCapabilitySource } from "./video-model-capabilities";

type Offer = VideoModelCapabilitySource & {
  available?: boolean; generationReady?: boolean; priceReady?: boolean; explicitlyFree?: boolean;
  requiresLastFrame?: boolean;
};

// Rail labels only. The full public title remains searchable and is used for receipts.
export function storyboardOfferTitle(name: string) {
  return name
    .replace(/\s*·\s*(?:固定\s*)?\d+\s*秒(?=\s*·|$)/gu, "")
    .replace(/^grok-imagine-video-([\d.]+)(-preview)?(?=\s|$)/iu, (_, version, preview) => "Grok " + version + (preview ? " 预览" : ""))
    .replace(/^dreamina-seedance-(\d+)-(\d+)-(mini|fast)(?=\s|$)/iu, (_, major, minor, variant) =>
      "Seedance " + major + "." + minor + (variant.toLowerCase() === "mini" ? " Mini" : " Fast"))
    .replace(/^doubao-seedance-(\d+)-(\d+)-\d{6}(?=\s|$)/iu, "Seedance $1.$2")
    .replace(/^豆包\s+(?=Seedance)/iu, "")
    .replace(/^veo_3_1_i2v_lite\b/iu, "Veo 3.1 Lite 图生")
    .replace(/^veo_3_1_t2v_lite\b/iu, "Veo 3.1 Lite 文生")
    .replace(/^veo_lite\b/iu, "Veo Lite")
    .replace(/^magi-2-times\b/iu, "MAGI 2 按次")
    .replace(/^magi-2\b/iu, "MAGI 2")
    .replace(/^minimax-h3\b/iu, "MiniMax H3")
    .replace(/^omni-1\.2-flash\b/iu, "Omni Flash 1.2")
    .replace(/^通义万相\s+(?=Wan)/iu, "")
    .replace(/\s*·\s*(?:高瑞|火山方舟|智创|ToAPIs|视频生成)(?=\s*·|$)/giu, "")
    .trim() || name;
}

// Ordering is a presentation choice. Never change a binding or a saved selection.
export function orderVideoOffers<T extends Offer>(offers: readonly T[]): T[] {
  return offers.map((offer, index) => {
    const unit = getVideoBillingUnit(offer);
    const tier = unit === "per_use" ? 0 : unit === "output_second" ? 1 : 2;
    const preferred = /mini[\s_-]*max|海螺|omni|omini|magi(?:[\s_-]|$)|seedance|即梦/iu.test(String(offer.name ?? ""));
    const rates = offer.resolutionPrices as Record<string, number> | undefined;
    const spec = rates && Object.keys(rates).find(key => key.toLowerCase() === "720p");
    const price = offer.explicitlyFree ? 0 : unit === "token"
      ? Number(readVideoTokenPublicPricing(offer.tokenPricing)?.salePricesPerMillion['720p:no_reference_video'])
      : resolveVideoCharge(offer, spec || offer.defaultResolution, 1).publicPrice;
    const seconds = unit === "per_use" ? Math.max(1, ...getVideoTargetDurationOptions(offer)) : 1;
    const unavailable = offer.available === false || offer.priceReady === false || offer.generationReady === false;
    const specialized = Boolean(offer.requiresSourceVideo || offer.requiresLastFrame);
    return {
      offer, index, tier, group: unavailable ? 3 : specialized ? 2 : preferred ? 0 : 1,
      rate: Number.isFinite(price) && price >= 0 ? price : Infinity,
      value: Number.isFinite(price) && price >= 0 ? Math.round(price / seconds * 1e8) : Infinity,
    };
  }).sort((a, b) => Number(a.group === 3) - Number(b.group === 3)
    || a.tier - b.tier || a.group - b.group || a.value - b.value || a.rate - b.rate
    || String(a.offer.name ?? "").localeCompare(String(b.offer.name ?? ""), "zh-CN", { numeric: true })
    || String(a.offer.id ?? "").localeCompare(String(b.offer.id ?? ""))
    || a.index - b.index)
    .map(item => item.offer);
}
