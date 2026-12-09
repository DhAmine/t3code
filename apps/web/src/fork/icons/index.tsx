// Fork icon set: forkIconsPlugin (./vitePlugin.ts) points bare `lucide-react` imports here.
// Names below replace Lucide glyphs with Synara's (./central SVGs, ./hugeicons); the rest stay
// stock. By-name lookups (saved project icons) keep stock Lucide so the main chunk stays small.

import { forwardRef, type ComponentType, type SVGProps } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";

import * as Huge from "./hugeicons";

// oxlint-disable-next-line eslint/no-restricted-imports -- a pass-through; call sites still get the rule
export * from "lucide-react";

const centralSources = import.meta.glob<string>("./central/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
});

interface CentralSvg {
  readonly inner: string;
  readonly filled: boolean;
}

function readCentralSvg(name: string): CentralSvg {
  const source = centralSources[`./central/${name}.svg`];
  if (source === undefined) {
    throw new Error(`fork icons: missing ./central/${name}.svg`);
  }
  const open = /<svg\b[^>]*>/.exec(source);
  const inner = source.slice(
    (open?.index ?? 0) + (open?.[0].length ?? 0),
    source.lastIndexOf("</svg>"),
  );
  return { inner, filled: /fill="currentColor"/.test(open?.[0] ?? "") };
}

// Lucide's props (`size`, `color`, `absoluteStrokeWidth`) mapped onto a plain SVG, so upstream
// call sites that size or tint an icon keep working with the replacement glyph.
function toSvgProps(name: string, props: LucideProps): SVGProps<SVGSVGElement> {
  const { size, color, absoluteStrokeWidth: _absolute, className, ...rest } = props;
  const dimension = size ?? 24;
  return {
    width: dimension,
    height: dimension,
    ...(color === undefined ? {} : { color }),
    className: ["lucide", `lucide-${name}`, className].filter(Boolean).join(" "),
    ...rest,
  };
}

function centralIcon(lucideName: string, svgName: string): LucideIcon {
  const svg = readCentralSvg(svgName);
  const Icon = forwardRef<SVGSVGElement, LucideProps>(function CentralIcon(props, ref) {
    const {
      strokeWidth: _strokeWidth,
      children: _children,
      ...svgProps
    } = toSvgProps(lucideName, props);
    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill={svg.filled ? "currentColor" : "none"}
        aria-hidden={props["aria-label"] ? undefined : true}
        {...svgProps}
        // Static SVG markup shipped in this folder, never user input.
        dangerouslySetInnerHTML={{ __html: svg.inner }}
      />
    );
  });
  Icon.displayName = lucideName;
  return Icon as LucideIcon;
}

function hugeIcon(lucideName: string, Glyph: ComponentType<SVGProps<SVGSVGElement>>): LucideIcon {
  const Icon = forwardRef<SVGSVGElement, LucideProps>(function HugeIcon(props, ref) {
    return <Glyph ref={ref} {...toSvgProps(lucideName, props)} />;
  });
  Icon.displayName = lucideName;
  return Icon as LucideIcon;
}

// Overrides. Each Lucide name is exported both bare and with the `Icon` suffix, like Lucide.
const BotIcon = centralIcon("bot", "robot-3");
const CalendarIcon = centralIcon("calendar", "calendar-1");
const CircleArrowUpIcon = centralIcon("circle-arrow-up", "arrow-up-circle");
const CodeIcon = centralIcon("code", "code");
const EraserIcon = centralIcon("eraser", "eraser");
const FileDiffIcon = centralIcon("file-diff", "difference-modified");
const FileTextIcon = centralIcon("file-text", "page-text");
const GaugeIcon = centralIcon("gauge", "gauge");
const GlobeIcon = centralIcon("globe", "globe");
const GripVerticalIcon = centralIcon("grip-vertical", "dot-grid-2x3");
const LayersIcon = centralIcon("layers", "layers-three");
const LinkIcon = centralIcon("link", "chain-link-3");
const ListFilterIcon = centralIcon("list-filter", "filter-2");
const MessageSquareIcon = centralIcon("message-square", "bubble-text");
const MicIcon = centralIcon("mic", "microphone");
const PanelLeftIcon = centralIcon("panel-left", "sidebar-simple-left-wide");
const PanelRightIcon = centralIcon("panel-right", "sidebar-simple-right-wide");
const PauseIcon = centralIcon("pause", "pause-fill");
const PencilIcon = centralIcon("pencil", "pencil");
const PinIcon = centralIcon("pin", "pin");
const PlayIcon = centralIcon("play", "play-fill");
const SearchIcon = centralIcon("search", "magnifying-glass");
const ServerIcon = centralIcon("server", "server");
const SettingsIcon = centralIcon("settings", "settings-gear-4");
const SquarePenIcon = centralIcon("square-pen", "compose-pencil");
const TagIcon = centralIcon("tag", "tag");
const Trash2Icon = centralIcon("trash-2", "trash-can");
const UserIcon = centralIcon("user", "user");
const UsersIcon = centralIcon("users", "user-group");
const WorkflowIcon = centralIcon("workflow", "agents");
const WrenchIcon = centralIcon("wrench", "hammer");
const ZapIcon = centralIcon("zap", "zap");

const ClockIcon = hugeIcon("clock", Huge.ClockHour7Icon);
const CopyIcon = hugeIcon("copy", Huge.Copy01MirroredIcon);
const ClipboardCopyIcon = hugeIcon("clipboard-copy", Huge.Copy01MirroredIcon);
const EllipsisIcon = hugeIcon("ellipsis", Huge.MoreHorizontalIcon);
const ExternalLinkIcon = hugeIcon("external-link", Huge.LinkSquare02Icon);
const SquareArrowOutUpRightIcon = hugeIcon("square-arrow-out-up-right", Huge.LinkSquare02Icon);
const FolderIcon = hugeIcon("folder", Huge.FolderClosedIcon);
const FolderClosedIcon = hugeIcon("folder-closed", Huge.FolderClosedIcon);
const FolderPlusIcon = hugeIcon("folder-plus", Huge.FolderAddIcon);
const GitBranchIcon = hugeIcon("git-branch", Huge.WorkflowCircle05Icon);
const GitForkIcon = hugeIcon("git-fork", Huge.WorkflowCircle05Icon);
const ImageIcon = hugeIcon("image", Huge.Image01Icon);
const KeyRoundIcon = hugeIcon("key-round", Huge.Key01Icon);
const LockIcon = hugeIcon("lock", Huge.SquareLock02Icon);
const SendIcon = hugeIcon("send", Huge.ArrowUp02Icon);
const SlidersHorizontalIcon = hugeIcon("sliders-horizontal", Huge.SlidersHorizontalIcon);
const TerminalIcon = hugeIcon("terminal", Huge.SquareTerminalIcon);

export {
  BotIcon as Bot,
  BotIcon,
  CalendarIcon as Calendar,
  CalendarIcon,
  CircleArrowUpIcon as CircleArrowUp,
  CircleArrowUpIcon,
  ClipboardCopyIcon as ClipboardCopy,
  ClipboardCopyIcon,
  ClockIcon as Clock,
  ClockIcon,
  CodeIcon as Code,
  CodeIcon,
  CopyIcon as Copy,
  CopyIcon,
  EllipsisIcon as Ellipsis,
  EllipsisIcon,
  EraserIcon as Eraser,
  EraserIcon,
  ExternalLinkIcon as ExternalLink,
  ExternalLinkIcon,
  FileDiffIcon as FileDiff,
  FileDiffIcon,
  FileTextIcon as FileText,
  FileTextIcon,
  FolderClosedIcon as FolderClosed,
  FolderClosedIcon,
  FolderIcon as Folder,
  FolderIcon,
  FolderPlusIcon as FolderPlus,
  FolderPlusIcon,
  GaugeIcon as Gauge,
  GaugeIcon,
  GitBranchIcon as GitBranch,
  GitBranchIcon,
  GitForkIcon as GitFork,
  GitForkIcon,
  GlobeIcon as Globe,
  GlobeIcon,
  GripVerticalIcon as GripVertical,
  GripVerticalIcon,
  ImageIcon as Image,
  ImageIcon,
  KeyRoundIcon as KeyRound,
  KeyRoundIcon,
  LayersIcon as Layers,
  LayersIcon,
  LinkIcon as Link,
  LinkIcon,
  ListFilterIcon as ListFilter,
  ListFilterIcon,
  LockIcon as Lock,
  LockIcon,
  MessageSquareIcon as MessageSquare,
  MessageSquareIcon,
  MicIcon as Mic,
  MicIcon,
  PanelLeftIcon as PanelLeft,
  PanelLeftIcon,
  PanelRightIcon as PanelRight,
  PanelRightIcon,
  PauseIcon as Pause,
  PauseIcon,
  PencilIcon as Pencil,
  PencilIcon,
  PinIcon as Pin,
  PinIcon,
  PlayIcon as Play,
  PlayIcon,
  SearchIcon as Search,
  SearchIcon,
  SendIcon as Send,
  SendIcon,
  ServerIcon as Server,
  ServerIcon,
  SettingsIcon as Settings,
  SettingsIcon,
  SlidersHorizontalIcon as SlidersHorizontal,
  SlidersHorizontalIcon,
  SquareArrowOutUpRightIcon as SquareArrowOutUpRight,
  SquareArrowOutUpRightIcon,
  SquarePenIcon as SquarePen,
  SquarePenIcon,
  TagIcon as Tag,
  TagIcon,
  TerminalIcon as Terminal,
  TerminalIcon,
  Trash2Icon as Trash2,
  Trash2Icon,
  UserIcon as User,
  UserIcon,
  UsersIcon as Users,
  UsersIcon,
  WorkflowIcon as Workflow,
  WorkflowIcon,
  WrenchIcon as Wrench,
  WrenchIcon,
  ZapIcon as Zap,
  ZapIcon,
};
