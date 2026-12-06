"use client";
/* eslint-disable @next/next/no-img-element */
import type { StudioMedia } from "./types";
import { StudioDialog } from "./StudioPrimitives";
import styles from "./Studio.module.css";

export function StudioMediaLightbox({ media, cover, origin, onClose }: {
  media: Pick<StudioMedia, "name" | "kind" | "url">;
  cover?: string;
  origin: DOMRect;
  onClose(): void;
}) {
  const video = media.kind === "video";
  return <StudioDialog title={media.name} description={video ? "视频预览" : "图片预览"}
    onClose={onClose} testId="studio-media-lightbox" wide origin={origin}>
    <div className={styles.mediaLightbox}>
      {video
        ? <video src={media.url} poster={cover} controls playsInline preload="metadata" aria-label={media.name} />
        : <img src={media.url} alt={media.name} />}
    </div>
  </StudioDialog>;
}
