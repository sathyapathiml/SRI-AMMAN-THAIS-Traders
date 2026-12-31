import type { Item, Invoice, HeldBill, StoreSettings, PettyExpense } from '../types/pos';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '') + '/api';

export interface LanHealth {
  status: string;
  lanIp: string;
  lanIps?: string[];
  port: number;
  platform?: string;
}

export interface DetectedPrinter {
  name: string;
  port: string;
  driver: string;
  status?: string;
  offline?: boolean;
  isTvs: boolean;
}

export interface PrinterDetectionResult {
  printers: DetectedPrinter[];
  defaultPrinter: DetectedPrinter | null;
  lanIp?: string;
  lanIps?: string[];
  port?: number;
  platform?: string;
  reachable: boolean;
  serverUrl?: string;
  error?: string;
}

export interface PrintJobResult {
  ok: boolean;
  message?: string;
  error?: string;
  jobId?: string;
  bytesSent?: number;
  serverUrl?: string;
}

export const normalizeLanServerApiBase = (rawUrl?: string): string | null => {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const cleaned = withProtocol.replace(/\/+$/, '');
  return cleaned.toLowerCase().endsWith('/api') ? cleaned : `${cleaned}/api`;
};

const isMobileBrowser = (): boolean =>
  typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

const isPrivateOrLocalHostname = (hostname: string): boolean => {
  const h = (hostname || '').toLowerCase();
  if (!h || h === 'localhost' || h === '127.0.0.1' || h.endsWith('.local')) return true;
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  return false;
};

const isCurrentPageCloud = (): boolean =>
  typeof window !== 'undefined' && !isPrivateOrLocalHostname(window.location.hostname);

const getCloudLanHint = (): string => {
  if (!isCurrentPageCloud()) return '';
  return ' You are using the cloud website, which cannot directly reach your shop LAN or USB printer. Open http://<Billing-PC-LAN-IP>:5000 on your phone over the same Wi-Fi.';
};

const getPrintApiCandidates = (lanServerUrl?: string): string[] => {
  const candidates: string[] = [];
  const customBase = normalizeLanServerApiBase(lanServerUrl);
  if (customBase) {
    candidates.push(customBase);
  }
  candidates.push(API_BASE);

  const isLocalhost = typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  // Only try desktop local print agent on non-mobile browsers when no custom LAN URL is configured
  if (!isLocalhost && !customBase && !isMobileBrowser()) {
    candidates.push('http://127.0.0.1:5000/api');
  }

  return Array.from(new Set(candidates));
};

const fetchWithTimeout = async (url: string, options: RequestInit, timeoutMs: number): Promise<Response> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
};

export const fetchLanHealth = async (): Promise<LanHealth | null> => {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/health`, { method: 'GET' }, 3000);
    if (res.ok) {
      return await res.json();
    }
    return null;
  } catch {
    return null;
  }
};

export const fetchLanInventory = async (): Promise<Item[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/inventory`);
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const saveLanInventoryItem = async (item: Item): Promise<Item[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/inventory`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const deleteLanInventoryItem = async (id: string): Promise<Item[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/inventory/${id}`, { method: 'DELETE' });
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const resetLanInventory = async (): Promise<Item[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/inventory/reset`, { method: 'POST' });
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const importLanInventory = async (items: Item[]): Promise<Item[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/inventory/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(items)
    });
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const fetchLanInvoices = async (): Promise<Invoice[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/invoices`);
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const resetLanInvoices = async (): Promise<Invoice[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/invoices/reset`, { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      return data.invoices;
    }
    return null;
  } catch {
    return null;
  }
};

export const postLanInvoice = async (invoice: Partial<Invoice>): Promise<{ invoice: Invoice; invoices: Invoice[]; inventory: Item[] } | null> => {
  try {
    const res = await fetch(`${API_BASE}/invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(invoice)
    });
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const fetchLanHeldBills = async (): Promise<HeldBill[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/held-bills`);
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const saveLanHeldBill = async (bill: HeldBill): Promise<HeldBill[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/held-bills`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bill)
    });
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const deleteLanHeldBill = async (id: string): Promise<HeldBill[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/held-bills/${id}`, { method: 'DELETE' });
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const fetchLanExpenses = async (): Promise<PettyExpense[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/expenses`);
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const postLanExpense = async (expense: PettyExpense): Promise<PettyExpense[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(expense)
    });
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const deleteLanExpense = async (id: string): Promise<PettyExpense[] | null> => {
  try {
    const res = await fetch(`${API_BASE}/expenses/${id}`, { method: 'DELETE' });
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const fetchLanSettings = async (): Promise<StoreSettings | null> => {
  try {
    const res = await fetch(`${API_BASE}/settings`);
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const saveLanSettings = async (settings: StoreSettings): Promise<StoreSettings | null> => {
  try {
    const res = await fetch(`${API_BASE}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });
    if (res.ok) return await res.json();
    return null;
  } catch {
    return null;
  }
};

export const loginApi = async (identifier: string, password: string): Promise<{ user: any } | { error: string }> => {
  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password })
    });
    const data = await res.json();
    if (!res.ok) return { error: data.error || 'Login failed' };
    return data;
  } catch (err: any) {
    return { error: err.message || 'Connection error to authentication server' };
  }
};

export const registerApi = async (username: string, email: string, password: string): Promise<{ user: any } | { error: string }> => {
  try {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password })
    });
    const data = await res.json();
    return data;
  } catch (err: any) {
    return { error: err.message || 'Connection error to authentication server' };
  }
};

export const fetchDetectedPrinters = async (lanServerUrl?: string): Promise<PrinterDetectionResult> => {
  const candidates = getPrintApiCandidates(lanServerUrl);
  let lastError = 'Could not reach LAN print server.';
  let fallbackReachable: PrinterDetectionResult | null = null;

  for (const base of candidates) {
    const timeoutMs = base.includes('127.0.0.1:5000') ? 1500 : 4000;
    try {
      const res = await fetchWithTimeout(`${base}/printers`, { method: 'GET' }, timeoutMs);
      if (!res.ok) {
        lastError = `Server at ${base} responded with HTTP ${res.status}.`;
        continue;
      }
      const data = await res.json();
      const result: PrinterDetectionResult = {
        printers: Array.isArray(data?.printers) ? data.printers : [],
        defaultPrinter: data?.defaultPrinter || null,
        lanIp: data?.lanIp,
        lanIps: Array.isArray(data?.lanIps) ? data.lanIps : undefined,
        port: data?.port,
        platform: data?.platform,
        reachable: true,
        serverUrl: base.replace(/\/api$/i, '') || (typeof window !== 'undefined' ? window.location.origin : ''),
        error: data?.error
      };
      if (result.defaultPrinter || result.printers.length > 0) {
        return result;
      }
      if (!fallbackReachable) {
        fallbackReachable = result;
      }
    } catch (err: any) {
      lastError = err?.name === 'AbortError'
        ? `Connection timed out contacting ${base}.`
        : (err?.message || `Unable to reach ${base}.`);
    }
  }

  if (fallbackReachable) {
    return fallbackReachable;
  }

  return {
    printers: [],
    defaultPrinter: null,
    reachable: false,
    error: lastError
  };
};

export const testLanServerConnection = async (lanServerUrl?: string): Promise<{
  ok: boolean;
  health?: LanHealth;
  printers?: DetectedPrinter[];
  defaultPrinter?: DetectedPrinter | null;
  serverUrl: string;
  error?: string;
}> => {
  const apiBase = normalizeLanServerApiBase(lanServerUrl) || API_BASE;
  const displayUrl = apiBase.replace(/\/api$/i, '') || (typeof window !== 'undefined' ? window.location.origin : '');
  try {
    const healthRes = await fetchWithTimeout(`${apiBase}/health`, { method: 'GET' }, 4000);
    if (!healthRes.ok) {
      return { ok: false, serverUrl: displayUrl, error: `Health check failed (HTTP ${healthRes.status})` };
    }
    const health: LanHealth = await healthRes.json();
    const printersRes = await fetchWithTimeout(`${apiBase}/printers`, { method: 'GET' }, 5000);
    const printerData = printersRes.ok ? await printersRes.json() : { printers: [], defaultPrinter: null };
    return {
      ok: true,
      health,
      printers: Array.isArray(printerData.printers) ? printerData.printers : [],
      defaultPrinter: printerData.defaultPrinter || null,
      serverUrl: displayUrl
    };
  } catch (err: any) {
    return {
      ok: false,
      serverUrl: displayUrl,
      error: err?.name === 'AbortError'
        ? `Timed out connecting to ${displayUrl}. Ensure PC server is running and phone is on the same Wi-Fi.`
        : (err?.message || `Cannot reach ${displayUrl}`)
    };
  }
};

export const printViaUsbApi = async (
  printerName: string,
  base64Bytes: string,
  lanServerUrl?: string
): Promise<PrintJobResult> => {
  const candidates = getPrintApiCandidates(lanServerUrl);
  let serverError: string | null = null;
  let lastError = 'Could not reach LAN print server.';

  for (const base of candidates) {
    const isLocalAgent = base.includes('127.0.0.1:5000');
    const timeoutMs = isLocalAgent ? 2500 : 25000;
    const serverUrl = base.replace(/\/api$/i, '') || (typeof window !== 'undefined' ? window.location.origin : '');
    try {
      const res = await fetchWithTimeout(
        `${base}/print/usb`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ printerName, base64Bytes })
        },
        timeoutMs
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success !== false) {
        return {
          ok: true,
          message: data?.message || `Receipt sent to ${printerName || 'printer'}`,
          jobId: data?.jobId,
          bytesSent: data?.bytesSent,
          serverUrl
        };
      }
      const msg = data?.error || `Printer server returned HTTP ${res.status}`;
      if (!isLocalAgent) serverError = msg;
      lastError = msg;
    } catch (err: any) {
      const msg = err?.name === 'AbortError'
        ? `Print request timed out reaching ${serverUrl}.`
        : (err?.message || `Cannot connect to ${serverUrl}`);
      if (!serverError) lastError = msg;
    }
  }

  const finalError = (serverError || lastError) + (lanServerUrl ? '' : getCloudLanHint());
  return { ok: false, error: finalError };
};

export const printViaNetworkApi = async (
  host: string,
  port: number,
  base64Bytes: string,
  lanServerUrl?: string
): Promise<PrintJobResult> => {
  const candidates = getPrintApiCandidates(lanServerUrl);
  let serverError: string | null = null;
  let lastError = 'Could not reach LAN print server to relay network print job.';

  for (const base of candidates) {
    const isLocalAgent = base.includes('127.0.0.1:5000');
    const timeoutMs = isLocalAgent ? 2500 : 12000;
    const serverUrl = base.replace(/\/api$/i, '') || (typeof window !== 'undefined' ? window.location.origin : '');
    try {
      const res = await fetchWithTimeout(
        `${base}/print/network`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ host: host.trim(), port: port || 9100, base64Bytes })
        },
        timeoutMs
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success !== false) {
        return {
          ok: true,
          message: data?.message || `Receipt sent to LAN printer ${host}:${port || 9100}`,
          jobId: data?.jobId,
          bytesSent: data?.bytesSent,
          serverUrl
        };
      }
      const msg = data?.error || `Network print server returned HTTP ${res.status}`;
      if (!isLocalAgent) serverError = msg;
      lastError = msg;
    } catch (err: any) {
      const msg = err?.name === 'AbortError'
        ? `Network print request timed out reaching ${serverUrl}.`
        : (err?.message || `Cannot connect to ${serverUrl}`);
      if (!serverError) lastError = msg;
    }
  }

  const finalError = (serverError || lastError) + (lanServerUrl ? '' : getCloudLanHint());
  return { ok: false, error: finalError };
};


