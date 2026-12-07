export type VoiceArtifact = {
  id: string;
  kind: 'audio' | 'video' | 'subtitle' | 'source-subtitle';
  track?: string;
  description?: string;
  contentType?: string;
  duration?: number;
  url: string;
};

export function readVoiceArtifacts(value: unknown): VoiceArtifact[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 9).flatMap(item => {
    if (!item || typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/u.test(item.id)
      || !['audio', 'video', 'subtitle', 'source-subtitle'].includes(item.kind)) return [];
    return [{
      id: item.id,
      kind: item.kind,
      track: typeof item.track === 'string' ? item.track.slice(0, 40) : undefined,
      description: typeof item.description === 'string' ? item.description.slice(0, 250) : undefined,
      contentType: typeof item.contentType === 'string' ? item.contentType.slice(0, 80) : undefined,
      duration: Number.isFinite(item.duration) ? item.duration : undefined,
      url: '/api/storage/files/' + encodeURIComponent(item.id) + '/content',
    }];
  });
}
