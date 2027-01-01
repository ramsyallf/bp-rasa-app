'use client';

import type { Customer, Menu, PurchaseOrder, WasteRecord } from '@/types/rasa';
import type { InventorySnapshot, ProcurementPlan, ProcurementPlanItem } from '@/lib/engine/calculations';
import {
  SimulatedRuleAiAdapter,
  type AiMode,
  type ExtractedOrderDraft,
  type OperationalInsight,
} from '@/lib/ai/agentAdapter';

export const DAILY_FREE_LIMIT = 50;
const SESSION_CACHE_KEY = 'rasa_ai_cache_v1';

export interface AiMeta {
  mode: AiMode;
  modelUsed?: string;
  cached?: boolean;
  fallbackReason?: string;
}

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getDailyAiUsage(): { count: number; limit: number } {
  if (typeof window === 'undefined') return { count: 0, limit: DAILY_FREE_LIMIT };
  try {
    const raw = window.localStorage.getItem(`rasa_ai_quota_${getUtcDateKey()}`);
    const count = raw ? Number(raw) : 0;
    return { count: Number.isFinite(count) ? count : 0, limit: DAILY_FREE_LIMIT };
  } catch {
    return { count: 0, limit: DAILY_FREE_LIMIT };
  }
}

function incrementDailyAiUsage(): { count: number; limit: number } {
  if (typeof window === 'undefined') return { count: 0, limit: DAILY_FREE_LIMIT };
  const key = `rasa_ai_quota_${getUtcDateKey()}`;
  const current = getDailyAiUsage().count;
  const next = current + 1;
  try {
    window.localStorage.setItem(key, String(next));
  } catch {
    // ignore storage errors
  }
  return { count: next, limit: DAILY_FREE_LIMIT };
}

function readClientCache<T>(key: string): { value: T; modelUsed?: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, { value: T; modelUsed?: string }>;
    return map[key] ?? null;
  } catch {
    return null;
  }
}

function writeClientCache<T>(key: string, value: T, modelUsed?: string) {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(SESSION_CACHE_KEY);
    const map = (raw ? JSON.parse(raw) : {}) as Record<string, { value: unknown; modelUsed?: string }>;
    map[key] = { value, modelUsed };
    // Cap client cache at 40 entries
    const keys = Object.keys(map);
    if (keys.length > 40) {
      delete map[keys[0]];
    }
    window.sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

function simpleHash(str: string): string {
  let hash = 5381;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 33) ^ str.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

export function formatModelShortName(modelId?: string): string {
  if (!modelId) return 'Gemma 4 26B';
  const lower = modelId.toLowerCase();
  if (lower.includes('gemma-4-26b')) return 'Gemma 4 26B';
  if (lower.includes('gemma')) return 'Gemma';
  if (lower.includes('glm-5.3')) return 'GLM 5.3';
  if (lower.includes('nemotron')) return 'Nemotron';
  const cleaned = modelId.replace(':free', '').split('/').pop() ?? modelId;
  return cleaned.length > 18 ? `${cleaned.slice(0, 18)}…` : cleaned;
}

export async function extractOrderLiveOrFallback(
  rawText: string,
  menus: Menu[],
  customers: Customer[],
  referenceDate: string
): Promise<{ draft: ExtractedOrderDraft } & AiMeta> {
  const menuSummary = menus.filter((m) => m.isActive).map((m) => ({ id: m.id, name: m.name }));
  const cacheKey = `ord:${simpleHash(JSON.stringify({ rawText: rawText.trim(), menuSummary, referenceDate }))}`;

  const cached = readClientCache<ExtractedOrderDraft>(cacheKey);
  if (cached) {
    return {
      draft: cached.value,
      mode: 'live_llm',
      modelUsed: cached.modelUsed,
      cached: true,
    };
  }

  try {
    const res = await fetch('/api/ai/extract-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawText,
        menus: menuSummary,
        customerNames: customers.map((c) => c.name), // No phone numbers sent to external LLM
        referenceDate,
      }),
    });

    const json = (await res.json()) as {
      ok: boolean;
      mode: 'live_llm' | 'fallback';
      modelUsed?: string;
      cached?: boolean;
      fallbackReason?: string;
      draft?: ExtractedOrderDraft;
    };

    if (json.ok && json.mode === 'live_llm' && json.draft) {
      if (!json.cached) incrementDailyAiUsage();
      writeClientCache(cacheKey, json.draft, json.modelUsed);
      return {
        draft: json.draft,
        mode: 'live_llm',
        modelUsed: json.modelUsed,
        cached: Boolean(json.cached),
      };
    }

    const fallbackDraft = await SimulatedRuleAiAdapter.extractOrderFromText(
      rawText,
      menus,
      customers,
      referenceDate
    );
    return {
      draft: fallbackDraft,
      mode: 'simulated_rule_preview',
      fallbackReason: json.fallbackReason ?? 'Beralih ke fallback berbasis aturan (rule-based).',
    };
  } catch {
    const fallbackDraft = await SimulatedRuleAiAdapter.extractOrderFromText(
      rawText,
      menus,
      customers,
      referenceDate
    );
    return {
      draft: fallbackDraft,
      mode: 'simulated_rule_preview',
      fallbackReason: 'Endpoint AI tidak terjangkau — menggunakan fallback berbasis aturan (rule-based).',
    };
  }
}

export async function explainProcurementLiveOrFallback(
  item: ProcurementPlanItem
): Promise<{ explanation: string } & AiMeta> {
  const payload = {
    ingredientName: item.ingredient.name,
    baseUnit: item.ingredient.baseUnit,
    totalRequired: item.totalRequired,
    allocatableStock: item.allocatableStock,
    netRequirement: item.netRequirement,
    recommendedPurchaseQty: item.recommendedPurchaseQty,
    earliestProductionDate: item.earliestProductionDate,
    daysUntilDeadline: item.daysUntilDeadline,
    selectedSupplierName: item.selectedOption?.supplier.name ?? null,
    supplierOptions: item.supplierOptions.map((o) => ({
      name: o.supplier.name,
      unitPrice: o.unitPriceInBaseUnit,
      leadTimeDays: o.supplierProduct.leadTimeDays,
      moq: o.moqInBaseUnit,
      fitsSchedule: o.fitsSchedule,
      isStalePrice: o.isStalePrice,
      priceAgeDays: o.priceAgeDays,
      availability: o.supplierProduct.availability,
      estimatedCost: o.estimatedCost,
    })),
  };

  const cacheKey = `exp:${simpleHash(JSON.stringify(payload))}`;
  const cached = readClientCache<string>(cacheKey);
  if (cached) {
    return {
      explanation: cached.value,
      mode: 'live_llm',
      modelUsed: cached.modelUsed,
      cached: true,
    };
  }

  try {
    const res = await fetch('/api/ai/explain-procurement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const json = (await res.json()) as {
      ok: boolean;
      mode: 'live_llm' | 'fallback';
      modelUsed?: string;
      cached?: boolean;
      fallbackReason?: string;
      explanation?: string;
    };

    if (json.ok && json.mode === 'live_llm' && json.explanation) {
      if (!json.cached) incrementDailyAiUsage();
      writeClientCache(cacheKey, json.explanation, json.modelUsed);
      return {
        explanation: json.explanation,
        mode: 'live_llm',
        modelUsed: json.modelUsed,
        cached: Boolean(json.cached),
      };
    }

    return {
      explanation: SimulatedRuleAiAdapter.explainProcurementRecommendation(item),
      mode: 'simulated_rule_preview',
      fallbackReason: json.fallbackReason ?? 'Beralih ke penjelasan berbasis aturan.',
    };
  } catch {
    return {
      explanation: SimulatedRuleAiAdapter.explainProcurementRecommendation(item),
      mode: 'simulated_rule_preview',
      fallbackReason: 'Endpoint AI tidak terjangkau — menggunakan penjelasan berbasis aturan.',
    };
  }
}

export async function generateInsightsLiveOrFallback(params: {
  snapshot: InventorySnapshot;
  plan: ProcurementPlan;
  wasteRecords: WasteRecord[];
  purchaseOrders: PurchaseOrder[];
  referenceDate: string;
}): Promise<{ insights: OperationalInsight[] } & AiMeta> {
  const payload = {
    referenceDate: params.referenceDate,
    lowStockCount: params.snapshot.lowStockCount,
    deficitItems: params.snapshot.list
      .filter((s) => s.isDeficit)
      .slice(0, 6)
      .map((s) => ({
        name: s.ingredient.name,
        shortfall: s.shortfall,
        baseUnit: s.ingredient.baseUnit,
        demand: s.confirmedDemand,
        physical: s.physicalStock,
      })),
    expiringItems: params.snapshot.list
      .filter((s) => s.ingredient.nearestExpiryDate)
      .slice(0, 4)
      .map((s) => ({
        name: s.ingredient.name,
        expiryDate: s.ingredient.nearestExpiryDate,
        qty: s.ingredient.expiryBatchQty ?? s.physicalStock,
        baseUnit: s.ingredient.baseUnit,
      })),
    wasteRecords: params.wasteRecords.slice(0, 4).map((w) => ({
      name: params.snapshot.byIngredientId[w.ingredientId]?.ingredient.name ?? w.ingredientId,
      qty: w.quantity,
      unit: w.unit,
      reason: w.reason,
    })),
    pendingPOs: params.purchaseOrders
      .filter((p) => p.status === 'pending_approval')
      .map((p) => ({
        id: p.id,
        supplierName: p.supplierName,
        total: p.items.reduce((sum, i) => sum + i.orderedQty * i.unitPrice, 0),
      })),
    leadTimeConflicts: params.plan.leadTimeConflicts,
    stalePriceWarnings: params.plan.stalePriceWarnings,
  };

  const cacheKey = `ins:${simpleHash(JSON.stringify(payload))}`;
  const cached = readClientCache<OperationalInsight[]>(cacheKey);
  if (cached) {
    return {
      insights: cached.value,
      mode: 'live_llm',
      modelUsed: cached.modelUsed,
      cached: true,
    };
  }

  try {
    const res = await fetch('/api/ai/insights', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const json = (await res.json()) as {
      ok: boolean;
      mode: 'live_llm' | 'fallback';
      modelUsed?: string;
      cached?: boolean;
      fallbackReason?: string;
      insights?: OperationalInsight[];
    };

    if (json.ok && json.mode === 'live_llm' && Array.isArray(json.insights) && json.insights.length > 0) {
      if (!json.cached) incrementDailyAiUsage();
      writeClientCache(cacheKey, json.insights, json.modelUsed);
      return {
        insights: json.insights,
        mode: 'live_llm',
        modelUsed: json.modelUsed,
        cached: Boolean(json.cached),
      };
    }

    return {
      insights: SimulatedRuleAiAdapter.generateOperationalInsights(params),
      mode: 'simulated_rule_preview',
      fallbackReason: json.fallbackReason ?? 'Beralih ke insight berbasis aturan.',
    };
  } catch {
    return {
      insights: SimulatedRuleAiAdapter.generateOperationalInsights(params),
      mode: 'simulated_rule_preview',
      fallbackReason: 'Endpoint AI tidak terjangkau — menggunakan insight berbasis aturan.',
    };
  }
}
