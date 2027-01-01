import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckIcon,
  EllipsisHorizontalIcon,
  MapPinIcon,
  PencilSquareIcon,
  PlusIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatMoney, today } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  CATEGORY_ICON,
  CATEGORY_LABEL,
  CATEGORY_OPTIONS,
  calcExpenseTotals,
  dayOf,
  expensesForTrip,
  type ExpenseFormValue,
  type TravelDay,
  type TravelExpense,
  type TravelTrip,
  type TripManualDay,
} from './travel-utils';

/** 一组花费的汇总卡片（总花费 / 我付 / Ta付，仅记录不做结算） */
export function ExpenseSummary({ expenses, userId }: { expenses: TravelExpense[]; userId?: string }) {
  const s = calcExpenseTotals(expenses, userId);
  return (
    <div className="space-y-2 rounded-2xl bg-card p-4">
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">花费合计</p>
          <p className="text-2xl font-semibold tabular-nums text-primary">{formatMoney(s.total)}</p>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <p>我付 {formatMoney(s.mine)}</p>
          <p>Ta 付 {formatMoney(s.theirs)}</p>
        </div>
      </div>
    </div>
  );
}

/** 单日分组 + 明细列表 */
export function ExpenseTimeline({
  expenses,
  userId,
  onEdit,
  onRemove,
}: {
  expenses: TravelExpense[];
  userId?: string;
  onEdit?: (expense: TravelExpense) => void;
  onRemove?: (id: string) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, TravelExpense[]>();
    for (const e of expenses) {
      const d = dayOf(e.spent_at);
      const arr = map.get(d) ?? [];
      arr.push(e);
      map.set(d, arr);
    }
    return Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [expenses]);

  if (groups.length === 0) {
    return <p className="rounded-2xl bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">还没有花费记录</p>;
  }

  return (
    <div className="space-y-3">
      {groups.map(([day, list]) => {
        const dayTotal = list.reduce((s, e) => s + (Number(e.amount) || 0), 0);
        return (
          <div key={day} className="overflow-hidden rounded-2xl bg-card">
            <div className="flex items-center justify-between border-b border-border/60 px-4 py-2.5">
              <span className="text-sm font-medium">{day}</span>
              <span className="text-sm font-semibold tabular-nums">{formatMoney(dayTotal)}</span>
            </div>
            <div className="divide-y divide-border/60">
              {list.map((e) => {
                const Icon = CATEGORY_ICON[e.category] ?? EllipsisHorizontalIcon;
                const paidByMe = e.paid_by === userId;
                return (
                  <div key={e.id} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{e.city_name}</span>
                        <Badge variant="secondary" className="shrink-0 rounded-full text-xs">
                          {CATEGORY_LABEL[e.category] ?? e.category}
                        </Badge>
                      </div>
                      {e.note && <p className="truncate text-xs text-muted-foreground">{e.note}</p>}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-medium tabular-nums">{formatMoney(e.amount)}</p>
                      <p className="text-xs text-muted-foreground">{paidByMe ? '我' : 'Ta'}</p>
                    </div>
                    {(onEdit || onRemove) && (
                      <div className="flex shrink-0 items-center">
                        {onEdit && (
                          <button
                            type="button"
                            aria-label="编辑"
                            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-primary"
                            onClick={() => onEdit(e)}
                          >
                            <PencilSquareIcon className="h-5 w-5" />
                          </button>
                        )}
                        {onRemove && (
                          <button
                            type="button"
                            aria-label="删除"
                            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                            onClick={() => onRemove(e.id)}
                          >
                            <TrashIcon className="h-5 w-5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** 记一笔花费的内联表单 */
export function TravelExpenseForm({
  cityOptions,
  citySelectOptions,
  hasPartner,
  defaultCity = '',
  initialDate,
  minDate,
  maxDate,
  initial,
  hideTitle,
  onSubmit,
  onCancel,
  submitting,
}: {
  cityOptions: string[];
  /** 传入则改为多选胶囊（行程内城市），不传保持原来的单选输入框 */
  citySelectOptions?: string[];
  hasPartner: boolean;
  defaultCity?: string;
  initialDate?: string;
  minDate?: string;
  maxDate?: string;
  /** 传入表示编辑模式，表单字段用已有值预填 */
  initial?: Partial<ExpenseFormValue>;
  hideTitle?: boolean;
  onSubmit: (value: ExpenseFormValue) => Promise<void> | void;
  onCancel?: () => void;
  submitting?: boolean;
}) {
  const hasCityChoices = !!citySelectOptions && citySelectOptions.length > 0;
  const isEdit = !!initial;
  const [spentAt, setSpentAt] = useState(
    initial?.spent_at?.slice(0, 10) || initialDate || today(),
  );
  const [cityName, setCityName] = useState(initial?.city_name || defaultCity);
  const [selectedCities, setSelectedCities] = useState<string[]>(() => {
    if (initial?.city_name) {
      return initial.city_name
        .split('、')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return defaultCity ? [defaultCity] : [];
  });
  const [category, setCategory] = useState(initial?.category || 'dining');
  const [amount, setAmount] = useState(
    initial && initial.amount !== undefined ? String(initial.amount) : '',
  );
  const [payer, setPayer] = useState<'me' | 'partner'>(initial?.payer || 'me');
  const [note, setNote] = useState(initial?.note || '');
  const [errors, setErrors] = useState<{ date?: string; city?: string; amount?: string }>({});

  const clearError = (key: 'date' | 'city' | 'amount') => {
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const toggleCity = (name: string) => {
    clearError('city');
    setSelectedCities((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name],
    );
  };

  const submit = async () => {
    const next: { date?: string; city?: string; amount?: string } = {};
    if (!spentAt) next.date = '请选择日期';
    else if (minDate && spentAt < minDate) next.date = `日期不能早于 ${minDate}`;
    else if (maxDate && spentAt > maxDate) next.date = `日期不能晚于 ${maxDate}`;
    let finalCityName = '';
    if (hasCityChoices) {
      const ordered = (citySelectOptions ?? []).filter((c) => selectedCities.includes(c));
      if (ordered.length === 0) next.city = '请至少选择 1 个城市';
      else finalCityName = ordered.join('、');
    } else {
      finalCityName = cityName.trim();
      if (!finalCityName) next.city = '请填写城市';
    }
    const n = Number(amount);
    if (!amount.trim() || !Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
      next.amount = '请输入整数金额';
    }
    setErrors(next);
    if (next.date || next.city || next.amount) return;
    await onSubmit({
      spent_at: spentAt,
      city_name: finalCityName,
      category,
      amount: n,
      payer,
      note: note.trim(),
    });
  };

  return (
    <div className="space-y-3 rounded-2xl bg-card p-4">
      {!hideTitle && (
        <p className="text-sm font-medium">{isEdit ? '修改花费' : '记一笔花费'}</p>
      )}

      <div className={hasCityChoices ? 'space-y-2' : 'flex flex-col gap-3 sm:flex-row sm:gap-2'}>
        <div className={hasCityChoices ? 'space-y-2' : 'space-y-2 sm:flex-1'}>

          <Label htmlFor="travel-exp-date">日期</Label>
          <Input
            id="travel-exp-date"
            type="date"
            value={spentAt}
            min={minDate}
            max={maxDate}
            aria-invalid={!!errors.date}
            aria-describedby={errors.date ? 'travel-exp-date-error' : undefined}
            onChange={(e) => {
              setSpentAt(e.target.value);
              clearError('date');
            }}
          />
          {errors.date && (
            <p id="travel-exp-date-error" className="text-xs text-destructive">
              {errors.date}
            </p>
          )}
        </div>
        {!hasCityChoices && (
          <div className="space-y-2 sm:flex-1">
            <Label htmlFor="travel-exp-city">城市</Label>
            <Input
              id="travel-exp-city"
              list="travel-city-suggestions"
              value={cityName}
              aria-invalid={!!errors.city}
              aria-describedby={errors.city ? 'travel-exp-city-error' : undefined}
              onChange={(e) => {
                setCityName(e.target.value);
                clearError('city');
              }}
              placeholder="如：厦门市"
            />
            {errors.city && (
              <p id="travel-exp-city-error" className="text-xs text-destructive">
                {errors.city}
              </p>
            )}
            <datalist id="travel-city-suggestions">
              {cityOptions.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </div>
        )}
      </div>

      {hasCityChoices && citySelectOptions && (
        <div className="space-y-2">
          <Label>城市（可多选）</Label>
          <div className="flex flex-wrap gap-2">
            {citySelectOptions.map((name) => {
              const on = selectedCities.includes(name);
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleCity(name)}
                  className={cn(
                    'inline-flex min-h-11 items-center gap-1 rounded-xl px-3.5 py-2 text-[13px] font-medium transition-colors',
                    on
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:bg-muted/70',
                  )}
                >
                  {on && <CheckIcon className="h-4 w-4" />}
                  {name}
                </button>
              );
            })}
          </div>
          {errors.city && (
            <p id="travel-exp-cities-error" className="text-xs text-destructive">
              {errors.city}
            </p>
          )}
        </div>
      )}

      <div className="space-y-2">
        <Label>类别</Label>
        <div className="flex flex-wrap gap-2">
          {CATEGORY_OPTIONS.map((value) => {
            const Icon = CATEGORY_ICON[value] ?? EllipsisHorizontalIcon;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={category === value}
                onClick={() => setCategory(value)}
                className={cn(
                  'inline-flex min-h-11 items-center gap-1 rounded-xl px-3.5 py-2 text-[13px] font-medium transition-colors',
                  category === value
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:bg-muted/70',
                )}
              >
                <Icon className="h-4 w-4" />
                {CATEGORY_LABEL[value]}
                {category === value && <CheckIcon className="h-4 w-4" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex gap-2">
        <div className="flex-1 space-y-2">
          <Label htmlFor="travel-exp-amount">金额</Label>
          <Input
            id="travel-exp-amount"
            type="number"
            min={0}
            step="1"
            inputMode="numeric"
            value={amount}
            aria-invalid={!!errors.amount}
            aria-describedby={errors.amount ? 'travel-exp-amount-error' : undefined}
            onChange={(e) => {
              setAmount(e.target.value);
              clearError('amount');
            }}
            placeholder="金额"
          />
          {errors.amount && (
            <p id="travel-exp-amount-error" className="text-xs text-destructive">
              {errors.amount}
            </p>
          )}
        </div>
        <div className="w-28 space-y-2">
          <Label>付款方</Label>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
            {(['me', 'partner'] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={payer === p}
                disabled={p === 'partner' && !hasPartner}
                onClick={() => setPayer(p)}
                className={cn(
                  'h-7 rounded-lg text-xs font-medium transition-colors disabled:opacity-40',
                  payer === p
                    ? 'bg-card font-semibold text-foreground shadow-sm ring-1 ring-primary/50'
                    : 'text-muted-foreground',
                )}
              >
                {p === 'me' ? '我' : 'Ta'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="travel-exp-note">备注（可选）</Label>
        <Input
          id="travel-exp-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="比如：住酒店、高铁票"
        />
      </div>

      <div className="flex gap-2">
        {onCancel && (
          <Button variant="outline" className="flex-1 rounded-xl" onClick={onCancel}>
            取消
          </Button>
        )}
        <Button className="flex-1 rounded-xl" onClick={() => void submit()} disabled={submitting}>
          {submitting ? '保存中…' : isEdit ? '保存' : '记录'}
        </Button>
      </div>
    </div>
  );
}

/** 新建行程表单 */
export function TravelTripForm({
  onSubmit,
  onCancel,
  submitting,
  hideTitle,
}: {
  onSubmit: (value: { name: string; start_date: string; end_date: string; note: string }) => Promise<void> | void;
  onCancel?: () => void;
  submitting?: boolean;
  /** 在弹窗里用时由弹窗标题代替表单自带的「新建行程」标题 */
  hideTitle?: boolean;
}) {
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState(today());
  const [endDate, setEndDate] = useState(today());
  const [note, setNote] = useState('');

  const submit = async () => {
    if (!name.trim()) return toast.error('请填写行程名称');
    if (!startDate || !endDate) return toast.error('请选择起止日期');
    if (endDate < startDate) return toast.error('结束日期不能早于开始日期');
    await onSubmit({
      name: name.trim(),
      start_date: startDate,
      end_date: endDate,
      note: note.trim(),
    });
  };

  return (
    <div className="space-y-3 rounded-2xl bg-card p-4">
      {!hideTitle && <p className="text-sm font-medium">新建行程</p>}
      <div className="space-y-2">
        <Label htmlFor="trip-name">名称</Label>
        <Input
          id="trip-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="如：国庆福建行"
        />
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:gap-2">
        <div className="space-y-2 sm:flex-1">
          <Label htmlFor="trip-start">开始日期</Label>
          <Input id="trip-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div className="space-y-2 sm:flex-1">
          <Label htmlFor="trip-end">结束日期</Label>
          <Input id="trip-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="trip-note">备注（可选）</Label>
        <Input id="trip-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="备注" />
      </div>
      <div className="flex gap-2">
        {onCancel && (
          <Button variant="outline" className="flex-1 rounded-xl" onClick={onCancel}>
            取消
          </Button>
        )}
        <Button className="flex-1 rounded-xl" onClick={() => void submit()} disabled={submitting}>
          {submitting ? '保存中…' : '保存行程'}
        </Button>
      </div>
    </div>
  );
}

/** 行程区间汇总：总览 + 分类 + 城市 + 按天时间线 */
export function TripSummary({
  trip,
  expenses,
  days,
  userId,
  onUpdateExcluded,
  onEditExpense,
  onRemoveExpense,
  showNote = true,
  manualCities = [],
  manualDays = [],
  onAddManualCity,
  onRemoveManualCity,
  onAddManualDay,
  onRemoveManualDay,
}: {
  trip: TravelTrip;
  expenses: TravelExpense[];
  days?: TravelDay[];
  userId?: string;
  onUpdateExcluded?: (keys: string[]) => Promise<void> | void;
  onEditExpense?: (expense: TravelExpense) => void;
  onRemoveExpense?: (expense: TravelExpense) => void;
  showNote?: boolean;
  /** 手动添加的城市（不依赖 MT Photos 同步） */
  manualCities?: string[];
  /** 手动添加的足迹：哪一天在哪个城市 */
  manualDays?: TripManualDay[];
  onAddManualCity?: (name: string) => void;
  onRemoveManualCity?: (name: string) => void;
  onAddManualDay?: (day: string, name: string) => void;
  onRemoveManualDay?: (day: string, name: string) => void;
}) {
  const list = useMemo(
    () => expensesForTrip(expenses, trip),
    [expenses, trip],
  );

  const excluded = useMemo(() => {
    const set = new Set<string>();
    for (const k of (trip.excluded_place_keys || '').split(',')) {
      const v = k.trim();
      if (v) set.add(v);
    }
    return set;
  }, [trip.excluded_place_keys]);

  const { includedCities, removedCities, tripDays } = useMemo(() => {
    if (!days) return { includedCities: [], removedCities: [], tripDays: [] };
    const s = dayOf(trip.start_date);
    const e = dayOf(trip.end_date);
    const city = new Map<string, { key: string; name: string; count: number }>();
    const dayMap = new Map<string, TravelDay[]>();
    for (const d of days) {
      if (d.day < s || d.day > e) continue;
      const c = city.get(d.place_key);
      if (c) c.count += Number(d.count) || 0;
      else
        city.set(d.place_key, {
          key: d.place_key,
          name: d.place_name,
          count: Number(d.count) || 0,
        });
      if (!excluded.has(d.place_key)) {
        const arr = dayMap.get(d.day);
        if (arr) arr.push(d);
        else dayMap.set(d.day, [d]);
      }
    }
    const all = Array.from(city.values()).sort((a, b) => b.count - a.count);
    const tripDays = Array.from(dayMap.entries())
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([day, items]) => [day, items.sort((x, y) => y.count - x.count)] as const);
    return {
      includedCities: all.filter((c) => !excluded.has(c.key)),
      removedCities: all.filter((c) => excluded.has(c.key)),
      tripDays,
    };
  }, [days, trip.start_date, trip.end_date, excluded]);

  const toggleCity = (key: string) => {
    if (!onUpdateExcluded) return;
    const next = new Set(excluded);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    void onUpdateExcluded(Array.from(next));
  };

  // ── 手动添加城市 / 足迹（没有用 MT Photos 时也能建行程） ──
  const [cityFormOpen, setCityFormOpen] = useState(false);
  const [cityDraft, setCityDraft] = useState('');
  const [dayFormOpen, setDayFormOpen] = useState(false);
  const [dayDraft, setDayDraft] = useState('');
  const [dayCityDraft, setDayCityDraft] = useState('');

  const manualCityList = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const n of [...manualCities, ...manualDays.map((d) => d.name)]) {
      const v = n.trim();
      if (v && !seen.has(v)) {
        seen.add(v);
        out.push(v);
      }
    }
    return out;
  }, [manualCities, manualDays]);
  const includedNameSet = useMemo(
    () => new Set(includedCities.map((c) => c.name)),
    [includedCities],
  );
  const extraManualCities = manualCityList.filter((n) => !includedNameSet.has(n));

  /** MT 足迹 + 手动足迹按天合并（同天同城只显示一次） */
  const mergedTripDays = useMemo(() => {
    const map = new Map<string, { name: string; manual: boolean }[]>();
    for (const [day, items] of tripDays) {
      const arr: { name: string; manual: boolean }[] = [];
      for (const d of items) {
        if (!arr.some((x) => x.name === d.place_name)) {
          arr.push({ name: d.place_name, manual: false });
        }
      }
      map.set(day, arr);
    }
    const start = dayOf(trip.start_date);
    const end = dayOf(trip.end_date);
    for (const m of manualDays) {
      if (m.day < start || m.day > end) continue;
      const arr = map.get(m.day) ?? [];
      if (!arr.some((x) => x.name === m.name)) arr.push({ name: m.name, manual: true });
      map.set(m.day, arr);
    }
    return Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }, [tripDays, manualDays, trip.start_date, trip.end_date]);

  const submitCity = () => {
    if (!onAddManualCity) return;
    const v = cityDraft.trim();
    if (!v) return;
    onAddManualCity(v);
    setCityDraft('');
  };

  const toggleDayForm = () => {
    if (!dayFormOpen) {
      const s = dayOf(trip.start_date);
      const e = dayOf(trip.end_date);
      const t = today();
      setDayDraft(t >= s && t <= e ? t : s);
      setDayCityDraft('');
    }
    setDayFormOpen((v) => !v);
  };

  const submitDay = () => {
    if (!onAddManualDay) return;
    const v = dayCityDraft.trim();
    if (!v || !dayDraft) return;
    onAddManualDay(dayDraft, v);
    setDayCityDraft('');
  };

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of list) map.set(e.category, (map.get(e.category) ?? 0) + (Number(e.amount) || 0));
    return CATEGORY_OPTIONS.filter((c) => map.has(c)).map((c) => ({ category: c, total: map.get(c) || 0 }));
  }, [list]);

  const byCity = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of list) map.set(e.city_name, (map.get(e.city_name) ?? 0) + (Number(e.amount) || 0));
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [list]);

  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs text-muted-foreground">
          {dayOf(trip.start_date)} ~ {dayOf(trip.end_date)}
        </p>
        {showNote && trip.note && (
          <p className="mt-1 text-sm text-muted-foreground">{trip.note}</p>
        )}
      </div>

      {days && (
        <div className="space-y-4">
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                行程城市
                {onUpdateExcluded && includedCities.length > 0 ? '（点 × 可从行程移除）' : ''}
              </p>
              {onAddManualCity && (
                <button
                  type="button"
                  onClick={() => setCityFormOpen((v) => !v)}
                  aria-expanded={cityFormOpen}
                  className="relative inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium text-primary after:absolute after:-inset-1.5 after:content-['']"
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  {cityFormOpen ? '收起' : '添加城市'}
                </button>
              )}
            </div>
            {cityFormOpen && onAddManualCity && (
              <div className="mb-2 flex gap-2">
                <Input
                  value={cityDraft}
                  onChange={(e) => setCityDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      submitCity();
                    }
                  }}
                  placeholder="城市名，如：厦门市"
                  aria-label="手动添加城市"
                />
                <Button
                  type="button"
                  className="shrink-0 rounded-xl"
                  onClick={submitCity}
                  disabled={!cityDraft.trim()}
                >
                  添加
                </Button>
              </div>
            )}
            {includedCities.length === 0 &&
            extraManualCities.length === 0 &&
            removedCities.length === 0 ? (
              <p className="rounded-2xl bg-muted/40 px-4 py-4 text-center text-xs text-muted-foreground">
                还没有行程城市，可点上方「添加城市」手动添加
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {includedCities.map((c) => (
                    <span
                      key={c.key}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full bg-muted pl-3 pr-0.5 text-sm"
                    >
                      {c.name}
                      {onUpdateExcluded && (
                        <button
                          type="button"
                          aria-label={`从行程移除${c.name}`}
                          title="不把这个城市算进行程"
                          onClick={() => toggleCity(c.key)}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background hover:text-destructive"
                        >
                          <XMarkIcon className="h-4 w-4" />
                        </button>
                      )}
                    </span>
                  ))}
                  {extraManualCities.map((name) => (
                    <span
                      key={`manual-${name}`}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full border border-dashed border-border bg-card pl-3 pr-0.5 text-sm"
                    >
                      {name}
                      {onRemoveManualCity && (
                        <button
                          type="button"
                          aria-label={`移除手动城市${name}`}
                          title="移除手动添加的城市及其手动足迹"
                          onClick={() => onRemoveManualCity(name)}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                        >
                          <XMarkIcon className="h-4 w-4" />
                        </button>
                      )}
                    </span>
                  ))}
                  {includedCities.length === 0 && extraManualCities.length === 0 && (
                    <span className="text-xs text-muted-foreground">已移除全部城市</span>
                  )}
                </div>
                {removedCities.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">已移除（点击恢复）：</span>
                    {removedCities.map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        title="点击恢复"
                        onClick={() => toggleCity(c.key)}
                        className="relative rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground transition-colors after:absolute after:-inset-2 after:content-[''] hover:text-foreground"
                      >
                        ＋ {c.name}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">行程足迹</p>
              {onAddManualDay && (
                <button
                  type="button"
                  onClick={toggleDayForm}
                  aria-expanded={dayFormOpen}
                  className="relative inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium text-primary after:absolute after:-inset-1.5 after:content-['']"
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  {dayFormOpen ? '收起' : '添加足迹'}
                </button>
              )}
            </div>
            {dayFormOpen && onAddManualDay && (
              <div className="mb-2 space-y-2 rounded-xl bg-muted/40 p-2.5">
                <Input
                  type="date"
                  aria-label="足迹日期"
                  min={dayOf(trip.start_date)}
                  max={dayOf(trip.end_date)}
                  value={dayDraft}
                  onChange={(e) => setDayDraft(e.target.value)}
                />
                <Input
                  value={dayCityDraft}
                  onChange={(e) => setDayCityDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      submitDay();
                    }
                  }}
                  placeholder="城市名，如：厦门市"
                  aria-label="足迹城市"
                />
                <Button
                  type="button"
                  className="w-full rounded-xl"
                  onClick={submitDay}
                  disabled={!dayCityDraft.trim() || !dayDraft}
                >
                  添加足迹
                </Button>
              </div>
            )}
            {mergedTripDays.length === 0 ? (
              <p className="rounded-2xl bg-muted/40 px-4 py-4 text-center text-xs text-muted-foreground">
                还没有行程足迹，可点上方「添加足迹」手动添加
              </p>
            ) : (
              <div className="divide-y divide-border/60 overflow-hidden rounded-2xl bg-card">
                {mergedTripDays.map(([day, items]) => (
                  <div
                    key={day}
                    className="flex items-start justify-between gap-3 px-4 py-2.5"
                  >
                    <span className="shrink-0 text-sm font-medium">{day.slice(5)}</span>
                    <div className="flex flex-wrap justify-end gap-1">
                      {items.map((it) =>
                        it.manual ? (
                          <span
                            key={`${day}-${it.name}`}
                            className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-border bg-card pl-2 pr-0.5 text-xs"
                          >
                            {it.name}
                            {onRemoveManualDay && (
                              <button
                                type="button"
                                aria-label={`删除手动足迹${day}${it.name}`}
                                title="删除这条手动足迹"
                                onClick={() => onRemoveManualDay(day, it.name)}
                                className="relative inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors after:absolute after:-inset-2.5 after:content-[''] hover:text-destructive"
                              >
                                <XMarkIcon className="h-3 w-3" />
                              </button>
                            )}
                          </span>
                        ) : (
                          <span
                            key={`${day}-${it.name}`}
                            className="rounded-full bg-muted px-2 py-0.5 text-xs"
                          >
                            {it.name}
                          </span>
                        ),
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ExpenseSummary expenses={list} userId={userId} />

      {list.length === 0 ? (
        <p className="rounded-2xl bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
          这段时间还没有花费记录
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-card p-3">
              <p className="mb-2 text-xs text-muted-foreground">按类别</p>
              <div className="space-y-1.5">
                {byCategory.map((c) => (
                  <div key={c.category} className="flex items-center justify-between text-xs">
                    <span>{CATEGORY_LABEL[c.category]}</span>
                    <span className="tabular-nums text-muted-foreground">{formatMoney(c.total)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-2xl bg-card p-3">
              <p className="mb-2 text-xs text-muted-foreground">按城市</p>
              <div className="space-y-1.5">
                {byCity.map(([name, total]) => (
                  <div key={name} className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <MapPinIcon className="h-3 w-3 shrink-0 text-muted-foreground" />
                      <span className="truncate">{name}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{formatMoney(total)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs text-muted-foreground">每日时间线</p>
            <ExpenseTimeline
              expenses={list}
              userId={userId}
              onEdit={onEditExpense}
              onRemove={
                onRemoveExpense
                  ? (id) => {
                      const found = list.find((x) => x.id === id);
                      if (found) onRemoveExpense(found);
                    }
                  : undefined
              }
            />
          </div>
        </>
      )}
    </div>
  );
}
