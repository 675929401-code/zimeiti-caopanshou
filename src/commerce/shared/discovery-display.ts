import type {DiscoveryKind} from './discovery-catalog-types';

export const placements = {featured:'发现推荐', listed:'仅分类', hidden:'已隐藏'} as const;
export type Placement=keyof typeof placements;
export type DiscoveryDisplayRow={
  id:string; title:string; kind:DiscoveryKind; placement:Placement; baseline:Placement;
  cover:string; preview:string; seconds?:number; width?:number; height?:number;
  referenceCount:number; issue:string;
};
export type DiscoveryDisplayOverview={revision:string; rows:DiscoveryDisplayRow[]};
export type DiscoveryDisplayDetail={
  prompt:string; references:Array<{url:string;kind:string;label:string}>; nodes:number; edges:number;
};
