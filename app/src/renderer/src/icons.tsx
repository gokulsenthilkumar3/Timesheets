import { Archive, ArchiveRestore, ArrowRight, Bell, BookOpenCheck, Calendar, CalendarCheck, CalendarDays, CalendarPlus, CalendarRange, ChartNoAxesColumn, ChartPie, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, CircleUser, CircleCheckBig, Clock, Coffee, Command, Copy, Database, Download, Ellipsis, ExternalLink, FileText, Flag, Folder, FolderKanban, House, KeyRound, LayoutGrid,
  Layers, Link, List, ListChecks, ListFilter, ListTree, Lock, LogIn, LogOut, Merge, MessageSquare, Mic, Moon, Pencil, Pin, Play, Plus, Printer, RefreshCw, Repeat, Search, Settings, Shapes, SlidersHorizontal, Sparkles, Square, Star, Sun, Table2, Tag, Target, Timer, Trash2, TriangleAlert, Trophy, Undo2, Upload, Wrench, X, Zap, type LucideIcon } from 'lucide-react'

/** One icon family (Lucide, ISC licence). The names say what a thing is for, so an icon can be exchanged here for the whole app. */
const ICONS = {
  home: House, tasks: ListChecks, timesheet: CalendarDays, chart: ChartNoAxesColumn, book: BookOpenCheck, library: FolderKanban, cog: Settings, target: Target, trophy: Trophy, file: FileText, day: CalendarCheck, grid: LayoutGrid, table: Table2, list: List, calendar: Calendar, calPlus: CalendarPlus, range: CalendarRange, pie: ChartPie,
  folder: Folder, shapes: Shapes, tag: Tag, tool: Wrench, link: Link, open: ExternalLink, merge: Merge, archive: Archive, unarchive: ArchiveRestore,
  check: Check, done: CircleCheckBig, play: Play, stop: Square, plus: Plus, x: X, coffee: Coffee, star: Star, trash: Trash2, edit: Pencil, search: Search, clock: Clock, timer: Timer, copy: Copy, download: Download, upload: Upload, print: Printer, undo: Undo2, repeat: Repeat, switch: Zap, refresh: RefreshCw, right: ArrowRight, login: LogIn, logout: LogOut,
  chevL: ChevronLeft, chevR: ChevronRight, chevD: ChevronDown, more: Ellipsis, filter: ListFilter, view: SlidersHorizontal, subs: ListTree, flag: Flag, chat: MessageSquare, pin: Pin, layers: Layers, mic: Mic, alert: TriangleAlert, spark: Sparkles,
  cmd: Command, help: CircleHelp, sun: Sun, moon: Moon, lock: Lock, key: KeyRound, bell: Bell, database: Database, user: CircleUser
} satisfies Record<string, LucideIcon>
export type IconName = keyof typeof ICONS
export function Icon({ name, size = 16, fill = false }: { name: IconName | (string & {}); size?: number; fill?: boolean }) {
  const I = ICONS[name as IconName] ?? CircleHelp
  return <I className="icon" size={size} strokeWidth={size >= 17 ? 1.9 : 2.1} fill={fill ? 'currentColor' : 'none'} aria-hidden="true" />
}
/** The mark: a T made of calendar blocks. The same drawing is in build/make-icon.cjs. */
export const Logo = ({ size = 26 }: { size?: number }) => <svg className="logo" width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
  <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3f6df0" /><stop offset="1" stopColor="#1a3a9c" /></linearGradient></defs><rect width="512" height="512" rx="116" fill="url(#lg)" />
  <rect x="104" y="116" width="304" height="80" rx="26" fill="#fff" /><rect x="216" y="220" width="80" height="178" rx="26" fill="#fff" /><rect x="320" y="220" width="88" height="80" rx="26" fill="#7fe0ae" /></svg>
