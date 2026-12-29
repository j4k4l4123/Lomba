export type EntryKind = 'invoice' | 'payment' | 'sale';
export interface BookSource {
  id: string;
  kind: EntryKind;
  label: string;
  earliest: string;
  amount?: number;
  invoice_number?: string;
}

export interface BookEntry {
  id: number;
  kind: EntryKind;
  reference: string;
  posted_on: string;
  recorded_by: string;
  document: string;
  amount: number;
  debit: string;
  credit: string;
}

export interface BookReport {
  today: string;
  cash_in: number;
  cash_out: number;
  outstanding: number;
  entries: BookEntry[];
  purchases: BookSource[];
  sales: BookSource[];
}

export const entryLabels = {
  invoice: 'Faktur pembelian',
  payment: 'Pelunasan pemasok',
  sale: 'Penerimaan penjualan',
};

export function journalCsv(entries: BookEntry[]) {
  const cell = (value: string | number) => {
    const raw = String(value);
    const safe = /^[\s]*[=+@-]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return [
    ['ID', 'Tanggal', 'Jenis', 'Sumber', 'Bukti', 'Debit', 'Kredit', 'Nilai (Rp)', 'Pencatat'],
    ...entries.map(e => [e.id, e.posted_on, entryLabels[e.kind], e.reference, e.document,
      e.debit, e.credit, e.amount.toFixed(2), e.recorded_by]),
  ].map(row => row.map(cell).join(',')).join('\r\n');
}
