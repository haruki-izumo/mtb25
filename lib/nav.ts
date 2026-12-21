import type { LucideIcon } from "lucide-react";
import {
  Calendar,
  CalendarDays,
  ClipboardList,
  ListTodo,
  Bookmark,
  FolderKanban,
  Home,
  MessageSquare,
  Settings,
  Users,
  UserRound,
  Briefcase,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
  disabled?: boolean;
};

export const PRIMARY_NAV: NavItem[] = [
  { href: "/", label: "Home", icon: Home },
  { href: "/meetings", label: "Meetings", icon: CalendarDays },
  { href: "/availability", label: "Availability", icon: Calendar },
  { href: "/interviews", label: "Interview", icon: Briefcase },
  { href: "/applications", label: "Application", icon: ClipboardList },
  { href: "/job-postings", label: "Jobs", icon: Bookmark },
  { href: "/follow-ups", label: "Follow-ups", icon: ListTodo },
  { href: "/projects", label: "Projects", icon: FolderKanban },
];

export const SECONDARY_NAV: NavItem[] = [
  { href: "/profiles", label: "Profile", icon: UserRound },
  { href: "/chat", label: "Chat", icon: MessageSquare },
  { href: "/team", label: "My Team", icon: Users },
];

export const SETTINGS_NAV: NavItem = {
  href: "/settings",
  label: "Settings",
  icon: Settings,
};
