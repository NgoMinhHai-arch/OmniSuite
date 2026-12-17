export const METRICS_KEY = 'omnisuite_metrics';

/** Strip accidental API keys from history details (client-side only). */
function sanitizeHistoryDetails(details: string): string {
  if (!details) return details;
  return details
    .replace(/\b(sk-[A-Za-z0-9]{12,}|gsk_[A-Za-z0-9]{12,}|AIza[0-9A-Za-z\-_]{12,})\b/g, '[REDACTED]')
    .replace(/api_key=[^\s&]+/gi, 'api_key=[REDACTED]');
}

export interface AppMetrics {
  api_calls: {
    OpenAI: number;
    Gemini: number;
    Claude: number;
    Groq: number;
    SerpAPI: number;
    DataForSEO: number;
    Maps: number;
    Outscraper: number;
    Custom: number;
  };
  tool_usage: {
    content: number;
    keywords: number;
    images: number;
    maps: number;
    scraper: number;
  };
  files_exported: number;
  history: HistoryItem[];
}

export interface HistoryItem {
  id: string;
  tool: string;
  action: string;
  details: string;
  status: 'success' | 'failed' | 'info';
  timestamp: string;
}

export const initialMetrics: AppMetrics = {
  api_calls: { OpenAI: 0, Gemini: 0, Claude: 0, Groq: 0, SerpAPI: 0, DataForSEO: 0, Maps: 0, Outscraper: 0, Custom: 0 },
  tool_usage: { content: 0, keywords: 0, images: 0, maps: 0, scraper: 0 },
  files_exported: 0,
  history: [],
};

function validCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isHistoryItem(item: HistoryItem): boolean {
  return item != null && [item.id, item.tool, item.action, item.details, item.timestamp]
    .every(value => typeof value === 'string') &&
    ['success', 'failed', 'info'].includes(item.status) && Number.isFinite(Date.parse(item.timestamp));
}

export const getMetrics = (): AppMetrics => {
  const metrics = structuredClone(initialMetrics);
  if (typeof window === 'undefined') return metrics;
  try {
    const saved = localStorage.getItem(METRICS_KEY);
    if (!saved) return metrics;
    const parsed = JSON.parse(saved);
    for (const group of ['api_calls', 'tool_usage'] as const) {
      const counters: Record<string, number> = metrics[group];
      for (const key of Object.keys(counters)) {
        const value = parsed?.[group]?.[key];
        if (validCount(value)) counters[key] = value;
      }
    }
    if (validCount(parsed?.files_exported)) metrics.files_exported = parsed.files_exported;
    if (Array.isArray(parsed?.history)) metrics.history = parsed.history.filter(isHistoryItem).slice(0, 50);
  } catch {
    // Storage may be blocked or contain invalid JSON.
  }
  return metrics;
};

export const saveMetrics = (metrics: AppMetrics) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(METRICS_KEY, JSON.stringify(metrics));
  } catch {
    // A storage quota error should never interrupt the tool being tracked.
  }
};

export const trackAPICall = (provider: string) => {
  const metrics = getMetrics();
  const p = (provider || 'Custom') as keyof AppMetrics['api_calls'];
  if (metrics.api_calls[p] !== undefined) {
    metrics.api_calls[p]++;
  } else {
    metrics.api_calls.Custom++;
  }
  saveMetrics(metrics);
};

export const trackToolUsage = (tool: keyof AppMetrics['tool_usage']) => {
  const metrics = getMetrics();
  if (metrics.tool_usage[tool] !== undefined) {
    metrics.tool_usage[tool]++;
  }
  saveMetrics(metrics);
};

export const trackExport = () => {
  const metrics = getMetrics();
  metrics.files_exported++;
  saveMetrics(metrics);
};

export const addHistory = (tool: string, action: string, details: string, status: 'success' | 'failed' | 'info' = 'success') => {
  if (typeof window === 'undefined') return;
  const metrics = getMetrics();
  const newItem: HistoryItem = {
    id: Math.random().toString(36).substr(2, 9),
    tool,
    action,
    details: sanitizeHistoryDetails(details),
    status,
    timestamp: new Date().toISOString()
  };
  metrics.history = [newItem, ...(metrics.history || [])].slice(0, 50); // Keep last 50
  saveMetrics(metrics);
};

export const resetMetrics = (): AppMetrics => {
  if (typeof window === 'undefined') return structuredClone(initialMetrics);
  localStorage.removeItem(METRICS_KEY);
  return structuredClone(initialMetrics);
};
