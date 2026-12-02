'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { Product, Transaction } from '@/types';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import { localDate } from '@/lib/utils/store-summary';

const DATA_CHANGED_EVENT = 'store-data-changed';
const SYNC_STATUS_EVENT = 'store-sync-status';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export interface OperationResult {
  ok: boolean;
  error?: string;
}

export interface SyncStatusDetail {
  status: SyncStatus;
  error: string | null;
  lastSyncedAt: string | null;
}

function readCache<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCache<T>(key: string, value: T[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error('LocalStorage cache write error:', e);
  }
}

function emitSyncStatus(detail: SyncStatusDetail) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SYNC_STATUS_EVENT, { detail }));
}

async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function mapDbProduct(p: any): Product {
  return {
    id: String(p.id),
    user_id: String(p.user_id),
    sku: p.sku || null,
    name: p.name,
    category: p.category || 'Umum',
    buy_price: Number(p.buy_price) || 0,
    sell_price: Number(p.sell_price) || 0,
    stock: Number(p.stock) || 0,
    min_stock: Number(p.min_stock) || 0,
    unit: p.unit || 'pcs',
    created_at: p.created_at || '',
    updated_at: p.updated_at || '',
  };
}

function mapDbTransaction(t: any): Transaction {
  return {
    id: String(t.id),
    user_id: String(t.user_id),
    type: t.type,
    category: t.category || 'Umum',
    amount: Number(t.amount) || 0,
    description: t.description || null,
    date: String(t.date),
    source: t.source || 'manual',
    created_at: t.created_at || '',
  };
}

function cleanProductPayload(p: Product, userId: string): Record<string, any> {
  return {
    id: String(p.id),
    user_id: userId,
    sku: p.sku || null,
    name: p.name || 'Produk Tanpa Nama',
    category: p.category || 'Umum',
    buy_price: Math.max(0, Number(p.buy_price) || 0),
    sell_price: Math.max(0, Number(p.sell_price) || 0),
    stock: Math.max(0, Math.floor(Number(p.stock) || 0)),
    min_stock: Math.max(0, Math.floor(Number(p.min_stock) || 0)),
    unit: p.unit || 'pcs',
    created_at: p.created_at && p.created_at.trim() ? p.created_at : new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

function cleanTransactionPayload(t: Transaction, userId: string): Record<string, any> {
  return {
    id: String(t.id),
    user_id: userId,
    type: t.type === 'pengeluaran' ? 'pengeluaran' : 'pemasukan',
    category: t.category || 'Umum',
    amount: Math.max(0, Number(t.amount) || 0),
    description: t.description || null,
    date: t.date || localDate(),
    source: t.source || 'manual',
    created_at: t.created_at && t.created_at.trim() ? t.created_at : new Date().toISOString(),
  };
}

export function useStoreData() {
  const [products, setProducts] = useState<Product[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [ready, setReady] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [storeName, setStoreName] = useState<string>('Toko Berkah Utama');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const supabaseRef = useRef(createClient());
  const supabase = supabaseRef.current;
  const isConfigured = isSupabaseConfigured();
  const lastSyncedAtRef = useRef<string | null>(null);
  const inFlightFetchRef = useRef<Promise<void> | null>(null);
  const pendingFetchRef = useRef(false);

  const updateSync = useCallback((status: SyncStatus, error: string | null, syncedAt?: string | null) => {
    const effectiveSyncedAt = syncedAt !== undefined ? syncedAt : lastSyncedAtRef.current;
    setSyncStatus(status);
    setSyncError(error);
    if (effectiveSyncedAt) {
      lastSyncedAtRef.current = effectiveSyncedAt;
      setLastSyncedAt(effectiveSyncedAt);
    }
    emitSyncStatus({ status, error, lastSyncedAt: effectiveSyncedAt });
  }, []);

  const fetchAllRows = useCallback(
    async (table: 'products' | 'transactions', uid: string, orderCol: string) => {
      const pageSize = 1000;
      let from = 0;
      const all: any[] = [];

      while (true) {
        const { data, error } = await supabase
          .from(table)
          .select('*')
          .eq('user_id', uid)
          .order(orderCol, { ascending: false })
          .range(from, from + pageSize - 1);

        if (error) throw error;
        if (!data || data.length === 0) break;

        all.push(...data);
        if (data.length < pageSize) break;
        from += pageSize;
      }

      return all;
    },
    [supabase]
  );

  const runFetch = useCallback(async () => {
    if (!isConfigured) {
      updateSync(
        'error',
        'Database Supabase belum dikonfigurasi. Data tidak akan tersimpan permanen.'
      );
      setReady(true);
      return;
    }

    updateSync('syncing', null);

    try {
      const { data: userData, error: userErr } = await withTimeout(
        supabase.auth.getUser(),
        15000,
        'Koneksi ke server autentikasi Supabase timeout. Periksa koneksi internet atau status project Supabase Anda.'
      );
      if (userErr || !userData?.user) {
        updateSync('error', 'Sesi login tidak valid atau kedaluwarsa. Silakan login ulang.');
        setReady(true);
        return;
      }

      const uid = userData.user.id;
      setUserId(uid);

      const metaStore = userData.user.user_metadata?.store_name;
      if (metaStore) setStoreName(metaStore);

      const prodCacheKey = `inventoryProducts_${uid}`;
      const transCacheKey = `cashbookTransactions_${uid}`;

      // Tampilkan cache lokal milik user sementara menunggu server
      const cachedProds = readCache<Product>(prodCacheKey);
      const cachedTrans = readCache<Transaction>(transCacheKey);
      if (cachedProds.length > 0 || cachedTrans.length > 0) {
        setProducts(cachedProds);
        setTransactions(cachedTrans);
      }

      const [dbProducts, dbTransactions] = await withTimeout(
        Promise.all([
          fetchAllRows('products', uid, 'created_at'),
          fetchAllRows('transactions', uid, 'date'),
        ]),
        15000,
        'Koneksi ke database Supabase timeout. Silakan coba muat ulang halaman.'
      );

      const mappedProds = dbProducts.map(mapDbProduct);
      const mappedTrans = dbTransactions.map(mapDbTransaction);

      setProducts(mappedProds);
      setTransactions(mappedTrans);
      writeCache(prodCacheKey, mappedProds);
      writeCache(transCacheKey, mappedTrans);

      const nowIso = new Date().toISOString();
      updateSync('synced', null, nowIso);
      setReady(true);
    } catch (err: any) {
      const msg = err?.message || 'Gagal mengambil data dari database Supabase.';
      updateSync('error', `Gagal sinkronisasi database: ${msg}`);
      setReady(true);
    }
  }, [isConfigured, supabase, fetchAllRows, updateSync]);

  const fetchFromSupabase = useCallback(async () => {
    if (inFlightFetchRef.current) {
      pendingFetchRef.current = true;
      return inFlightFetchRef.current;
    }

    const promise = (async () => {
      try {
        do {
          pendingFetchRef.current = false;
          await runFetch();
        } while (pendingFetchRef.current);
      } finally {
        inFlightFetchRef.current = null;
      }
    })();

    inFlightFetchRef.current = promise;
    return promise;
  }, [runFetch]);

  useEffect(() => {
    fetchFromSupabase();

    const onCustomChange = () => fetchFromSupabase();
    const onFocus = () => fetchFromSupabase();

    window.addEventListener(DATA_CHANGED_EVENT, onCustomChange);
    window.addEventListener('focus', onFocus);

    let channel: any = null;
    if (isConfigured) {
      try {
        channel = supabase
          .channel('db-realtime-sync')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
            fetchFromSupabase();
          })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, () => {
            fetchFromSupabase();
          })
          .subscribe();
      } catch {
        // Realtime opsional
      }
    }

    return () => {
      window.removeEventListener(DATA_CHANGED_EVENT, onCustomChange);
      window.removeEventListener('focus', onFocus);
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [fetchFromSupabase, isConfigured, supabase]);

  const requireAuthUser = useCallback(async (): Promise<{ uid?: string; error?: string }> => {
    if (!isConfigured) {
      return { error: 'Database Supabase belum dikonfigurasi.' };
    }
    if (userId) return { uid: userId };

    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user) {
      return { error: 'Sesi login berakhir. Silakan login ulang sebelum menyimpan data.' };
    }
    setUserId(data.user.id);
    return { uid: data.user.id };
  }, [isConfigured, userId, supabase]);

  const addProduct = async (product: Product): Promise<OperationResult> => {
    const auth = await requireAuthUser();
    if (!auth.uid) return { ok: false, error: auth.error };

    updateSync('syncing', null);
    const payload = cleanProductPayload(product, auth.uid);

    const { error } = await supabase.from('products').insert(payload);
    if (error) {
      updateSync('error', `Gagal menyimpan barang: ${error.message}`);
      return { ok: false, error: error.message };
    }

    const updated = [mapDbProduct(payload), ...products];
    setProducts(updated);
    writeCache(`inventoryProducts_${auth.uid}`, updated);
    updateSync('synced', null, new Date().toISOString());
    return { ok: true };
  };

  const deleteProduct = async (id: string): Promise<OperationResult> => {
    const auth = await requireAuthUser();
    if (!auth.uid) return { ok: false, error: auth.error };

    updateSync('syncing', null);
    const { error } = await supabase
      .from('products')
      .delete()
      .eq('id', id)
      .eq('user_id', auth.uid);

    if (error) {
      updateSync('error', `Gagal menghapus barang: ${error.message}`);
      return { ok: false, error: error.message };
    }

    const updated = products.filter((p) => p.id !== id);
    setProducts(updated);
    writeCache(`inventoryProducts_${auth.uid}`, updated);
    updateSync('synced', null, new Date().toISOString());
    return { ok: true };
  };

  const addTransaction = async (transaction: Transaction): Promise<OperationResult> => {
    const auth = await requireAuthUser();
    if (!auth.uid) return { ok: false, error: auth.error };

    updateSync('syncing', null);
    const payload = cleanTransactionPayload(transaction, auth.uid);

    const { error } = await supabase.from('transactions').insert(payload);
    if (error) {
      updateSync('error', `Gagal menyimpan transaksi: ${error.message}`);
      return { ok: false, error: error.message };
    }

    const updated = [mapDbTransaction(payload), ...transactions];
    setTransactions(updated);
    writeCache(`cashbookTransactions_${auth.uid}`, updated);
    updateSync('synced', null, new Date().toISOString());
    return { ok: true };
  };

  const deleteTransaction = async (id: string): Promise<OperationResult> => {
    const auth = await requireAuthUser();
    if (!auth.uid) return { ok: false, error: auth.error };

    updateSync('syncing', null);
    const { error } = await supabase
      .from('transactions')
      .delete()
      .eq('id', id)
      .eq('user_id', auth.uid);

    if (error) {
      updateSync('error', `Gagal menghapus transaksi: ${error.message}`);
      return { ok: false, error: error.message };
    }

    const updated = transactions.filter((t) => t.id !== id);
    setTransactions(updated);
    writeCache(`cashbookTransactions_${auth.uid}`, updated);
    updateSync('synced', null, new Date().toISOString());
    return { ok: true };
  };

  const recordStockMovement = async (params: {
    product: Product;
    type: 'in' | 'out';
    qty: number;
    unitPrice: number;
    notes: string;
  }): Promise<OperationResult> => {
    const auth = await requireAuthUser();
    if (!auth.uid) return { ok: false, error: auth.error };

    const { product, type, qty, unitPrice, notes } = params;
    const newStock = type === 'in' ? product.stock + qty : product.stock - qty;
    if (newStock < 0) {
      return { ok: false, error: `Stok tidak mencukupi! Sisa stok: ${product.stock}` };
    }

    updateSync('syncing', null);

    const itemDetail = `${product.name} (${qty} ${product.unit})`;
    const cleanNotes = notes.trim();
    const finalDescription = cleanNotes ? `${itemDetail} • ${cleanNotes}` : itemDetail;

    const txId = crypto.randomUUID();
    const txPayload = cleanTransactionPayload(
      {
        id: txId,
        user_id: auth.uid,
        type: type === 'in' ? 'pengeluaran' : 'pemasukan',
        category: type === 'in' ? 'Pembelian Stok Barang' : 'Penjualan Barang',
        amount: qty * unitPrice,
        description: finalDescription,
        date: localDate(),
        source: type === 'in' ? 'restock_inventory' : 'sale_inventory',
        created_at: new Date().toISOString(),
      },
      auth.uid
    );

    const { error: txErr } = await supabase.from('transactions').insert(txPayload);
    if (txErr) {
      updateSync('error', `Gagal mencatat transaksi kas: ${txErr.message}`);
      return { ok: false, error: txErr.message };
    }

    const updatedAt = new Date().toISOString();
    const { error: prodErr } = await supabase
      .from('products')
      .update({ stock: newStock, updated_at: updatedAt })
      .eq('id', product.id)
      .eq('user_id', auth.uid);

    if (prodErr) {
      // Rollback transaksi jika update stok gagal
      await supabase.from('transactions').delete().eq('id', txId).eq('user_id', auth.uid);
      updateSync('error', `Gagal memperbarui stok barang: ${prodErr.message}`);
      return { ok: false, error: prodErr.message };
    }

    const updatedProducts = products.map((p) =>
      p.id === product.id ? { ...p, stock: newStock, updated_at: updatedAt } : p
    );
    const updatedTransactions = [mapDbTransaction(txPayload), ...transactions];

    setProducts(updatedProducts);
    setTransactions(updatedTransactions);
    writeCache(`inventoryProducts_${auth.uid}`, updatedProducts);
    writeCache(`cashbookTransactions_${auth.uid}`, updatedTransactions);
    updateSync('synced', null, updatedAt);

    return { ok: true };
  };

  const importBackupData = async (backup: {
    products?: Product[];
    transactions?: Transaction[];
  }): Promise<OperationResult> => {
    const auth = await requireAuthUser();
    if (!auth.uid) return { ok: false, error: auth.error };

    updateSync('syncing', null);

    try {
      if (Array.isArray(backup.products) && backup.products.length > 0) {
        const prodPayloads = backup.products.map((p) => cleanProductPayload(p, auth.uid!));
        const { error: prodErr } = await supabase
          .from('products')
          .upsert(prodPayloads, { onConflict: 'id' });
        if (prodErr) throw prodErr;
      }

      if (Array.isArray(backup.transactions) && backup.transactions.length > 0) {
        const transPayloads = backup.transactions.map((t) => cleanTransactionPayload(t, auth.uid!));
        const { error: transErr } = await supabase
          .from('transactions')
          .upsert(transPayloads, { onConflict: 'id' });
        if (transErr) throw transErr;
      }

      await fetchFromSupabase();
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || 'Gagal memulihkan data backup ke database.';
      updateSync('error', msg);
      return { ok: false, error: msg };
    }
  };

  return {
    products,
    transactions,
    ready,
    userId,
    storeName,
    syncStatus,
    syncError,
    lastSyncedAt,
    refresh: fetchFromSupabase,
    addProduct,
    deleteProduct,
    addTransaction,
    deleteTransaction,
    recordStockMovement,
    importBackupData,
  };
}
