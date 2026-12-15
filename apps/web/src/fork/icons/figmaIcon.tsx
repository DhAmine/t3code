import { forwardRef } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";

function toKebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([a-zA-Z])([0-9])/g, "$1-$2")
    .toLowerCase();
}

// A design glyph wearing Lucide's API: `size`, `color` and className keep working at call
// sites, and the `lucide-<name>` class stays so CSS and tests that target it still match.
export function figmaIcon(lucideName: string, source: string): LucideIcon {
  const open = /<svg\b[^>]*>/.exec(source);
  // Whitespace between tags would become text nodes and leak into the host's textContent.
  const inner = source
    .slice((open?.index ?? 0) + (open?.[0].length ?? 0), source.lastIndexOf("</svg>"))
    .replace(/>\s+</g, "><")
    .trim();
  const iconClass = `lucide lucide-${toKebab(lucideName)}`;
  const Icon = forwardRef<SVGSVGElement, LucideProps>(function FigmaIcon(props, ref) {
    const {
      size = 24,
      color,
      className,
      strokeWidth: _strokeWidth,
      absoluteStrokeWidth: _absoluteStrokeWidth,
      children: _children,
      ...rest
    } = props;
    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        data-fork-icon=""
        aria-hidden={rest["aria-label"] ? undefined : true}
        {...(color === undefined ? {} : { color })}
        className={className ? `${iconClass} ${className}` : iconClass}
        {...rest}
        // Static SVG markup exported from the design file into this folder, never user input.
        dangerouslySetInnerHTML={{ __html: inner }}
      />
    );
  });
  Icon.displayName = lucideName;
  return Icon as LucideIcon;
}
