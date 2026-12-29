import { diffCalendarDays, round3 } from './inventory-audit';
import { filterBulkOrderAnomalies, type SalesTransaction } from './safetyGuards';

export function shiftDate(date: string, days: number) {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export const historyStart = (today: string) => shiftDate(today, -28);

interface DailySales {
  date: string;
  portions: number;
}

function meanPortions(days: DailySales[]) {
  return Math.round(days.reduce((sum, day) => sum + day.portions, 0) / days.length);
}

function estimate(history: DailySales[], date: string) {
  const weekday = history.filter(day => diffCalendarDays(date, day.date) % 7 === 0);
  return {
    recent: meanPortions(history.slice(-7)),
    weekly: weekday.length >= 2 ? meanPortions(weekday) : null,
    matches: weekday.length,
  };
}

// Compare both methods on the same dates, always forecasting from earlier observations.
function compareMethods(history: DailySales[]) {
  let recentError = 0;
  let weeklyError = 0;
  let samples = 0;
  for (let i = 1; i < history.length; i++) {
    const actual = history[i];
    const { recent, weekly } = estimate(history.slice(0, i), actual.date);
    if (weekly === null) continue;
    recentError += Math.abs(actual.portions - recent);
    weeklyError += Math.abs(actual.portions - weekly);
    samples++;
  }
  return samples < 3 ? null : {
    samples,
    recentError: round3(recentError / samples),
    weeklyError: round3(weeklyError / samples),
    preferWeekly: weeklyError < recentError,
  };
}

export function forecastDemand(sales: readonly SalesTransaction[], today: string) {
  const from = historyStart(today);
  const dates = Array.from({ length: 7 }, (_, offset) => shiftDate(today, offset + 1));
  const grouped = new Map<string, SalesTransaction[]>();
  let unassigned = 0;
  for (const sale of sales) {
    if (sale.order_date < from || sale.order_date >= today) continue;
    if (!sale.menu_id) {
      unassigned++;
      continue;
    }
    const group = grouped.get(sale.menu_id) ?? [];
    group.push(sale);
    grouped.set(sale.menu_id, group);
  }

  const menus = Array.from(grouped, ([menuId, transactions]) => {
    const { regularOrders, excludedAnomalies } = filterBulkOrderAnomalies(transactions);
    const counts = new Map<string, number>();
    for (const { order_date, portions } of regularOrders) {
      counts.set(order_date, (counts.get(order_date) ?? 0) + portions);
    }
    // Missing dates have unknown sales. Only aggregate recorded days.
    const history = Array.from(counts, ([date, portions]) => ({ date, portions }))
      .sort((a, b) => a.date.localeCompare(b.date));
    const comparison = compareMethods(history);
    const lastSale = history.at(-1)?.date;
    const limited = history.length < 7 || !lastSale || diffCalendarDays(today, lastSale) > 7;
    const predictions = dates.map(date => {
      if (!history.length) return null;
      const { weekly, recent, matches } = estimate(history, date);
      if (comparison?.preferWeekly && weekly !== null) {
        return { portions: weekly, weekly: true, days: matches };
      }
      return { portions: recent, weekly: false, days: Math.min(history.length, 7) };
    });
    return {
      menuId, history, limited, predictions, comparison,
      recentAverage: history.length ? meanPortions(history.slice(-7)) : null,
      excluded: excludedAnomalies.length,
      included: regularOrders.length,
    };
  });
  return { today, from, through: shiftDate(today, -1), dates, menus, unassigned };
}

export type DemandForecast = ReturnType<typeof forecastDemand>;
