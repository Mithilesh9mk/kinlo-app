import { supabase } from '../supabase';
import type { MatchRecord } from './match';

/**
 * Recent expenses and settlements to compare a suggestion against. Read-only,
 * RLS scopes every row to the signed-in user. Three days either side of the
 * oldest waiting suggestion is plenty, so callers pass `sinceIso`.
 */
export async function fetchMatchRecords(sinceIso: string): Promise<MatchRecord[]> {
  const [{ data: txs, error: txError }, { data: personal, error: personalError }] = await Promise.all([
    supabase
      .from('transactions')
      .select('id, description, amount, created_at, status, type')
      .gte('created_at', sinceIso),
    supabase
      .from('personal_transactions')
      .select('id, amount, merchant, description, occurred_at, created_at')
      .eq('status', 'confirmed')
      .gte('occurred_at', sinceIso),
  ]);
  if (txError) throw txError;
  if (personalError) throw personalError;

  const out: MatchRecord[] = [];
  for (const t of txs ?? []) {
    if ((t as any).status === 'voided') continue;
    const amount = Number((t as any).amount) || 0;
    if (amount <= 0) continue;
    const isSettlement = (t as any).type === 'settlement';
    out.push({
      id: `t-${(t as any).id}`,
      amount,
      at: (t as any).created_at,
      label: isSettlement ? 'Settlement' : (t as any).description || 'Expense',
      kind: isSettlement ? 'settlement' : 'split',
      createdAt: (t as any).created_at,
    });
  }
  for (const r of personal ?? []) {
    const amount = Number((r as any).amount) || 0;
    if (amount <= 0) continue;
    out.push({
      id: `p-${(r as any).id}`,
      amount,
      at: (r as any).occurred_at,
      label: (r as any).merchant || (r as any).description || 'Expense',
      kind: 'personal',
      createdAt: (r as any).created_at,
    });
  }
  return out;
}
