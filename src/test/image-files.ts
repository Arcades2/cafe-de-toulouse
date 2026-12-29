import { crc32 } from "node:zlib";
import sharp from "sharp";

export function plainImage({
  width = 2000,
  height = 1000,
  background = "blue",
} = {}) {
  return sharp({ create: { width, height, channels: 3, background } });
}

export async function sidewaysPhoto() {
  const redLeftHalf = await plainImage({ width: 1000, background: "red" })
    .png()
    .toBuffer();
  const photo = await plainImage()
    .composite([{ input: redLeftHalf, left: 0, top: 0 }])
    .withExif({
      IFD0: { Make: "Private camera" },
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "43/1 36/1 0/1",
        GPSLongitudeRef: "E",
        GPSLongitude: "1/1 26/1 0/1",
      },
    })
    .withXmp(
      '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="Private place"/></rdf:RDF></x:xmpmeta>',
    )
    .withIccProfile("p3")
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  return new Blob([photo]);
}

export function pngWithoutPixels({ width, height }: Size) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return new Blob([
    Buffer.from("89504e470d0a1a0a", "hex"),
    pngChunk("IHDR", header),
    pngChunk("IDAT", Buffer.from("not a zlib stream")),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

type Size = { width: number; height: number };

function pngChunk(type: string, data: Buffer) {
  const typed = Buffer.concat([Buffer.from(type), data]);
  const chunk = Buffer.alloc(typed.length + 8);
  chunk.writeUInt32BE(data.length, 0);
  typed.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(typed), typed.length + 4);
  return chunk;
}
