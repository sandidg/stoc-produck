'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import type { SyncStatusDetail } from '@/lib/use-store-data';

export function SyncStatusBanner() {
  const [detail, setDetail] = useState<SyncStatusDetail>({
    status: 'idle',
    error: null,
    lastSyncedAt: null,
  });

  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<SyncStatusDetail>;
      if (custom.detail) {
        setDetail(custom.detail);
      }
    };

    window.addEventListener('store-sync-status', handler);
    return () => window.removeEventListener('store-sync-status', handler);
  }, []);

  if (detail.status === 'error' && detail.error) {
    return (
      <div className="mb-4 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5 shadow-sm">
        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
        <div className="flex-1">
          <p className="font-bold">Peringatan Penyimpanan Database</p>
          <p className="mt-0.5 text-rose-700">{detail.error}</p>
        </div>
      </div>
    );
  }

  if (detail.status === 'syncing') {
    return (
      <div className="mb-4 px-3.5 py-2 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 text-xs flex items-center gap-2">
        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
        <span>Menyinkronkan data dengan database server...</span>
      </div>
    );
  }

  if (detail.status === 'synced' && detail.lastSyncedAt) {
    return (
      <div className="mb-4 px-3.5 py-2 rounded-xl bg-emerald-50/70 border border-emerald-200/70 text-emerald-700 text-[11px] flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          Data terhubung &amp; tersimpan permanen di database cloud
        </span>
        <span className="text-emerald-600/80 hidden sm:inline">
          Sinkron: {new Date(detail.lastSyncedAt).toLocaleTimeString('id-ID')}
        </span>
      </div>
    );
  }

  return null;
}
