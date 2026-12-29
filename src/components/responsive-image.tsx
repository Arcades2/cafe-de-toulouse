import { imagePath, imageWidths } from "@/domain/images/schemas";

export type ResponsiveImageProps = {
  image: { id: string; width: number; height: number };
  alt: string;
  sizes: string;
  className?: string;
};

export function ResponsiveImage({
  image: { id, width, height },
  alt,
  sizes,
  className,
}: ResponsiveImageProps) {
  return (
    <img
      alt={alt}
      className={className}
      height={height}
      sizes={sizes}
      src={imagePath(id, 1600)}
      srcSet={listSources(id, width)}
      width={width}
    />
  );
}

function listSources(id: string, originalWidth: number) {
  return imageWidths
    .filter((_, index) => (imageWidths[index - 1] ?? 0) < originalWidth)
    .map(
      (width) => `${imagePath(id, width)} ${Math.min(width, originalWidth)}w`,
    )
    .join(", ");
}
