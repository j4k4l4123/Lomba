import { describe, expect, it } from 'vitest';
import { forecastDemand, shiftDate } from './forecast';
import type { SalesTransaction } from './safetyGuards';

const today = '2026-12-30';

function sale(offset: number, portions: number, extra: Partial<SalesTransaction> = {}): SalesTransaction {
  return {
    id: crypto.randomUUID(), order_date: shiftDate(today, offset), menu_id: 'soto',
    portions, order_type: 'regular', is_anomaly: false, ...extra,
  };
}

describe('Prediksi permintaan per menu', () => {
  it('menggunakan 28 hari lengkap, mengabaikan hari berjalan dan memprediksi lintas tahun', () => {
    const report = forecastDemand([sale(-29, 85), sale(-28, 9), sale(0, 50), sale(1, 90)], today);
    expect(report.dates).toEqual([
      '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06',
    ]);
    expect(report.from).toBe('2026-12-02');
    expect(report.through).toBe('2026-12-29');
    expect(report.menus[0].predictions[0]).toEqual({ portions: 9, days: 1, weekly: false });
    expect(report.menus[0].limited).toBe(true);
  });

  it('menjumlahkan transaksi per hari, tanpa menganggap hari tak tercatat sebagai nol', () => {
    const rows = [sale(-1, 10), sale(-7, 11), sale(-1, 4), sale(-2, 8, { menu_id: 'teh' })];
    const report = forecastDemand(rows, today);
    expect(report.menus[0].history.map(day => day.portions)).toEqual([11, 14]);
    expect(report.menus[0].predictions[0]).toEqual({ portions: 13, days: 2, weekly: false });
    expect(report.menus[1].predictions[0]?.portions).toBe(8);
  });

  it('menyaring jenis khusus, penanda manual dan nilai ekstrem terpisah per menu', () => {
    const report = forecastDemand([
      sale(-1, 5), sale(-2, 5), sale(-3, 20), sale(-4, 5, { is_anomaly: true }),
      sale(-1, 200, { order_type: 'catering' }), sale(-1, 150, { order_type: 'bulk' }),
      sale(-1, 80, { menu_id: null }), sale(-1, 250, { menu_id: 'teh' }),
      sale(-1, 180, { menu_id: 'jus', order_type: 'event' }),
    ], today);
    expect(report.unassigned).toBe(1);
    expect(report.menus[0]).toMatchObject({ excluded: 4, included: 2 });
    expect(report.menus[0].predictions[0]?.portions).toBe(5);
    expect(report.menus[1].predictions[0]?.portions).toBe(250);
    expect(report.menus[2].predictions.every(value => value === null)).toBe(true);
    expect(forecastDemand([], today).menus).toEqual([]);
  });

  it('memilih pola mingguan bila lebih tepat pada hari pembanding', () => {
    const sales = Array.from({ length: 28 }, (_, i) => sale(i - 28, i % 7 === 1 ? 24 : 10));
    const [row] = forecastDemand(sales, today).menus;
    expect(row.comparison).toMatchObject({ samples: 14, weeklyError: 0, preferWeekly: true });
    expect(row.limited).toBe(false);
    expect(row.predictions[0]).toEqual({ portions: 24, days: 4, weekly: true });
    expect(row.predictions[1]?.portions).toBe(10);
    expect(forecastDemand(sales.slice(0, 16), today).menus[0].comparison).toBeNull();
  });

  it('memilih tujuh hari terbaru ketika tren lebih tepat daripada pola mingguan', () => {
    const sales = Array.from({ length: 28 }, (_, i) => sale(-28 + i, 10 + i));
    const [row] = forecastDemand(sales.reverse(), today).menus;
    expect(row.comparison?.preferWeekly).toBe(false);
    expect(row.predictions[0]).toEqual({ portions: 34, days: 7, weekly: false });
    expect(forecastDemand(sales.slice(7), today).menus[0].limited).toBe(true);
  });
});
