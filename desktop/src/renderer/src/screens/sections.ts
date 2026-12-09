import {
  CalendarDays,
  Clock,
  Info,
  ListChecks,
  Radar,
  Radio,
  Settings as SettingsIcon,
  Sun,
  Thermometer,
  TriangleAlert,
  type LucideIcon
} from 'lucide-react'

export type Section =
  | 'newscastPrep'
  | 'live'
  | 'current'
  | 'today'
  | 'hourly'
  | 'sevenDay'
  | 'radar'
  | 'alerts'
  | 'settings'
  | 'about'

export const SECTIONS: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: 'newscastPrep', label: 'Newscast Prep', icon: ListChecks },
  { id: 'live', label: 'Live', icon: Radio },
  { id: 'current', label: 'Current', icon: Thermometer },
  { id: 'today', label: 'Today', icon: Sun },
  { id: 'hourly', label: 'Hourly', icon: Clock },
  { id: 'sevenDay', label: '7-Day', icon: CalendarDays },
  { id: 'radar', label: 'Radar', icon: Radar },
  { id: 'alerts', label: 'Alerts', icon: TriangleAlert },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
  { id: 'about', label: 'About', icon: Info }
]

export function sectionLabel(section: Section): string {
  return SECTIONS.find((entry) => entry.id === section)?.label ?? ''
}
