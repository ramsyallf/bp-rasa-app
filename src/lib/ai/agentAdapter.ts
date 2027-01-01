import type {
  Customer,
  Menu,
  PurchaseOrder,
  WasteRecord,
} from '@/types/rasa';
import type {
  InventorySnapshot,
  ProcurementPlan,
  ProcurementPlanItem,
} from '@/lib/engine/calculations';
import { addDaysIso, formatRupiah } from '@/lib/format';

export type AiMode = 'simulated_rule_preview' | 'live_llm';

export interface ExtractedOrderDraft {
  mode: AiMode;
  customerName: string;
  matchedCustomerId?: string;
  productionDate: string;
  deliveryDateTime: string;
  items: Array<{
    rawMenuText: string;
    matchedMenuId?: string;
    matchedMenuName?: string;
    quantity: number | null;
    confidence: 'high' | 'medium' | 'low';
    issue?: string;
  }>;
  notes: string;
  ambiguities: string[];
  rawText: string;
}

export interface OperationalInsight {
  id: string;
  agent: 'inventory_intelligence' | 'procurement_intelligence' | 'waste_intelligence';
  agentLabel: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  description: string;
  actionLabel: string;
  actionHref: string;
  supportingFacts: string[];
}

/**
 * Clean service interface so the prototype's SimulatedRuleAiAdapter can later
 * be swapped with a FastApiOpenSourceLlmAdapter without touching UI components.
 */
export interface RasaAiAgentAdapter {
  mode: AiMode;
  extractOrderFromText(
    rawText: string,
    menus: Menu[],
    customers: Customer[],
    referenceDate: string
  ): Promise<ExtractedOrderDraft>;
  explainProcurementRecommendation(item: ProcurementPlanItem): string;
  generateOperationalInsights(params: {
    snapshot: InventorySnapshot;
    plan: ProcurementPlan;
    wasteRecords: WasteRecord[];
    purchaseOrders: PurchaseOrder[];
    referenceDate: string;
  }): OperationalInsight[];
}

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  januari: '01',
  feb: '02',
  februari: '02',
  mar: '03',
  maret: '03',
  apr: '04',
  april: '04',
  mei: '05',
  jun: '06',
  juni: '06',
  jul: '07',
  juli: '07',
  agu: '08',
  agustus: '08',
  sep: '09',
  september: '09',
  okt: '10',
  oktober: '10',
  nov: '11',
  november: '11',
  des: '12',
  desember: '12',
};

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !['nasi', 'box', 'paket', 'porsi', 'dan', 'untuk'].includes(t));
}

function matchMenu(rawSegment: string, menus: Menu[]): { menu?: Menu; score: number } {
  const normalized = rawSegment.toLowerCase();
  let bestMenu: Menu | undefined;
  let bestScore = 0;

  for (const menu of menus.filter((m) => m.isActive)) {
    const menuLower = menu.name.toLowerCase();
    if (normalized.includes(menuLower)) {
      return { menu, score: 1 };
    }
    const tokens = tokenize(menu.name);
    if (tokens.length === 0) continue;
    let hits = 0;
    for (const token of tokens) {
      if (normalized.includes(token)) hits += 1;
    }
    const score = hits / tokens.length;
    if (score > bestScore) {
      bestScore = score;
      bestMenu = menu;
    }
  }

  return bestScore >= 0.45 ? { menu: bestMenu, score: bestScore } : { score: 0 };
}

export const SimulatedRuleAiAdapter: RasaAiAgentAdapter = {
  mode: 'simulated_rule_preview',

  async extractOrderFromText(rawText, menus, customers, referenceDate) {
    // Brief delay to mirror async LLM call boundary during UX testing
    await new Promise((resolve) => setTimeout(resolve, 450));

    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const fullLower = rawText.toLowerCase();
    const ambiguities: string[] = [];

    // 1. Customer detection
    let customerName = '';
    let matchedCustomerId: string | undefined;

    for (const cust of customers) {
      if (fullLower.includes(cust.name.toLowerCase())) {
        customerName = cust.name;
        matchedCustomerId = cust.id;
        break;
      }
    }
    if (!customerName) {
      const senderMatch = rawText.match(/(?:dari|atas nama|nama|pelanggan|pt|cv|kantor|bank|panitia)\s*[:\-]?\s*([^\n,.]+)/i);
      if (senderMatch?.[1]) {
        customerName = senderMatch[0].replace(/^(?:dari|atas nama|nama|pelanggan)\s*[:\-]?\s*/i, '').trim();
      } else {
        ambiguities.push('Nama pelanggan/organisasi tidak terdeteksi jelas — wajib diisi sebelum menyimpan.');
      }
    }

    // 2. Date detection
    let productionDate = addDaysIso(referenceDate, 2);
    let dateFound = false;

    const isoMatch = rawText.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    const indDateMatch = rawText.match(
      /\b(\d{1,2})\s+(jan|januari|feb|februari|mar|maret|apr|april|mei|jun|juni|jul|juli|agu|agustus|sep|september|okt|oktober|nov|november|des|desember)(?:\s+(20\d{2}))?\b/i
    );

    if (isoMatch?.[1]) {
      productionDate = isoMatch[1];
      dateFound = true;
    } else if (indDateMatch) {
      const day = indDateMatch[1].padStart(2, '0');
      const month = MONTH_MAP[indDateMatch[2].toLowerCase()];
      const year = indDateMatch[3] ?? referenceDate.slice(0, 4);
      productionDate = `${year}-${month}-${day}`;
      dateFound = true;
    } else if (fullLower.includes('lusa')) {
      productionDate = addDaysIso(referenceDate, 2);
      dateFound = true;
    } else if (fullLower.includes('besok')) {
      productionDate = addDaysIso(referenceDate, 1);
      dateFound = true;
    } else if (fullLower.includes('minggu depan')) {
      productionDate = addDaysIso(referenceDate, 7);
      dateFound = true;
      ambiguities.push('Tanggal disebut "minggu depan" tanpa tanggal pasti — default diisi H+7, mohon konfirmasi.');
    }

    if (!dateFound) {
      ambiguities.push('Tanggal produksi/pengiriman belum disebutkan — default sementara diisi H+2, mohon verifikasi.');
    }

    // Time detection
    const timeMatch = rawText.match(/\b(?:jam|pukul)\s*(\d{1,2})(?:[.:](\d{2}))?\b/i);
    const hour = timeMatch?.[1] ? timeMatch[1].padStart(2, '0') : '11';
    const minute = timeMatch?.[2] ?? '00';
    const deliveryDateTime = `${productionDate}T${hour}:${minute}`;
    if (!timeMatch) {
      ambiguities.push('Jam pengiriman tidak ditemukan — default diisi pukul 11:00 WIB.');
    }

    // 3. Menu & quantity extraction
    const extractedItems: ExtractedOrderDraft['items'] = [];
    for (const line of lines) {
      const qtyFirst = line.match(/^(?:[-•*]\s*)?(\d{1,4})\s*(?:porsi|box|kotak|pcs|pax)?\s+(.+)$/i);
      const qtyLast = line.match(/^(?:[-•*]\s*)?([a-zA-Z\s]+?)\s*[:\-]?\s*(\d{1,4})\s*(?:porsi|box|kotak|pcs|pax)\b/i);
      const ambiguousQty = line.match(/^(?:[-•*]\s*)?(?:sekitar|kira-kira|kurang lebih|~)\s*(\d{1,4})?\s*(?:porsi|box|kotak|pcs|pax)?\s*(.+)$/i);

      if (ambiguousQty) {
        const rawMenu = ambiguousQty[2].trim();
        const match = matchMenu(rawMenu, menus);
        const qty = ambiguousQty[1] ? Number(ambiguousQty[1]) : null;
        const issue = 'Jumlah porsi masih perkiraan/ambigu — wajib dikonfirmasi dengan pelanggan.';
        ambiguities.push(`"${line}" — ${issue}`);
        extractedItems.push({
          rawMenuText: rawMenu,
          matchedMenuId: match.menu?.id,
          matchedMenuName: match.menu?.name,
          quantity: qty,
          confidence: 'low',
          issue: match.menu ? issue : `Menu "${rawMenu}" tidak cocok katalog & kuantitas masih perkiraan.`,
        });
        continue;
      }

      const candidate = qtyFirst
        ? { qty: Number(qtyFirst[1]), rawMenu: qtyFirst[2].trim() }
        : qtyLast
        ? { qty: Number(qtyLast[2]), rawMenu: qtyLast[1].trim() }
        : null;

      if (!candidate) continue;
      if (candidate.rawMenu.length < 4 || /^(?:jam|pukul|tanggal|tgl|buat|untuk)\b/i.test(candidate.rawMenu)) {
        continue;
      }

      const match = matchMenu(candidate.rawMenu, menus);
      if (!match.menu) {
        const issue = `Menu "${candidate.rawMenu}" belum terdaftar di katalog menu RASA.`;
        ambiguities.push(issue);
        extractedItems.push({
          rawMenuText: candidate.rawMenu,
          quantity: candidate.qty,
          confidence: 'low',
          issue,
        });
      } else {
        extractedItems.push({
          rawMenuText: candidate.rawMenu,
          matchedMenuId: match.menu.id,
          matchedMenuName: match.menu.name,
          quantity: candidate.qty,
          confidence: match.score >= 0.85 ? 'high' : 'medium',
          issue: match.score < 0.85 ? 'Pencocokan nama menu tidak 100% identik, mohon periksa.' : undefined,
        });
        if (match.score < 0.85) {
          ambiguities.push(`"${candidate.rawMenu}" dicocokkan ke "${match.menu.name}" — mohon verifikasi.`);
        }
      }
    }

    if (extractedItems.length === 0) {
      ambiguities.push('Tidak ada baris menu dan jumlah porsi yang terdeteksi otomatis. Tambahkan item secara manual.');
    }

    return {
      mode: 'simulated_rule_preview',
      customerName,
      matchedCustomerId,
      productionDate,
      deliveryDateTime,
      items: extractedItems,
      notes: `Diekstrak dari teks pesanan (Mode Fallback Berbasis Aturan). Harap verifikasi seluruh rincian sebelum konfirmasi.`,
      ambiguities,
      rawText,
    };
  },

  explainProcurementRecommendation(item) {
    if (!item.selectedOption) {
      return `Belum ada supplier aktif yang terdaftar untuk ${item.ingredient.name}. Tambahkan data supplier dan harga pada modul Supplier sebelum membuat Draft PO.`;
    }

    const sel = item.selectedOption;
    const parts: string[] = [];

    parts.push(
      `Kebutuhan beli bersih ${item.ingredient.name} adalah ${item.netRequirement} ${item.ingredient.baseUnit} (total butuh ${item.totalRequired} ${item.ingredient.baseUnit} dikurangi stok dapat dialokasikan ${item.allocatableStock} ${item.ingredient.baseUnit}).`
    );

    if (sel.recommendedQty > item.netRequirement) {
      parts.push(
        `Kuantitas beli disarankan disesuaikan ke ${sel.recommendedQty} ${sel.baseUnit} untuk memenuhi MOQ ${sel.supplier.name} (${sel.moqInBaseUnit} ${sel.baseUnit}).`
      );
    }

    if (!sel.fitsSchedule) {
      parts.push(
        `PERINGATAN: ${sel.supplier.name} memiliki lead time ${sel.supplierProduct.leadTimeDays} hari, melewati jadwal produksi terdekat (${sel.daysUntilDeadline} hari lagi). Pertimbangkan supplier lebih cepat atau penyesuaian jadwal.`
      );
    } else {
      parts.push(
        `${sel.supplier.name} dipilih karena memenuhi tenggat produksi (${sel.supplierProduct.leadTimeDays} hari vs sisa ${sel.daysUntilDeadline} hari) dengan estimasi biaya ${formatRupiah(sel.estimatedCost)}.`
      );
    }

    const cheaperIneligible = item.supplierOptions.find(
      (opt) =>
        opt.supplier.id !== sel.supplier.id &&
        opt.unitPriceInBaseUnit < sel.unitPriceInBaseUnit &&
        !opt.fitsSchedule
    );
    if (cheaperIneligible) {
      parts.push(
        `Catatan trade-off: ${cheaperIneligible.supplier.name} lebih murah (${formatRupiah(cheaperIneligible.unitPriceInBaseUnit)}/${cheaperIneligible.baseUnit}), tetapi tidak dipilih karena lead time ${cheaperIneligible.supplierProduct.leadTimeDays} hari melewati jadwal produksi.`
      );
    }

    const cheaperStale = item.supplierOptions.find(
      (opt) => opt.supplier.id !== sel.supplier.id && opt.unitPriceInBaseUnit < sel.unitPriceInBaseUnit && opt.isStalePrice
    );
    if (cheaperStale) {
      parts.push(
        `Catatan harga: ${cheaperStale.supplier.name} tercatat lebih murah (${formatRupiah(cheaperStale.unitPriceInBaseUnit)}/${cheaperStale.baseUnit}), tetapi harganya sudah berumur ${cheaperStale.priceAgeDays} hari (>30 hari) sehingga diprioritaskan di bawah harga terverifikasi.`
      );
    }

    if (sel.isStalePrice) {
      parts.push(
        `Perhatian: tanggal berlaku harga ${sel.supplier.name} sudah ${sel.priceAgeDays} hari lalu — verifikasi harga terbaru sebelum persetujuan PO.`
      );
    }

    return parts.join(' ');
  },

  generateOperationalInsights({ snapshot, plan, wasteRecords, purchaseOrders, referenceDate }) {
    const insights: OperationalInsight[] = [];

    // 1. Inventory critical deficit alert
    if (snapshot.deficitCount > 0) {
      const topDeficits = snapshot.list
        .filter((s) => s.isDeficit)
        .sort((a, b) => b.shortfall - a.shortfall)
        .slice(0, 3);
      insights.push({
        id: 'ins-inv-deficit',
        agent: 'inventory_intelligence',
        agentLabel: 'Inventory Intelligence',
        severity: 'critical',
        title: `${snapshot.deficitCount} bahan baku defisit terhadap pesanan terkonfirmasi`,
        description: `Terdapat kekurangan stok setelah alokasi otomatis pesanan Confirmed. Prioritaskan pengadaan agar jadwal produksi tidak terganggu.`,
        actionLabel: 'Buka Intelijen Pengadaan',
        actionHref: '/procurement',
        supportingFacts: topDeficits.map(
          (d) => `${d.ingredient.name}: kurang ${d.shortfall} ${d.ingredient.baseUnit} (butuh ${d.confirmedDemand}, fisik ${d.physicalStock})`
        ),
      });
    }

    // 2. Procurement lead-time & stale price trade-offs
    if (plan.leadTimeConflicts > 0 || plan.stalePriceWarnings > 0) {
      const facts: string[] = [];
      if (plan.leadTimeConflicts > 0) {
        facts.push(`${plan.leadTimeConflicts} opsi supplier melewati jadwal produksi terdekat.`);
      }
      if (plan.stalePriceWarnings > 0) {
        facts.push(`${plan.stalePriceWarnings} harga supplier sudah berusia >30 hari.`);
      }
      insights.push({
        id: 'ins-proc-risk',
        agent: 'procurement_intelligence',
        agentLabel: 'Procurement Intelligence',
        severity: 'warning',
        title: 'Periksa kesesuaian lead time & kesegaran harga supplier',
        description:
          'Sistem mendeteksi harga yang perlu diperbarui dan opsi supplier murah yang berisiko terlambat kirim. Harga termurah tidak otomatis direkomendasikan.',
        actionLabel: 'Tinjau Perbandingan Supplier',
        actionHref: plan.stalePriceWarnings > 0 ? '/suppliers' : '/procurement',
        supportingFacts: facts,
      });
    }

    // 3. Pending PO approval reminder (Human-in-the-Loop)
    const pendingPOs = purchaseOrders.filter((p) => p.status === 'pending_approval');
    if (pendingPOs.length > 0) {
      const totalVal = pendingPOs.reduce(
        (sum, po) => sum + po.items.reduce((s, i) => s + i.orderedQty * i.unitPrice, 0),
        0
      );
      insights.push({
        id: 'ins-po-approval',
        agent: 'procurement_intelligence',
        agentLabel: 'Procurement Intelligence',
        severity: 'info',
        title: `${pendingPOs.length} Purchase Order menunggu persetujuan Owner`,
        description: `Total estimasi nilai ${formatRupiah(totalVal)}. Sesuai prinsip Human-in-the-Loop, PO tidak akan dikirim sebelum disetujui manusia berwenang.`,
        actionLabel: 'Tinjau Antrean PO',
        actionHref: '/purchase-orders?status=pending_approval',
        supportingFacts: pendingPOs.map((po) => `${po.id} — ${po.supplierName}`),
      });
    }

    // 4. Waste & expiry risk
    const expiringItems = snapshot.list.filter((s) => {
      if (!s.ingredient.nearestExpiryDate) return false;
      const diff =
        (new Date(`${s.ingredient.nearestExpiryDate}T00:00:00`).getTime() -
          new Date(`${referenceDate}T00:00:00`).getTime()) /
        (1000 * 60 * 60 * 24);
      return diff <= 3 && s.physicalStock > 0;
    });

    if (expiringItems.length > 0 || wasteRecords.length > 0) {
      const facts: string[] = expiringItems.map(
        (e) =>
          `${e.ingredient.name} (batch ${e.ingredient.expiryBatchQty ?? e.physicalStock} ${e.ingredient.baseUnit}) kedaluwarsa ${e.ingredient.nearestExpiryDate}.`
      );
      for (const w of wasteRecords.slice(0, 2)) {
        const ingName = snapshot.byIngredientId[w.ingredientId]?.ingredient.name ?? w.ingredientId;
        facts.push(`Riwayat waste: ${w.quantity} ${w.unit} ${ingName} (${w.notes}).`);
      }
      insights.push({
        id: 'ins-waste-risk',
        agent: 'waste_intelligence',
        agentLabel: 'Waste Intelligence',
        severity: 'warning',
        title: 'Risiko kedaluwarsa & pemantauan bahan tersisa',
        description:
          'Prioritaskan pemakaian batch yang mendekati tanggal kedaluwarsa (FEFO) dan evaluasi pembelian bahan segar berisiko layu.',
        actionLabel: 'Cek Persediaan & Expiry',
        actionHref: '/inventory',
        supportingFacts: facts,
      });
    }

    return insights;
  },
};
