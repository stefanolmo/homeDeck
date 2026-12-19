import type {
  AssetWarranty,
  BootstrapResponse,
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
  StorageStats,
} from '../types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: options?.body instanceof FormData
      ? options.headers
      : { 'Content-Type': 'application/json', ...(options?.headers || {}) },
  });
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
  bootstrap: () => request<BootstrapResponse>('/api/bootstrap'),

  updateSettings: (payload: HouseSettings) =>
    request<HouseSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(payload) }),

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
  deleteFloorPlan: (id: string) =>
    request<{ ok: boolean; storage: StorageStats }>(`/api/floor-plans/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Rooms
  createRoom: (payload: Omit<Room, 'id'>) =>
    request<Room>('/api/rooms', { method: 'POST', body: JSON.stringify(payload) }),
  updateRoom: (id: string, payload: Partial<Room>) =>
    request<Room>(`/api/rooms/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteRoom: (id: string) =>
    request<{ ok: boolean }>(`/api/rooms/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Collections
  createCollection: (payload: Omit<CustomCollection, 'id' | 'slug' | 'createdAt'>) =>
    request<CustomCollection>('/api/collections', { method: 'POST', body: JSON.stringify(payload) }),
  updateCollection: (id: string, payload: Partial<Omit<CustomCollection, 'id' | 'slug' | 'createdAt'>>) =>
    request<CustomCollection>(`/api/collections/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteCollection: (id: string) =>
    request<{ ok: boolean }>(`/api/collections/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Inventory items
  createItem: (payload: Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt'>) =>
    request<InventoryItem>('/api/items', { method: 'POST', body: JSON.stringify(payload) }),
  updateItem: (id: string, payload: Partial<Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt'>>) =>
    request<InventoryItem>(`/api/items/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteItem: (id: string) =>
    request<{ ok: boolean }>(`/api/items/${encodeURIComponent(id)}`, { method: 'DELETE' }),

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
  updateTask: (id: string, payload: Partial<Omit<MaintenanceTask, 'id' | 'createdAt'>>) =>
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
  importBackup: (data: DimoraDatabase) =>
    request<BootstrapResponse>('/api/backup/import', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};
