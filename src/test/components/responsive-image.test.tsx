import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, expectTypeOf, test } from "vitest";
import {
  ResponsiveImage,
  type ResponsiveImageProps,
} from "@/components/responsive-image";

const id = "019b6a52-0000-7000-8000-000000000000";

describe("ResponsiveImage", () => {
  test("offers the three sizes with the alternative text it is given", () => {
    const html = renderToStaticMarkup(
      <ResponsiveImage
        alt="The terrace in the evening"
        image={{ id, width: 4000, height: 3000 }}
        sizes="50vw"
      />,
    );

    expect(html).toContain(
      `srcSet="/images/${id}/480.webp 480w, /images/${id}/960.webp 960w, /images/${id}/1600.webp 1600w"`,
    );
    expect(html).toContain(`src="/images/${id}/1600.webp"`);
    expect(html).toContain('alt="The terrace in the evening"');
    expect(html).toContain('sizes="50vw"');
    expect(html).toMatch(/height="3000".*width="4000"/);
  });

  test("announces a small image at its real width, once", () => {
    const html = renderToStaticMarkup(
      <ResponsiveImage
        alt="A cup"
        image={{ id, width: 600, height: 300 }}
        sizes="100vw"
      />,
    );

    expect(html).toContain(
      `srcSet="/images/${id}/480.webp 480w, /images/${id}/960.webp 600w"`,
    );
  });

  test("does not compile without an alternative text", () => {
    expectTypeOf<ResponsiveImageProps["alt"]>().toEqualTypeOf<string>();
  });
});
