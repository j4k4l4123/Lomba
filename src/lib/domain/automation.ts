export interface AutomationSettings {
  daily_enabled: boolean;
  daily_at: string;
  events_enabled: boolean;
}

interface StockReading {
  name: string;
  available: number;
  threshold: number;
  unit: string;
}

interface ExpirySummary {
  expired: number;
  soon: number;
}

export type AutomationRun = {
  id: number;
  created_at: string;
  resolved_at: string | null;
} & (
  | { kind: 'low'; result: StockReading }
  | { kind: 'daily' | 'manual'; result: ExpirySummary & {
    total: number;
    low: number;
    items: Array<StockReading & ExpirySummary>;
  } }
);

export interface AutomationStatus extends AutomationSettings {
  local: boolean;
  last_tick: string | null;
  next_at: string | null;
  healthy: boolean;
  active_count: number;
  runs: AutomationRun[];
}
