'use client';

import { useEffect, useState } from 'react';
import { supabase } from './supabaseClient';
import { hasKinePlus } from './plus';
import { membershipActive } from './ads';

/**
 * Výhody diváka u daného tvůrce: Kine Plus (přeskakování placené propagace,
 * bez reklam všude) a členství v kanálu (bez reklam na videích toho tvůrce).
 * null = ještě se načítá. Chybějící sloupce / tabulka (starší databáze) =
 * výhoda není, nic se nerozbije.
 */
export type ViewerPerks = { userId: string | null; kinePlus: boolean | null; member: boolean | null };

const planCache = new Map<string, boolean>();

export function useViewerPerks(creatorId: string | null | undefined): ViewerPerks {
  const [perks, setPerks] = useState<ViewerPerks>({ userId: null, kinePlus: null, member: null });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const userId = auth.user?.id ?? null;
      if (!userId) {
        if (!cancelled) setPerks({ userId: null, kinePlus: false, member: false });
        return;
      }
      let kinePlus = planCache.get(userId);
      if (kinePlus === undefined) {
        const { data, error } = await supabase.from('profiles').select('plan, plan_until').eq('id', userId).maybeSingle();
        kinePlus = !error && hasKinePlus((data as any)?.plan, (data as any)?.plan_until);
        planCache.set(userId, kinePlus);
      }
      let member = false;
      if (creatorId && creatorId !== userId) {
        const { data, error } = await supabase
          .from('channel_subscriptions')
          .select('status, current_period_end')
          .eq('subscriber_id', userId)
          .eq('creator_id', creatorId)
          .maybeSingle();
        member = !error && membershipActive(data as any);
      }
      if (!cancelled) setPerks({ userId, kinePlus, member });
    })().catch(() => {
      if (!cancelled) setPerks((p) => ({ ...p, kinePlus: p.kinePlus ?? false, member: p.member ?? false }));
    });
    return () => {
      cancelled = true;
    };
  }, [creatorId]);

  return perks;
}
