interface Metric {
  entries: number;
  unpriced: number;
  quantity: number;
  amount: number;
}

export interface WarehouseRow extends Metric {
  ingredient_id: string;
  name: string;
  unit: string;
  location: string;
  category: 'usable' | 'expired' | 'used' | 'waste';
}

export interface WarehouseReport {
  rows: WarehouseRow[];
  start: string;
  end: string;
  today: string;
}

function metric(): Metric {
  return { entries: 0, unpriced: 0, quantity: 0, amount: 0 };
}

function group(label: string, unit = '') {
  return { label, unit, usable: metric(), expired: metric(), stock: metric(), used: metric(), waste: metric() };
}

// Jangan jumlahkan kuantitas lintas satuan. Nilai berasal dari jumlah (3 desimal)
// dikalikan harga beli (2 desimal), lalu dibulatkan saat ditampilkan.
function accumulate(target: ReturnType<typeof group>, row: WarehouseRow) {
  function add(cell: Metric) {
    cell.entries += row.entries;
    cell.unpriced += row.unpriced;
    cell.amount = Number((cell.amount + row.amount).toFixed(5));
    if (target.unit === row.unit) cell.quantity = Number((cell.quantity + row.quantity).toFixed(3));
  }
  add(target[row.category]);
  if (row.category === 'expired' || row.category === 'usable') add(target.stock);
}

export function summarizeWarehouse(rows: WarehouseRow[], location = '') {
  const total = group('Semua');
  const ingredients = new Map<string, ReturnType<typeof group>>();
  const locations = new Map<string, ReturnType<typeof group>>();
  const units = new Map<string, ReturnType<typeof group>>();
  for (const row of rows) {
    if (location && row.location !== location) continue;
    accumulate(total, row);
    const key = row.ingredient_id + '/' + row.unit;
    if (!ingredients.has(key)) ingredients.set(key, group(row.name, row.unit));
    if (!locations.has(row.location)) locations.set(row.location, group(row.location));
    if (!units.has(row.unit)) units.set(row.unit, group(row.unit, row.unit));
    accumulate(ingredients.get(key)!, row);
    accumulate(locations.get(row.location)!, row);
    accumulate(units.get(row.unit)!, row);
  }
  const items = Array.from(ingredients, ([key, value]) => ({ key, ...value }));
  return {
    total,
    locations: [...locations.values()].filter(g => g.stock.entries).sort((a, b) => b.stock.amount - a.stock.amount),
    units: [...units.values()].filter(g => g.used.entries || g.waste.entries),
    inventory: items.filter(g => g.stock.entries).sort((a, b) => b.stock.amount - a.stock.amount),
    activity: items.filter(g => g.used.entries || g.waste.entries).sort((a, b) => b.waste.amount - a.waste.amount),
  };
}

export function wastePercent(used: number, waste: number) {
  return used + waste > 0 ? 100 * waste / (used + waste) : 0;
}
