export {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  Database,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GitBranch,
  GripVertical,
  Inbox,
  KeyRound,
  Layers,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  RotateCcw,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Tags,
  Trash2,
  Workflow,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-preact';

export function ActopusMark({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.85"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="8.5" r="4.5" />
      <circle cx="10.4" cy="8.2" r="0.7" fill="currentColor" stroke="none" />
      <circle cx="13.6" cy="8.2" r="0.7" fill="currentColor" stroke="none" />
      <path d="M8.5 12.2c-1.4 1.8-2.6 3.5-2.1 5.6" />
      <path d="M10.4 13c-.5 2-.9 4.1-.2 6.2" />
      <path d="M12 13v6.5" />
      <path d="M13.6 13c.5 2 .9 4.1.2 6.2" />
      <path d="M15.5 12.2c1.4 1.8 2.6 3.5 2.1 5.6" />
    </svg>
  );
}
