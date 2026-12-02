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
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        { success: false, error: 'Supabase credentials belum dikonfigurasi di Environment Variables.' },
        { status: 500 }
      );
    }

    // Verifikasi akses: boleh lewat CRON_SECRET atau user login aktif
    const cronSecret = process.env.CRON_SECRET;
    const authHeader = request.headers.get('authorization');
    const isCronAuthorized = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

    let sessionUserId: string | null = null;
    if (!isCronAuthorized) {
      const sessionClient = createServerSessionClient();
      const { data: userData } = await sessionClient.auth.getUser();
      if (userData?.user) {
        sessionUserId = userData.user.id;
      } else if (cronSecret) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
      }
    }

    const supabase = createAdminClient(supabaseUrl, supabaseKey);

    let profilesQuery = supabase.from('profiles').select('id, email, store_name, full_name');
    if (sessionUserId) {
      profilesQuery = profilesQuery.eq('id', sessionUserId);
    }
    const { data: profiles } = await profilesQuery;

    const now = new Date();
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(now);
    const periodeIndo = formatDateIndonesian(now);

    const extraRecipients = process.env.REPORT_RECIPIENT_EMAIL
      ? process.env.REPORT_RECIPIENT_EMAIL.split(',').map((e) => e.toLowerCase().trim()).filter(Boolean)
      : [];

    const targets =
      profiles && profiles.length > 0
        ? profiles.map((p: any) => ({
            userId: p.id as string,
            storeName: p.store_name || 'Toko Utama',
            emails: Array.from(
              new Set([p.email, ...extraRecipients].filter(Boolean).map((e) => e.toLowerCase().trim()))
            ),
          }))
        : extraRecipients.length > 0
        ? [{ userId: sessionUserId || undefined, storeName: 'Toko Utama', emails: extraRecipients }]
        : [];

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

    for (const target of targets) {
      if (target.emails.length === 0) continue;

      const [dbProducts, dbTransactions] = await Promise.all([
        fetchAllRows(supabase, 'products', target.userId),
        fetchAllRows(supabase, 'transactions', target.userId),
      ]);

      const products = dbProducts.map(mapProduct);
      const allTransactions = dbTransactions.map(mapTransaction);
      const todayTransactions = allTransactions.filter((t) => t.date === todayStr);

      const openingBalance = allTransactions
        .filter((t) => t.date < todayStr)
        .reduce((sum, t) => sum + (t.type === 'pemasukan' ? t.amount : -t.amount), INITIAL_BALANCE);

      const totalIncome = todayTransactions
        .filter((t) => t.type === 'pemasukan')
        .reduce((sum, t) => sum + t.amount, 0);

      const totalExpense = todayTransactions
        .filter((t) => t.type === 'pengeluaran')
        .reduce((sum, t) => sum + t.amount, 0);

      const summary = {
        openingBalance,
        totalIncome,
        totalExpense,
        closingBalance: openingBalance + totalIncome - totalExpense,
      };

      const workbook = await createFinancialWorkbook({
        transactions: todayTransactions.length > 0 ? todayTransactions : allTransactions,
        products,
        summary,
        storeName: target.storeName,
        periode: periodeIndo,
      });
      const excelBuffer = Buffer.from(await workbook.xlsx.writeBuffer());

      const pdfDoc = createFinancialPDFDoc({
        transactions: todayTransactions.length > 0 ? todayTransactions : allTransactions,
        summary,
        storeName: target.storeName,
        periode: periodeIndo,
      });
      const pdfBuffer = Buffer.from(pdfDoc.output('arraybuffer'));

      const jsonBackupPayload = {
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
        summary,
        excelBuffer,
        pdfBuffer,
        jsonBuffer,
      });

      results.push(...target.emails);
    }

    return NextResponse.json({
      success: true,
      message: `Laporan & backup JSON berhasil dikirim ke: ${Array.from(new Set(results)).join(', ')}`,
      recipients: Array.from(new Set(results)),
    });
  } catch (error: any) {
    console.error('Error saat membuat/mengirim laporan harian:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Terjadi kesalahan saat memproses laporan harian.',
      },
      { status: 500 }
    );
  }
}
