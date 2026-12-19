import {
  Armchair,
  Bike,
  BookOpen,
  Box,
  Camera,
  Cpu,
  Disc3,
  Hammer,
  Layers,
  Music,
  Package,
  Palette,
  Printer,
  Utensils,
  Wine,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export const COLLECTION_ICONS: Record<string, { label: string; Icon: LucideIcon }> = {
  Package: { label: 'Oggetti', Icon: Package },
  Layers: { label: 'Filamenti', Icon: Layers },
  Disc3: { label: 'Vinili', Icon: Disc3 },
  BookOpen: { label: 'Libri', Icon: BookOpen },
  Music: { label: 'Musica', Icon: Music },
  Printer: { label: 'Stampa 3D', Icon: Printer },
  Cpu: { label: 'Elettronica', Icon: Cpu },
  Wrench: { label: 'Attrezzi', Icon: Wrench },
  Hammer: { label: 'Fai da te', Icon: Hammer },
  Camera: { label: 'Foto / Video', Icon: Camera },
  Armchair: { label: 'Arredo', Icon: Armchair },
  Utensils: { label: 'Cucina', Icon: Utensils },
  Wine: { label: 'Cantina', Icon: Wine },
  Palette: { label: 'Arte', Icon: Palette },
  Bike: { label: 'Sport', Icon: Bike },
  Box: { label: 'Scatole', Icon: Box },
};

export function CollectionIcon({ name, className = 'w-4 h-4' }: { name: string; className?: string }) {
  const entry = COLLECTION_ICONS[name] || COLLECTION_ICONS.Package;
  const Icon = entry.Icon;
  return <Icon className={className} />;
}
