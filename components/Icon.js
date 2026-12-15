'use client';
import {
  LayoutDashboard, ClipboardList, FileHeart, Route, Pill, FlaskConical, Scan, Wallet, ChartColumn, BookOpenText, Gauge,
  Search, Library, LibraryBig, Upload, Network, ListTree, TestTube, Ruler, ListChecks, GitCompareArrows, Boxes, Activity, BookMarked,
  Tablets, Stethoscope, Hospital, Building2, HeartPulse, Syringe, Receipt, Waypoints, IdCard, UserRound, MapPin, Map, Cable,
  Users, Layers, ShieldCheck, SlidersHorizontal, PanelsTopLeft, GraduationCap, LifeBuoy, ScrollText, Circle, Folder, Database,
  Settings, FileText, Bed, Ambulance, Baby, Microscope, Bone, Brain, Eye, HandHeart, Calendar, Clipboard, Package, Truck,
  MessageCircle, Sparkles, Info, Headset, MonitorSmartphone, Ticket, CloudUpload, GitMerge,
  Bug, ScanLine, ScanSearch, Droplets, NotebookPen, ClipboardPlus, LogOut, HeartHandshake, BellRing, ChartLine, FileSignature, PenLine, Droplet, Utensils, Scale, BadgeCheck, Scissors, CalendarClock, ShieldPlus, FileStack, Lock,
} from 'lucide-react';

// Ikon yang boleh dipilih untuk menu (nama disimpan di database)
export const ICONS = {
  LayoutDashboard, ClipboardList, FileHeart, Route, Pill, FlaskConical, Scan, Wallet, ChartColumn, BookOpenText, Gauge,
  Search, Library, LibraryBig, Upload, Network, ListTree, TestTube, Ruler, ListChecks, GitCompareArrows, Boxes, Activity, BookMarked,
  Tablets, Stethoscope, Hospital, Building2, HeartPulse, Syringe, Receipt, Waypoints, IdCard, UserRound, MapPin, Map, Cable,
  Users, Layers, ShieldCheck, SlidersHorizontal, PanelsTopLeft, GraduationCap, LifeBuoy, ScrollText, Circle, Folder, Database,
  Settings, FileText, Bed, Ambulance, Baby, Microscope, Bone, Brain, Eye, HandHeart, Calendar, Clipboard, Package, Truck,
  MessageCircle, Sparkles, Info, Headset,
  MonitorSmartphone, Ticket, CloudUpload, GitMerge,
  Bug, ScanLine, ScanSearch, Droplets, NotebookPen, ClipboardPlus, LogOut, HeartHandshake, BellRing, ChartLine, FileSignature, PenLine, Droplet, Utensils, Scale, BadgeCheck, Scissors, CalendarClock,
  ShieldPlus, FileStack, Lock,
};
export const ICON_NAMES = Object.keys(ICONS).sort();

export default function Icon({ name, size = 17, ...rest }) {
  const C = ICONS[name] || Circle;
  return <C size={size} aria-hidden="true" {...rest} />;
}
