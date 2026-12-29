import { readdir } from "node:fs/promises";
import { request } from "node:http";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ResponsiveImage } from "@/components/responsive-image";
import { plainImage, sidewaysPhoto } from "@/test/image-files";
import { databaseUrl, e2eDatabaseUrl, query } from "./database";
import { test } from "./fixtures";
import { e2eImagesDirectory, importImage } from "./imported-images";

test("an imported image is served in three sizes, for good, without its metadata", async ({
  baseURL,
}) => {
  const photo = Buffer.from(await (await sidewaysPhoto()).arrayBuffer());

  const { code, output, id } = await importImage(photo);

  expect(code).toBe(0);
  expect(output.trim().split("\n")).toEqual([
    `http://localhost:3000/images/${id}/480.webp`,
    `http://localhost:3000/images/${id}/960.webp`,
    `http://localhost:3000/images/${id}/1600.webp`,
  ]);
  expect(
    await query(
      e2eDatabaseUrl,
      `select width, height, format from images where id = '${id}'`,
    ),
  ).toEqual([{ width: 1000, height: 2000, format: "jpeg" }]);
  const responses = await Promise.all(
    ["480", "960", "1600"].map((width) =>
      fetch(`${baseURL}/images/${id}/${width}.webp`),
    ),
  );
  for (const response of responses) {
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("vary")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
  }
  const bodies = await Promise.all(
    responses.map(async (response) =>
      Buffer.from(await response.arrayBuffer()),
    ),
  );
  expect(photo.includes("Private camera")).toBe(true);
  for (const body of bodies) {
    expect(body.toString("latin1", 8, 12)).toBe("WEBP");
    expect(body.includes("Private")).toBe(false);
    expect(body.includes("EXIF")).toBe(false);
  }
});

test("nothing but the three sizes can be reached", async ({ baseURL }) => {
  const { id } = await importImage(await plainImage().jpeg().toBuffer());
  expect(await readdir(join(e2eImagesDirectory, id))).toContain("original");
  const absent = crypto.randomUUID();

  const paths = [
    `/images/${id}/original`,
    `/images/${id}/original.webp`,
    `/images/${id}/481.webp`,
    `/images/${id}/480`,
    `/images/${id}/480.jpeg`,
    `/images/${id}`,
    `/images/${absent}/480.webp`,
    "/images/photo/480.webp",
    `/images/..%2F${id}/480.webp`,
    `/images/${absent}%2F..%2F${id}/480.webp`,
    `/images/${id}/..%2F${id}%2F480.webp`,
    `/images/${id}/original%00.webp`,
    `/images/${id}/..%2F..%2F..%2Fetc%2Fpasswd`,
    "/images/..%2f..%2f..%2fetc%2fpasswd",
    `/images/%2e%2e%2f${id}/480.webp`,
  ];
  const statuses = await Promise.all(
    paths.map((path) => rawStatus(`${baseURL}`, path)),
  );

  expect(statuses).toEqual(paths.map(() => 404));
  expect(await rawStatus(`${baseURL}`, `/images/${id}/../${id}/original`)).toBe(
    400,
  );
  expect(await rawStatus(`${baseURL}`, `/images/${id}/480.webp`)).toBe(200);
});

for (const [screen, size] of [
  [400, 480],
  [900, 960],
  [1500, 1600],
] as const) {
  test(`a browser ${screen} px wide shows the ${size} px size`, async ({
    page,
  }) => {
    const { id } = await importImage(await plainImage().jpeg().toBuffer());
    await page.setViewportSize({ width: screen, height: 800 });
    await page.goto("/");
    await page.setContent(
      renderToStaticMarkup(
        createElement(ResponsiveImage, {
          image: { id, width: 2000, height: 1000 },
          alt: "The terrace",
          sizes: "100vw",
        }),
      ),
    );
    const image = page.getByRole("img", { name: "The terrace" });

    await expect
      .poll(() =>
        image.evaluate((img: HTMLImageElement) => ({
          path: new URL(img.currentSrc).pathname,
          loaded: img.complete && img.naturalWidth > 0,
        })),
      )
      .toEqual({ path: `/images/${id}/${size}.webp`, loaded: true });
  });
}

test("a refused file gives its reason and no URL", async () => {
  const { code, output, id } = await importImage("not an image");

  expect(code).toBe(1);
  expect(output).toContain(
    "Ce fichier n'est pas accepté : envoyez une image JPEG, PNG ou WebP.",
  );
  expect(id).toBe("");
});

test("an import the database refuses fails and gives no URL", async () => {
  const { code, output, id } = await importImage(
    await plainImage().jpeg().toBuffer(),
    { DB_URL: databaseUrl("postgres") },
  );

  expect(code).toBe(1);
  expect(output).toContain("images.import_command_failed");
  expect(id).toBe("");
});

function rawStatus(baseURL: string, path: string) {
  const { hostname, port } = new URL(baseURL);
  return new Promise<number | undefined>((resolve, reject) => {
    request({ hostname, port, path }, (response) => {
      response.resume();
      resolve(response.statusCode);
    })
      .on("error", reject)
      .end();
  });
}
