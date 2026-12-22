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

export type CatalogLookupKind = 'auto' | 'book' | 'music';

export interface CatalogLookupResult {
  id: string;
  kind: 'book' | 'music';
  source: 'Open Library' | 'MusicBrainz';
  title: string;
  subtitle?: string;
  author?: string;
  publisher?: string;
  year?: string;
  pages?: number;
  format?: string;
  genre?: string;
  barcode?: string;
  catalogNumber?: string;
  country?: string;
  trackCount?: number;
  coverUrl?: string;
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

export type MaintenanceType = 'ordinaria' | 'straordinaria';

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
  maintenanceType?: MaintenanceType;
  frequency: MaintenanceFrequency;
  nextDueDate: string; // YYYY-MM-DD
  lastCompletedDate?: string;
  systemId?: string;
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
  maintenanceType?: MaintenanceType;
  systemId?: string;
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

export type VehicleFuelType =
  | 'Benzina'
  | 'Diesel'
  | 'Ibrida'
  | 'Ibrida plug-in'
  | 'Elettrica'
  | 'GPL'
  | 'Metano'
  | 'Altro';

export type VehicleDeadlineCategory =
  | 'Tagliando'
  | 'Revisione'
  | 'Assicurazione'
  | 'Bollo'
  | 'Pneumatici'
  | 'Cinghia / Distribuzione'
  | 'Batteria'
  | 'Altro';

export interface VehicleDeadline {
  id: string;
  category: VehicleDeadlineCategory;
  title: string;
  dueDate?: string; // YYYY-MM-DD
  dueKm?: number;
  frequencyMonths?: number; // e.g., 12 annual, 24 biennial, undefined/0 one-off
  lastDoneDate?: string;
  costEur?: number;
  provider?: string;
  policyNumber?: string;
  notes?: string;
}

export interface VehicleLog {
  id: string;
  deadlineId?: string;
  category: VehicleDeadlineCategory;
  title: string;
  completedDate: string; // YYYY-MM-DD
  odometerKm?: number;
  costEur?: number;
  provider?: string;
  notes?: string;
}

export interface Vehicle {
  id: string;
  name: string;
  brand: string;
  model: string;
  plate: string;
  year?: number;
  fuel?: VehicleFuelType;
  color?: string;
  vin?: string;
  odometerKm?: number;
  purchaseDate?: string;
  ownerUserId?: string;
  ownerName?: string;
  imageUrl?: string;
  notes?: string;
  deadlines: VehicleDeadline[];
  logs: VehicleLog[];
  createdAt: string;
  updatedAt: string;
}

export type HomeSystemType =
  | 'Elettrico'
  | 'Idraulico'
  | 'Pavimento radiante'
  | 'Fotovoltaico'
  | 'Riscaldamento / Clima'
  | 'Rete e domotica'
  | 'Sicurezza / Allarme'
  | 'Altro';

export interface HomeSystemMapRow {
  id: string;
  code?: string;
  label: string;
  roomId?: string;
  zone?: string;
  spec?: string;
  notes?: string;
}

export interface HomeSystemPhoto {
  id: string;
  title: string;
  imageUrl: string;
  roomId?: string;
  takenDate?: string; // YYYY-MM-DD
  notes?: string;
}

export interface HomeSystem {
  id: string;
  name: string;
  type: HomeSystemType;
  summary?: string;
  installDate?: string; // YYYY-MM-DD
  installerId?: string;
  roomIds?: string[];
  assetIds?: string[];
  documentIds?: string[];
  emergencyInfo?: string;
  keySpecs: Record<string, string>;
  mapRows: HomeSystemMapRow[];
  photos: HomeSystemPhoto[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type ContractCategory =
  | 'Luce'
  | 'Gas'
  | 'Acqua'
  | 'Internet / Fibra'
  | 'Assicurazione casa'
  | 'Mutuo / Finanziamento'
  | 'Tasse'
  | 'Condominio'
  | 'Abbonamento casa'
  | 'Altro';

export type ContractFrequency =
  | 'mensile'
  | 'bimestrale'
  | 'trimestrale'
  | 'semestrale'
  | 'annuale'
  | 'una-tantum';

export type ContractStatus = 'attivo' | 'sospeso' | 'cessato';

export interface ContractPaymentLog {
  id: string;
  date: string; // YYYY-MM-DD
  amountEur: number;
  reference?: string;
  notes?: string;
}

export interface HouseContract {
  id: string;
  name: string;
  category: ContractCategory;
  provider: string;
  planName?: string;
  contractCode?: string;
  meterCode?: string; // POD / PDR / codice utente
  ownerUserId?: string;
  ownerName?: string;
  status: ContractStatus;
  amountEur?: number;
  frequency: ContractFrequency;
  paymentMethod?: string; // descriptive only (SDD, PagoPA, F24...)
  startDate?: string;
  nextDueDate?: string;
  renewalDate?: string;
  noticeDays?: number;
  supportPhone?: string;
  supportEmail?: string;
  portalUrl?: string;
  documentIds?: string[];
  payments: ContractPaymentLog[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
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
  passwordResetEnabled?: boolean;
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
  vehicles: Vehicle[];
  systems: HomeSystem[];
  contracts: HouseContract[];
}

export interface StorageStats {
  dataDir: string;
  dbSizeBytes: number;
  uploadsCount: number;
  uploadsSizeBytes: number;
  vaultExists?: boolean;
  vaultSizeBytes?: number;
}

export interface BootstrapResponse {
  db: DimoraDatabase;
  storage: StorageStats;
  users?: UserPublic[];
}

export type VaultAccountCategory =
  | 'Router / Gateway'
  | 'Switch / AP'
  | 'Wi-Fi'
  | 'Inverter / FV'
  | 'Pompa di calore / Caldaia'
  | 'Domotica / Hub'
  | 'Allarme / Telecamere'
  | 'Account cloud / App'
  | 'Altro';

export interface VaultEntryPublic {
  id: string;
  title: string;
  category: VaultAccountCategory;
  systemId?: string;
  roomId?: string;
  hostOrUrl?: string;
  username?: string;
  ssid?: string;
  wifiSecurity?: 'WPA' | 'WEP' | 'nopass';
  hasPassword: boolean;
  hasPin: boolean;
  hasSecretNotes: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VaultSecretPayload {
  password?: string;
  pin?: string;
  secretNotes?: string;
}

export interface VaultStatusResponse {
  initialized: boolean;
  unlocked: boolean;
  expiresAt: number | null;
  entryCount: number;
  entries: VaultEntryPublic[];
}

export interface NotificationConfigPublic {
  enabled: boolean;
  preset: 'gmail' | 'custom';
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  hasPassword: boolean;
  senderName: string;
  recipientUserIds: string[];
  sendHour: number;
  includeMaintenance: boolean;
  maintenanceDaysAhead: number;
  includeWarranties: boolean;
  warrantyDaysAhead: number;
  includeVehicles?: boolean;
  vehicleDaysAhead?: number;
  includeContracts?: boolean;
  contractDaysAhead?: number;
  lastDigestDate?: string;
  lastSentAt?: string;
  lastSentStatus?: 'ok' | 'error';
  lastSentMessage?: string;
}

export interface NotificationDigestSummary {
  overdueMaintenanceCount: number;
  upcomingMaintenanceCount: number;
  expiringWarrantiesCount: number;
  expiringVehiclesCount?: number;
  expiringContractsCount?: number;
  totalItems: number;
}

export interface NotificationStatusResponse {
  config: NotificationConfigPublic;
  preview: NotificationDigestSummary;
}

