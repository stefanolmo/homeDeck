import type {
  AssetWarranty,
  BootstrapResponse,
  CatalogLookupKind,
  CatalogLookupResult,
  CustomCollection,
  DimoraDatabase,
  FloorPlan,
  HouseDocument,
  HouseSettings,
  InventoryItem,
  Maintainer,
  MaintenanceLog,
  MaintenanceTask,
  Room,
  StorageContainer,
  StorageStats,
  AuthStatusResponse,
  ContractCategory,
  ContractFrequency,
  ContractPaymentLog,
  ContractStatus,
  HomeSystem,
  HomeSystemMapRow,
  HomeSystemPhoto,
  HomeSystemType,
  HouseContract,
  NotificationConfigPublic,
  NotificationStatusResponse,
  UserPublic,
  UserRole,
  VaultAccountCategory,
  VaultEntryPublic,
  VaultSecretPayload,
  VaultStatusResponse,
  Vehicle,
  VehicleDeadline,
  VehicleDeadlineCategory,
  VehicleFuelType,
  VehicleLog,
} from '../types';

// In-memory only session token (never persisted in localStorage/sessionStorage)
let memoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function setUnauthorizedHandler(cb: (() => void) | null): void {
  onUnauthorizedCallback = cb;
}

async function request<T>(url: string, options?: RequestInit & { skipAuthRedirect?: boolean }): Promise<T> {
  const headers = new Headers(options?.headers || {});
  headers.set('X-Requested-With', 'HomeDeck');
  if (!(options?.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const res = await fetch(url, {
    ...options,
    credentials: 'same-origin',
    headers,
  });
  if (res.status === 401 && !options?.skipAuthRedirect) {
    memoryToken = null;
    onUnauthorizedCallback?.();
  }
  if (!res.ok) {
    let message = `Errore HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) message = String(data.error);
    } catch {
      // ignore parse failure
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  // Auth
  authStatus: () => request<AuthStatusResponse>('/api/auth/status', { skipAuthRedirect: true }),
  authSetup: async (payload: { name: string; lastName?: string; email: string; password: string }) => {
    const data = await request<{ token: string; user: UserPublic }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    });
    setAuthToken(data.token);
    return data;
  },
  authLogin: async (payload: { email: string; password: string }) => {
    const data = await request<{ token: string; user: UserPublic }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    });
    setAuthToken(data.token);
    return data;
  },
  authLogout: async () => {
    try {
      await request<{ ok: boolean }>('/api/auth/logout', { method: 'POST', skipAuthRedirect: true });
    } finally {
      setAuthToken(null);
    }
  },
  authForgotPassword: (payload: { email: string }) =>
    request<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    }),
  authResetPassword: (payload: { token: string; newPassword: string }) =>
    request<{ ok: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    }),
  updateMyProfile: (payload: { name: string; lastName?: string }) =>
    request<{ user: UserPublic }>('/api/auth/profile', { method: 'PUT', body: JSON.stringify(payload) }),
  changeMyPassword: (payload: { currentPassword: string; newPassword: string }) =>
    request<{ ok: boolean; token?: string }>('/api/auth/change-password', { method: 'POST', body: JSON.stringify(payload) }),

  // Users
  listUsers: () => request<{ users: UserPublic[] }>('/api/users'),
  createUser: (payload: { name: string; lastName?: string; email: string; password: string; role: UserRole }) =>
    request<{ user: UserPublic }>('/api/users', { method: 'POST', body: JSON.stringify(payload) }),
  updateUser: (id: string, payload: { name?: string; lastName?: string; email?: string; role?: UserRole; password?: string }) =>
    request<{ user: UserPublic }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteUser: (id: string) =>
    request<{ ok: boolean }>(`/api/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  bootstrap: () => request<BootstrapResponse>('/api/bootstrap'),

  updateSettings: (payload: HouseSettings) =>
    request<HouseSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  uploadHeroImage: (formData: FormData) =>
    request<{ settings: HouseSettings; storage: StorageStats }>('/api/settings/hero-image', {
      method: 'POST',
      body: formData,
    }),
  resetHeroImage: () =>
    request<{ settings: HouseSettings; storage: StorageStats }>('/api/settings/hero-image', {
      method: 'DELETE',
    }),

  // Floor plans
  createFloorPlan: (formData: FormData) =>
    request<{ floorPlan: FloorPlan; storage: StorageStats }>('/api/floor-plans', {
      method: 'POST',
      body: formData,
    }),
  replaceFloorPlanImage: (id: string, formData: FormData) =>
    request<{ floorPlan: FloorPlan; storage: StorageStats }>(`/api/floor-plans/${encodeURIComponent(id)}/image`, {
      method: 'POST',
      body: formData,
    }),
  deleteFloorPlan: (id: string, moveRoomsTo?: string) => {
    const qs = moveRoomsTo ? `?moveRoomsTo=${encodeURIComponent(moveRoomsTo)}` : '';
    return request<{ ok: boolean; storage: StorageStats }>(`/api/floor-plans/${encodeURIComponent(id)}${qs}`, {
      method: 'DELETE',
    });
  },

  // Rooms
  createRoom: (payload: Omit<Room, 'id'>) =>
    request<Room>('/api/rooms', { method: 'POST', body: JSON.stringify(payload) }),
  updateRoom: (id: string, payload: Partial<Room>) =>
    request<Room>(`/api/rooms/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteRoom: (id: string) =>
    request<{ ok: boolean }>(`/api/rooms/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Storage containers (armadi, librerie, mensole, scaffali, box)
  createStorageContainer: (payload: Omit<StorageContainer, 'id' | 'createdAt'>) =>
    request<StorageContainer>('/api/storage-containers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateStorageContainer: (id: string, payload: Partial<Omit<StorageContainer, 'id' | 'createdAt'>>) =>
    request<StorageContainer>(`/api/storage-containers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteStorageContainer: (id: string) =>
    request<{ ok: boolean; storage?: StorageStats }>(`/api/storage-containers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  uploadStorageContainerImage: (id: string, formData: FormData) =>
    request<{ container: StorageContainer; storage: StorageStats }>(
      `/api/storage-containers/${encodeURIComponent(id)}/image`,
      { method: 'POST', body: formData },
    ),
  deleteStorageContainerImage: (id: string) =>
    request<{ container: StorageContainer; storage: StorageStats }>(
      `/api/storage-containers/${encodeURIComponent(id)}/image`,
      { method: 'DELETE' },
    ),

  // Collections
  createCollection: (payload: Omit<CustomCollection, 'id' | 'slug' | 'createdAt'>) =>
    request<CustomCollection>('/api/collections', { method: 'POST', body: JSON.stringify(payload) }),
  updateCollection: (id: string, payload: Partial<Omit<CustomCollection, 'id' | 'slug' | 'createdAt'>>) =>
    request<CustomCollection>(`/api/collections/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteCollection: (id: string) =>
    request<{ ok: boolean; storage?: StorageStats }>(`/api/collections/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  uploadCollectionCover: (id: string, formData: FormData) =>
    request<{ collection: CustomCollection; storage: StorageStats }>(
      `/api/collections/${encodeURIComponent(id)}/cover`,
      { method: 'POST', body: formData },
    ),
  deleteCollectionCover: (id: string) =>
    request<{ collection: CustomCollection; storage: StorageStats }>(
      `/api/collections/${encodeURIComponent(id)}/cover`,
      { method: 'DELETE' },
    ),

  // Inventory items
  createItem: (payload: Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt'>) =>
    request<InventoryItem>('/api/items', { method: 'POST', body: JSON.stringify(payload) }),
  updateItem: (
    id: string,
    payload: Partial<Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt' | 'imageUrl'>> & {
      imageUrl?: string | null;
    },
  ) =>
    request<InventoryItem>(`/api/items/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteItem: (id: string) =>
    request<{ ok: boolean }>(`/api/items/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  uploadItemImage: (id: string, formData: FormData) =>
    request<InventoryItem>(`/api/items/${encodeURIComponent(id)}/image`, {
      method: 'POST',
      body: formData,
    }),
  deleteItemImage: (id: string) =>
    request<InventoryItem>(`/api/items/${encodeURIComponent(id)}/image`, {
      method: 'DELETE',
    }),

  // Keyless barcode & text catalog lookup (Open Library + MusicBrainz)
  lookupBarcode: (code: string, kind: CatalogLookupKind = 'auto') =>
    request<{ barcode: string; results: CatalogLookupResult[] }>(
      `/api/lookup/barcode/${encodeURIComponent(code)}?kind=${encodeURIComponent(kind)}`,
    ),
  lookupSearch: (query: string, kind: 'book' | 'music') =>
    request<{ results: CatalogLookupResult[] }>(
      `/api/lookup/search?kind=${encodeURIComponent(kind)}&q=${encodeURIComponent(query)}`,
    ),
  saveCatalogCover: (coverUrl: string) =>
    request<{ imageUrl: string | null }>('/api/lookup/save-cover', {
      method: 'POST',
      body: JSON.stringify({ coverUrl }),
    }),

  // Assets & Warranties
  createAsset: (payload: Omit<AssetWarranty, 'id' | 'createdAt'>) =>
    request<AssetWarranty>('/api/assets', { method: 'POST', body: JSON.stringify(payload) }),
  updateAsset: (id: string, payload: Partial<Omit<AssetWarranty, 'id' | 'createdAt'>>) =>
    request<AssetWarranty>(`/api/assets/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteAsset: (id: string) =>
    request<{ ok: boolean }>(`/api/assets/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Maintenance
  createTask: (payload: Omit<MaintenanceTask, 'id' | 'createdAt'>) =>
    request<MaintenanceTask>('/api/maintenance', { method: 'POST', body: JSON.stringify(payload) }),
  updateTask: (
    id: string,
    payload: Partial<
      Omit<MaintenanceTask, 'id' | 'createdAt' | 'systemId' | 'assetId' | 'roomId' | 'maintainerId'>
    > & {
      systemId?: string | null;
      assetId?: string | null;
      roomId?: string | null;
      maintainerId?: string | null;
    },
  ) =>
    request<MaintenanceTask>(`/api/maintenance/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  completeTask: (id: string, payload: { completedDate?: string; costEur?: number; maintainerName?: string; notes?: string }) =>
    request<{ task: MaintenanceTask; log: MaintenanceLog }>(`/api/maintenance/${encodeURIComponent(id)}/complete`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteTask: (id: string) =>
    request<{ ok: boolean }>(`/api/maintenance/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Maintainers
  createMaintainer: (payload: Omit<Maintainer, 'id' | 'createdAt'>) =>
    request<Maintainer>('/api/maintainers', { method: 'POST', body: JSON.stringify(payload) }),
  updateMaintainer: (id: string, payload: Partial<Omit<Maintainer, 'id' | 'createdAt'>>) =>
    request<Maintainer>(`/api/maintainers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteMaintainer: (id: string) =>
    request<{ ok: boolean }>(`/api/maintainers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Documents
  uploadDocument: (formData: FormData) =>
    request<{ document: HouseDocument; storage: StorageStats }>('/api/documents', {
      method: 'POST',
      body: formData,
    }),
  deleteDocument: (id: string) =>
    request<{ ok: boolean; storage: StorageStats }>(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Backup
  exportBackup: async (): Promise<void> => {
    const headers = new Headers({ 'X-Requested-With': 'HomeDeck' });
    if (memoryToken) headers.set('Authorization', `Bearer ${memoryToken}`);
    const res = await fetch('/api/backup/export', { credentials: 'same-origin', headers });
    if (!res.ok) throw new Error('Impossibile esportare il backup');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const now = new Date();
    const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    a.download = `home-deck-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  importBackup: (data: DimoraDatabase) =>
    request<BootstrapResponse>('/api/backup/import', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  exportFullBackup: async (): Promise<void> => {
    const headers = new Headers({ 'X-Requested-With': 'HomeDeck' });
    if (memoryToken) headers.set('Authorization', `Bearer ${memoryToken}`);
    const res = await fetch('/api/backup/export-full', { credentials: 'same-origin', headers });
    if (!res.ok) {
      let msg = 'Impossibile creare il backup completo';
      try {
        const data = await res.json();
        if (data?.error) msg = String(data.error);
      } catch {
        // ignore parse failure
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const now = new Date();
    const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    a.download = `home-deck-backup-completo-${dateStamp}.tar.gz`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  importFullBackup: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    const data = await request<{
      ok: boolean;
      restoredUploads: number;
      restoredUsers: boolean;
      restoredNotifications: boolean;
      reloginRequired: boolean;
      token?: string;
      storage: StorageStats;
    }>('/api/backup/import-full', {
      method: 'POST',
      body: formData,
    });
    if (data.reloginRequired) {
      setAuthToken(null);
    } else if (data.token) {
      setAuthToken(data.token);
    }
    return data;
  },
  restoreInitialBackup: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<{
      ok: boolean;
      hasUsers: boolean;
      restoredUploads: number;
      restoredUsers: boolean;
      restoredNotifications: boolean;
      message: string;
    }>('/api/backup/restore-initial', {
      method: 'POST',
      body: formData,
      skipAuthRedirect: true,
    });
  },

  // Vehicles
  createVehicle: (payload: {
    name?: string;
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
    notes?: string;
    initialInsuranceExpiryDate?: string;
    initialInsuranceProvider?: string;
    initialInsurancePolicyNumber?: string;
    initialRevisionDate?: string;
    initialServiceDate?: string;
    initialTaxDate?: string;
  }) => request<Vehicle>('/api/vehicles', { method: 'POST', body: JSON.stringify(payload) }),
  updateVehicle: (
    id: string,
    payload: Partial<{
      name: string;
      brand: string;
      model: string;
      plate: string;
      year: number;
      fuel: VehicleFuelType;
      color: string;
      vin: string;
      odometerKm: number;
      purchaseDate: string;
      ownerUserId: string;
      ownerName: string;
      notes: string;
    }>,
  ) =>
    request<Vehicle>(`/api/vehicles/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteVehicle: (id: string) =>
    request<{ ok: boolean; storage: StorageStats }>(`/api/vehicles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  uploadVehicleImage: (id: string, formData: FormData) =>
    request<{ vehicle: Vehicle; storage: StorageStats }>(
      `/api/vehicles/${encodeURIComponent(id)}/image`,
      { method: 'POST', body: formData },
    ),
  deleteVehicleImage: (id: string) =>
    request<{ vehicle: Vehicle; storage: StorageStats }>(
      `/api/vehicles/${encodeURIComponent(id)}/image`,
      { method: 'DELETE' },
    ),
  createVehicleDeadline: (vehicleId: string, payload: Omit<VehicleDeadline, 'id'>) =>
    request<{ vehicle: Vehicle; deadline: VehicleDeadline }>(
      `/api/vehicles/${encodeURIComponent(vehicleId)}/deadlines`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  updateVehicleDeadline: (
    vehicleId: string,
    deadlineId: string,
    payload: Partial<Omit<VehicleDeadline, 'id'>>,
  ) =>
    request<{ vehicle: Vehicle; deadline: VehicleDeadline }>(
      `/api/vehicles/${encodeURIComponent(vehicleId)}/deadlines/${encodeURIComponent(deadlineId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),
  deleteVehicleDeadline: (vehicleId: string, deadlineId: string) =>
    request<{ vehicle: Vehicle }>(
      `/api/vehicles/${encodeURIComponent(vehicleId)}/deadlines/${encodeURIComponent(deadlineId)}`,
      { method: 'DELETE' },
    ),
  completeVehicleDeadline: (
    vehicleId: string,
    deadlineId: string,
    payload: {
      completedDate?: string;
      odometerKm?: number;
      costEur?: number;
      provider?: string;
      notes?: string;
    },
  ) =>
    request<{ vehicle: Vehicle; log: VehicleLog }>(
      `/api/vehicles/${encodeURIComponent(vehicleId)}/deadlines/${encodeURIComponent(deadlineId)}/complete`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  createVehicleLog: (
    vehicleId: string,
    payload: {
      category: VehicleDeadlineCategory;
      title: string;
      completedDate: string;
      odometerKm?: number;
      costEur?: number;
      provider?: string;
      notes?: string;
    },
  ) =>
    request<{ vehicle: Vehicle; log: VehicleLog }>(
      `/api/vehicles/${encodeURIComponent(vehicleId)}/logs`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  deleteVehicleLog: (vehicleId: string, logId: string) =>
    request<{ vehicle: Vehicle }>(
      `/api/vehicles/${encodeURIComponent(vehicleId)}/logs/${encodeURIComponent(logId)}`,
      { method: 'DELETE' },
    ),

  // Home Systems (Impianti)
  createSystem: (payload: {
    name: string;
    type: HomeSystemType;
    summary?: string;
    installDate?: string;
    installerId?: string;
    roomIds?: string[];
    assetIds?: string[];
    documentIds?: string[];
    emergencyInfo?: string;
    keySpecs?: Record<string, string>;
    notes?: string;
  }) => request<HomeSystem>('/api/systems', { method: 'POST', body: JSON.stringify(payload) }),
  updateSystem: (
    id: string,
    payload: Partial<{
      name: string;
      type: HomeSystemType;
      summary: string;
      installDate: string;
      installerId: string;
      roomIds: string[];
      assetIds: string[];
      documentIds: string[];
      emergencyInfo: string;
      keySpecs: Record<string, string>;
      notes: string;
    }>,
  ) =>
    request<HomeSystem>(`/api/systems/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteSystem: (id: string) =>
    request<{ ok: boolean; storage: StorageStats }>(`/api/systems/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  createSystemMapRow: (systemId: string, payload: Omit<HomeSystemMapRow, 'id'>) =>
    request<{ system: HomeSystem; row: HomeSystemMapRow }>(
      `/api/systems/${encodeURIComponent(systemId)}/map-rows`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  updateSystemMapRow: (
    systemId: string,
    rowId: string,
    payload: Partial<Omit<HomeSystemMapRow, 'id'>>,
  ) =>
    request<{ system: HomeSystem; row: HomeSystemMapRow }>(
      `/api/systems/${encodeURIComponent(systemId)}/map-rows/${encodeURIComponent(rowId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),
  deleteSystemMapRow: (systemId: string, rowId: string) =>
    request<{ system: HomeSystem }>(
      `/api/systems/${encodeURIComponent(systemId)}/map-rows/${encodeURIComponent(rowId)}`,
      { method: 'DELETE' },
    ),
  uploadSystemPhoto: (systemId: string, formData: FormData) =>
    request<{ system: HomeSystem; photo: HomeSystemPhoto; storage: StorageStats }>(
      `/api/systems/${encodeURIComponent(systemId)}/photos`,
      { method: 'POST', body: formData },
    ),
  deleteSystemPhoto: (systemId: string, photoId: string) =>
    request<{ system: HomeSystem; storage: StorageStats }>(
      `/api/systems/${encodeURIComponent(systemId)}/photos/${encodeURIComponent(photoId)}`,
      { method: 'DELETE' },
    ),

  // Contracts & Utilities (Contratti e utenze)
  createContract: (payload: {
    name: string;
    category: ContractCategory;
    provider: string;
    planName?: string;
    contractCode?: string;
    meterCode?: string;
    ownerUserId?: string;
    ownerName?: string;
    status?: ContractStatus;
    amountEur?: number;
    frequency: ContractFrequency;
    paymentMethod?: string;
    startDate?: string;
    nextDueDate?: string;
    renewalDate?: string;
    noticeDays?: number;
    supportPhone?: string;
    supportEmail?: string;
    portalUrl?: string;
    documentIds?: string[];
    notes?: string;
  }) => request<HouseContract>('/api/contracts', { method: 'POST', body: JSON.stringify(payload) }),
  updateContract: (
    id: string,
    payload: Partial<{
      name: string;
      category: ContractCategory;
      provider: string;
      planName: string;
      contractCode: string;
      meterCode: string;
      ownerUserId: string;
      ownerName: string;
      status: ContractStatus;
      amountEur: number;
      frequency: ContractFrequency;
      paymentMethod: string;
      startDate: string;
      nextDueDate: string;
      renewalDate: string;
      noticeDays: number;
      supportPhone: string;
      supportEmail: string;
      portalUrl: string;
      documentIds: string[];
      notes: string;
    }>,
  ) =>
    request<HouseContract>(`/api/contracts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteContract: (id: string) =>
    request<{ ok: boolean }>(`/api/contracts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createContractPayment: (
    contractId: string,
    payload: {
      date: string;
      amountEur: number;
      reference?: string;
      notes?: string;
      advanceNextDueDate?: boolean;
    },
  ) =>
    request<{ contract: HouseContract; payment: ContractPaymentLog }>(
      `/api/contracts/${encodeURIComponent(contractId)}/payments`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  deleteContractPayment: (contractId: string, paymentId: string) =>
    request<{ contract: HouseContract }>(
      `/api/contracts/${encodeURIComponent(contractId)}/payments/${encodeURIComponent(paymentId)}`,
      { method: 'DELETE' },
    ),

  // Notifications (Admin only)
  getNotifications: () => request<NotificationStatusResponse>('/api/notifications'),
  updateNotifications: (payload: {
    enabled?: boolean;
    preset?: 'gmail' | 'custom';
    smtpHost?: string;
    smtpPort?: number;
    smtpSecure?: boolean;
    smtpUser?: string;
    smtpPass?: string;
    clearPassword?: boolean;
    senderName?: string;
    recipientUserIds?: string[];
    sendHour?: number;
    includeMaintenance?: boolean;
    maintenanceDaysAhead?: number;
    includeWarranties?: boolean;
    warrantyDaysAhead?: number;
    includeVehicles?: boolean;
    vehicleDaysAhead?: number;
    includeContracts?: boolean;
    contractDaysAhead?: number;
  }) =>
    request<{ config: NotificationConfigPublic; preview: NotificationStatusResponse['preview'] }>(
      '/api/notifications',
      { method: 'PUT', body: JSON.stringify(payload) },
    ),
  sendTestNotification: () =>
    request<{ ok: boolean; sentTo: string }>('/api/notifications/test', { method: 'POST' }),
  sendDigestNow: () =>
    request<{ ok: boolean; sentTo: string[]; totalItems: number; skipped?: string }>(
      '/api/notifications/send-now',
      { method: 'POST' },
    ),

  // Encrypted Device Accounts Vault (Admin only)
  vaultStatus: () => request<VaultStatusResponse>('/api/vault/status'),
  vaultSetup: (masterPassword: string) =>
    request<{ ok: boolean; unlocked: boolean; expiresAt: number }>('/api/vault/setup', {
      method: 'POST',
      body: JSON.stringify({ masterPassword }),
    }),
  vaultUnlock: (masterPassword: string) =>
    request<{ ok: boolean; unlocked: boolean; expiresAt: number }>('/api/vault/unlock', {
      method: 'POST',
      body: JSON.stringify({ masterPassword }),
    }),
  vaultLock: () =>
    request<{ ok: boolean; unlocked: boolean; expiresAt: null }>('/api/vault/lock', {
      method: 'POST',
    }),
  vaultChangeMasterPassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean; expiresAt: number }>('/api/vault/change-master-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  createVaultEntry: (payload: {
    title: string;
    category: VaultAccountCategory;
    systemId?: string;
    roomId?: string;
    hostOrUrl?: string;
    username?: string;
    ssid?: string;
    wifiSecurity?: 'WPA' | 'WEP' | 'nopass';
    password?: string;
    pin?: string;
    secretNotes?: string;
  }) =>
    request<{ entry: VaultEntryPublic }>('/api/vault/entries', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateVaultEntry: (
    id: string,
    payload: {
      title?: string;
      category?: VaultAccountCategory;
      systemId?: string | null;
      roomId?: string | null;
      hostOrUrl?: string | null;
      username?: string | null;
      ssid?: string | null;
      wifiSecurity?: 'WPA' | 'WEP' | 'nopass';
      password?: string;
      clearPassword?: boolean;
      pin?: string;
      clearPin?: boolean;
      secretNotes?: string;
      clearSecretNotes?: boolean;
    },
  ) =>
    request<{ entry: VaultEntryPublic }>(`/api/vault/entries/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  revealVaultEntry: (id: string) =>
    request<{ entry: VaultEntryPublic; secrets: VaultSecretPayload; expiresAt: number }>(
      `/api/vault/entries/${encodeURIComponent(id)}/reveal`,
      { method: 'POST' },
    ),
  deleteVaultEntry: (id: string) =>
    request<{ ok: boolean }>(`/api/vault/entries/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};
