export function ShotPlayer({ src }: { src: string }) {
  return (
    <video
      className="aspect-video w-full rounded-control bg-media-well object-contain"
      src={src}
      controls
      playsInline
      preload="metadata"
    />
  );
}
