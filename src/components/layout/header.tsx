'use client';

import { useState, useEffect } from 'react';
import { Calendar, LogOut } from 'lucide-react';
import { formatDateIndonesian } from '@/lib/utils/date';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';

interface HeaderProps {
  storeName?: string;
  userEmail?: string;
}

export function Header({ storeName: defaultStoreName, userEmail: defaultUserEmail }: HeaderProps) {
  const today = formatDateIndonesian(new Date());
  const supabase = createClient();

  const [displayName, setDisplayName] = useState('Pemilik Toko');
  const [displayStore, setDisplayStore] = useState('Toko Utama');

  useEffect(() => {
    const loadProfile = async () => {
      if (typeof window !== 'undefined') {
        const saved = localStorage.getItem('userProfile');
        if (saved) {
          try {
            const parsed = JSON.parse(saved);
            if (parsed.fullName) setDisplayName(parsed.fullName);
            else if (parsed.email) setDisplayName(parsed.email);

            if (parsed.storeName) setDisplayStore(parsed.storeName);
          } catch {
            // Abaikan JSON rusak
          }
        }
      }

      if (isSupabaseConfigured()) {
        try {
          const { data } = await supabase.auth.getUser();
          if (data?.user) {
            const fullName =
              data.user.user_metadata?.full_name ||
              data.user.email?.split('@')[0] ||
              defaultUserEmail ||
              'Pemilik Toko';
            const storeName =
              data.user.user_metadata?.store_name ||
              defaultStoreName ||
              'Toko Utama';

            setDisplayName(fullName);
            setDisplayStore(storeName);

            if (typeof window !== 'undefined') {
              localStorage.setItem(
                'userProfile',
                JSON.stringify({
                  fullName,
                  storeName,
                  email: data.user.email,
                })
              );
            }
          }
        } catch {
          // Gunakan nilai default/cache
        }
      }
    };

    loadProfile();
  }, [defaultStoreName, defaultUserEmail, supabase]);

  const handleLogout = async () => {
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('userProfile');
        document.cookie = 'demo_session=; path=/; max-age=0; SameSite=Lax';
      }
      await supabase.auth.signOut();
    } catch (err) {
      console.error('Logout error:', err);
    } finally {
      window.location.href = '/login';
    }
  };

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-40 px-4 md:px-8 py-3.5 flex items-center justify-between shadow-sm">
      <div className="flex items-center gap-3">
        <div>
          <h2 className="font-bold text-slate-800 text-base md:text-lg leading-tight">{displayStore}</h2>
          <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5">
            <Calendar className="w-3.5 h-3.5 text-brand-600" />
            <span>{today}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="flex flex-col text-right">
          <span className="text-xs sm:text-sm font-bold text-slate-800 tracking-tight">{displayName}</span>
          <span className="text-[10px] text-brand-600 font-medium bg-brand-50 px-2 py-0.5 rounded-full inline-block">
            Pemilik Toko
          </span>
        </div>

        <button
          onClick={handleLogout}
          title="Keluar dari Aplikasi"
          className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-xs rounded-xl border border-rose-200 transition-all shadow-sm active:scale-95 ml-1"
        >
          <LogOut className="w-4 h-4" />
          <span className="hidden sm:inline">Keluar</span>
        </button>
      </div>
    </header>
  );
}
