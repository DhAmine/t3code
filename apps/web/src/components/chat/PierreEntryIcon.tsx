import { FileIcon, FolderIcon } from "lucide-react";
import { memo } from "react";

import { MATERIAL_GENERIC_FILE_ICON } from "../../materialFileIcons";
import { ensurePierreIconSprite, resolvePierreIconForEntry } from "../../pierre-icons";
import { cn } from "~/lib/utils";

// Every icon references the one shared sprite. The first icon to mount adds it, before paint.
function attachPierreIconSprite(node: SVGSVGElement | null) {
  if (node) ensurePierreIconSprite(node.ownerDocument);
}

export const PierreEntryIcon = memo(function PierreEntryIcon(props: {
  pathValue: string;
  kind: "file" | "directory";
  mimeType?: string | undefined;
  theme: "light" | "dark";
  className?: string;
}) {
  const icon = resolvePierreIconForEntry(props.pathValue, props.kind, props.mimeType);

  if (!icon) {
    return props.kind === "directory" ? (
      <FolderIcon className={cn("size-4 text-icon-muted", props.className)} />
    ) : (
      <FileIcon className={cn("size-4 text-icon-muted", props.className)} />
    );
  }

  // Types without a dedicated icon share one generic file glyph rather than Pierre's tinted ones.
  const iconName = icon.name.startsWith("t3-file-icon") ? icon.name : MATERIAL_GENERIC_FILE_ICON;
  return (
    <svg
      ref={attachPierreIconSprite}
      aria-hidden="true"
      data-pierre-icon={iconName}
      data-icon-token={icon.token}
      className={cn("size-4 shrink-0", props.className)}
      viewBox="0 0 16 16"
    >
      <use href={`#${iconName}`} />
    </svg>
  );
});
