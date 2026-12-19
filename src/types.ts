export type FieldType = 'text' | 'number' | 'date' | 'select' | 'boolean' | 'url';

export interface CustomField {
  id: string;
  key: string;
  label: string;
  type: FieldType;
  unit?: string;
  options?: string[];
  required?: boolean;
  showInTable?: boolean;
}

export interface FloorPlan {
  id: string;
  name: string;
  level: string;
  imageUrl: string;
  isUploadedFile?: boolean;
  notes?: string;
  createdAt: string;
}

export interface Room {
  id: string;
  floorPlanId: string;
  name: string;
  type: string;
  areaSqm?: number;
  floor: string;
  pinX: number | null; // 0-100 percentage
  pinY: number | null; // 0-100 percentage
  notes?: string;
}

export interface CustomCollection {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string;
  coverImageUrl?: string;
  fields: CustomField[];
  createdAt: string;
}

export type StorageContainerType =
  | 'Armadio'
  | 'Libreria'
  | 'Scaffale'
  | 'Mensola'
  | 'Cassettiera'
  | 'Box / Scatola'
  | 'Credenza'
  | 'Ripostiglio'
  | 'Altro';

export interface StorageContainer {
  id: string;
  name: string;
  type: StorageContainerType;
  roomId?: string;
  parentContainerId?: string;
  imageUrl?: string;
  dimensions?: string;
  notes?: string;
  createdAt: string;
}

export interface InventoryItem {
  id: string;
  collectionId: string;
  name: string;
  roomId?: string;
  storageContainerId?: string;
  storagePosition?: string;
  quantity: number;
  valueEur?: number;
  purchaseDate?: string;
  notes?: string;
  imageUrl?: string;
  documentIds?: string[];
  fields: Record<string, string | number | boolean>;
  createdAt: string;
  updatedAt: string;
}

export type AssetCategory =
  | 'Elettrodomestico'
  | 'Impianto'
  | 'Climatizzazione'
  | 'Elettronica'
  | 'Laboratorio'
  | 'Esterno';

export interface AssetWarranty {
  id: string;
  name: string;
  category: AssetCategory;
  brand: string;
  model: string;
  serialNumber?: string;
  roomId?: string;
  purchaseDate: string;
  warrantyMonths: number;
  purchasePriceEur?: number;
  vendor?: string;
  maintainerId?: string;
  documentIds?: string[];
  notes?: string;
  createdAt: string;
}

export type MaintenanceFrequency =
  | 'una-tantum'
  | 'mensile'
  | 'trimestrale'
  | 'semestrale'
  | 'annuale'
  | 'biennale';

export interface MaintenanceTask {
  id: string;
  title: string;
  description?: string;
  frequency: MaintenanceFrequency;
  nextDueDate: string; // YYYY-MM-DD
  lastCompletedDate?: string;
  assetId?: string;
  roomId?: string;
  maintainerId?: string;
  estimatedCostEur?: number;
  priority: 'bassa' | 'media' | 'alta';
  createdAt: string;
}

export interface MaintenanceLog {
  id: string;
  taskId: string;
  taskTitle: string;
  completedDate: string;
  costEur?: number;
  maintainerName?: string;
  notes?: string;
}

export interface Maintainer {
  id: string;
  companyName: string;
  contactName?: string;
  specialty: string;
  phone?: string;
  email?: string;
  address?: string;
  vatNumber?: string;
  callOutNotes?: string;
  notes?: string;
  createdAt: string;
}

export type DocumentCategory =
  | 'Manuale istruzioni'
  | 'Garanzia e ricevuta'
  | 'Impianto e certificazione'
  | 'Casa e catasto'
  | 'Planimetria'
  | 'Contratto e assicurazione';

export interface HouseDocument {
  id: string;
  title: string;
  category: DocumentCategory;
  fileName: string; // stored filename inside uploads dir
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  roomId?: string;
  assetId?: string;
  itemId?: string;
  uploadedAt: string;
  notes?: string;
}

export type UserRole = 'admin' | 'member';

export interface UserPublic {
  id: string;
  name: string;
  lastName?: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface AuthStatusResponse {
  needsSetup: boolean;
  authenticated: boolean;
  user: UserPublic | null;
}

export interface HouseSettings {
  houseName: string;
  address: string;
  ownerName: string;
  ownerIds?: string[];
  warningDaysAhead: number;
  currency: string;
  heroImageUrl?: string;
}

export interface DimoraDatabase {
  version: number;
  settings: HouseSettings;
  floorPlans: FloorPlan[];
  rooms: Room[];
  storageContainers: StorageContainer[];
  collections: CustomCollection[];
  items: InventoryItem[];
  assets: AssetWarranty[];
  maintenanceTasks: MaintenanceTask[];
  maintenanceLogs: MaintenanceLog[];
  maintainers: Maintainer[];
  documents: HouseDocument[];
}

export interface StorageStats {
  dataDir: string;
  dbSizeBytes: number;
  uploadsCount: number;
  uploadsSizeBytes: number;
}

export interface BootstrapResponse {
  db: DimoraDatabase;
  storage: StorageStats;
  users?: UserPublic[];
}
