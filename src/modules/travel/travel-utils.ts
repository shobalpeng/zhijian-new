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

export interface Settlement {
  total: number;
  mine: number;
  theirs: number;
  diff: number;
  who: string;
  settle: number;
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

/** 按「当前用户」视角汇总一组花费的总额、各自付款与结算差 */
export function calcSettlement(expenses: TravelExpense[], userId?: string): Settlement {
  let mine = 0;
  let theirs = 0;
  for (const e of expenses) {
    const amt = Number(e.amount) || 0;
    if (e.paid_by === userId) mine += amt;
    else theirs += amt;
  }
  const total = mine + theirs;
  const diff = Math.abs(mine - theirs);
  return {
    total,
    mine,
    theirs,
    diff,
    who: mine > theirs ? '我' : 'Ta',
    settle: diff / 2,
  };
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
