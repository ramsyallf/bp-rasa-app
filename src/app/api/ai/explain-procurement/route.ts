import { createHash } from 'crypto';
import { NextResponse } from 'next/server';
import { callOpenRouterJson } from '@/lib/ai/openrouterServer';

interface ExplainRequest {
  ingredientName: string;
  baseUnit: string;
  totalRequired: number;
  allocatableStock: number;
  netRequirement: number;
  recommendedPurchaseQty: number;
  earliestProductionDate: string;
  daysUntilDeadline: number;
  selectedSupplierName: string | null;
  supplierOptions: Array<{
    name: string;
    unitPrice: number;
    leadTimeDays: number;
    moq: number;
    fitsSchedule: boolean;
    isStalePrice: boolean;
    priceAgeDays: number;
    availability: string;
    estimatedCost: number;
  }>;
}

export async function POST(req: Request) {
  let body: ExplainRequest;
  try {
    body = (await req.json()) as ExplainRequest;
  } catch {
    return NextResponse.json({ ok: false, mode: 'fallback', fallbackReason: 'Payload tidak valid.' }, { status: 400 });
  }

  if (!body.ingredientName) {
    return NextResponse.json({ ok: false, mode: 'fallback', fallbackReason: 'Nama bahan kosong.' }, { status: 400 });
  }

  const cacheKey =
    'explain:' +
    createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 24);

  const systemPrompt = [
    'Anda adalah Procurement Intelligence Agent untuk usaha katering RASA.',
    'Tuliskan penjelasan singkat (2-4 kalimat) dalam Bahasa Indonesia profesional mengenai rekomendasi pembelian dan trade-off supplier.',
    'ATURAN KETAT:',
    '1. Gunakan HANYA angka dari data JSON yang diberikan. Dilarang mengarang harga, stok, atau klaim penghematan fiktif.',
    '2. Jelaskan alasan supplier terpilih dibanding opsi lain (lead time vs tenggat produksi, MOQ, atau peringatan harga usang >30 hari).',
    '3. Ingatkan singkat bahwa keputusan akhir & persetujuan PO tetap berada di tangan Owner/Manager.',
    '4. Kembalikan HANYA JSON valid: {"explanation": "..."}',
  ].join('\n');

  const result = await callOpenRouterJson<{ explanation?: string }>({
    cacheKey,
    systemPrompt,
    userPrompt: JSON.stringify(body),
    maxTokens: 1200,
    temperature: 0.2,
  });

  if (!result.ok || !result.data?.explanation?.trim()) {
    return NextResponse.json({
      ok: false,
      mode: 'fallback',
      fallbackReason: result.ok ? 'Penjelasan AI kosong.' : result.message,
      reasonCode: result.ok ? 'INVALID_JSON' : result.reason,
    });
  }

  return NextResponse.json({
    ok: true,
    mode: 'live_llm',
    modelUsed: result.modelUsed,
    cached: result.cached,
    explanation: result.data.explanation.trim(),
  });
}
