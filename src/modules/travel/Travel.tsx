import { useCallback, useEffect, useMemo, useState, lazy, Suspense } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowPathIcon,
  BanknotesIcon,
  BriefcaseIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  FunnelIcon,
  MapIcon,
  MapPinIcon,
  PlusIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import { useAuth } from '@/components/auth-provider';
import { useCollection } from '@/hooks/use-collection';
import { pb } from '@/lib/pocketbase';
import { EmptyState, LoadingText, PageHeader } from '@/components/common/list-parts';
import { ResponsiveFormDialog } from '@/components/common/responsive-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { formatDateTime, formatMoney } from '@/lib/format';
import {
  ExpenseSummary,
  ExpenseTimeline,
  TravelExpenseForm,
  TravelTripForm,
} from './TravelExpenses';
import {
  CATEGORY_LABEL,
  CATEGORY_OPTIONS,
  dayOf,
  expensesForTrip,
  expensesInRange,
  placeCoverMd5,
  type ExpenseFormValue,
  type TravelDay,
  type TravelExpense,
  type TravelTrip,
  type TravelVisit,
} from './travel-utils';
import { MtThumb, PlaceCard, PlaceDetailDialog } from './place-parts';

interface TravelPlace {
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

interface TravelSettings {
  baseUrl: string;
  hasApiKey: boolean;
  galleryIds: string;
  homeCity: string;
  minPhotos: number;
  tmapKey: string;
  lastSyncAt: string;
}

const TravelMap = lazy(() =>
  import('@/components/common/travel-map').then((m) => ({ default: m.TravelMap })),
);

function weekdayLabel(day: string) {
  const d = new Date(`${day}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  return `周${['日', '一', '二', '三', '四', '五', '六'][d.getDay()]}`;
}

/** 行程名去掉自动生成的日期前缀，留下城市部分用于简短提示 */
function tripShortLabel(name: string) {
  return name.replace(/^\d{4}\.\d{2}\.\d{2}\s*[–-]\s*\d{4}\.\d{2}\.\d{2}\s*/, '').trim() || name;
}

function buildTripName(start: string, end: string, cities: { name: string }[]) {
  const fmt = (s: string) => s.slice(0, 10).split('-').join('.');
  const range = start === end ? fmt(start) : `${fmt(start)}–${fmt(end)}`;
  const names = cities.map((c) => c.name.replace(/市$/, '')).slice(0, 4);
  const cityText = names.length > 0 ? ` ${names.join('·')}` : '';
  return `${range}${cityText}`.slice(0, 100);
}

export function TravelPage() {
  const { user, partner } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const placesCol = useCollection<TravelPlace>('travel_places', {
    sort: '-count',
    perPage: 200,
  });
  const expensesCol = useCollection<TravelExpense>('travel_expenses', {
    sort: '-spent_at,-created_at',
    perPage: 200,
  });
  const tripsCol = useCollection<TravelTrip>('travel_trips', {
    sort: '-start_date',
    perPage: 100,
  });
  const visitsCol = useCollection<TravelVisit>('travel_visits', {
    sort: '-year',
    perPage: 500,
  });

  const [settings, setSettings] = useState<TravelSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(true);

  const [allDays, setAllDays] = useState<TravelDay[]>([]);
  const loadDays = useCallback(async () => {
    try {
      const rows = await pb
        .collection('travel_days')
        .getFullList<TravelDay>({ sort: '-day,-count' });
      setAllDays(rows);
    } catch {
      setAllDays([]);
    }
  }, []);

  useEffect(() => {
    void loadDays();
  }, [loadDays]);

  const tabParam = searchParams.get('tab');
  const activeTab = tabParam && ['map', 'places', 'timeline', 'expenses', 'trips'].includes(tabParam) ? tabParam : 'map';
  const setActiveTab = (v: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v === 'map') next.delete('tab');
        else next.set('tab', v);
        return next;
      },
      { replace: true },
    );
  };
  /** 新建行程弹窗由 ?new=1 驱动，底栏「+」和页面按钮共用 */
  const tripFormOpen = searchParams.get('new') === '1';
  const openTripForm = () => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('new', '1');
        return next;
      },
      { replace: true },
    );
  };
  const closeTripForm = (goTripsTab = false) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('new');
        if (goTripsTab) next.set('tab', 'trips');
        return next;
      },
      { replace: true },
    );
  };
  const [openYears, setOpenYears] = useState<Set<string>>(
    () => new Set([String(new Date().getFullYear())]),
  );
  const [selStart, setSelStart] = useState<string | null>(null);
  const [selEnd, setSelEnd] = useState<string | null>(null);
  const [tripCreating, setTripCreating] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncStage, setSyncStage] = useState('');
  const [billFilterOpen, setBillFilterOpen] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const data = await pb.send<TravelSettings>('/api/zhijian/travel-settings', {
        method: 'GET',
      });
      setSettings({
        baseUrl: data.baseUrl || '',
        hasApiKey: !!data.hasApiKey,
        galleryIds: data.galleryIds || '',
        homeCity: data.homeCity || '',
        minPhotos: typeof data.minPhotos === 'number' ? data.minPhotos : 10,
        tmapKey: data.tmapKey || '',
        lastSyncAt: data.lastSyncAt || '',
      });
    } catch {
      setSettings(null);
    } finally {
      setSettingsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const minPhotos = settings?.minPhotos ?? 10;
  const configured = !!settings && !!settings.baseUrl && settings.hasApiKey;

  const allPlaces = placesCol.allRecords;
  const activePlaces = useMemo(() => allPlaces.filter((p) => !p.archived), [allPlaces]);
  const visiblePlaces = useMemo(
    () => activePlaces.filter((p) => !p.is_home && !p.hidden && (p.count || 0) > minPhotos),
    [activePlaces, minPhotos],
  );
  const hiddenPlaces = useMemo(
    () => activePlaces.filter((p) => p.hidden),
    [activePlaces],
  );

  const placesByKey = useMemo(
    () => new Map(allPlaces.map((p) => [p.key, p])),
    [allPlaces],
  );

  const visitsByPlace = useMemo(() => {
    const map = new Map<string, TravelVisit[]>();
    for (const v of visitsCol.allRecords) {
      const arr = map.get(v.place_key);
      if (arr) arr.push(v);
      else map.set(v.place_key, [v]);
    }
    for (const arr of map.values()) arr.sort((a, b) => b.year - a.year);
    return map;
  }, [visitsCol.allRecords]);

  const cityPlaces = useMemo(
    () => visiblePlaces.filter((p) => p.kind === 'city').sort((a, b) => b.count - a.count),
    [visiblePlaces],
  );
  const countryPlaces = useMemo(
    () => visiblePlaces.filter((p) => p.kind === 'country').sort((a, b) => b.count - a.count),
    [visiblePlaces],
  );

  const [activeKey, setActiveKey] = useState<string | null>(null);
  const activePlace = useMemo(
    () => (activeKey ? allPlaces.find((p) => p.key === activeKey) ?? null : null),
    [activeKey, allPlaces],
  );

  const [billFormOpen, setBillFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<TravelExpense | null>(null);
  const [expenseSaving, setExpenseSaving] = useState(false);
  const [expenseToDelete, setExpenseToDelete] = useState<TravelExpense | null>(null);
  const [expenseDeleting, setExpenseDeleting] = useState(false);
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterCity, setFilterCity] = useState('all');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [tripSaving, setTripSaving] = useState(false);
  const [tripToDelete, setTripToDelete] = useState<TravelTrip | null>(null);
  const [tripDeleting, setTripDeleting] = useState(false);

  const allExpenses = expensesCol.allRecords;
  const allTrips = tripsCol.allRecords;
  /** 每个行程被手动移除的城市（place_key），时间线上这些城市不算「已在行程」 */
  const excludedKeysByTrip = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const t of allTrips) {
      map.set(
        t.id,
        new Set(
          (t.excluded_place_keys || '')
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean),
        ),
      );
    }
    return map;
  }, [allTrips]);

  const expenseToInitial = (expense: TravelExpense): Partial<ExpenseFormValue> => ({
    spent_at: dayOf(expense.spent_at),
    city_name: expense.city_name,
    category: expense.category,
    amount: Number(expense.amount) || 0,
    payer: expense.paid_by === user?.id ? 'me' : 'partner',
    note: expense.note || '',
  });

  const timelineDays = useMemo(
    () =>
      allDays.filter((d) => {
        const p = placesByKey.get(d.place_key);
        if (!p) return true;
        if (p.hidden || p.archived) return false;
        return (p.count || 0) > minPhotos;
      }),
    [allDays, placesByKey, minPhotos],
  );

  const dayGroups = useMemo(() => {
    const map = new Map<string, TravelDay[]>();
    for (const d of timelineDays) {
      const arr = map.get(d.day);
      if (arr) arr.push(d);
      else map.set(d.day, [d]);
    }
    const list = Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
    for (const [, items] of list) items.sort((a, b) => b.count - a.count);
    return list;
  }, [timelineDays]);

  const dayMonths = useMemo(() => {
    const months: { key: string; days: [string, TravelDay[]][] }[] = [];
    for (const [day, items] of dayGroups) {
      const mk = day.slice(0, 7);
      const last = months[months.length - 1];
      if (last && last.key === mk) last.days.push([day, items]);
      else months.push({ key: mk, days: [[day, items]] });
    }
    return months;
  }, [dayGroups]);

  const yearGroups = useMemo(() => {
    const years: { year: string; months: { key: string; days: [string, TravelDay[]][] }[] }[] = [];
    for (const month of dayMonths) {
      const y = month.key.slice(0, 4);
      const last = years[years.length - 1];
      if (last && last.year === y) last.months.push(month);
      else years.push({ year: y, months: [month] });
    }
    return years;
  }, [dayMonths]);

  const toggleYear = (year: string) => {
    setOpenYears((prev) => {
      const next = new Set(prev);
      if (next.has(year)) next.delete(year);
      else next.add(year);
      return next;
    });
  };

  const selectedRange = useMemo(() => {
    if (!selStart) return null;
    const end = selEnd ?? selStart;
    const startTime = new Date(`${selStart}T00:00:00`).getTime();
    const endTime = new Date(`${end}T00:00:00`).getTime();
    const calendarDays =
      Number.isFinite(startTime) && Number.isFinite(endTime)
        ? Math.max(1, Math.round((endTime - startTime) / 86400000) + 1)
        : 1;
    const cityMap = new Map<string, number>();
    let photos = 0;
    for (const d of timelineDays) {
      if (d.day < selStart || d.day > end) continue;
      cityMap.set(d.place_name, (cityMap.get(d.place_name) ?? 0) + (Number(d.count) || 0));
      photos += Number(d.count) || 0;
    }
    const cities = Array.from(cityMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));
    const expenses = expensesInRange(allExpenses, selStart, end);
    const expenseTotal = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    return { start: selStart, end, days: calendarDays, cities, photos, expenseCount: expenses.length, expenseTotal };
  }, [selStart, selEnd, timelineDays, allExpenses]);

  /** 选中时间段和已有行程重叠时提示，避免重复生成行程 */
  const overlappingTrips = useMemo(() => {
    if (!selectedRange) return [];
    return allTrips.filter(
      (t) => dayOf(t.start_date) <= selectedRange.end && dayOf(t.end_date) >= selectedRange.start,
    );
  }, [allTrips, selectedRange]);

  const ensureYearsOpen = (start: string, end: string) => {
    const y1 = start.slice(0, 4);
    const y2 = end.slice(0, 4);
    const yearsToOpen: string[] = [];
    for (const yg of yearGroups) {
      if (yg.year >= y1 && yg.year <= y2) yearsToOpen.push(yg.year);
    }
    if (yearsToOpen.length === 0) return;
    setOpenYears((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const y of yearsToOpen) {
        if (!next.has(y)) {
          next.add(y);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const selectDay = (day: string) => {
    if (!selStart) {
      setSelStart(day);
      setSelEnd(null);
      ensureYearsOpen(day, day);
      return;
    }
    if (selEnd) {
      setSelStart(day);
      setSelEnd(null);
      ensureYearsOpen(day, day);
      return;
    }
    if (day === selStart) {
      setSelStart(null);
      setSelEnd(null);
      return;
    }
    const nextStart = day < selStart ? day : selStart;
    const nextEnd = day < selStart ? selStart : day;
    setSelStart(nextStart);
    setSelEnd(nextEnd);
    ensureYearsOpen(nextStart, nextEnd);
  };

  const clearSelection = () => {
    setSelStart(null);
    setSelEnd(null);
  };

  const cityOptions = useMemo(() => {
    const names = new Set<string>();
    for (const p of activePlaces) {
      if (!p.is_home) names.add(p.name);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [activePlaces]);

  const hidePlace = async (place: TravelPlace) => {
    try {
      await pb.send('/api/zhijian/travel-place-hidden', {
        method: 'POST',
        body: { key: place.key, hidden: true },
      });
      setActiveKey(null);
      await placesCol.reload();
      toast.success(`已隐藏「${place.name}」，可在足迹页底部恢复`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '隐藏失败');
    }
  };

  const unhidePlace = async (place: TravelPlace) => {
    try {
      await pb.send('/api/zhijian/travel-place-hidden', {
        method: 'POST',
        body: { key: place.key, hidden: false },
      });
      await placesCol.reload();
      toast.success(`已恢复「${place.name}」`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const setPlaceCover = async (placeKey: string, md5: string) => {
    try {
      await pb.send('/api/zhijian/travel-place-cover', {
        method: 'POST',
        body: { key: placeKey, md5 },
      });
      await placesCol.reload();
      toast.success(md5 ? '已设为封面' : '已恢复默认封面');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '设置封面失败');
    }
  };

  const buildExpensePayload = (value: ExpenseFormValue) => {
    if (!user) return null;
    if (value.payer === 'partner' && !partner) {
      toast.error('还没有绑定伴侣');
      return null;
    }
    const paidBy = value.payer === 'partner' && partner ? partner.id : user.id;
    const firstCityName = value.city_name.split('、')[0]?.trim() || '';
    const matched = allPlaces.find((p) => p.name === firstCityName);
    const payload: Record<string, unknown> = {
      spent_at: value.spent_at,
      city_key: matched?.key || '',
      city_name: value.city_name,
      category: value.category,
      amount: value.amount,
      paid_by: paidBy,
      note: value.note,
    };
    return payload;
  };

  const createExpense = async (value: ExpenseFormValue) => {
    const payload = buildExpensePayload(value);
    if (!payload) return;
    setExpenseSaving(true);
    try {
      await expensesCol.create(payload);
      toast.success('已记录');
      setBillFormOpen(false);
      setEditingExpense(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '记录失败');
    } finally {
      setExpenseSaving(false);
    }
  };

  const updateExpense = async (id: string, value: ExpenseFormValue) => {
    const payload = buildExpensePayload(value);
    if (!payload) return;
    setExpenseSaving(true);
    try {
      await expensesCol.update(id, payload);
      toast.success('已保存修改');
      setBillFormOpen(false);
      setEditingExpense(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setExpenseSaving(false);
    }
  };

  const confirmDeleteExpense = async () => {
    if (!expenseToDelete) return;
    const id = expenseToDelete.id;
    setExpenseDeleting(true);
    try {
      await expensesCol.remove(id);
      toast.success('已删除');
      if (editingExpense?.id === id) {
        setBillFormOpen(false);
        setEditingExpense(null);
      }
      setExpenseToDelete(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    } finally {
      setExpenseDeleting(false);
    }
  };

  const createTrip = async (value: {
    name: string;
    start_date: string;
    end_date: string;
    note: string;
  }) => {
    setTripSaving(true);
    try {
      await tripsCol.create({
        name: value.name,
        start_date: value.start_date,
        end_date: value.end_date,
        note: value.note,
        creator: user?.id || '',
      });
      toast.success('行程已保存');
      closeTripForm(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setTripSaving(false);
    }
  };

  const confirmDeleteTrip = async () => {
    if (!tripToDelete) return;
    const trip = tripToDelete;
    setTripDeleting(true);
    try {
      await tripsCol.remove(trip.id);
      setTripToDelete(null);
      toast.success('行程已删除（花费记录保留）');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    } finally {
      setTripDeleting(false);
    }
  };

  const createTripFromRange = async () => {
    if (!selectedRange) return;
    setTripCreating(true);
    try {
      const created = (await tripsCol.create({
        name: buildTripName(selectedRange.start, selectedRange.end, selectedRange.cities),
        start_date: selectedRange.start,
        end_date: selectedRange.end,
        note: '',
        creator: user?.id || '',
      })) as unknown as TravelTrip;
      clearSelection();
      navigate(`/travel/trips/${created.id}`);
      toast.success('已生成行程，可继续编辑名称');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '生成失败');
    } finally {
      setTripCreating(false);
    }
  };

  const expenseCityOptions = useMemo(() => {
    const names = new Set<string>();
    for (const e of allExpenses) {
      for (const part of e.city_name.split('、')) {
        const v = part.trim();
        if (v) names.add(v);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [allExpenses]);

  const filteredExpenses = useMemo(() => {
    return allExpenses.filter((e) => {
      if (filterCategory !== 'all' && e.category !== filterCategory) return false;
      if (
        filterCity !== 'all' &&
        !e.city_name
          .split('、')
          .map((x) => x.trim())
          .includes(filterCity)
      ) {
        return false;
      }
      const d = dayOf(e.spent_at);
      if (filterFrom && d < filterFrom) return false;
      if (filterTo && d > filterTo) return false;
      return true;
    });
  }, [allExpenses, filterCategory, filterCity, filterFrom, filterTo]);

  const hasExpenseFilter =
    filterCategory !== 'all' || filterCity !== 'all' || !!filterFrom || !!filterTo;

  const filteredExpenseTotal = useMemo(
    () => filteredExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0),
    [filteredExpenses],
  );

  const byCityAll = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of filteredExpenses) {
      map.set(e.city_name, (map.get(e.city_name) ?? 0) + (Number(e.amount) || 0));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [filteredExpenses]);

  const clearExpenseFilters = () => {
    setFilterCategory('all');
    setFilterCity('all');
    setFilterFrom('');
    setFilterTo('');
  };

  const syncNow = async () => {
    if (syncing) return;
    setSyncing(true);
    setSyncStage('');
    const poll = async () => {
      try {
        const st = await pb.send<{ ok: boolean; stage: string; current: number; total: number }>(
          '/api/zhijian/travel-sync-status',
          { method: 'GET' },
        );
        if (st.stage === 'places') {
          setSyncStage(
            st.total > 0 ? `正在同步地点（${st.current}/${st.total}）…` : '正在同步地点列表…',
          );
        } else if (st.stage === 'timeline') {
          setSyncStage(`正在同步足迹明细（${st.current}/${st.total}）…`);
        }
      } catch {
        /* 进度拉取失败不影响同步 */
      }
    };
    const timer = window.setInterval(() => void poll(), 500);
    try {
      const res = await pb.send<{
        ok: boolean;
        total: number;
        cities: number;
        countries: number;
        years?: number;
        yearsFailed?: number;
        days?: number;
      }>('/api/zhijian/travel-sync', { method: 'POST' });
      await placesCol.reload();
      await visitsCol.reload();
      await loadDays();
      await loadSettings();
      const yearText =
        typeof res.years === 'number' && res.years > 0 ? ` · ${res.years} 条年份` : '';
      toast.success(`已同步 ${res.total} 个地点（城市 ${res.cities} · 国家 ${res.countries}${yearText}）`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '同步失败');
    } finally {
      window.clearInterval(timer);
      setSyncStage('');
      setSyncing(false);
    }
  };

  if (settingsLoading && placesCol.loading) {
    return (
      <div className="space-y-4 pb-4">
        <PageHeader title="旅游" />
        <LoadingText rows={2} />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-4">
      <PageHeader
        title="旅游"
        subtitle={
          configured
            ? `去过 ${cityPlaces.length} 个城市 · ${countryPlaces.length} 个国家`
            : '从 MT Photos 同步旅行足迹'
        }
      />

      {!configured && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-card p-4">
          <p className="text-sm text-muted-foreground">
            还没有配置 MT Photos，配置后自动读取你去过的城市。
          </p>
          <Button asChild className="shrink-0 rounded-xl">
            <Link to="/me/travel">去配置</Link>
          </Button>
        </div>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid w-full grid-cols-5 rounded-xl">
          <TabsTrigger value="map" className="gap-1 rounded-lg px-1 text-xs sm:text-sm">
            <MapIcon className="h-3.5 w-3.5" />
            地图
          </TabsTrigger>
          <TabsTrigger value="places" className="gap-1 rounded-lg px-1 text-xs sm:text-sm">
            <MapPinIcon className="h-3.5 w-3.5" />
            足迹
          </TabsTrigger>
          <TabsTrigger value="timeline" className="gap-1 rounded-lg px-1 text-xs sm:text-sm">
            <ClockIcon className="h-3.5 w-3.5" />
            时间线
          </TabsTrigger>
          <TabsTrigger value="expenses" className="gap-1 rounded-lg px-1 text-xs sm:text-sm">
            <BanknotesIcon className="h-3.5 w-3.5" />
            账单
          </TabsTrigger>
          <TabsTrigger value="trips" className="gap-1 rounded-lg px-1 text-xs sm:text-sm">
            <BriefcaseIcon className="h-3.5 w-3.5" />
            行程
          </TabsTrigger>
        </TabsList>

        <TabsContent value="map" className="space-y-3 pt-2">
          {!configured ? (
            <EmptyState
              text="配置 MT Photos 并同步后，这里会显示你去过的城市"
              action={
                <Button asChild variant="outline" className="rounded-xl">
                  <Link to="/me/travel">去配置</Link>
                </Button>
              }
            />
          ) : (
            <>
              <Suspense fallback={<LoadingText rows={3} />}>
                <TravelMap
                  places={visiblePlaces}
                  tmapKey={settings?.tmapKey || ''}
                  onSelect={(key) => setActiveKey(key)}
                />
              </Suspense>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {settings?.lastSyncAt
                    ? `上次同步：${formatDateTime(settings.lastSyncAt)}`
                    : '还没有同步记录'}
                </span>
                <button
                  type="button"
                  disabled={syncing}
                  className="inline-flex h-11 items-center gap-1 rounded-xl px-2 text-primary disabled:opacity-50"
                  onClick={() => void syncNow()}
                >
                  <ArrowPathIcon className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  {syncing ? '同步中…' : '立即同步'}
                </button>
              </div>
              {syncing && syncStage && (
                <p className="rounded-xl bg-card px-3 py-2 text-xs text-muted-foreground">
                  {syncStage}
                </p>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="places" className="space-y-4 pt-2">
          {visiblePlaces.length === 0 ? (
            <EmptyState
              text={configured ? '还没有符合条件的地点' : '还没有同步足迹'}
              hint={
                configured
                  ? `照片数需大于 ${minPhotos} 张，可在「照片足迹」设置里调整`
                  : '到「我的 → 照片足迹」配置并同步'
              }
              action={
                configured ? (
                  <Button
                    variant="outline"
                    className="rounded-xl"
                    disabled={syncing}
                    onClick={() => void syncNow()}
                  >
                    <ArrowPathIcon className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                    {syncing ? '同步中…' : '立即同步'}
                  </Button>
                ) : (
                  <Button asChild variant="outline" className="rounded-xl">
                    <Link to="/me/travel">去配置</Link>
                  </Button>
                )
              }
            />
          ) : (
            <>
              {cityPlaces.length > 0 && (
                <div className="space-y-2">
                  <h3 className="px-1 text-xs font-medium text-muted-foreground">
                    国内城市（{cityPlaces.length}）
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    {cityPlaces.map((p) => (
                      <PlaceCard
                        key={p.key}
                        place={p}
                        visitCount={visitsByPlace.get(p.key)?.length ?? 0}
                        onSelect={() => setActiveKey(p.key)}
                      />
                    ))}
                  </div>
                </div>
              )}
              {countryPlaces.length > 0 && (
                <div className="space-y-2">
                  <h3 className="px-1 text-xs font-medium text-muted-foreground">
                    国外国家（{countryPlaces.length}）
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    {countryPlaces.map((p) => (
                      <PlaceCard
                        key={p.key}
                        place={p}
                        visitCount={visitsByPlace.get(p.key)?.length ?? 0}
                        onSelect={() => setActiveKey(p.key)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {hiddenPlaces.length > 0 && (
            <details className="rounded-2xl bg-card p-3">
              <summary className="cursor-pointer text-xs text-muted-foreground">
                已隐藏 {hiddenPlaces.length} 个地点
              </summary>
              <div className="mt-2 space-y-1">
                {hiddenPlaces.map((p) => (
                  <div key={p.key} className="flex items-center justify-between gap-2 py-1 text-sm">
                    <span className="truncate">{p.name}</span>
                    <button
                      type="button"
                      className="shrink-0 text-xs text-primary"
                      onClick={() => void unhidePlace(p)}
                    >
                      恢复
                    </button>
                  </div>
                ))}
              </div>
            </details>
          )}
        </TabsContent>

        <TabsContent value="timeline" className="space-y-3 pt-2">
          {timelineDays.length === 0 ? (
            <EmptyState
              text={configured ? '还没有足迹时间线' : '还没有同步足迹'}
              hint={
                configured
                  ? '点一次「立即同步」后，会按天显示你在哪个城市（常驻城市不显示）'
                  : '到「我的 → 照片足迹」配置并同步'
              }
              action={
                configured ? (
                  <Button
                    variant="outline"
                    className="rounded-xl"
                    disabled={syncing}
                    onClick={() => void syncNow()}
                  >
                    <ArrowPathIcon className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                    {syncing ? '同步中…' : '立即同步'}
                  </Button>
                ) : (
                  <Button asChild variant="outline" className="rounded-xl">
                    <Link to="/me/travel">去配置</Link>
                  </Button>
                )
              }
            />
          ) : (
            <>
              {!selectedRange && (
                <p className="flex items-center gap-2 rounded-2xl bg-card px-3.5 py-2.5 text-xs text-muted-foreground">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />
                  点一天作为开始，再点一天作为结束，可生成一段行程。
                </p>
              )}

              {yearGroups.map((yearGroup) => {
                const open = openYears.has(yearGroup.year);
                const dayCount = yearGroup.months.reduce((s, m) => s + m.days.length, 0);
                const cityCount = new Set(
                  yearGroup.months.flatMap((m) =>
                    m.days.flatMap(([, items]) => items.map((d) => d.place_key)),
                  ),
                ).size;
                return (
                  <div key={yearGroup.year} className="space-y-3">
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => toggleYear(yearGroup.year)}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3.5 text-left transition-colors active:bg-muted/50"
                    >
                      <span className="min-w-0">
                        <span className="block text-base font-semibold tracking-tight">
                          {yearGroup.year} 年
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {dayCount} 天 · {cityCount} 个城市
                        </span>
                      </span>
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground transition-transform ${
                          open ? 'rotate-90' : ''
                        }`}
                      >
                        <ChevronRightIcon className="h-4 w-4" />
                      </span>
                    </button>
                    {open && (
                      <div className="space-y-4">
                        {yearGroup.months.map((month) => (
                          <div key={month.key} className="space-y-2">
                            <h3 className="flex items-center gap-2 px-1">
                              <span className="text-xs font-medium text-muted-foreground">
                                {Number(month.key.slice(5, 7))} 月
                              </span>
                              <span className="h-px flex-1 bg-border/70" />
                            </h3>
                            <div className="relative space-y-2 pl-6">
                              <span className="absolute bottom-4 left-[5px] top-4 w-px bg-border/70" />
                              {month.days.map(([day, items]) => {
                                const rangeEndDay = selEnd ?? selStart;
                                const active =
                                  !!selStart &&
                                  rangeEndDay !== null &&
                                  day >= selStart &&
                                  day <= rangeEndDay;
                                const isStart = !!selStart && day === selStart;
                                const isEnd = !!rangeEndDay && day === rangeEndDay;
                                const endpointLabel =
                                  isStart && isEnd
                                    ? '单日'
                                    : isStart
                                      ? '起'
                                      : isEnd
                                        ? '止'
                                        : '';
                                return (
                                  <div key={day} className="relative">
                                    <span
                                      className={`absolute left-[-23px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 ${
                                        active
                                          ? 'border-primary bg-primary'
                                          : 'border-border bg-card'
                                      } ${
                                        (isStart || isEnd) && active
                                          ? 'ring-4 ring-primary/15'
                                          : ''
                                      }`}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => selectDay(day)}
                                      className={`flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition-colors ${
                                        active
                                          ? 'bg-card ring-1 ring-inset ring-primary/30'
                                          : 'bg-card active:bg-muted/50'
                                      }`}
                                    >
                                      <span
                                        className={`flex w-11 shrink-0 flex-col items-center rounded-xl py-1.5 ${
                                          active
                                            ? 'bg-primary text-primary-foreground'
                                            : 'bg-muted/70 text-foreground'
                                        }`}
                                      >
                                        <span className="text-sm font-semibold leading-none">
                                          {day.slice(5)}
                                        </span>
                                        <span
                                          className={`mt-1 text-xs leading-none ${
                                            active
                                              ? 'text-primary-foreground'
                                              : 'text-muted-foreground'
                                          }`}
                                        >
                                          {weekdayLabel(day)}
                                        </span>
                                        {endpointLabel && (
                                          <span className="mt-1 rounded-full bg-primary-foreground/20 px-1.5 text-xs leading-4">
                                            {endpointLabel}
                                          </span>
                                        )}
                                      </span>
                                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                                        {items.map((d) => {
                                          const cover = placeCoverMd5(
                                            placesByKey.get(d.place_key),
                                          );
                                          const tripHits = allTrips.filter((t) => {
                                            if (day < dayOf(t.start_date) || day > dayOf(t.end_date)) {
                                              return false;
                                            }
                                            return !excludedKeysByTrip.get(t.id)?.has(d.place_key);
                                          });
                                          const tripHit = tripHits[0];
                                          return (
                                            <div
                                              key={d.id}
                                              className="flex min-w-0 items-center gap-2.5"
                                            >
                                              {cover ? (
                                                <MtThumb
                                                  md5={cover}
                                                  alt={d.place_name}
                                                  className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-muted object-cover"
                                                />
                                              ) : (
                                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                                                  <MapPinIcon className="h-4 w-4" />
                                                </span>
                                              )}
                                              <span className="min-w-0 flex-1 truncate text-sm font-medium">
                                                {d.place_name}
                                              </span>
                                              {tripHit && (
                                                <span
                                                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-xs font-medium leading-none text-primary"
                                                  title={tripHits.map((t) => t.name).join('、')}
                                                >
                                                  <CheckIcon className="h-3 w-3 shrink-0" />
                                                  已入行程
                                                </span>
                                              )}
                                              <span className="shrink-0 text-xs text-muted-foreground">
                                                {d.count} 张
                                              </span>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}

              {selectedRange && (
                <>
                  {/* 给底部悬浮选择条让位，避免最后几年的日期被遮住 */}
                  <div className="h-44" aria-hidden="true" />
                  <div className="fixed inset-x-0 bottom-[calc(4rem_+1px_+_env(safe-area-inset-bottom))] z-30 border-t bg-card/95 px-4 py-2.5 backdrop-blur-xl">
                    <div className="mx-auto w-full max-w-lg space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {selectedRange.start}
                            {selectedRange.end !== selectedRange.start
                              ? ` ~ ${selectedRange.end}`
                              : ''}
                            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                              {selectedRange.start === selectedRange.end
                                ? '单日行程'
                                : `${selectedRange.days} 天`}{' '}
                              · {selectedRange.cities.length} 个城市 · {selectedRange.photos} 张照片
                              {selectedRange.expenseCount > 0
                                ? ` · 花费 ${formatMoney(selectedRange.expenseTotal)}`
                                : ''}
                            </span>
                          </p>
                        </div>
                        <button
                          type="button"
                          className="inline-flex h-11 shrink-0 items-center rounded-full bg-muted px-3 text-xs text-muted-foreground"
                          onClick={clearSelection}
                        >
                          清除
                        </button>
                      </div>
                      {overlappingTrips.length > 0 && (
                        <p
                          className="line-clamp-2 rounded-xl bg-amber-500/10 px-2.5 py-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-400"
                          title={overlappingTrips.map((t) => t.name).join('、')}
                        >
                          与已有行程重叠：{overlappingTrips.map((t) => tripShortLabel(t.name)).join('、')}，继续生成会重复
                        </p>
                      )}
                      <div className="flex items-center gap-2">
                        {!selEnd && (
                          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                            再点一天设为结束；直接生成即单日
                          </p>
                        )}
                        <Button
                          className={`rounded-xl ${!selEnd ? 'shrink-0' : 'w-full'}`}
                          onClick={() => void createTripFromRange()}
                          disabled={tripCreating}
                        >
                          {tripCreating ? '生成中…' : '生成行程'}
                        </Button>
                      </div>
                    </div>
                  </div>
                </>
              )}
        </TabsContent>

        <TabsContent value="expenses" className="space-y-3 pt-2">
          <Button
            variant="outline"
            className="w-full rounded-xl"
            onClick={() => {
              setEditingExpense(null);
              setBillFormOpen(true);
            }}
          >
            <PlusIcon className="mr-1 h-4 w-4" />
            记一笔
          </Button>

          {allExpenses.length === 0 ? (
            <EmptyState text="还没有花费记录" />
          ) : (
            <>
              <ExpenseSummary expenses={filteredExpenses} userId={user?.id} />

              <div className="space-y-2.5 rounded-2xl bg-card p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-expanded={billFilterOpen}
                    onClick={() => setBillFilterOpen((v) => !v)}
                    className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <FunnelIcon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        筛选
                        {hasExpenseFilter
                          ? ` · ${filteredExpenses.length} 笔 · ${formatMoney(filteredExpenseTotal)}`
                          : ''}
                      </span>
                    </span>
                    <ChevronRightIcon
                      className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                        billFilterOpen ? 'rotate-90' : ''
                      }`}
                    />
                  </button>
                  {hasExpenseFilter && (
                    <button
                      type="button"
                      className="inline-flex h-11 shrink-0 items-center rounded-xl px-3 text-xs font-medium text-primary transition-colors active:bg-muted"
                      onClick={clearExpenseFilters}
                    >
                      清除
                    </button>
                  )}
                </div>

                {!billFilterOpen && hasExpenseFilter && (
                  <div className="flex flex-wrap gap-1.5">
                    {filterCategory !== 'all' && (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                        {CATEGORY_LABEL[filterCategory] ?? filterCategory}
                      </span>
                    )}
                    {filterCity !== 'all' && (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                        {filterCity}
                      </span>
                    )}
                    {(filterFrom || filterTo) && (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                        {filterFrom || '不限'} ~ {filterTo || '不限'}
                      </span>
                    )}
                  </div>
                )}

                {billFilterOpen && (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        aria-pressed={filterCategory === 'all'}
                        onClick={() => setFilterCategory('all')}
                        className={`inline-flex min-h-11 items-center gap-1 rounded-xl px-3.5 py-2 text-[13px] font-medium transition-colors ${
                          filterCategory === 'all'
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted text-muted-foreground hover:bg-muted/70'
                        }`}
                      >
                        {filterCategory === 'all' && <CheckIcon className="h-4 w-4" />}
                        全部
                      </button>
                      {CATEGORY_OPTIONS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-pressed={filterCategory === c}
                          onClick={() => setFilterCategory(c)}
                          className={`inline-flex min-h-11 items-center gap-1 rounded-xl px-3.5 py-2 text-[13px] font-medium transition-colors ${
                            filterCategory === c
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-muted text-muted-foreground hover:bg-muted/70'
                          }`}
                        >
                          {filterCategory === c && <CheckIcon className="h-4 w-4" />}
                          {CATEGORY_LABEL[c]}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="col-span-2 space-y-1">
                        <span className="text-xs text-muted-foreground">城市</span>
                        <select
                          value={filterCity}
                          onChange={(e) => setFilterCity(e.target.value)}
                          className="h-9 w-full rounded-xl border border-border bg-background px-2.5 text-sm outline-none focus:border-primary"
                        >
                          <option value="all">全部城市</option>
                          {expenseCityOptions.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <span className="text-xs text-muted-foreground">开始日期</span>
                        <Input
                          type="date"
                          value={filterFrom}
                          max={filterTo || undefined}
                          onChange={(e) => setFilterFrom(e.target.value)}
                          className="h-9 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="text-xs text-muted-foreground">结束日期</span>
                        <Input
                          type="date"
                          value={filterTo}
                          min={filterFrom || undefined}
                          onChange={(e) => setFilterTo(e.target.value)}
                          className="h-9 text-xs"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>

              {filteredExpenses.length === 0 ? (
                <EmptyState text="没有符合筛选条件的花费" />
              ) : (
                <>
                  {byCityAll.length > 0 && (
                    <div className="rounded-2xl bg-card p-4">
                      <p className="mb-2 text-xs text-muted-foreground">按城市统计</p>
                      <div className="space-y-1.5">
                        {byCityAll.map(([name, total]) => (
                          <div
                            key={name}
                            className="flex items-center justify-between gap-2 text-sm"
                          >
                            <span className="inline-flex min-w-0 items-center gap-1">
                              <MapPinIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                              <span className="truncate">{name}</span>
                            </span>
                            <span className="shrink-0 tabular-nums">{formatMoney(total)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <ExpenseTimeline
                    expenses={filteredExpenses}
                    userId={user?.id}
                    onEdit={(exp) => {
                      setEditingExpense(exp);
                      setBillFormOpen(true);
                    }}
                    onRemove={(id) => {
                      const target = allExpenses.find((x) => x.id === id);
                      if (target) setExpenseToDelete(target);
                    }}
                  />
                </>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="trips" className="space-y-3 pt-2">
          {allTrips.length > 0 && (
            <Button
              variant="outline"
              className="w-full rounded-xl"
              onClick={openTripForm}
            >
              <PlusIcon className="mr-1 h-4 w-4" />
              新建行程
            </Button>
          )}

          {allTrips.length === 0 ? (
            <EmptyState
              text="还没有行程"
              hint="设定一个日期区间，就能汇总这段时间的行程花费"
              action={
                <Button
                  variant="outline"
                  className="rounded-xl"
                  onClick={openTripForm}
                >
                  <PlusIcon className="h-4 w-4" />
                  新建行程
                </Button>
              }
            />
          ) : (
            <div className="space-y-2">
              {allTrips.map((trip) => {
                const rangeExpenses = expensesForTrip(allExpenses, trip);
                const total = rangeExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
                return (
                  <div
                    key={trip.id}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-card p-4"
                    onClick={() => navigate(`/travel/trips/${trip.id}`)}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{trip.name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {trip.start_date.slice(0, 10)} ~ {trip.end_date.slice(0, 10)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <div className="text-right">
                        <p className="text-sm font-semibold tabular-nums">{formatMoney(total)}</p>
                        <p className="text-xs text-muted-foreground">{rangeExpenses.length} 笔</p>
                      </div>
                      <button
                        type="button"
                        aria-label="删除行程"
                        className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setTripToDelete(trip);
                        }}
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <PlaceDetailDialog
        place={activePlace}
        visits={activePlace ? (visitsByPlace.get(activePlace.key) ?? []) : []}
        onClose={() => setActiveKey(null)}
        onHide={(p) => void hidePlace(p)}
        onSetCover={async (md5) => {
          if (activePlace) await setPlaceCover(activePlace.key, md5);
        }}
      />

      <ResponsiveFormDialog
        open={billFormOpen}
        onOpenChange={(v) => {
          if (!v) {
            setBillFormOpen(false);
            setEditingExpense(null);
          }
        }}
        title={editingExpense ? '修改花费' : '记一笔花费'}
        description={editingExpense ? '修改后统计会自动更新' : '记录一笔旅行花费'}
      >
        <TravelExpenseForm
          key={editingExpense ? editingExpense.id : 'new-bill'}
          cityOptions={cityOptions}
          hasPartner={!!partner}
          initial={editingExpense ? expenseToInitial(editingExpense) : undefined}
          hideTitle
          onSubmit={(v) =>
            editingExpense ? updateExpense(editingExpense.id, v) : createExpense(v)
          }
          onCancel={() => {
            setBillFormOpen(false);
            setEditingExpense(null);
          }}
          submitting={expenseSaving}
        />
      </ResponsiveFormDialog>

      <ResponsiveFormDialog
        open={tripFormOpen}
        onOpenChange={(v) => {
          if (!v) closeTripForm();
        }}
        title="新建行程"
        description="设定日期区间，花费会按行程汇总"
      >
        <TravelTripForm
          hideTitle
          onSubmit={createTrip}
          onCancel={() => closeTripForm()}
          submitting={tripSaving}
        />
      </ResponsiveFormDialog>

      <Dialog
        open={!!expenseToDelete}
        onOpenChange={(v) => {
          if (!v && !expenseDeleting) setExpenseToDelete(null);
        }}
      >
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle className="pr-10">删除这笔花费？</DialogTitle>
            <DialogDescription>
              {expenseToDelete
                ? `${dayOf(expenseToDelete.spent_at)} · ${expenseToDelete.city_name} · ${
                    CATEGORY_LABEL[expenseToDelete.category] ?? expenseToDelete.category
                  } · ${formatMoney(expenseToDelete.amount)}`
                : ''}
              <br />
              删除后无法恢复。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-row justify-end gap-2">
            <Button
              variant="outline"
              className="rounded-xl"
              disabled={expenseDeleting}
              onClick={() => setExpenseToDelete(null)}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              className="rounded-xl"
              disabled={expenseDeleting}
              onClick={() => void confirmDeleteExpense()}
            >
              {expenseDeleting ? '删除中…' : '删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!tripToDelete}
        onOpenChange={(v) => {
          if (!v && !tripDeleting) setTripToDelete(null);
        }}
      >
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle className="pr-10">删除这个行程？</DialogTitle>
            <DialogDescription>
              {tripToDelete
                ? `${tripToDelete.name}（${tripToDelete.start_date.slice(0, 10)} ~ ${tripToDelete.end_date.slice(0, 10)}）`
                : ''}
              <br />
              行程删除后无法恢复，但已记录的花费会保留。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-row justify-end gap-2">
            <Button
              variant="outline"
              className="rounded-xl"
              disabled={tripDeleting}
              onClick={() => setTripToDelete(null)}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              className="rounded-xl"
              disabled={tripDeleting}
              onClick={() => void confirmDeleteTrip()}
            >
              {tripDeleting ? '删除中…' : '删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
