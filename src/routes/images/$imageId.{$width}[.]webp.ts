import { createFileRoute } from "@tanstack/react-router";
import { readImageFile } from "@/domain/images/files.server";

export const Route = createFileRoute("/images/$imageId/{$width}.webp")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const file = await readImageFile(params.imageId, params.width);
        if (file === null) {
          return new Response(null, { status: 404 });
        }
        return new Response(file, {
          headers: {
            "Content-Type": "image/webp",
            "Cache-Control": "public, max-age=31536000, immutable",
          },
        });
      },
    },
  },
});
