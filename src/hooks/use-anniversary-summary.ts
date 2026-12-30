import { useMemo } from 'react';
import { useCollection } from '@/hooks/use-collection';
import { daysSince, nextOccurrence } from '@/lib/lunar';

interface AnniversaryRow {
  id: string;
  name: string;
  date: string;
  is_lunar?: boolean;
  kind?: 'anniversary' | 'birthday';
  is_pinned?: boolean;
  /** 旧字段：早期「设为在一起纪念日」，升级后等价于置顶；保留兼容旧数据 */
  is_together?: boolean;
}

export interface UpcomingAnniversary {
  name: string;
  daysUntil: number;
  /** 第几周年 / 几岁 */
  years: number;
  kind: 'anniversary' | 'birthday';
}

export interface PinnedAnniversary {
  name: string;
  /** 从起始日期到今天经过的天数 */
  days: number;
}

/**
 * 首页用：置顶纪念日的已过天数 + 最近的一次提醒。
 */
export function useAnniversarySummary() {
  const list = useCollection<AnniversaryRow>('anniversaries', { sort: '-created_at' });

  return useMemo(() => {
    const all = list.allRecords.length ? list.allRecords : list.records;
    if (all.length === 0) {
      return {
        pinned: null as PinnedAnniversary | null,
        upcoming: null as UpcomingAnniversary | null,
        loading: list.loading,
      };
    }

    // 生日不支持置顶
    const pinnedRow =
      all.find((a) => a.kind !== 'birthday' && a.is_pinned) ??
      all.find((a) => a.kind !== 'birthday' && a.is_together);
    const pinned = pinnedRow
      ? { name: pinnedRow.name, days: daysSince(pinnedRow.date, pinnedRow.is_lunar) }
      : null;

    // 取最近的一次提醒（纪念日与生日共用一套倒计时）
    let upcoming: UpcomingAnniversary | null = null;
    for (const a of all) {
      const occ = nextOccurrence(a.date, a.is_lunar);
      const candidate: UpcomingAnniversary = {
        name: a.name,
        daysUntil: occ.daysUntil,
        years: occ.years,
        kind: a.kind === 'birthday' ? 'birthday' : 'anniversary',
      };
      if (!upcoming || candidate.daysUntil < upcoming.daysUntil) {
        upcoming = candidate;
      }
    }

    return { pinned, upcoming, loading: list.loading };
  }, [list.allRecords, list.records, list.loading]);
}
