import type { ComponentProps } from "react";
import { Ionicons } from "@expo/vector-icons";

type IconName = ComponentProps<typeof Ionicons>["name"];

/**
 * Bottom-tab icon. Without `tabBarIcon`, React Navigation draws a grey placeholder triangle on every tab, which
 * is what the pilot iPhone showed. The focused tab gets the filled glyph; the colour comes from the navigator, so
 * active/inactive tints stay consistent.
 */
export function tabIcon(outline: IconName, filled: IconName) {
  return function TabBarIcon({ focused, color, size }: { focused: boolean; color: string; size: number }) {
    return <Ionicons name={focused ? filled : outline} size={size} color={color} />;
  };
}

export const TAB_ICONS = {
  timer: tabIcon("time-outline", "time"),
  jobs: tabIcon("briefcase-outline", "briefcase"),
  bids: tabIcon("document-text-outline", "document-text"),
  agro: tabIcon("leaf-outline", "leaf"),
  more: tabIcon("ellipsis-horizontal-circle-outline", "ellipsis-horizontal-circle"),
  settings: tabIcon("settings-outline", "settings"),
  dashboard: tabIcon("grid-outline", "grid"),
  disputes: tabIcon("scale-outline", "scale"),
  labor: tabIcon("stopwatch-outline", "stopwatch"),
  users: tabIcon("people-outline", "people"),
  contractors: tabIcon("construct-outline", "construct"),
  trust: tabIcon("shield-checkmark-outline", "shield-checkmark"),
  reputation: tabIcon("star-outline", "star"),
} as const;
