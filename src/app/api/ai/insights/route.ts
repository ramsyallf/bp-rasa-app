import { createHash } from 'crypto';
import { NextResponse } from 'next/server';
import { callOpenRouterJson } from '@/lib/ai/openrouterServer';

const ALLOWED_HREFS = [
  '/inventory',
  '/procurement',
  '/purchase-orders',
  '/purchase-orders?status=pending_approval',
  '/suppliers',
  '/orders',
  '/recipes',
];

interface RawInsight {
  agent?: string;
  agentLabel?: string;
  severity?: 'info' | 'warning' | 'critical';
  title?: string;
  description?: string;
  actionLabel?: string;
  actionHref?: string;
  supportingFacts?: string[];
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, mode: 'fallback', fallbackReason: 'Payload tidak valid.' }, { status: 400 });
  }

  const cacheKey =
    'insights:' +
    createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 24);

  const systemPrompt = [
    'Anda adalah Central Orchestrator RASA yang merangkum insight dari Inventory Intelligence, Procurement Intelligence, dan Waste Intelligence.',
    'Kembalikan maksimal 4 insight operasional paling penting dalam Bahasa Indonesia yang ringkas, akurat, dan bisa ditindaklanjuti.',
    'ATURAN KETAT:',
    '1. Seluruh angka & fakta wajib bersumber langsung dari JSON input. Dilarang mengarang data.',
    '2. actionHref HANYA boleh dipilih dari: "/inventory", "/procurement", "/purchase-orders", "/purchase-orders?status=pending_approval", "/suppliers", "/orders", "/recipes".',
    '3. Kembalikan HANYA JSON valid dengan format:',
    '{"insights":[{"agent":"inventory_intelligence"|"procurement_intelligence"|"waste_intelligence","agentLabel":string,"severity":"info"|"warning"|"critical","title":string,"description":string,"actionLabel":string,"actionHref":string,"supportingFacts":string[]}]}',
  ].join('\n');

  const result = await callOpenRouterJson<{ insights?: RawInsight[] }>({
    cacheKey,
    systemPrompt,
    userPrompt: JSON.stringify(body),
    maxTokens: 2400,
    temperature: 0.2,
  });

  if (!result.ok || !Array.isArray(result.data?.insights) || result.data.insights.length === 0) {
    return NextResponse.json({
      ok: false,
      mode: 'fallback',
      fallbackReason: result.ok ? 'Respons insight AI kosong.' : result.message,
      reasonCode: result.ok ? 'INVALID_JSON' : result.reason,
    });
  }

  const validAgents = ['inventory_intelligence', 'procurement_intelligence', 'waste_intelligence'] as const;
  const sanitized = result.data.insights.slice(0, 4).map((ins, idx) => {
    const agent = validAgents.includes(ins.agent as (typeof validAgents)[number])
      ? (ins.agent as (typeof validAgents)[number])
      : 'procurement_intelligence';
    const href = ins.actionHref && ALLOWED_HREFS.includes(ins.actionHref) ? ins.actionHref : '/procurement';
    const severity =
      ins.severity === 'critical' || ins.severity === 'warning' || ins.severity === 'info'
        ? ins.severity
        : 'info';

    return {
      id: `live-ins-${idx + 1}`,
      agent,
      agentLabel: ins.agentLabel?.trim() || agent.replace('_', ' '),
      severity,
      title: ins.title?.trim() || 'Insight Operasional',
      description: ins.description?.trim() || '',
      actionLabel: ins.actionLabel?.trim() || 'Lihat Detail',
      actionHref: href,
      supportingFacts: Array.isArray(ins.supportingFacts)
        ? ins.supportingFacts.filter((f): f is string => typeof f === 'string').slice(0, 3)
        : [],
    };
  });

  return NextResponse.json({
    ok: true,
    mode: 'live_llm',
    modelUsed: result.modelUsed,
    cached: result.cached,
    insights: sanitized,
  });
}
