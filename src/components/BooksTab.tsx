'use client';

import { BookOpen, Download, Lock, RefreshCw } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { entryLabels, journalCsv, type BookReport, type BookSource, type EntryKind } from '@/lib/domain/books';
import { todayWib } from '@/lib/domain/stock';

const field = 'mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 text-sm';
const money = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const description = {
  invoice: 'Saya sudah menerima barang dan memeriksa faktur dengan nilai yang sama seperti PO.',
  payment: 'Saya sudah melunasi seluruh faktur ini di luar aplikasi.',
  sale: 'Saya sudah menerima seluruh pembayaran penjualan ini.',
};

function PostingForm({ source, today, secret, onPosted }: {
  source: BookSource;
  today: string;
  secret: string;
  onPosted: (month: string) => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function post(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const posted_on = String(fields.get('posted_on'));
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/books', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-books-key': secret },
        body: JSON.stringify({
          kind: source.kind, source_id: source.id, posted_on,
          recorded_by: fields.get('recorded_by'), document: fields.get('document'),
          amount: source.kind === 'sale' ? Number(fields.get('amount')) : undefined,
          confirmed: fields.has('confirmed'),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || 'Jurnal gagal disimpan.');
        setBusy(false);
        return;
      }
      onPosted(posted_on.slice(0,7));
    } catch {
      setError('Status belum diketahui. Muat ulang jurnal sebelum mencoba lagi.');
      setBusy(false);
    }
  }
  return (
    <form onSubmit={post}>
      <fieldset className="min-w-0 space-y-3 text-sm" disabled={busy}>
        <div className="grid gap-3 sm:grid-cols-2">
          {source.kind === 'sale' ? (
            <label>Jumlah diterima (Rp)
              <input className={field} type="number" name="amount" min="0.01" step="0.01" max="999999999999.99" required />
            </label>
          ) : (
            <div className="rounded-xl bg-emerald-50 p-3 text-emerald-900">
              {source.invoice_number ? 'Faktur ' + source.invoice_number : 'Sesuai total PO'}
              <strong className="block text-lg">{money.format(source.amount!)}</strong>
            </div>
          )}
          <label>Tanggal transaksi (WIB)
            <input className={field} type="date" name="posted_on" defaultValue={source.kind === 'sale' ? source.earliest : today}
              min={source.earliest} max={today} required />
          </label>
          <label>{source.kind === 'invoice' ? 'Nomor faktur' : 'Nomor bukti pembayaran'}
            <input className={field} name="document" required maxLength={100} />
          </label>
          <label>Nama pencatat<input className={field} name="recorded_by" autoComplete="off" required maxLength={100} /></label>
        </div>
        <label className="flex items-start gap-2">
          <input className="mt-1 size-4 shrink-0" type="checkbox" name="confirmed" required />
          {description[source.kind]} Jurnal ini akan disimpan permanen.
        </label>
        {error && <p role="alert" className="text-rose-700">{error}</p>}
        <button type="submit" className="primary-button">{busy ? 'Menyimpan…' : 'Catat dan buat jurnal'}</button>
      </fieldset>
    </form>
  );
}

function TransactionPicker({ report, secret, onPosted }: {
  report: BookReport;
  secret: string;
  onPosted: (month: string) => void;
}) {
  const [kind, setKind] = useState<EntryKind>('invoice');
  const [selected, setSelected] = useState('');
  const sources = [...report.purchases, ...report.sales];
  const options = sources.filter(row => row.kind === kind);
  const source = options.find(row => row.id === selected);
  return (
    <section className="panel space-y-4 p-5 text-sm">
      <div>
        <h2 className="text-lg font-bold">Konfirmasi transaksi</h2>
        <p className="mt-1 text-slate-600">Jurnal dibuat dari bukti transaksi. Aplikasi tidak mentransfer uang atau mengubah stok.</p>
      </div>
      <div role="group" aria-label="Jenis transaksi" className="grid gap-2 sm:grid-cols-3">
        {(Object.keys(entryLabels) as EntryKind[]).map(key => (
          <button key={key} type="button" aria-pressed={kind === key}
            onClick={() => { setKind(key); setSelected(''); }}
            className="rounded-xl border border-slate-200 p-3 text-left font-semibold hover:border-emerald-700 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-50 aria-pressed:text-emerald-900">
            {entryLabels[key]} ({sources.filter(row => row.kind === key).length})
          </button>
        ))}
      </div>
      <p className="text-slate-600">{kind === 'sale' ? 'Penjualan pada bulan pilihan yang belum dibukukan. Isi nilai yang benar-benar diterima.' :
        kind === 'invoice' ? 'PO yang sudah disetujui dan belum memiliki faktur, dari semua bulan.' :
          'Faktur yang belum lunas, dari semua bulan. Hanya pelunasan penuh yang didukung.'}</p>
      {options.length ? (
        <label className="block font-medium">Pilih transaksi
          <select className={field} value={selected} onChange={e => setSelected(e.target.value)}>
            <option value="">Pilih dari daftar</option>
            {options.map(row => <option key={row.id} value={row.id}>
              {row.earliest} · {row.label}{row.amount ? ' · ' + money.format(row.amount) : ''}
            </option>)}
          </select>
        </label>
      ) : <p className="rounded-xl bg-slate-50 p-3">Belum ada transaksi yang perlu dicatat untuk jenis ini.</p>}
      {source && <PostingForm key={source.id} source={source} today={report.today} secret={secret} onPosted={onPosted} />}
    </section>
  );
}

function Journal({ report, month }: { report: BookReport; month: string }) {
  function download() {
    const link = document.createElement('a');
    const file = new Blob(['\uFEFF', journalCsv(report.entries)], { type: 'text/csv;charset=utf-8' });
    link.href = URL.createObjectURL(file);
    link.download = 'jurnal-' + month + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <section className="panel">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5">
        <h2 className="flex items-center gap-2 font-bold"><BookOpen size={18} /> Jurnal {month} ({report.entries.length})</h2>
        <button type="button" className="toolbar-button disabled:opacity-50" disabled={!report.entries.length} onClick={download}>
          <Download size={16} /> Unduh CSV
        </button>
      </div>
      {!report.entries.length && <p className="px-5 pb-5 text-sm text-slate-600">Belum ada jurnal pada bulan pilihan.</p>}
      {report.entries.map(entry => (
        <article key={entry.id} className="space-y-2 border-t border-slate-200 p-5 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <h3 className="font-bold">{entryLabels[entry.kind]} · {entry.reference}</h3>
            <strong>{money.format(entry.amount)}</strong>
          </div>
          <p>Debit · {entry.debit} &nbsp; / &nbsp; Kredit · {entry.credit}</p>
          <p className="text-xs text-slate-600">{entry.posted_on} · Bukti {entry.document} · Dicatat oleh {entry.recorded_by}</p>
        </article>
      ))}
    </section>
  );
}

export function BooksTab() {
  const [month, setMonth] = useState(() => todayWib().slice(0,7));
  const [secret, setSecret] = useState('');
  const [locked, setLocked] = useState(false);
  const [report, setReport] = useState<BookReport>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  function reload(nextMonth = month, message = '') {
    setMonth(nextMonth);
    setNotice(message);
    setError('');
    setReport(undefined);
    setRevision(value => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const res = await fetch('/api/books?month=' + month, {
          signal: controller.signal, cache: 'no-store', headers: { 'x-books-key': secret },
        });
        const json = await res.json();
        if (controller.signal.aborted) return;
        if (res.status === 403) {
          setLocked(true);
          if (secret) setError(json.error);
          return;
        }
        if (!res.ok || !json.success) throw new Error(json.error || 'Gagal memuat jurnal.');
        setReport(json.data);
        setError('');
        setLocked(false);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Gagal memuat jurnal.');
      }
    }
    void read();
    return () => controller.abort();
  }, [secret, month, revision]);

  if (locked) return (
    <form className="panel max-w-md space-y-4 p-5" onSubmit={event => {
      event.preventDefault();
      setSecret(String(new FormData(event.currentTarget).get('key')));
      reload();
    }}>
      <label className="block">Kunci pembukuan<input type="password" name="key" required autoComplete="off" className={field} /></label>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <button className="primary-button"><Lock size={17} /> Buka pembukuan</button>
    </form>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex flex-wrap items-center gap-3 text-sm font-medium">Periode jurnal
          <input type="month" className="rounded-xl border border-slate-300 bg-white px-3"
            value={month} onChange={e => { if (e.target.value) reload(e.target.value); }} />
        </label>
        <div className="flex gap-2">
          <button className="toolbar-button" onClick={() => reload()}><RefreshCw size={16} /> Muat ulang</button>
          {secret && <button className="toolbar-button" onClick={() => { setSecret(''); setLocked(true); reload(); }}>Kunci</button>}
        </div>
      </div>
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
      {!report && !error && <p role="status">Memuat jurnal…</p>}
      {report && (
        <>
          <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['Kas masuk', report.cash_in], ['Kas keluar', report.cash_out],
              ['Arus kas bersih', report.cash_in - report.cash_out], ['Utang saat ini · semua bulan', report.outstanding],
            ].map(([label, value]) => (
              <div key={label} className="panel p-4">
                <dt className="text-sm text-slate-600">{label}</dt>
                <dd className="mt-2 text-xl font-bold tabular-nums">{money.format(Number(value))}</dd>
              </div>
            ))}
          </dl>
          <TransactionPicker report={report} secret={secret} onPosted={period => reload(period,'Transaksi dan jurnal berhasil dicatat.')} />
          <Journal report={report} month={month} />
        </>
      )}
    </div>
  );
}
