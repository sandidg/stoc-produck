'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Store, Mail, Lock, User, ArrowRight, CheckCircle, Eye, EyeOff, AlertTriangle } from 'lucide-react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';

export default function RegisterPage() {
  const [fullName, setFullName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const supabase = createClient();
  const configured = isSupabaseConfigured();

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!configured) {
      setErrorMsg(
        'Database Supabase belum dikonfigurasi di Environment Variables. Silakan atur NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY terlebih dahulu.'
      );
      setLoading(false);
      return;
    }

    const cleanEmail = email.toLowerCase().trim();

    try {
      const authPromise = supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: fullName.trim() || 'Pemilik Toko',
            store_name: storeName.trim() || 'Toko Utama',
          },
        },
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('NETWORK_TIMEOUT')), 10000)
      );

      const { data, error } = await Promise.race([authPromise, timeoutPromise]);

      if (error) {
        setErrorMsg(error.message);
        setLoading(false);
        return;
      }

      if (data?.user && data?.session) {
        const profileData = {
          fullName: fullName.trim() || 'Pemilik Toko',
          storeName: storeName.trim() || 'Toko Utama',
          email: cleanEmail,
        };

        await supabase.from('profiles').upsert({
          id: data.user.id,
          email: cleanEmail,
          full_name: profileData.fullName,
          store_name: profileData.storeName,
          updated_at: new Date().toISOString(),
        });

        if (typeof window !== 'undefined') {
          localStorage.setItem('userProfile', JSON.stringify(profileData));
        }

        setSuccessMsg('Akun berhasil dibuat! Mengalihkan ke dashboard...');
        setTimeout(() => {
          window.location.href = '/dashboard';
        }, 800);
        return;
      }

      // Jika konfirmasi email aktif di Supabase (session belum terbentuk)
      setSuccessMsg(
        'Pendaftaran berhasil! Silakan cek kotak masuk atau folder spam email Anda untuk verifikasi sebelum masuk.'
      );
      setLoading(false);
    } catch (err: any) {
      if (err?.message === 'NETWORK_TIMEOUT' || err?.message?.includes('Failed to fetch')) {
        setErrorMsg(
          'Tidak dapat terhubung ke server Supabase. Pastikan project Supabase Anda aktif dan Environment Variables benar.'
        );
      } else {
        setErrorMsg(err?.message || 'Gagal mendaftarkan akun. Silakan coba lagi.');
      }
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
        <div className="text-center space-y-1.5">
          <div className="inline-flex p-3 bg-brand-600 text-white rounded-2xl shadow-lg shadow-brand-500/30">
            <Store className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Daftar Akun Toko Baru</h1>
          <p className="text-xs text-slate-500">Buat akun untuk mulai mengelola keuangan & inventaris</p>
        </div>

        {!configured && (
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-xl flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              Koneksi database Supabase belum dikonfigurasi. Lengkapi Environment Variables terlebih dahulu.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-xl flex items-center gap-2">
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleRegister} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Pemilik</label>
            <div className="relative">
              <User className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Contoh: Budi Santoso"
                className="w-full pl-10 pr-4 py-2.5 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Toko / Usaha</label>
            <div className="relative">
              <Store className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="Contoh: Toko Berkah Jaya"
                className="w-full pl-10 pr-4 py-2.5 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email Toko</label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@tokomu.com"
                className="w-full pl-10 pr-4 py-2.5 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Kata Sandi (Password)</label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Bebas kombinasi huruf & angka (min. 6)"
                className="w-full pl-10 pr-10 py-2.5 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 focus:outline-none"
                title={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[10px] text-slate-500 mt-1">
              * Password dapat menggunakan kombinasi huruf (a-z, A-Z), angka, dan simbol.
            </p>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-brand-600 hover:bg-brand-700 active:bg-brand-800 disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-lg shadow-brand-600/30 transition-all flex items-center justify-center gap-2 mt-2"
          >
            {loading ? 'Mendaftarkan...' : 'Daftar Akun Baru'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="pt-2 text-center border-t border-slate-100 space-y-2">
          <p className="text-xs text-slate-600">
            Sudah punya akun?{' '}
            <Link href="/login" className="font-bold text-brand-600 hover:underline">
              Masuk di sini
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
