import type {
  ClassifiedBatch,
  InventoryAuditItem,
  ReturnCandidateBatch,
  ReturnItemCategory,
  ReturnReason,
  ReturnResolutionType,
  Supplier,
  SupplierReturn,
  SupplierReturnItem,
  SupplierReturnStatus,
  SupplierReturnSummary,
  SupplierReturnWithDetails,
} from './types';

export const RETURN_CATEGORY_LABELS: Record<ReturnItemCategory, string> = {
  bahan: 'Bahan Baku',
  barang: 'Barang / Kemasan',
  alat: 'Alat / Peralatan',
};

export const RETURN_REASON_LABELS: Record<ReturnReason, string> = {
  rusak: 'Rusak / Penyok / Pecah',
  kedaluwarsa: 'Sudah Kedaluwarsa',
  hampir_basi: 'Hampir Basi / Mendekati Kedaluwarsa',
  tidak_sesuai: 'Tidak Sesuai Pesanan',
  kelebihan_kirim: 'Kelebihan Pengiriman',
  cacat_produksi: 'Cacat Produksi / Tidak Berfungsi',
  lainnya: 'Alasan Lainnya',
};

export const RETURN_STATUS_LABELS: Record<SupplierReturnStatus, string> = {
  draft: 'Draft',
  diajukan: 'Diajukan ke Supplier',
  disetujui: 'Disetujui Supplier',
  dikirim: 'Dalam Pengiriman Retur',
  selesai: 'Selesai Diproses',
  ditolak: 'Ditolak Supplier',
};

export const RETURN_RESOLUTION_LABELS: Record<ReturnResolutionType, string> = {
  penggantian_barang: 'Tukar / Penggantian Barang Baru',
  potong_tagihan: 'Potong Tagihan / Nota Pembelian',
  refund_dana: 'Pengembalian Dana (Refund)',
};

const NEXT_STATUS_MAP: Record<SupplierReturnStatus, SupplierReturnStatus[]> = {
  draft: ['diajukan', 'ditolak'],
  diajukan: ['disetujui', 'dikirim', 'ditolak', 'draft'],
  disetujui: ['dikirim', 'selesai', 'ditolak'],
  dikirim: ['selesai', 'ditolak'],
  selesai: [],
  ditolak: ['draft'],
};

export function getNextReturnStatuses(
  current: SupplierReturnStatus,
): SupplierReturnStatus[] {
  return NEXT_STATUS_MAP[current] ?? [];
}

type Deduction = {
  inventory_batch_id?: string | null;
  item_name: string;
  quantity: number | string;
  unit: string;
};

export function previewReturnDeductions(lines: readonly Deduction[], batches: ReadonlyMap<string, ClassifiedBatch>) {
  const totals = new Map<string, { line: Deduction; amount: number }>();
  for (const line of lines) {
    const id = line.inventory_batch_id ?? '';
    const quantity = Math.round(Number(line.quantity) * 1000);
    totals.set(id, { line, amount: (totals.get(id)?.amount ?? 0) + quantity });
  }
  return Array.from(totals, ([id, { line, amount }]) => {
    const batch = batches.get(id);
    const before = batch?.quantity ?? 0;
    const after = (Math.round(before * 1000) - amount) / 1000;
    return {
      id, name: line.item_name, unit: line.unit, location: batch?.storage_location,
      before, after, valid: !!batch && amount > 0 && after >= 0,
    };
  });
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatRupiah(value: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * Membuat nomor dokumen retur unik berformat RTR-YYYYMMDD-NNN.
 */
export function generateReturnNumber(
  returnDate: string,
  existingNumbers: readonly string[],
): string {
  const datePart = returnDate.slice(0, 10).replaceAll('-', '');
  const prefix = `RTR-${datePart}-`;

  let maxSeq = 0;
  for (const num of existingNumbers) {
    if (!num.startsWith(prefix)) continue;
    const suffix = Number.parseInt(num.slice(prefix.length), 10);
    if (!Number.isNaN(suffix) && suffix > maxSeq) {
      maxSeq = suffix;
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

/**
 * Mengambil kandidat batch dari hasil Audit Gudang yang kedaluwarsa atau hampir basi
 * untuk memudahkan pengajuan retur bahan baku ke supplier.
 */
export function extractReturnCandidateBatches(
  auditItems: readonly InventoryAuditItem[],
): ReturnCandidateBatch[] {
  const candidates: ReturnCandidateBatch[] = [];

  for (const item of auditItems) {
    for (const batch of item.batches) {
      if (batch.quantity <= 0) continue;
      if (batch.status !== 'expired' && batch.status !== 'expiring_soon') {
        continue;
      }

      candidates.push({
        batchId: batch.id,
        ingredientId: item.ingredient.id,
        ingredientName: item.ingredient.name,
        unit: item.ingredient.unit,
        quantity: Number(batch.quantity),
        expiresAt: batch.expires_at,
        daysUntilExpiry: batch.daysUntilExpiry,
        storageLocation: batch.storage_location,
        batchStatus: batch.status,
        suggestedReason:
          batch.status === 'expired' ? 'kedaluwarsa' : 'hampir_basi',
      });
    }
  }

  return candidates.sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry);
}

export function enrichSupplierReturns(
  returns: readonly SupplierReturn[],
  returnItems: readonly SupplierReturnItem[],
  suppliers: readonly Supplier[],
): SupplierReturnWithDetails[] {
  const supplierMap = new Map<string, Supplier>(
    suppliers.map((s) => [s.id, s]),
  );

  const itemsByReturn = new Map<string, SupplierReturnItem[]>();
  for (const rawItem of returnItems) {
    const item: SupplierReturnItem = {
      ...rawItem,
      quantity: Number(rawItem.quantity),
      unit_price: Number(rawItem.unit_price),
    };
    const existing = itemsByReturn.get(item.return_id) ?? [];
    itemsByReturn.set(item.return_id, [...existing, item]);
  }

  return returns.map((ret) => {
    const items = itemsByReturn.get(ret.id) ?? [];
    const totalEstimatedValue = round2(
      items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0),
    );

    return {
      ...ret,
      supplier: supplierMap.get(ret.supplier_id),
      items,
      totalEstimatedValue,
      totalItemsCount: items.length,
    };
  });
}

export function summarizeSupplierReturns(
  returns: readonly SupplierReturnWithDetails[],
): SupplierReturnSummary {
  const categoryCounts: Record<ReturnItemCategory, number> = {
    bahan: 0,
    barang: 0,
    alat: 0,
  };

  let activeReturnsCount = 0;
  let completedReturnsCount = 0;
  let totalEstimatedClaimValue = 0;

  for (const ret of returns) {
    if (ret.status === 'selesai') {
      completedReturnsCount += 1;
    } else if (ret.status !== 'ditolak') {
      activeReturnsCount += 1;
    }

    if (ret.status !== 'ditolak') {
      totalEstimatedClaimValue += ret.totalEstimatedValue;
    }

    for (const item of ret.items) {
      categoryCounts[item.item_category] += 1;
    }
  }

  return {
    totalReturns: returns.length,
    activeReturnsCount,
    completedReturnsCount,
    totalEstimatedClaimValue: round2(totalEstimatedClaimValue),
    categoryCounts,
  };
}

/**
 * Menyusun draf pesan WhatsApp / Email yang rapi untuk dikirim ke supplier.
 */
export function buildSupplierReturnMessage(
  ret: SupplierReturnWithDetails,
): string {
  const supplierName = ret.supplier?.name ?? 'Supplier';
  const contactGreeting = ret.supplier?.contact_name
    ? `Halo ${ret.supplier.contact_name} (${supplierName}),`
    : `Halo Tim ${supplierName},`;

  const lines: string[] = [
    contactGreeting,
    '',
    `Kami mengajukan permohonan retur barang/bahan/alat dengan rincian berikut:`,
    `No. Retur : ${ret.return_number}`,
    `Tanggal   : ${ret.return_date}`,
    `Resolusi  : ${RETURN_RESOLUTION_LABELS[ret.resolution_type]}`,
    '',
    'Daftar Item Diretur:',
  ];

  ret.items.forEach((item, idx) => {
    const categoryLabel = RETURN_CATEGORY_LABELS[item.item_category];
    const reasonLabel = RETURN_REASON_LABELS[item.reason];
    const subtotal = round2(item.quantity * item.unit_price);
    const valueText =
      subtotal > 0 ? ` | Estimasi: ${formatRupiah(subtotal)}` : '';
    const noteText = item.condition_notes
      ? ` (Catatan: ${item.condition_notes})`
      : '';

    lines.push(
      `${idx + 1}. [${categoryLabel}] ${item.item_name} — ${item.quantity} ${item.unit} | Alasan: ${reasonLabel}${valueText}${noteText}`,
    );
  });

  if (ret.totalEstimatedValue > 0) {
    lines.push('');
    lines.push(`Total Estimasi Klaim: ${formatRupiah(ret.totalEstimatedValue)}`);
  }

  if (ret.notes) {
    lines.push(`Catatan Tambahan: ${ret.notes}`);
  }

  lines.push('');
  lines.push('Mohon konfirmasi jadwal penjemputan / tindak lanjutnya. Terima kasih.');

  return lines.join('\n');
}
