import type { SVGProps } from "react";

import brandMark from "./brandMark.svg?raw";

const BRAND_MARK_INNER = brandMark
  .slice(brandMark.indexOf(">") + 1, brandMark.lastIndexOf("</svg>"))
  .replace(/>\s+</g, "><")
  .trim();

/** Fork: the four-petal logo mark of the brand bar (Figma 124:319), drawn in `currentColor`. */
export function BrandMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={20}
      height={20}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden={props["aria-label"] ? undefined : true}
      {...props}
      // Static SVG markup exported from the design file into this folder, never user input.
      dangerouslySetInnerHTML={{ __html: BRAND_MARK_INNER }}
    />
  );
}
