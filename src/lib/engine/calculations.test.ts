import { describe, expect, it } from 'vitest';
import { createSeedState } from '@/data/seedData';
import {
  calculateInventorySnapshot,
  calculateOrderIngredientBreakdown,
  calculateProcurementPlan,
  convertUnit,
  isPriceStale,
} from './calculations';

describe('RASA Deterministic Calculation Engine', () => {
  it('converts compatible units and rejects undefined conversions', () => {
    expect(convertUnit(500, 'ml', 'L')).toEqual({ ok: true, value: 0.5, factor: 0.001 });
    expect(convertUnit(1500, 'g', 'kg')).toEqual({ ok: true, value: 1.5, factor: 0.001 });
    expect(convertUnit(2, 'kg', 'g')).toEqual({ ok: true, value: 2000, factor: 1000 });
    expect(convertUnit(3, 'kg', 'kg')).toEqual({ ok: true, value: 3, factor: 1 });

    const incompatible = convertUnit(2, 'ikat', 'kg');
    expect(incompatible.ok).toBe(false);
    if (!incompatible.ok) {
      expect(incompatible.reason).toBe('INCOMPATIBLE_UNIT');
    }
  });

  it('scales recipe quantities and flags missing recipes', () => {
    const state = createSeedState();
    const ord1 = state.orders.find((o) => o.id === 'ORD-2027-001')!;
    const breakdown = calculateOrderIngredientBreakdown(
      ord1,
      state.menus,
      state.recipes,
      state.ingredients
    );

    expect(breakdown.aggregatedByIngredient['ING-01']?.totalQty).toBe(15); // 100 portions Ayam Bakar
    expect(breakdown.aggregatedByIngredient['ING-02']?.totalQty).toBe(7.5); // 50 portions Rendang
    expect(breakdown.aggregatedByIngredient['ING-03']?.totalQty).toBe(15); // 10 + 5 kg Beras
    expect(breakdown.aggregatedByIngredient['ING-07']?.totalQty).toBe(0.5); // 500 ml -> 0.5 L Madu

    // Test missing recipe exception (MNU-04)
    const missingOrder = { ...ord1, id: 'ORD-TEST', items: [{ menuId: 'MNU-04', quantity: 20 }] };
    const missingRes = calculateOrderIngredientBreakdown(
      missingOrder,
      state.menus,
      state.recipes,
      state.ingredients
    );
    expect(missingRes.exceptions.some((e) => e.code === 'MISSING_RECIPE')).toBe(true);
  });

  it('auto-reserves stock FIFO for confirmed orders without double counting', () => {
    const state = createSeedState();
    const snap = calculateInventorySnapshot(
      state.ingredients,
      state.inventoryMovements,
      state.orders,
      state.menus,
      state.recipes,
      state.referenceDate
    );

    // Ayam Fillet: 18 kg physical, 30 kg confirmed demand (15 + 15) -> 18 reserved, 0 usable, 12 shortfall
    const ayam = snap.byIngredientId['ING-01'];
    expect(ayam.physicalStock).toBe(18);
    expect(ayam.confirmedDemand).toBe(30);
    expect(ayam.reservedStock).toBe(18);
    expect(ayam.usableStock).toBe(0);
    expect(ayam.shortfall).toBe(12);
    expect(ayam.isDeficit).toBe(true);
    expect(ayam.reservations).toHaveLength(2);
    expect(ayam.reservations[0].allocatedQty).toBe(15); // ORD-2027-001 (H+2)
    expect(ayam.reservations[1].allocatedQty).toBe(3);  // ORD-2027-002 (H+3) gets remaining 3
    expect(ayam.reservations[1].shortageQty).toBe(12);

    // Beras Premium: 30 kg physical, 25 kg confirmed demand -> 25 reserved, 5 usable (< 10 min threshold!)
    const beras = snap.byIngredientId['ING-03'];
    expect(beras.physicalStock).toBe(30);
    expect(beras.confirmedDemand).toBe(25);
    expect(beras.reservedStock).toBe(25);
    expect(beras.usableStock).toBe(5);
    expect(beras.shortfall).toBe(0);
    expect(beras.isLowStock).toBe(true);
  });

  it('calculates net procurement, flags lead-time conflicts, and detects stale prices', () => {
    const state = createSeedState();
    const plan = calculateProcurementPlan(state);

    const ayamItem = plan.items.find((i) => i.ingredient.id === 'ING-01')!;
    expect(ayamItem).toBeDefined();
    expect(ayamItem.netRequirement).toBe(12);
    // Cheapest supplier (SUP-02, Rp36k) has 4-day lead time > H+2 deadline -> MUST NOT be selected over SUP-01 (1-day, Rp38k)
    expect(ayamItem.selectedOption?.supplier.id).toBe('SUP-01');
    const sup02 = ayamItem.supplierOptions.find((o) => o.supplier.id === 'SUP-02')!;
    expect(sup02.fitsSchedule).toBe(false);
    expect(sup02.flags).toContain('LEAD_TIME_EXCEEDS_SCHEDULE');

    // Bawang Merah: SUP-03 is cheaper (Rp34k) but stale (45 days old) -> SUP-04 (Rp37k, fresh) ranked first
    const bawangItem = plan.items.find((i) => i.ingredient.id === 'ING-08')!;
    expect(bawangItem.netRequirement).toBe(1.5);
    expect(bawangItem.selectedOption?.supplier.id).toBe('SUP-04');
    const sup03Bawang = bawangItem.supplierOptions.find((o) => o.supplier.id === 'SUP-03')!;
    expect(sup03Bawang.isStalePrice).toBe(true);
    expect(sup03Bawang.priceAgeDays).toBeGreaterThan(30);

    // Safety stock toggle increases net requirement for Beras Premium (25 + 10 - 30 = 5)
    const planWithSafety = calculateProcurementPlan(state, { includeSafetyStock: true });
    const berasSafety = planWithSafety.items.find((i) => i.ingredient.id === 'ING-03')!;
    expect(berasSafety.netRequirement).toBe(5);
  });

  it('flags supplier prices older than 30 days as stale', () => {
    expect(isPriceStale('2026-11-17', '2027-01-01').stale).toBe(true);
    expect(isPriceStale('2026-12-25', '2027-01-01').stale).toBe(false);
  });
});
