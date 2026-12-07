type Props = { variant: 'synthesis' | 'imitation' | 'library'; };

/** Decorative studio objects shared by the three Voice Studio entry screens. */
export default function VoiceStudioArtwork({ variant }: Props) {
  return <div className="vs-studio-artwork" aria-hidden="true" data-studio-artwork={variant}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={`/product-assets/voice-studio/studio-art/${variant}.png`} alt="" width={1600} height={1000}
      decoding="async" draggable={false} />
  </div>;
}
