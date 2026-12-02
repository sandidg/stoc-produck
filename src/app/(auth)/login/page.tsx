'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Store, Mail, Lock, ArrowRight, Eye, EyeOff, AlertTriangle } from 'lucide-react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const supabase = createClient();
  const configured = isSupabaseConfigured();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);

    if (!configured) {
      setErrorMsg(
        'Database Supabase belum dikonfigurasi di Environment Variables (NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_ANON_KEY). Silakan atur di Vercel / .env.local agar data tersimpan permanen.'
      );
      setLoading(false);
      return;
    }

    const cleanEmail = email.toLowerCase().trim();

    try {
      const authPromise = supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('NETWORK_TIMEOUT')), 10000)
      );

      const { data, error } = await Promise.race([authPromise, timeoutPromise]);

      if (error) {
        if (error.message.toLowerCase().includes('invalid login credentials')) {
          setErrorMsg('Email atau kata sandi salah.');
        } else if (error.message.toLowerCase().includes('email not confirmed')) {
          setErrorMsg('Email belum dikonfirmasi. Silakan cek kotak masuk / spam email Anda.');
        } else {
          setErrorMsg(error.message);
        }
        setLoading(false);
        return;
      }

      if (!data?.user) {
        setErrorMsg('Gagal mendapatkan sesi pengguna. Silakan coba lagi.');
        setLoading(false);
        return;
      }

      const profileData = {
        fullName: data.user.user_metadata?.full_name || cleanEmail.split('@')[0],
        storeName: data.user.user_metadata?.store_name || 'Toko Utama',
        email: cleanEmail,
      };

      if (typeof window !== 'undefined') {
        localStorage.setItem('userProfile', JSON.stringify(profileData));
      }

      // Pastikan profil tersimpan di tabel profiles Supabase menggunakan UUID user
      const { error: profileErr } = await supabase.from('profiles').upsert({
        id: data.user.id,
        email: cleanEmail,
        full_name: profileData.fullName,
        store_name: profileData.storeName,
        updated_at: new Date().toISOString(),
      });

      if (profileErr) {
        console.warn('Gagal memperbarui tabel profiles:', profileErr.message);
      }

      window.location.href = '/dashboard';
    } catch (err: any) {
      if (err?.message === 'NETWORK_TIMEOUT' || err?.message?.includes('Failed to fetch')) {
        setErrorMsg(
          'Tidak dapat terhubung ke server database Supabase (timeout / project nonaktif atau di-pause). Periksa dashboard Supabase dan Environment Variables Anda.'
        );
      } else {
        setErrorMsg(err?.message || 'Terjadi kesalahan saat masuk. Silakan coba lagi.');
      }
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex p-3 bg-brand-600 text-white rounded-2xl shadow-lg shadow-brand-500/30">
            <Store className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Kas & Inventaris Toko</h1>
          <p className="text-xs text-slate-500">Masuk untuk mengelola keuangan & stok barang Anda</p>
        </div>

        {!configured && (
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-xl flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              Koneksi database Supabase belum dikonfigurasi. Tambahkan{' '}
              <code className="font-mono font-bold">NEXT_PUBLIC_SUPABASE_URL</code> dan{' '}
              <code className="font-mono font-bold">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> di Vercel Environment Variables.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email Toko</label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@tokomu.com"
                className="w-full pl-10 pr-4 py-3 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Kata Sandi</label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-10 py-3 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 focus:outline-none"
                title={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 bg-brand-600 hover:bg-brand-700 active:bg-brand-800 disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-lg shadow-brand-600/30 transition-all flex items-center justify-center gap-2"
          >
            {loading ? 'Memproses...' : 'Masuk ke Dashboard'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="pt-2 text-center border-t border-slate-100">
          <p className="text-xs text-slate-600">
            Belum punya akun?{' '}
            <Link href="/register" className="font-bold text-brand-600 hover:underline">
              Daftar Akun Baru
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
