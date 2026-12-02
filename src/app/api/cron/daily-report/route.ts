import { NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { createClient as createServerSessionClient } from '@/lib/supabase/server';
import { createFinancialWorkbook } from '@/lib/utils/excel-exporter';
import { createFinancialPDFDoc } from '@/lib/utils/pdf-exporter';
import { sendDailyReportEmail } from '@/lib/server/mailer';
import { formatDateIndonesian } from '@/lib/utils/date';
import { INITIAL_BALANCE } from '@/lib/utils/store-summary';
import { Product, Transaction } from '@/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface BackupTarget {
  userId?: string;
  storeName: string;
  emails: string[];
}

async function fetchAllAuthUsers(supabase: any) {
  const users: any[] = [];
  let page = 1;
  const perPage = 1000;

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const batch = data?.users || [];
    if (batch.length === 0) break;
    users.push(...batch);
    if (batch.length < perPage) break;
    page += 1;
  }

  return users;
}

async function fetchAllRows(supabase: any, table: 'products' | 'transactions', userId?: string) {
  const pageSize = 1000;
  let from = 0;
  const rows: any[] = [];

  while (true) {
    let query = supabase.from(table).select('*').range(from, from + pageSize - 1);
    if (userId) {
      query = query.eq('user_id', userId);
    }
    const { data, error } = await query;
    if (error) throw error;
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return rows;
}

function mapProduct(p: any): Product {
  return {
    id: String(p.id),
    user_id: String(p.user_id || ''),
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

function mapTransaction(t: any): Transaction {
  return {
    id: String(t.id),
    user_id: String(t.user_id || ''),
    type: t.type,
    category: t.category || 'Umum',
    amount: Number(t.amount) || 0,
    description: t.description || null,
    date: String(t.date),
    source: t.source || 'manual',
    created_at: t.created_at || '',
  };
}

export async function GET(request: Request) {
  return handleDailyReport(request);
}

export async function POST(request: Request) {
  return handleDailyReport(request);
}

async function handleDailyReport(request: Request) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
    const supabaseKey = serviceRoleKey || anonKey;

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        { success: false, error: 'Supabase credentials belum dikonfigurasi di Environment Variables.' },
        { status: 500 }
      );
    }

    // Verifikasi akses: boleh lewat CRON_SECRET atau user login aktif
    const cronSecret = process.env.CRON_SECRET?.trim();
    const authHeader = request.headers.get('authorization');
    const isCronAuthorized = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

    let sessionUser: { id: string; email?: string; storeName?: string } | null = null;
    let sessionClient: ReturnType<typeof createServerSessionClient> | null = null;

    if (!isCronAuthorized) {
      sessionClient = createServerSessionClient();
      const { data: userData } = await sessionClient.auth.getUser();
      if (userData?.user) {
        sessionUser = {
          id: userData.user.id,
          email: userData.user.email,
          storeName: userData.user.user_metadata?.store_name,
        };
      } else if (cronSecret) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
      }
    }

    if (!serviceRoleKey && !sessionUser) {
      return NextResponse.json(
        {
          success: false,
          error:
            'SUPABASE_SERVICE_ROLE_KEY belum disetel di Environment Variables Vercel. Diperlukan agar Cron otomatis dapat membaca seluruh email terdaftar dan data toko melewati RLS.',
        },
        { status: 500 }
      );
    }

    const supabase = serviceRoleKey
      ? createAdminClient(supabaseUrl, serviceRoleKey)
      : sessionClient || createAdminClient(supabaseUrl, supabaseKey);

    let profilesQuery = supabase.from('profiles').select('id, email, store_name, full_name');
    if (sessionUser) {
      profilesQuery = profilesQuery.eq('id', sessionUser.id);
    }
    const { data: profiles, error: profilesErr } = await profilesQuery;
    if (profilesErr) {
      console.warn('Gagal membaca tabel profiles:', profilesErr.message);
    }

    const { searchParams } = new URL(request.url);
    const periodParam = searchParams.get('period');
    const isThreeDayPeriod = periodParam === '3d';

    const now = new Date();
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(now);
    const [year, month, day] = todayStr.split('-').map(Number);
    const todayUtcMs = Date.UTC(year, month - 1, day);
    const shiftDate = (daysDelta: number) =>
      new Date(todayUtcMs + daysDelta * 86400000).toISOString().slice(0, 10);

    const startStr = isThreeDayPeriod ? shiftDate(-3) : todayStr;
    const yesterdayStr = shiftDate(-1);
    const periodeIndo = isThreeDayPeriod
      ? `${formatDateIndonesian(startStr)} s/d ${formatDateIndonesian(yesterdayStr)}`
      : formatDateIndonesian(now);
    const reportTitle = isThreeDayPeriod ? 'Backup Otomatis 3 Harian' : 'Laporan & Backup Harian';

    const extraRecipients = process.env.REPORT_RECIPIENT_EMAIL
      ? process.env.REPORT_RECIPIENT_EMAIL.split(',').map((e) => e.toLowerCase().trim()).filter(Boolean)
      : [];

    const targetMap = new Map<string, { userId: string; storeName: string; emails: Set<string> }>();

    const upsertTarget = (uid: string, email?: string | null, storeName?: string | null) => {
      if (!uid) return;
      const existing = targetMap.get(uid) || {
        userId: uid,
        storeName: storeName?.trim() || 'Toko Utama',
        emails: new Set<string>(extraRecipients),
      };
      if (storeName?.trim()) {
        existing.storeName = storeName.trim();
      }
      if (email?.trim()) {
        existing.emails.add(email.toLowerCase().trim());
      }
      targetMap.set(uid, existing);
    };

    if (profiles && profiles.length > 0) {
      for (const p of profiles as any[]) {
        upsertTarget(String(p.id), p.email, p.store_name);
      }
    }

    // Jika berjalan sebagai Cron admin, gabungkan juga user dari auth.users agar akun tanpa baris profiles tetap menerima backup
    if (!sessionUser && serviceRoleKey) {
      try {
        const authUsers = await fetchAllAuthUsers(supabase);
        for (const u of authUsers) {
          upsertTarget(String(u.id), u.email, u.user_metadata?.store_name);
        }
      } catch (authListErr: any) {
        console.warn('Gagal membaca daftar auth.users:', authListErr?.message);
      }
    }

    // Fallback untuk trigger manual oleh user yang belum punya baris di tabel profiles
    if (sessionUser) {
      upsertTarget(sessionUser.id, sessionUser.email, sessionUser.storeName);
    }

    let targets: BackupTarget[] = Array.from(targetMap.values()).map((t) => ({
      userId: t.userId,
      storeName: t.storeName,
      emails: Array.from(t.emails),
    }));

    if (targets.length === 0 && extraRecipients.length > 0) {
      targets = [{ userId: sessionUser?.id, storeName: 'Toko Utama', emails: extraRecipients }];
    }

    if (targets.length === 0 || targets.every((t) => t.emails.length === 0)) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Belum ada email penerima terdaftar. Daftarkan akun di website atau isi REPORT_RECIPIENT_EMAIL di Environment Variables.',
        },
        { status: 400 }
      );
    }

    const results: string[] = [];
    const failed: { emails: string[]; error: string }[] = [];

    for (const target of targets) {
      if (target.emails.length === 0) continue;

      try {
        const [dbProducts, dbTransactions] = await Promise.all([
          fetchAllRows(supabase, 'products', target.userId),
          fetchAllRows(supabase, 'transactions', target.userId),
        ]);

        const products = dbProducts.map(mapProduct);
        const allTransactions = dbTransactions.map(mapTransaction);
        const periodTransactions = allTransactions.filter((t) => t.date >= startStr);

        const openingBalance = allTransactions
          .filter((t) => t.date < startStr)
          .reduce((sum, t) => sum + (t.type === 'pemasukan' ? t.amount : -t.amount), INITIAL_BALANCE);

        const totalIncome = periodTransactions
          .filter((t) => t.type === 'pemasukan')
          .reduce((sum, t) => sum + t.amount, 0);

        const totalExpense = periodTransactions
          .filter((t) => t.type === 'pengeluaran')
          .reduce((sum, t) => sum + t.amount, 0);

        const summary = {
          openingBalance,
          totalIncome,
          totalExpense,
          closingBalance: openingBalance + totalIncome - totalExpense,
        };

        const workbook = await createFinancialWorkbook({
          transactions: periodTransactions.length > 0 ? periodTransactions : allTransactions,
          products,
          summary,
          storeName: target.storeName,
          periode: periodeIndo,
        });
        const excelBuffer = Buffer.from(await workbook.xlsx.writeBuffer());

        const pdfDoc = createFinancialPDFDoc({
          transactions: periodTransactions.length > 0 ? periodTransactions : allTransactions,
          summary,
          storeName: target.storeName,
          periode: periodeIndo,
        });
        const pdfBuffer = Buffer.from(pdfDoc.output('arraybuffer'));

        const jsonBackupPayload = {
          version: 1,
          exportedAt: now.toISOString(),
          storeName: target.storeName,
          products,
          transactions: allTransactions,
        };
        const jsonBuffer = Buffer.from(JSON.stringify(jsonBackupPayload, null, 2), 'utf-8');

        await sendDailyReportEmail({
          to: target.emails,
          storeName: target.storeName,
          periode: periodeIndo,
          reportTitle,
          summary,
          excelBuffer,
          pdfBuffer,
          jsonBuffer,
        });

        results.push(...target.emails);
      } catch (targetErr: any) {
        console.error(`Gagal mengirim backup ke ${target.emails.join(', ')}:`, targetErr);
        failed.push({
          emails: target.emails,
          error: targetErr?.message || 'Gagal mengirim email',
        });
      }
    }

    const uniqueSent = Array.from(new Set(results));
    if (uniqueSent.length === 0 && failed.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error: failed[0].error,
          failed,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Laporan & backup JSON berhasil dikirim ke: ${uniqueSent.join(', ')}`,
      recipients: uniqueSent,
      failed: failed.length > 0 ? failed : undefined,
    });
  } catch (error: any) {
    console.error('Error saat membuat/mengirim laporan & backup:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Terjadi kesalahan saat memproses laporan & backup.',
      },
      { status: 500 }
    );
  }
}
