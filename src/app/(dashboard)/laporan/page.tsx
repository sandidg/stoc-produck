'use client';

import { useState, useRef, useEffect } from 'react';
import { Calendar as CalendarIcon, TrendingUp, TrendingDown, DollarSign, FileSpreadsheet, FileText, Mail, Loader2, CheckCircle2, Download, Upload, Database } from 'lucide-react';
import { formatRupiah } from '@/lib/utils/currency';
import { formatDateIndonesian } from '@/lib/utils/date';
import { exportFinancialReportToExcel } from '@/lib/utils/excel-exporter';
import { exportFinancialReportToPDF } from '@/lib/utils/pdf-exporter';
import { parseTransactionDetails } from '@/lib/utils/transaction-helper';
import { Transaction, Product } from '@/types';

import { useStoreData } from '@/lib/use-store-data';
import { localDate, INITIAL_BALANCE } from '@/lib/utils/store-summary';

export default function LaporanPage() {
  const { products, transactions, ready, storeName, importBackupData } = useStoreData();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [periodType, setPeriodType] = useState<'harian' | 'bulanan' | 'tahunan'>('bulanan');
  const [selectedDate, setSelectedDate] = useState(localDate());
  const [selectedMonth, setSelectedMonth] = useState(localDate().slice(0, 7));
  const [selectedYear, setSelectedYear] = useState(localDate().slice(0, 4));
  const [backupBusy, setBackupBusy] = useState(false);
  const [hasLegacyLocal, setHasLegacyLocal] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const legacyTrans = localStorage.getItem('cashbookTransactions');
      const legacyProds = localStorage.getItem('inventoryProducts');
      const parsedTrans = legacyTrans ? JSON.parse(legacyTrans) : [];
      const parsedProds = legacyProds ? JSON.parse(legacyProds) : [];
      if (
        (Array.isArray(parsedTrans) && parsedTrans.length > 0) ||
        (Array.isArray(parsedProds) && parsedProds.length > 0)
      ) {
        setHasLegacyLocal(true);
      }
    } catch {
      // Abaikan
    }
  }, []);

  // Filter transaksi berdasarkan periode
  const filteredTransactions = transactions.filter((t) => {
    if (periodType === 'harian') {
      return t.date === selectedDate;
    } else if (periodType === 'bulanan') {
      return t.date.startsWith(selectedMonth);
    } else if (periodType === 'tahunan') {
      return t.date.startsWith(selectedYear);
    }
    return true;
  });

  const totalIncome = filteredTransactions
    .filter((t) => t.type === 'pemasukan')
    .reduce((sum, t) => sum + t.amount, 0);

  const totalExpense = filteredTransactions
    .filter((t) => t.type === 'pengeluaran')
    .reduce((sum, t) => sum + t.amount, 0);

  const netProfit = totalIncome - totalExpense;

  // Hitung saldo awal periode secara dinamis:
  // saldo awal = INITIAL_BALANCE + semua transaksi yang terjadi SEBELUM periode ini
  const getPeriodStartDate = () => {
    if (periodType === 'harian') return selectedDate;
    if (periodType === 'bulanan') return `${selectedMonth}-01`;
    return `${selectedYear}-01-01`;
  };
  const periodStart = getPeriodStartDate();
  const openingBalance = transactions
    .filter((t) => t.date < periodStart)
    .reduce((bal, t) => bal + (t.type === 'pemasukan' ? t.amount : -t.amount), INITIAL_BALANCE);

  const getPeriodeString = () => {
    if (periodType === 'harian') return formatDateIndonesian(selectedDate);
    if (periodType === 'bulanan') return `Bulan ${selectedMonth}`;
    return `Tahun ${selectedYear}`;
  };

  // Handler Export (Tepat 1 File Excel berisi 2 sheet)
  const handleExportExcel = () => {
    exportFinancialReportToExcel({
      transactions: filteredTransactions,
      products: products,
      summary: {
        openingBalance,
        totalIncome,
        totalExpense,
        closingBalance: openingBalance + totalIncome - totalExpense,
      },
      storeName,
      periode: getPeriodeString(),
      filename: `Laporan_${periodType.toUpperCase()}_${new Date().toISOString().slice(0, 10)}.xlsx`,
    });
  };

  const handleExportPDF = () => {
    exportFinancialReportToPDF({
      storeName,
      periode: getPeriodeString(),
      summary: {
        openingBalance,
        totalIncome,
        totalExpense,
        closingBalance: openingBalance + totalIncome - totalExpense,
      },
      transactions: filteredTransactions,
      filename: `Laporan_${periodType.toUpperCase()}_${new Date().toISOString().slice(0, 10)}.pdf`,
    });
  };

  const handleDownloadJsonBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      storeName,
      products,
      transactions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Backup_Keuangan_${localDate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupBusy(true);
    setEmailAlert(null);

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await importBackupData({
        products: Array.isArray(parsed.products) ? parsed.products : [],
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      });
      if (res.ok) {
        setEmailAlert({
          type: 'success',
          message: `Backup berhasil dipulihkan (${parsed.products?.length || 0} barang, ${parsed.transactions?.length || 0} transaksi)!`,
        });
      } else {
        setEmailAlert({ type: 'error', message: res.error || 'Gagal memulihkan backup.' });
      }
    } catch (err: any) {
      setEmailAlert({ type: 'error', message: `File backup tidak valid: ${err?.message || 'Error'}` });
    } finally {
      setBackupBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setTimeout(() => setEmailAlert(null), 6000);
    }
  };

  const handleMigrateLegacyLocal = async () => {
    setBackupBusy(true);
    setEmailAlert(null);
    try {
      const legacyProds = JSON.parse(localStorage.getItem('inventoryProducts') || '[]');
      const legacyTrans = JSON.parse(localStorage.getItem('cashbookTransactions') || '[]');
      const res = await importBackupData({
        products: Array.isArray(legacyProds) ? legacyProds : [],
        transactions: Array.isArray(legacyTrans) ? legacyTrans : [],
      });
      if (res.ok) {
        setEmailAlert({
          type: 'success',
          message: `Data lokal browser (${legacyProds.length} barang, ${legacyTrans.length} transaksi) berhasil disinkronkan ke database permanen!`,
        });
      } else {
        setEmailAlert({ type: 'error', message: res.error || 'Gagal migrasi data lokal.' });
      }
    } catch (err: any) {
      setEmailAlert({ type: 'error', message: err?.message || 'Gagal membaca data lokal.' });
    } finally {
      setBackupBusy(false);
      setTimeout(() => setEmailAlert(null), 6000);
    }
  };

  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailAlert, setEmailAlert] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleSendEmail = async () => {
    setSendingEmail(true);
    setEmailAlert(null);
    try {
      const res = await fetch('/api/cron/daily-report', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setEmailAlert({ type: 'success', message: data.message });
      } else {
        setEmailAlert({ type: 'error', message: data.error || 'Gagal mengirim email.' });
      }
    } catch (err: any) {
      setEmailAlert({ type: 'error', message: err.message || 'Gagal menghubungi server email.' });
    } finally {
      setSendingEmail(false);
      setTimeout(() => setEmailAlert(null), 6000);
    }
  };

  if (!ready) return <p role="status">Memuat data toko...</p>;

  return (
    <div className="space-y-6">
      {/* Header & Filter Periode */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Laporan Keuangan</h1>
          <p className="text-sm text-slate-500">Pilih periode laporan (Harian, Bulanan, atau Tahunan) dan unduh data.</p>
        </div>

        {/* Tab Selection: Harian / Bulanan / Tahunan */}
        <div className="flex items-center gap-1.5 bg-slate-200/70 p-1.5 rounded-2xl w-fit">
          <button
            onClick={() => setPeriodType('harian')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              periodType === 'harian' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Laporan Harian
          </button>
          <button
            onClick={() => setPeriodType('bulanan')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              periodType === 'bulanan' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Laporan Bulanan
          </button>
          <button
            onClick={() => setPeriodType('tahunan')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              periodType === 'tahunan' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Laporan Tahunan
          </button>
        </div>
      </div>

      {/* Control Bar: Selector Tanggal/Bulan/Tahun & Tombol Export */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="p-2.5 bg-brand-50 text-brand-600 rounded-xl border border-brand-200">
            <CalendarIcon className="w-5 h-5" />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Filter {periodType === 'harian' ? 'Tanggal' : periodType === 'bulanan' ? 'Bulan & Tahun' : 'Tahun'}
            </label>
            {periodType === 'harian' && (
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="mt-0.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-brand-500"
              />
            )}
            {periodType === 'bulanan' && (
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="mt-0.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-brand-500"
              />
            )}
            {periodType === 'tahunan' && (
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="mt-0.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-brand-500"
              >
                <option value="2026">Tahun 2026</option>
                <option value="2025">Tahun 2025</option>
                <option value="2024">Tahun 2024</option>
              </select>
            )}
          </div>
        </div>

        {/* Tombol Export & Kirim Email */}
        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
          <button
            onClick={handleSendEmail}
            disabled={sendingEmail}
            className="flex items-center gap-2 px-3.5 py-2.5 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 text-white font-bold text-xs sm:text-sm rounded-xl shadow-sm transition-all"
            title="Kirim Laporan Harian ke Email Terdaftar"
          >
            {sendingEmail ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
            <span>{sendingEmail ? 'Mengirim...' : 'Kirim ke Email'}</span>
          </button>
          <button
            onClick={handleExportExcel}
            className="flex items-center gap-2 px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-xs sm:text-sm rounded-xl shadow-sm transition-all"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Excel</span>
          </button>
          <button
            onClick={handleExportPDF}
            className="flex items-center gap-2 px-3.5 py-2.5 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white font-bold text-xs sm:text-sm rounded-xl shadow-sm transition-all"
          >
            <FileText className="w-4 h-4" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* Alert Status Pengiriman Email / Backup */}
      {emailAlert && (
        <div
          className={`p-4 rounded-2xl border text-xs sm:text-sm font-semibold flex items-center gap-3 transition-all ${
            emailAlert.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {emailAlert.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <Mail className="w-5 h-5 text-rose-600 shrink-0" />
          )}
          <span>{emailAlert.message}</span>
        </div>
      )}

      {/* Panel Backup & Pemulihan Data (JSON) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-slate-100 text-slate-700 rounded-xl border border-slate-200">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-800 text-sm">Backup &amp; Pemulihan Data Lengkap (JSON)</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Unduh cadangan seluruh produk ({products.length}) &amp; transaksi ({transactions.length}), atau pulihkan dari file backup JSON. Backup otomatis juga dijadwalkan setiap 3 hari pukul 00.00 WIB ke email terdaftar.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasLegacyLocal && (
            <button
              onClick={handleMigrateLegacyLocal}
              disabled={backupBusy}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-sm transition-all"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Pulihkan Data Lokal Browser</span>
            </button>
          )}
          <button
            onClick={handleDownloadJsonBackup}
            disabled={backupBusy}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-sm transition-all"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Unduh Backup JSON</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportJsonBackup}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={backupBusy}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold text-xs rounded-xl shadow-sm transition-all"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{backupBusy ? 'Memproses...' : 'Impor Backup JSON'}</span>
          </button>
        </div>
      </div>

      {/* Financial Summary Cards untuk Periode Terpilih */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm border-l-4 border-l-emerald-500">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Pemasukan</span>
            <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <span className="text-xl sm:text-2xl font-bold text-emerald-600">{formatRupiah(totalIncome)}</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm border-l-4 border-l-rose-500">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Pengeluaran</span>
            <div className="p-2 bg-rose-50 text-rose-600 rounded-xl">
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>
          <span className="text-xl sm:text-2xl font-bold text-rose-600">{formatRupiah(totalExpense)}</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm border-l-4 border-l-indigo-500">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Laba Bersih Periode Ini</span>
            <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <span className={`text-xl sm:text-2xl font-extrabold ${netProfit >= 0 ? 'text-indigo-600' : 'text-rose-600'}`}>
            {formatRupiah(netProfit)}
          </span>
        </div>
      </div>

      {/* Tabel Data Laporan Periode Terpilih */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-bold text-slate-800 text-sm">
            Rincian Transaksi ({filteredTransactions.length} Transaksi)
          </h3>
          <span className="text-xs font-medium text-slate-500">
            Periode: {periodType.toUpperCase()}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100/70 text-slate-700 font-bold border-b border-slate-200">
                <th className="p-3.5">Tanggal</th>
                <th className="p-3.5">Tipe Transaksi</th>
                <th className="p-3.5">Kategori</th>
                <th className="p-3.5">Detail Barang / Qty</th>
                <th className="p-3.5 text-right">Jumlah (Rp)</th>
                <th className="p-3.5">Catatan / Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    Tidak ada data transaksi pada periode ini.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((t) => {
                  const { itemDetail, note } = parseTransactionDetails(t);
                  return (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="p-3.5 font-medium text-slate-700 whitespace-nowrap">{formatDateIndonesian(t.date)}</td>
                      <td className="p-3.5 whitespace-nowrap">
                        {t.type === 'pemasukan' ? (
                          <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                            PEMASUKAN
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 font-bold text-[10px]">
                            PENGELUARAN
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 font-semibold text-slate-800">{t.category}</td>
                      <td className="p-3.5">
                        {itemDetail !== '-' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200/70 font-bold text-xs">
                            📦 {itemDetail}
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td
                        className={`p-3.5 text-right font-bold whitespace-nowrap ${
                          t.type === 'pemasukan' ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {formatRupiah(t.amount)}
                      </td>
                      <td className="p-3.5 text-slate-600 font-medium">{note}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
