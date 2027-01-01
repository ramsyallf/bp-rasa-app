import { createHash } from 'crypto';
import { NextResponse } from 'next/server';
import { callOpenRouterJson } from '@/lib/ai/openrouterServer';
import { addDaysIso } from '@/lib/format';

interface RequestBody {
  rawText?: string;
  menus?: Array<{ id: string; name: string }>;
  customerNames?: string[];
  referenceDate?: string;
}

interface LlmExtractPayload {
  customerName?: string | null;
  productionDate?: string | null;
  deliveryDateTime?: string | null;
  items?: Array<{
    rawMenuText?: string;
    matchedMenuId?: string | null;
    quantity?: number | null;
    confidence?: 'high' | 'medium' | 'low';
    issue?: string | null;
  }>;
  ambiguities?: string[];
  notes?: string;
}

export async function POST(req: Request) {
  let body: RequestBody;
  try {
    body = (await req.json()) as RequestBody;
  } catch {
    return NextResponse.json({ ok: false, mode: 'fallback', fallbackReason: 'Payload tidak valid.' }, { status: 400 });
  }

  const rawText = (body.rawText ?? '').trim();
  if (!rawText || rawText.length > 2000) {
    return NextResponse.json(
      { ok: false, mode: 'fallback', fallbackReason: 'Teks pesanan harus berisi 1–2000 karakter.' },
      { status: 400 }
    );
  }

  const menus = Array.isArray(body.menus) ? body.menus : [];
  const customerNames = Array.isArray(body.customerNames) ? body.customerNames.slice(0, 30) : [];
  const referenceDate = body.referenceDate?.slice(0, 10) || '2027-01-01';

  const cacheKey =
    'extract:' +
    createHash('sha256')
      .update(JSON.stringify({ rawText, menus: menus.map((m) => m.id), referenceDate }))
      .digest('hex')
      .slice(0, 24);

  const systemPrompt = [
    'Anda adalah Order Intelligence Agent untuk RASA, sistem operasional usaha katering Indonesia.',
    'Tugas: ekstrak informasi pesanan dari teks Bahasa Indonesia tidak terstruktur menjadi JSON terstruktur.',
    'ATURAN KETAT:',
    '1. Gunakan HANYA ID menu dari katalog yang diberikan. Jika menu tidak cocok katalog, isi matchedMenuId: null dan catat di ambiguities.',
    '2. Jangan mengarang kuantitas, tanggal, atau nama pelanggan. Jika perkiraan/ambigu (mis. "sekitar 40", "minggu depan"), tandai confidence "low" dan jelaskan di ambiguities.',
    `3. Tanggal acuan hari ini adalah ${referenceDate}. Ubah "besok" = +1 hari, "lusa" = +2 hari.`,
    '4. Pada field ambiguities, issue, dan notes, selalu gunakan Bahasa Indonesia alami untuk pengguna akhir; jangan pernah menyebut nama field JSON teknis (seperti knownCustomers, knownMenus, atau matchedMenuId) — gunakan "daftar pelanggan terdaftar" atau "katalog menu".',
    '5. Kembalikan HANYA objek JSON valid tanpa teks pengantar dengan struktur:',
    '{"customerName":string,"productionDate":"YYYY-MM-DD","deliveryDateTime":"YYYY-MM-DDTHH:mm","items":[{"rawMenuText":string,"matchedMenuId":string|null,"quantity":number|null,"confidence":"high"|"medium"|"low","issue":string|null}],"ambiguities":string[],"notes":string}',
  ].join('\n');

  const userPrompt = JSON.stringify({
    referenceDate,
    knownMenus: menus,
    knownCustomers: customerNames,
    rawOrderText: rawText,
  });

  const result = await callOpenRouterJson<LlmExtractPayload>({
    cacheKey,
    systemPrompt,
    userPrompt,
    maxTokens: 2400,
    temperature: 0.1,
  });

  if (!result.ok) {
    return NextResponse.json({
      ok: false,
      mode: 'fallback',
      fallbackReason: result.message,
      reasonCode: result.reason,
    });
  }

  const data = result.data;
  const menuById = new Map(menus.map((m) => [m.id, m.name]));
  const defaultProdDate = addDaysIso(referenceDate, 2);

  const prodDate =
    typeof data.productionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.productionDate)
      ? data.productionDate
      : defaultProdDate;

  const deliveryDateTime =
    typeof data.deliveryDateTime === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(data.deliveryDateTime)
      ? data.deliveryDateTime
      : `${prodDate}T11:00`;

  // Deterministic post-validation: reject hallucinated menu IDs
  const sanitizedItems = (Array.isArray(data.items) ? data.items : []).map((it) => {
    const validMenuId = it.matchedMenuId && menuById.has(it.matchedMenuId) ? it.matchedMenuId : undefined;
    const rawMenuText = (it.rawMenuText ?? '').trim() || 'Item tidak teridentifikasi';
    const qty = typeof it.quantity === 'number' && it.quantity > 0 ? it.quantity : null;
    const issue =
      it.issue?.trim() ||
      (!validMenuId
        ? `Menu "${rawMenuText}" belum terdaftar di katalog menu RASA.`
        : qty === null
        ? 'Jumlah porsi belum pasti — wajib dikonfirmasi.'
        : undefined);

    return {
      rawMenuText,
      matchedMenuId: validMenuId,
      matchedMenuName: validMenuId ? menuById.get(validMenuId) : undefined,
      quantity: qty,
      confidence: (validMenuId && qty !== null ? it.confidence ?? 'medium' : 'low') as 'high' | 'medium' | 'low',
      issue,
    };
  });

  const ambiguities = Array.isArray(data.ambiguities)
    ? data.ambiguities.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
    : [];

  return NextResponse.json({
    ok: true,
    mode: 'live_llm',
    modelUsed: result.modelUsed,
    cached: result.cached,
    draft: {
      mode: 'live_llm',
      customerName: typeof data.customerName === 'string' ? data.customerName.trim() : '',
      productionDate: prodDate,
      deliveryDateTime,
      items: sanitizedItems,
      notes:
        typeof data.notes === 'string' && data.notes.trim()
          ? data.notes.trim()
          : 'Diekstrak oleh Live AI (OpenRouter). Harap verifikasi sebelum konfirmasi.',
      ambiguities,
      rawText,
    },
  });
}
