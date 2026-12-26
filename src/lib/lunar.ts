import { Lunar } from 'lunar-javascript';
import { daysBetween, today } from '@/lib/format';

/**
 * 农历 → 公历转换与纪念日倒计时。
 *
 * 【修 V1 的 bug】V1 服务端 toSolarDate 已把农历转成公历，但前端 AnniversaryCard
 * 直接把 date 当公历算倒计时，导致农历纪念日天数错误。这里前后端统一走同一函数。
 */

export interface AnniversaryOccurrence {
  /** 下一次（今年或明年）的公历日期 YYYY-MM-DD */
  solarDate: string;
  /** 距今天数：0 = 就是今天 */
  daysUntil: number;
  /** 已经过了多少周年（本次纪念日是第几周年） */
  years: number;
}

/** 把纪念日（可能是农历）转成公历月日；失败时退回原日期 */
export function toSolarYmd(dateStr: string, isLunar?: boolean): string {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return dateStr.slice(0, 10);

  if (isLunar) {
    try {
      const solar = Lunar.fromYmd(y, m, d).getSolar();
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${solar.getYear()}-${pad(solar.getMonth())}-${pad(solar.getDay())}`;
    } catch {
      return dateStr.slice(0, 10);
    }
  }
  return dateStr.slice(0, 10);
}

/**
 * 计算下一次到来的公历日期与倒计时
 *
 * ⚠️ 农历必须「每年重新换算」：农历月日对应的公历日期每年都不同
 * （例：农历 2026 年三月十二 = 2026-04-28，2027 年 = 2027-04-18）。
 * 早先的实现只把日期转一次、把公历月-日固定下来，导致农历纪念日每年错几天到十几天。
 * 这里改为：按农历年 ly 逐个试算 Lunar.fromYmd(ly, 月, 日).getSolar()，
 * 取「>= 今天」里最近的一个（范围覆盖春节前后的农历年错位与跨年的腊月）。
 */
export function nextOccurrence(dateStr: string, isLunar?: boolean): AnniversaryOccurrence {
  const origin = dateStr.slice(0, 10);
  const now = today();
  const ny = Number(now.slice(0, 4));

  if (isLunar) {
    const parts = origin.split('-').map(Number);
    const oy = parts[0];
    const om = parts[1];
    const od = parts[2];
    if (oy && om && od) {
      let bestSolar = '';
      let bestLunarYear = 0;
      let bestDays = 0;
      const pad = (n: number) => String(n).padStart(2, '0');
      for (let ly = ny - 1; ly <= ny + 2; ly++) {
        let solarYmd = '';
        try {
          const solar = Lunar.fromYmd(ly, om, od).getSolar();
          solarYmd = `${solar.getYear()}-${pad(solar.getMonth())}-${pad(solar.getDay())}`;
        } catch {
          continue;
        }
        const diff = daysBetween(now, solarYmd);
        if (diff >= 0 && (bestSolar === '' || diff < bestDays)) {
          bestSolar = solarYmd;
          bestLunarYear = ly;
          bestDays = diff;
        }
      }
      if (bestSolar) {
        return {
          solarDate: bestSolar,
          daysUntil: bestDays,
          years: Math.max(bestLunarYear - oy, 0),
        };
      }
    }
    // 农历换算失败（日期非法等）→ 退回下面的公历逻辑
  }

  const [, m, d] = origin.split('-');
  const thisYear = `${ny}-${m}-${d}`;
  let target = thisYear;
  let years = ny - Number(origin.slice(0, 4));
  if (daysBetween(now, thisYear) < 0) {
    target = `${ny + 1}-${m}-${d}`;
    years += 1;
  }

  return {
    solarDate: target,
    daysUntil: daysBetween(now, target),
    years: Math.max(years, 0),
  };
}

/** 在一起多少天（is_together 的纪念日专用） */
export function daysSince(dateStr: string, isLunar?: boolean): number {
  return Math.max(0, daysBetween(toSolarYmd(dateStr, isLunar), today()));
}
