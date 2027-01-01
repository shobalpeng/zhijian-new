import {
  BanknotesIcon,
  BuildingOfficeIcon,
  EllipsisHorizontalIcon,
  ShoppingBagIcon,
  TicketIcon,
  TruckIcon,
} from '@heroicons/react/24/outline';

export interface TravelExpense {
  id: string;
  spent_at: string;
  city_key?: string;
  city_name: string;
  category: string;
  amount: number;
  paid_by: string;
  note?: string;
  /** 明确归属的行程 id；旧数据为空时按日期区间归属行程 */
  trip_id?: string;
}

export interface TravelTrip {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  note?: string;
  creator?: string;
  /** 逗号分隔的 place_key，表示行程里被手动移除的城市（仅影响展示，不删足迹） */
  excluded_place_keys?: string;
  /** 手动添加的行程城市（逗号分隔，不依赖 MT Photos 同步） */
  manual_cities?: string;
  /** 手动添加的行程足迹，JSON：[`{ "day": "YYYY-MM-DD", "name": "城市名" }`] */
  manual_days?: string;
}

export interface TripManualDay {
  day: string;
  name: string;
}

/** 解析手动城市（去重、去空） */
export function parseManualCities(raw?: string): string[] {
  const set = new Set<string>();
  for (const part of (raw || '').split(',')) {
    const v = part.trim();
    if (v) set.add(v);
  }
  return Array.from(set);
}

/** 解析手动足迹（容错：非法 JSON / 缺字段直接忽略） */
export function parseManualDays(raw?: string): TripManualDay[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const seen = new Set<string>();
    const out: TripManualDay[] = [];
    for (const item of data) {
      if (!item || typeof item !== 'object') continue;
      const day = typeof item.day === 'string' ? item.day.slice(0, 10) : '';
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !name) continue;
      const key = `${day}|${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ day, name });
    }
    return out;
  } catch {
    return [];
  }
}

export interface TravelPlace {
  id: string;
  key: string;
  name: string;
  kind: 'city' | 'country';
  country_code?: string;
  count: number;
  cover_md5?: string;
  custom_cover_md5?: string;
  is_home?: boolean;
  hidden?: boolean;
  archived?: boolean;
}

export function placeCoverMd5(place?: TravelPlace | null) {
  return place?.custom_cover_md5 || place?.cover_md5 || '';
}

export interface TravelVisit {
  id: string;
  place_key: string;
  year: number;
  count: number;
  first_month?: string;
  last_month?: string;
}

/** 某天在某个地点拍过照片（常驻城市已在同步时排除） */
export interface TravelDay {
  id: string;
  day: string;
  place_key: string;
  place_name: string;
  kind?: 'city' | 'country';
  count: number;
}

export interface ExpenseFormValue {
  spent_at: string;
  city_name: string;
  category: string;
  amount: number;
  payer: 'me' | 'partner';
  note: string;
}

/** 花费总额与各自付款（付款方仅作记录，不做 AA / 转账结算） */
export interface ExpenseTotals {
  total: number;
  mine: number;
  theirs: number;
}

export const CATEGORY_LABEL: Record<string, string> = {
  transport: '交通',
  accommodation: '住宿',
  dining: '餐饮',
  tickets: '门票',
  shopping: '购物',
  other: '其他',
};

export const CATEGORY_ICON: Record<string, typeof TruckIcon> = {
  transport: TruckIcon,
  accommodation: BuildingOfficeIcon,
  dining: BanknotesIcon,
  tickets: TicketIcon,
  shopping: ShoppingBagIcon,
  other: EllipsisHorizontalIcon,
};

export const CATEGORY_OPTIONS = [
  'transport',
  'accommodation',
  'dining',
  'tickets',
  'shopping',
  'other',
] as const;

export function dayOf(v: string | undefined | null): string {
  return (v || '').slice(0, 10);
}

/** 按「当前用户」视角汇总一组花费的总额与各自付款 */
export function calcExpenseTotals(expenses: TravelExpense[], userId?: string): ExpenseTotals {
  let mine = 0;
  let theirs = 0;
  for (const e of expenses) {
    const amt = Number(e.amount) || 0;
    if (e.paid_by === userId) mine += amt;
    else theirs += amt;
  }
  return { total: mine + theirs, mine, theirs };
}

export function expensesInRange(expenses: TravelExpense[], start: string, end: string) {
  const s = dayOf(start);
  const e = dayOf(end);
  return expenses.filter((x) => {
    const d = dayOf(x.spent_at);
    return d >= s && d <= e;
  });
}

/** 某个行程的花费：带 trip_id 的只归属该行程；旧数据（无 trip_id）按日期区间兜底 */
export function expensesForTrip(expenses: TravelExpense[], trip: TravelTrip) {
  const s = dayOf(trip.start_date);
  const e = dayOf(trip.end_date);
  return expenses.filter((x) => {
    if (x.trip_id) return x.trip_id === trip.id;
    const d = dayOf(x.spent_at);
    return d >= s && d <= e;
  });
}
