import * as v from "valibot";

export const imageWidths = [480, 960, 1600] as const;

export type ImageWidth = (typeof imageWidths)[number];

export const imageFileSchema = v.object({
  id: v.pipe(v.string(), v.uuid()),
  width: v.picklist(imageWidths.map(String)),
});

export function imagePath(id: string, width: ImageWidth) {
  return `/images/${id}/${width}.webp`;
}
