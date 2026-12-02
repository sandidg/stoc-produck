'use client';

import { useState } from 'react';
import { useStoreData } from '@/lib/use-store-data';
import { localDate, dailySummary } from '@/lib/utils/store-summary';
import { Search, PlusCircle, ArrowUpCircle, ArrowDownCircle, Trash2, Check, AlertCircle } from 'lucide-react';
import { formatRupiah } from '@/lib/utils/currency';
import { formatDateIndonesian } from '@/lib/utils/date';
import { ExportButtons } from '@/components/export/export-buttons';

import { Transaction } from '@/types';
import { ConfirmModal } from '@/components/ui/confirm-modal';
import { parseTransactionDetails } from '@/lib/utils/transaction-helper';



export default function BukuKasPage() {
  const { products, transactions, ready, userId, storeName, addTransaction, deleteTransaction } = useStoreData();

  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'pemasukan' | 'pengeluaran'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Modal konfirmasi hapus state
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  // Form modal/card state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newType, setNewType] = useState<'pemasukan' | 'pengeluaran'>('pemasukan');
  const [newCategory, setNewCategory] = useState('Penjualan');
  const [newProductName, setNewProductName] = useState('');
  const [newQty, setNewQty] = useState(1);
  const [newAmount, setNewAmount] = useState(0);
  const [newDescription, setNewDescription] = useState('');
  const [newDate, setNewDate] = useState(localDate());

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const confirmDeleteTransaction = async () => {
    if (!deleteTargetId || submitting) return;
    const idToDelete = deleteTargetId;
    setSubmitting(true);
    const res = await deleteTransaction(idToDelete);
    setSubmitting(false);
    setDeleteTargetId(null);

    if (res.ok) {
      showToast('Transaksi berhasil dihapus dari database.', 'success');
    } else {
      showToast(res.error || 'Gagal menghapus transaksi dari database.', 'error');
    }
  };

  const handleAddTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newAmount <= 0 || submitting) return;

    let finalDesc = newDescription.trim();
    if (newProductName.trim()) {
      const itemPart = `${newProductName.trim()} (${newQty || 1} pcs)`;
      finalDesc = finalDesc ? `${itemPart} • ${finalDesc}` : itemPart;
    }

    setSubmitting(true);
    const newTrans: Transaction = {
      id: crypto.randomUUID(),
      user_id: userId || '',
      type: newType,
      category: newCategory.trim() || 'Umum',
      amount: Number(newAmount),
      description: finalDesc,
      date: newDate || localDate(),
      source: 'manual',
      created_at: new Date().toISOString(),
    };

    const res = await addTransaction(newTrans);
    setSubmitting(false);

    if (res.ok) {
      setShowAddForm(false);
      setNewAmount(0);
      setNewProductName('');
      setNewQty(1);
      setNewDescription('');
      setNewDate(localDate());
      showToast('Transaksi berhasil disimpan ke database!', 'success');
    } else {
      showToast(res.error || 'Gagal menyimpan transaksi ke database.', 'error');
    }
  };

  const filteredTransactions = transactions.filter((t) => {
    const matchSearch =
      t.category.toLowerCase().includes(search.toLowerCase()) ||
      (t.description && t.description.toLowerCase().includes(search.toLowerCase()));
    const matchType = filterType === 'all' || t.type === filterType;
    const matchDateStart = !startDate || t.date >= startDate;
    const matchDateEnd = !endDate || t.date <= endDate;

    return matchSearch && matchType && matchDateStart && matchDateEnd;
  });

  const totalIncome = filteredTransactions
    .filter((t) => t.type === 'pemasukan')
    .reduce((sum, t) => sum + t.amount, 0);

  const totalExpense = filteredTransactions
    .filter((t) => t.type === 'pengeluaran')
    .reduce((sum, t) => sum + t.amount, 0);

  // Hitung saldo dinamis dari semua transaksi (bukan hanya filtered)
  const today = localDate();
  const liveSummary = dailySummary(transactions, today);

  if (!ready) return <p role="status">Memuat data toko...</p>;

  return (
    <div className="space-y-6">
      {/* Header & Quick Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Buku Kas & Riwayat Transaksi</h1>
          <p className="text-sm text-slate-500">Catat transaksi pemasukan/pengeluaran manual & ekspor laporan.</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => setShowAddForm(!showAddForm)}
            className="flex items-center gap-2 px-4 py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-semibold text-xs sm:text-sm rounded-xl shadow-sm transition-all"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Tambah Transaksi</span>
          </button>

          <ExportButtons
            transactions={filteredTransactions}
            products={products}
            summary={{
              openingBalance: liveSummary.openingBalance,
              totalIncome,
              totalExpense,
              closingBalance: liveSummary.openingBalance + totalIncome - totalExpense,
            }}
            storeName={storeName}
          />
        </div>
      </div>

      {toast && (
        <div
          className={`px-4 py-3 rounded-xl shadow-lg flex items-center gap-2 text-sm ${
            toast.type === 'error'
              ? 'bg-rose-600 text-white'
              : 'bg-slate-900 text-white'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-200 shrink-0" />
          ) : (
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Form Card Tambah Transaksi */}
      {showAddForm && (
        <div className="bg-white p-5 rounded-2xl border border-brand-200 shadow-md">
          <h3 className="font-bold text-slate-800 text-base mb-3">Form Catat Transaksi Manual</h3>
          <form onSubmit={handleAddTransaction} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Tipe Transaksi</label>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as any)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              >
                <option value="pemasukan">Pemasukan (Kas Masuk)</option>
                <option value="pengeluaran">Pengeluaran (Kas Keluar)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Kategori</label>
              <input
                type="text"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="Contoh: Penjualan Barang / Operasional"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Nama Barang (Opsional)</label>
              <input
                type="text"
                list="product-list-suggestions"
                value={newProductName}
                onChange={(e) => setNewProductName(e.target.value)}
                placeholder="Pilih atau ketik barang"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              />
              <datalist id="product-list-suggestions">
                {products.map((p) => (
                  <option key={p.id} value={p.name} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Jumlah (Qty)</label>
              <input
                type="number"
                min="1"
                value={newQty}
                onChange={(e) => setNewQty(Number(e.target.value))}
                placeholder="1"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Nominal Jumlah (Rp)</label>
              <input
                type="number"
                value={newAmount}
                onChange={(e) => setNewAmount(Number(e.target.value))}
                placeholder="0"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Tanggal</label>
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Catatan Keterangan</label>
              <input
                type="text"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Detail catatan (misal: AFFILIATE, Pembeli A, dll)"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 mt-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-4 py-2 bg-slate-100 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-200"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 bg-brand-600 text-white font-semibold text-xs rounded-xl hover:bg-brand-700 disabled:opacity-60 shadow-sm"
              >
                {submitting ? 'Menyimpan...' : 'Simpan Transaksi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Ringkasan Filter & Total */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-emerald-50 border border-emerald-200/70 p-4 rounded-2xl flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ArrowDownCircle className="w-8 h-8 text-emerald-600" />
            <div>
              <p className="text-xs text-emerald-800 font-medium">Total Pemasukan (Filtered)</p>
              <p className="text-xl font-bold text-emerald-700">{formatRupiah(totalIncome)}</p>
            </div>
          </div>
        </div>

        <div className="bg-rose-50 border border-rose-200/70 p-4 rounded-2xl flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ArrowUpCircle className="w-8 h-8 text-rose-600" />
            <div>
              <p className="text-xs text-rose-800 font-medium">Total Pengeluaran (Filtered)</p>
              <p className="text-xl font-bold text-rose-700">{formatRupiah(totalExpense)}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Controls Bar: Search, Type Filter, Date Range */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-center justify-between gap-3">
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari transaksi..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          {/* Filter Type */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
            <button
              onClick={() => setFilterType('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                filterType === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
              }`}
            >
              Semua
            </button>
            <button
              onClick={() => setFilterType('pemasukan')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                filterType === 'pemasukan' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-500'
              }`}
            >
              Masuk
            </button>
            <button
              onClick={() => setFilterType('pengeluaran')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                filterType === 'pengeluaran' ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-500'
              }`}
            >
              Keluar
            </button>
          </div>

          {/* Date Range Inputs */}
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2 py-1.5 border border-slate-300 rounded-xl outline-none"
            />
            <span>s/d</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2 py-1.5 border border-slate-300 rounded-xl outline-none"
            />
          </div>
        </div>
      </div>

      {/* Tabel Transaksi Keuangan */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100/80 text-slate-700 font-bold border-b border-slate-200">
                <th className="p-3.5">Tanggal</th>
                <th className="p-3.5">Tipe</th>
                <th className="p-3.5">Kategori</th>
                <th className="p-3.5">Detail Barang / Qty</th>
                <th className="p-3.5 text-right">Jumlah</th>
                <th className="p-3.5">Catatan / Keterangan</th>
                <th className="p-3.5 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">
                    Tidak ada transaksi yang cocok dengan filter.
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
                        className={`p-3.5 text-right font-extrabold whitespace-nowrap ${
                          t.type === 'pemasukan' ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {formatRupiah(t.amount)}
                      </td>
                      <td className="p-3.5 text-slate-600 font-medium">{note}</td>
                      <td className="p-3.5 text-center whitespace-nowrap">
                        <button
                          onClick={() => setDeleteTargetId(t.id)}
                          title="Hapus Transaksi"
                          className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 hover:text-rose-700 rounded-lg border border-rose-200 transition-all active:scale-95 inline-flex items-center justify-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span className="text-[10px] font-semibold hidden sm:inline">Hapus</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Konfirmasi Hapus Profesional */}
      <ConfirmModal
        isOpen={!!deleteTargetId}
        title="Hapus Transaksi Buku Kas?"
        message="Apakah Anda yakin ingin menghapus data transaksi ini dari Buku Kas secara permanen?"
        confirmText="Hapus Transaksi"
        cancelText="Batal"
        variant="danger"
        onConfirm={confirmDeleteTransaction}
        onCancel={() => setDeleteTargetId(null)}
      />
    </div>
  );
}
