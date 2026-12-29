import * as v from "valibot";

export const imageWidths = [480, 960, 1600] as const;

export type ImageWidth = (typeof imageWidths)[number];

export const imageIdSchema = v.pipe(v.string(), v.uuid());

export const imageFileSchema = v.object({
  id: imageIdSchema,
  width: v.picklist(imageWidths.map(String)),
});

export const imageTargetSchema = v.pipe(
  v.object({ imageId: imageIdSchema }),
  v.brand("ImageTarget"),
);

export type ImageTarget = v.InferOutput<typeof imageTargetSchema>;

export function imagePath(id: string, width: ImageWidth) {
  return `/images/${id}/${width}.webp`;
}
