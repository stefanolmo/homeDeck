import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import type {
  AssetWarranty,
  DimoraDatabase,
  MaintenanceTask,
  NotificationConfigPublic,
  NotificationDigestSummary,
} from '../src/types.ts';
import type { AuthStore } from './auth.ts';

export interface StoredNotificationConfig {
  enabled: boolean;
  preset: 'gmail' | 'custom';
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  senderName: string;
  recipientUserIds: string[];
  sendHour: number; // 0-23 local server hour
  includeMaintenance: boolean;
  maintenanceDaysAhead: number;
  includeWarranties: boolean;
  warrantyDaysAhead: number;
  includeVehicles?: boolean;
  vehicleDaysAhead?: number;
  includeContracts?: boolean;
  contractDaysAhead?: number;
  lastDigestDate?: string; // YYYY-MM-DD
  lastSentAt?: string;
  lastSentStatus?: 'ok' | 'error';
  lastSentMessage?: string;
}

const DEFAULT_CONFIG: StoredNotificationConfig = {
  enabled: false,
  preset: 'gmail',
  smtpHost: 'smtp.gmail.com',
  smtpPort: 465,
  smtpSecure: true,
  smtpUser: '',
  smtpPass: '',
  senderName: 'Home Deck',
  recipientUserIds: [],
  sendHour: 8,
  includeMaintenance: true,
  maintenanceDaysAhead: 14,
  includeWarranties: true,
  warrantyDaysAhead: 45,
  includeVehicles: true,
  vehicleDaysAhead: 30,
  includeContracts: true,
  contractDaysAhead: 30,
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n<>"]/g, ' ').trim().slice(0, 80);
}

function todayLocalISO(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysBetweenISO(fromISO: string, toISO: string): number {
  const [fy, fm, fd] = fromISO.split('-').map(Number);
  const [ty, tm, td] = toISO.split('-').map(Number);
  const a = Date.UTC(fy, (fm || 1) - 1, fd || 1);
  const b = Date.UTC(ty, (tm || 1) - 1, td || 1);
  return Math.round((b - a) / 86_400_000);
}

function formatDateIT(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function addMonthsISO(isoDate: string, months: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const totalMonths = year * 12 + monthIdx + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIdx = ((totalMonths % 12) + 12) % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonthIdx + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);
  return `${targetYear}-${String(targetMonthIdx + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export interface DigestDetails {
  summary: NotificationDigestSummary;
  overdueTasks: Array<{ task: MaintenanceTask; daysLeft: number }>;
  upcomingTasks: Array<{ task: MaintenanceTask; daysLeft: number }>;
  expiringAssets: Array<{ asset: AssetWarranty; expiryDate: string; daysLeft: number }>;
  vehicleAlerts: Array<{
    vehicleLabel: string;
    plate: string;
    title: string;
    category: string;
    dueDate: string;
    daysLeft: number;
  }>;
  contractAlerts: Array<{
    name: string;
    provider: string;
    category: string;
    kind: string;
    dueDate: string;
    daysLeft: number;
  }>;
}

export function buildDigestDetails(
  db: DimoraDatabase,
  config: Pick<
    StoredNotificationConfig,
    | 'includeMaintenance'
    | 'maintenanceDaysAhead'
    | 'includeWarranties'
    | 'warrantyDaysAhead'
    | 'includeVehicles'
    | 'vehicleDaysAhead'
    | 'includeContracts'
    | 'contractDaysAhead'
  >,
  now = new Date(),
): DigestDetails {
  const today = todayLocalISO(now);
  const overdueTasks: Array<{ task: MaintenanceTask; daysLeft: number }> = [];
  const upcomingTasks: Array<{ task: MaintenanceTask; daysLeft: number }> = [];
  const expiringAssets: Array<{ asset: AssetWarranty; expiryDate: string; daysLeft: number }> = [];
  const vehicleAlerts: DigestDetails['vehicleAlerts'] = [];
  const contractAlerts: DigestDetails['contractAlerts'] = [];

  if (config.includeMaintenance) {
    for (const task of db.maintenanceTasks) {
      if (task.frequency === 'una-tantum' && task.lastCompletedDate) continue;
      if (!task.nextDueDate || !/^\d{4}-\d{2}-\d{2}/.test(task.nextDueDate)) continue;
      const daysLeft = daysBetweenISO(today, task.nextDueDate.slice(0, 10));
      if (daysLeft < 0) {
        overdueTasks.push({ task, daysLeft });
      } else if (daysLeft <= config.maintenanceDaysAhead) {
        upcomingTasks.push({ task, daysLeft });
      }
    }
    overdueTasks.sort((a, b) => a.daysLeft - b.daysLeft);
    upcomingTasks.sort((a, b) => a.daysLeft - b.daysLeft);
  }

  if (config.includeWarranties) {
    for (const asset of db.assets) {
      if (!asset.purchaseDate || !/^\d{4}-\d{2}-\d{2}/.test(asset.purchaseDate)) continue;
      const expiryDate = addMonthsISO(asset.purchaseDate, asset.warrantyMonths || 24);
      const daysLeft = daysBetweenISO(today, expiryDate);
      if (daysLeft >= -7 && daysLeft <= config.warrantyDaysAhead) {
        expiringAssets.push({ asset, expiryDate, daysLeft });
      }
    }
    expiringAssets.sort((a, b) => a.daysLeft - b.daysLeft);
  }

  if (config.includeVehicles !== false) {
    const ahead = config.vehicleDaysAhead ?? 30;
    for (const vehicle of db.vehicles || []) {
      const label = vehicle.name || [vehicle.brand, vehicle.model].filter(Boolean).join(' ').trim();
      for (const dl of vehicle.deadlines || []) {
        if (!dl.dueDate || !/^\d{4}-\d{2}-\d{2}/.test(dl.dueDate)) continue;
        const daysLeft = daysBetweenISO(today, dl.dueDate.slice(0, 10));
        if (daysLeft <= ahead) {
          vehicleAlerts.push({
            vehicleLabel: label,
            plate: vehicle.plate,
            title: dl.title,
            category: dl.category,
            dueDate: dl.dueDate.slice(0, 10),
            daysLeft,
          });
        }
      }
    }
    vehicleAlerts.sort((a, b) => a.daysLeft - b.daysLeft);
  }

  if (config.includeContracts !== false) {
    const ahead = config.contractDaysAhead ?? 30;
    for (const c of db.contracts || []) {
      if (c.status !== 'attivo') continue;
      if (c.nextDueDate && /^\d{4}-\d{2}-\d{2}/.test(c.nextDueDate)) {
        const dueStr = c.nextDueDate.slice(0, 10);
        const daysLeft = daysBetweenISO(today, dueStr);
        if (daysLeft <= ahead) {
          contractAlerts.push({
            name: c.name,
            provider: c.provider,
            category: c.category,
            kind: 'Scadenza pagamento',
            dueDate: dueStr,
            daysLeft,
          });
        }
      }
      if (c.renewalDate && /^\d{4}-\d{2}-\d{2}/.test(c.renewalDate)) {
        const renStr = c.renewalDate.slice(0, 10);
        const renDaysLeft = daysBetweenISO(today, renStr);
        const noticeOffset = c.noticeDays && c.noticeDays > 0 ? c.noticeDays : 0;
        if (renDaysLeft >= -7 && renDaysLeft <= Math.max(ahead, noticeOffset)) {
          contractAlerts.push({
            name: c.name,
            provider: c.provider,
            category: c.category,
            kind: noticeOffset > 0 ? `Rinnovo (preavviso ${noticeOffset} gg)` : 'Rinnovo / fine vincolo',
            dueDate: renStr,
            daysLeft: renDaysLeft,
          });
        }
      }
    }
    contractAlerts.sort((a, b) => a.daysLeft - b.daysLeft);
  }

  const totalItems =
    overdueTasks.length +
    upcomingTasks.length +
    expiringAssets.length +
    vehicleAlerts.length +
    contractAlerts.length;
  return {
    summary: {
      overdueMaintenanceCount: overdueTasks.length,
      upcomingMaintenanceCount: upcomingTasks.length,
      expiringWarrantiesCount: expiringAssets.length,
      expiringVehiclesCount: vehicleAlerts.length,
      expiringContractsCount: contractAlerts.length,
      totalItems,
    },
    overdueTasks,
    upcomingTasks,
    expiringAssets,
    vehicleAlerts,
    contractAlerts,
  };
}

function renderDaysLabel(daysLeft: number): string {
  if (daysLeft < -1) return `Scaduta da ${Math.abs(daysLeft)} giorni`;
  if (daysLeft === -1) return 'Scaduta ieri';
  if (daysLeft === 0) return 'Scade oggi';
  if (daysLeft === 1) return 'Scade domani';
  return `Tra ${daysLeft} giorni`;
}

function formatDigestEmails(
  houseName: string,
  digest: DigestDetails,
): { subject: string; text: string; html: string } {
  const safeHouse = sanitizeHeaderValue(houseName) || 'Home Deck';
  const subject = `[${safeHouse}] Riepilogo scadenze (${digest.summary.totalItems})`;

  const textLines: string[] = [
    `${safeHouse} — Riepilogo scadenze`,
    '',
  ];

  const sectionsHtml: string[] = [];

  if (digest.overdueTasks.length > 0) {
    textLines.push('MANUTENZIONI SCADUTE');
    const items = digest.overdueTasks.map(({ task, daysLeft }) => {
      textLines.push(`- ${task.title} (${formatDateIT(task.nextDueDate)} · ${renderDaysLabel(daysLeft)})`);
      return `<li style="margin:6px 0;color:#1F1B16;"><strong>${escapeHtml(task.title)}</strong><br/><span style="color:#9E2A2B;font-size:12px;">${escapeHtml(formatDateIT(task.nextDueDate))} · ${escapeHtml(renderDaysLabel(daysLeft))}</span></li>`;
    });
    textLines.push('');
    sectionsHtml.push(
      `<h2 style="font-size:14px;color:#9E2A2B;margin:18px 0 8px;">Manutenzioni scadute (${digest.overdueTasks.length})</h2><ul style="margin:0;padding-left:18px;">${items.join('')}</ul>`,
    );
  }

  if (digest.upcomingTasks.length > 0) {
    textLines.push('MANUTENZIONI IN SCADENZA');
    const items = digest.upcomingTasks.map(({ task, daysLeft }) => {
      textLines.push(`- ${task.title} (${formatDateIT(task.nextDueDate)} · ${renderDaysLabel(daysLeft)})`);
      return `<li style="margin:6px 0;color:#1F1B16;"><strong>${escapeHtml(task.title)}</strong><br/><span style="color:#6B6257;font-size:12px;">${escapeHtml(formatDateIT(task.nextDueDate))} · ${escapeHtml(renderDaysLabel(daysLeft))}</span></li>`;
    });
    textLines.push('');
    sectionsHtml.push(
      `<h2 style="font-size:14px;color:#1F1B16;margin:18px 0 8px;">Manutenzioni in scadenza (${digest.upcomingTasks.length})</h2><ul style="margin:0;padding-left:18px;">${items.join('')}</ul>`,
    );
  }

  if (digest.expiringAssets.length > 0) {
    textLines.push('GARANZIE IN SCADENZA');
    const items = digest.expiringAssets.map(({ asset, expiryDate, daysLeft }) => {
      const label = [asset.name, asset.brand, asset.model].filter(Boolean).join(' · ');
      textLines.push(`- ${label} (${formatDateIT(expiryDate)} · ${renderDaysLabel(daysLeft)})`);
      return `<li style="margin:6px 0;color:#1F1B16;"><strong>${escapeHtml(label)}</strong><br/><span style="color:#6B6257;font-size:12px;">${escapeHtml(formatDateIT(expiryDate))} · ${escapeHtml(renderDaysLabel(daysLeft))}</span></li>`;
    });
    textLines.push('');
    sectionsHtml.push(
      `<h2 style="font-size:14px;color:#1F1B16;margin:18px 0 8px;">Garanzie in scadenza (${digest.expiringAssets.length})</h2><ul style="margin:0;padding-left:18px;">${items.join('')}</ul>`,
    );
  }

  if (digest.vehicleAlerts.length > 0) {
    textLines.push('SCADENZE AUTOMOBILI');
    const items = digest.vehicleAlerts.map((v) => {
      const label = `${v.vehicleLabel} (${v.plate}) — ${v.title}`;
      const color = v.daysLeft < 0 ? '#9E2A2B' : '#6B6257';
      textLines.push(`- ${label} (${formatDateIT(v.dueDate)} · ${renderDaysLabel(v.daysLeft)})`);
      return `<li style="margin:6px 0;color:#1F1B16;"><strong>${escapeHtml(label)}</strong><br/><span style="color:${color};font-size:12px;">${escapeHtml(v.category)} · ${escapeHtml(formatDateIT(v.dueDate))} · ${escapeHtml(renderDaysLabel(v.daysLeft))}</span></li>`;
    });
    textLines.push('');
    sectionsHtml.push(
      `<h2 style="font-size:14px;color:#1F1B16;margin:18px 0 8px;">Scadenze automobili (${digest.vehicleAlerts.length})</h2><ul style="margin:0;padding-left:18px;">${items.join('')}</ul>`,
    );
  }

  if (digest.contractAlerts.length > 0) {
    textLines.push('CONTRATTI, UTENZE E TASSE');
    const items = digest.contractAlerts.map((c) => {
      const label = `${c.name} — ${c.provider}`;
      const color = c.daysLeft < 0 ? '#9E2A2B' : '#6B6257';
      textLines.push(`- ${label}: ${c.kind} (${formatDateIT(c.dueDate)} · ${renderDaysLabel(c.daysLeft)})`);
      return `<li style="margin:6px 0;color:#1F1B16;"><strong>${escapeHtml(label)}</strong><br/><span style="color:${color};font-size:12px;">${escapeHtml(c.kind)} · ${escapeHtml(formatDateIT(c.dueDate))} · ${escapeHtml(renderDaysLabel(c.daysLeft))}</span></li>`;
    });
    textLines.push('');
    sectionsHtml.push(
      `<h2 style="font-size:14px;color:#1F1B16;margin:18px 0 8px;">Contratti, utenze e tasse (${digest.contractAlerts.length})</h2><ul style="margin:0;padding-left:18px;">${items.join('')}</ul>`,
    );
  }

  textLines.push('—', 'Inviato automaticamente dal tuo server Home Deck.');

  const html = `<!doctype html>
<html lang="it">
  <body style="margin:0;padding:24px;background:#F5F2EC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1F1B16;">
    <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E4DED4;border-radius:12px;overflow:hidden;">
      <div style="padding:20px 24px;background:#1F1B16;color:#FAF6F0;">
        <div style="font-size:12px;opacity:0.75;letter-spacing:0.04em;text-transform:uppercase;">Home Deck</div>
        <h1 style="margin:4px 0 0;font-size:20px;font-weight:600;">${escapeHtml(safeHouse)}</h1>
      </div>
      <div style="padding:20px 24px;">
        <p style="margin:0 0 8px;font-size:14px;color:#524A42;">Ecco le scadenze domestiche da tenere d’occhio:</p>
        ${sectionsHtml.join('')}
        <hr style="border:none;border-top:1px solid #EAE4DA;margin:24px 0 12px;" />
        <p style="margin:0;font-size:12px;color:#857B70;">Promemoria inviato dal tuo server Home Deck.</p>
      </div>
    </div>
  </body>
</html>`;

  return { subject, text: textLines.join('\n'), html };
}

export class NotificationStore {
  private readonly filePath: string;
  private config: StoredNotificationConfig;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'notifications.json');
    this.config = this.load();
  }

  private load(): StoredNotificationConfig {
    if (!fs.existsSync(this.filePath)) {
      return { ...DEFAULT_CONFIG };
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoredNotificationConfig>;
      return {
        ...DEFAULT_CONFIG,
        ...parsed,
        recipientUserIds: Array.isArray(parsed.recipientUserIds) ? parsed.recipientUserIds : [],
      };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  private save(): void {
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.config, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
    try {
      fs.chmodSync(this.filePath, 0o600);
    } catch {
      // ignore chmod errors on filesystems without POSIX perms
    }
  }

  getRaw(): StoredNotificationConfig {
    return this.config;
  }

  isSmtpConfigured(): boolean {
    return Boolean(this.config.smtpHost && this.config.smtpUser && this.config.smtpPass);
  }

  replaceConfigFromBackup(parsed: Partial<StoredNotificationConfig>): void {
    this.config = {
      ...DEFAULT_CONFIG,
      ...parsed,
      recipientUserIds: Array.isArray(parsed.recipientUserIds) ? parsed.recipientUserIds : [],
    };
    this.save();
  }

  toPublic(): NotificationConfigPublic {
    return {
      enabled: this.config.enabled,
      preset: this.config.preset,
      smtpHost: this.config.smtpHost,
      smtpPort: this.config.smtpPort,
      smtpSecure: this.config.smtpSecure,
      smtpUser: this.config.smtpUser,
      hasPassword: Boolean(this.config.smtpPass),
      senderName: this.config.senderName,
      recipientUserIds: this.config.recipientUserIds,
      sendHour: this.config.sendHour,
      includeMaintenance: this.config.includeMaintenance,
      maintenanceDaysAhead: this.config.maintenanceDaysAhead,
      includeWarranties: this.config.includeWarranties,
      warrantyDaysAhead: this.config.warrantyDaysAhead,
      includeVehicles: this.config.includeVehicles !== false,
      vehicleDaysAhead: this.config.vehicleDaysAhead ?? 30,
      includeContracts: this.config.includeContracts !== false,
      contractDaysAhead: this.config.contractDaysAhead ?? 30,
      lastDigestDate: this.config.lastDigestDate,
      lastSentAt: this.config.lastSentAt,
      lastSentStatus: this.config.lastSentStatus,
      lastSentMessage: this.config.lastSentMessage,
    };
  }

  update(patch: {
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
  }): StoredNotificationConfig {
    const next: StoredNotificationConfig = {
      ...this.config,
      enabled: patch.enabled ?? this.config.enabled,
      preset: patch.preset ?? this.config.preset,
      smtpHost: patch.smtpHost !== undefined ? patch.smtpHost.trim() : this.config.smtpHost,
      smtpPort: patch.smtpPort ?? this.config.smtpPort,
      smtpSecure: patch.smtpSecure ?? this.config.smtpSecure,
      smtpUser: patch.smtpUser !== undefined ? patch.smtpUser.trim() : this.config.smtpUser,
      senderName:
        patch.senderName !== undefined ? sanitizeHeaderValue(patch.senderName) || 'Home Deck' : this.config.senderName,
      recipientUserIds:
        patch.recipientUserIds !== undefined
          ? Array.from(new Set(patch.recipientUserIds))
          : this.config.recipientUserIds,
      sendHour: patch.sendHour ?? this.config.sendHour,
      includeMaintenance: patch.includeMaintenance ?? this.config.includeMaintenance,
      maintenanceDaysAhead: patch.maintenanceDaysAhead ?? this.config.maintenanceDaysAhead,
      includeWarranties: patch.includeWarranties ?? this.config.includeWarranties,
      warrantyDaysAhead: patch.warrantyDaysAhead ?? this.config.warrantyDaysAhead,
      includeVehicles: patch.includeVehicles ?? this.config.includeVehicles ?? true,
      vehicleDaysAhead: patch.vehicleDaysAhead ?? this.config.vehicleDaysAhead ?? 30,
      includeContracts: patch.includeContracts ?? this.config.includeContracts ?? true,
      contractDaysAhead: patch.contractDaysAhead ?? this.config.contractDaysAhead ?? 30,
    };

    if (patch.clearPassword) {
      next.smtpPass = '';
    } else if (patch.smtpPass && patch.smtpPass.trim()) {
      // Strip spaces so users can paste Google's "abcd efgh ijkl mnop" app password directly
      next.smtpPass = patch.preset === 'gmail' || next.smtpHost === 'smtp.gmail.com'
        ? patch.smtpPass.replace(/\s+/g, '')
        : patch.smtpPass;
    }

    this.config = next;
    this.save();
    return this.config;
  }

  removeDeletedUser(userId: string): void {
    const filtered = this.config.recipientUserIds.filter((id) => id !== userId);
    if (filtered.length !== this.config.recipientUserIds.length) {
      this.config.recipientUserIds = filtered;
      this.save();
    }
  }

  private recordResult(status: 'ok' | 'error', message: string, digestDate?: string): void {
    this.config.lastSentAt = new Date().toISOString();
    this.config.lastSentStatus = status;
    this.config.lastSentMessage = message.slice(0, 240);
    if (digestDate) {
      this.config.lastDigestDate = digestDate;
    }
    this.save();
  }

  private createTransporter() {
    if (!this.config.smtpHost || !this.config.smtpUser || !this.config.smtpPass) {
      throw new Error('Configura prima host SMTP, email mittente e Password per le app.');
    }
    return nodemailer.createTransport({
      host: this.config.smtpHost,
      port: this.config.smtpPort,
      secure: this.config.smtpSecure,
      auth: {
        user: this.config.smtpUser,
        pass: this.config.smtpPass,
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      tls: {
        minVersion: 'TLSv1.2',
      },
    });
  }

  private buildFromHeader(): string {
    const safeName = sanitizeHeaderValue(this.config.senderName || 'Home Deck');
    const cleanAddr = this.config.smtpUser.replace(/[\r\n<>"]/g, '').trim();
    return `"${safeName}" <${cleanAddr}>`;
  }

  async sendTestEmail(toEmail: string, houseName: string): Promise<{ sentTo: string }> {
    const transporter = this.createTransporter();
    const safeHouse = sanitizeHeaderValue(houseName) || 'Home Deck';
    const subject = `[${safeHouse}] Email di prova configurata correttamente`;
    const text = `Ciao!\n\nLe notifiche email di ${safeHouse} funzionano correttamente.\n\nInviato dal tuo server Home Deck.`;
    const html = `<!doctype html>
<html lang="it">
  <body style="margin:0;padding:24px;background:#F5F2EC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1F1B16;">
    <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E4DED4;border-radius:12px;overflow:hidden;">
      <div style="padding:18px 24px;background:#1F1B16;color:#FAF6F0;">
        <div style="font-size:12px;opacity:0.75;letter-spacing:0.04em;text-transform:uppercase;">Home Deck</div>
        <h1 style="margin:4px 0 0;font-size:18px;font-weight:600;">Email di prova</h1>
      </div>
      <div style="padding:20px 24px;">
        <p style="margin:0 0 12px;font-size:14px;line-height:1.5;">
          Le notifiche email per <strong>${escapeHtml(safeHouse)}</strong> sono configurate correttamente.
        </p>
        <p style="margin:0;font-size:12px;color:#857B70;">Inviato dal tuo server Home Deck.</p>
      </div>
    </div>
  </body>
</html>`;

    try {
      await transporter.sendMail({
        from: this.buildFromHeader(),
        to: toEmail,
        subject,
        text,
        html,
      });
      this.recordResult('ok', `Email di prova inviata a ${toEmail}`);
      return { sentTo: toEmail };
    } catch (err) {
      const msg = formatSmtpError(err);
      this.recordResult('error', msg);
      throw new Error(msg);
    }
  }

  async sendPasswordResetEmail(params: {
    toEmail: string;
    userName: string;
    houseName: string;
    resetUrl: string;
    rawToken: string;
    expiresMinutes: number;
  }): Promise<void> {
    const transporter = this.createTransporter();
    const safeHouse = sanitizeHeaderValue(params.houseName) || 'Home Deck';
    const safeName = sanitizeHeaderValue(params.userName) || 'utente';
    const subject = `[${safeHouse}] Reimposta la tua password`;

    const text = [
      `Ciao ${safeName},`,
      '',
      `Abbiamo ricevuto una richiesta per reimpostare la password del tuo account su ${safeHouse}.`,
      '',
      'Apri questo link per scegliere una nuova password:',
      params.resetUrl,
      '',
      'Se il link non si apre direttamente, puoi incollare questo codice nella schermata di recupero:',
      params.rawToken,
      '',
      `Il link e il codice sono validi per ${params.expiresMinutes} minuti e utilizzabili una sola volta.`,
      'Se non hai richiesto tu questa operazione, ignora pure questa email: la tua password resterà invariata.',
      '',
      '—',
      'Inviato dal tuo server Home Deck.',
    ].join('\n');

    const html = `<!doctype html>
<html lang="it">
  <body style="margin:0;padding:24px;background:#F5F2EC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1F1B16;">
    <div style="max-width:540px;margin:0 auto;background:#FFFFFF;border:1px solid #E4DED4;border-radius:12px;overflow:hidden;">
      <div style="padding:18px 24px;background:#1F1B16;color:#FAF6F0;">
        <div style="font-size:12px;opacity:0.75;letter-spacing:0.04em;text-transform:uppercase;">Home Deck</div>
        <h1 style="margin:4px 0 0;font-size:19px;font-weight:600;">Reimposta password</h1>
      </div>
      <div style="padding:24px;">
        <p style="margin:0 0 12px;font-size:14px;line-height:1.5;">
          Ciao <strong>${escapeHtml(safeName)}</strong>,
        </p>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.5;color:#524A42;">
          Abbiamo ricevuto una richiesta per reimpostare la password del tuo account su <strong>${escapeHtml(safeHouse)}</strong>. Clicca il pulsante qui sotto per crearne una nuova:
        </p>
        <div style="margin:0 0 22px;">
          <a href="${escapeHtml(params.resetUrl)}" style="display:inline-block;padding:11px 20px;background:#8A5A32;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:600;border-radius:8px;">
            Imposta nuova password
          </a>
        </div>
        <p style="margin:0 0 8px;font-size:12px;color:#6B6257;line-height:1.5;">
          Oppure incolla questo codice nella schermata di recupero della password:
        </p>
        <div style="margin:0 0 18px;padding:10px 12px;background:#F5F2EC;border:1px solid #E4DED4;border-radius:8px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;word-break:break-all;color:#1F1B16;">
          ${escapeHtml(params.rawToken)}
        </div>
        <p style="margin:0 0 10px;font-size:12px;color:#6B6257;line-height:1.5;">
          Il link è valido per <strong>${params.expiresMinutes} minuti</strong> e può essere usato una sola volta.
        </p>
        <p style="margin:0;font-size:12px;color:#857B70;line-height:1.5;">
          Se non hai richiesto tu il ripristino, puoi ignorare questa email: la tua password attuale resterà invariata.
        </p>
        <hr style="border:none;border-top:1px solid #EAE4DA;margin:22px 0 12px;" />
        <p style="margin:0;font-size:11px;color:#857B70;">Inviato dal tuo server Home Deck.</p>
      </div>
    </div>
  </body>
</html>`;

    try {
      await transporter.sendMail({
        from: this.buildFromHeader(),
        to: params.toEmail,
        subject,
        text,
        html,
      });
    } catch (err) {
      throw new Error(formatSmtpError(err));
    }
  }

  async sendDigestNow(
    db: DimoraDatabase,
    authStore: AuthStore,
    options?: { isScheduled?: boolean },
  ): Promise<{ sentTo: string[]; totalItems: number; skipped?: string }> {
    const recipientEmails = Array.from(
      new Set(
        this.config.recipientUserIds
          .map((id) => authStore.findById(id)?.email?.trim())
          .filter((e): e is string => Boolean(e)),
      ),
    );
    if (recipientEmails.length === 0) {
      const msg = 'Nessun destinatario valido selezionato.';
      if (!options?.isScheduled) throw new Error(msg);
      return { sentTo: [], totalItems: 0, skipped: msg };
    }

    const digest = buildDigestDetails(db, this.config);
    if (digest.summary.totalItems === 0) {
      const msg = 'Nessuna scadenza imminente o scaduta da segnalare.';
      if (options?.isScheduled) {
        this.config.lastDigestDate = todayLocalISO();
        this.save();
      }
      return { sentTo: [], totalItems: 0, skipped: msg };
    }

    const transporter = this.createTransporter();
    const { subject, text, html } = formatDigestEmails(db.settings.houseName, digest);
    const today = todayLocalISO();

    try {
      await transporter.sendMail({
        from: this.buildFromHeader(),
        to: recipientEmails,
        subject,
        text,
        html,
      });
      this.recordResult(
        'ok',
        `Riepilogo inviato (${digest.summary.totalItems} voci) a ${recipientEmails.join(', ')}`,
        today,
      );
      return { sentTo: recipientEmails, totalItems: digest.summary.totalItems };
    } catch (err) {
      const msg = formatSmtpError(err);
      this.recordResult('error', msg);
      throw new Error(msg);
    }
  }

  startScheduler(getDb: () => DimoraDatabase, authStore: AuthStore): NodeJS.Timeout {
    const check = async () => {
      try {
        if (!this.config.enabled) return;
        if (!this.config.smtpHost || !this.config.smtpUser || !this.config.smtpPass) return;
        if (this.config.recipientUserIds.length === 0) return;

        const now = new Date();
        const today = todayLocalISO(now);
        if (this.config.lastDigestDate === today) return;
        if (now.getHours() < this.config.sendHour) return;

        await this.sendDigestNow(getDb(), authStore, { isScheduled: true });
      } catch (err) {
        console.error('Home Deck scheduled email error:', err instanceof Error ? err.message : err);
      }
    };

    const timer = setInterval(() => {
      void check();
    }, 15 * 60 * 1000);
    timer.unref?.();
    return timer;
  }
}

function formatSmtpError(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Errore SMTP sconosciuto';
  if (/535|Invalid login|BadCredentials|Username and Password not accepted/i.test(raw)) {
    return 'Credenziali non accettate dal server SMTP. Per Gmail usa una Password per le app da 16 caratteri (non la password principale).';
  }
  if (/ENOTFOUND|EAI_AGAIN/i.test(raw)) {
    return 'Host SMTP non raggiungibile. Verifica l’indirizzo del server e la connessione internet.';
  }
  if (/ETIMEDOUT|ECONNREFUSED/i.test(raw)) {
    return 'Connessione al server SMTP rifiutata o scaduta. Controlla porta e sicurezza (465 SSL/TLS o 587 STARTTLS).';
  }
  return `Invio non riuscito: ${raw}`;
}
