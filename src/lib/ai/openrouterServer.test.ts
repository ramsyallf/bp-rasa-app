import { describe, expect, it } from 'vitest';
import { callOpenRouterJson, extractJsonObject } from './openrouterServer';

describe('OpenRouter Server Helper', () => {
  it('parses plain JSON, fenced markdown JSON, and text-wrapped JSON', () => {
    expect(extractJsonObject<{ a: number }>('{"a":1}')).toEqual({ a: 1 });
    expect(extractJsonObject<{ a: number }>('```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(extractJsonObject<{ a: number }>('Berikut hasilnya:\n{"a":3}\nSelesai.')).toEqual({ a: 3 });
    expect(extractJsonObject('bukan json sama sekali')).toBeNull();
  });

  it('handles <think> blocks, multiple braces in preamble, and trailing commas', () => {
    const withThink = '<think>cek contoh {lama: 1} dulu</think>\n{"customerName":"Panitia","items":[],}';
    expect(extractJsonObject<{ customerName: string; items: unknown[] }>(withThink)).toEqual({
      customerName: 'Panitia',
      items: [],
    });

    const multiBraces = 'Catatan format {contoh} lalu hasil akhir:\n{"ok":true,"note":"isi {aman}"}';
    expect(extractJsonObject<{ ok: boolean; note: string }>(multiBraces)).toEqual({
      ok: true,
      note: 'isi {aman}',
    });
  });

  it('returns graceful NO_API_KEY fallback without throwing when key is unset', async () => {
    const prevKey = process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    try {
      const res = await callOpenRouterJson({
        cacheKey: 'test-no-key',
        systemPrompt: 'sys',
        userPrompt: 'usr',
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason).toBe('NO_API_KEY');
      }
    } finally {
      if (prevKey !== undefined) process.env.OPENROUTER_API_KEY = prevKey;
    }
  });
});
