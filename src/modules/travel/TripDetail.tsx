import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { PlusIcon } from '@heroicons/react/24/outline';
import { useAuth } from '@/components/auth-provider';
import { useCollection } from '@/hooks/use-collection';
import { pb } from '@/lib/pocketbase';
import { EmptyState, LoadingText } from '@/components/common/list-parts';
import { SubPageHeader } from '@/components/common/settings-list';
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
import { Input } from '@/components/ui/input';
import { formatMoney, today } from '@/lib/format';
import { TravelExpenseForm, TripSummary } from './TravelExpenses';
import {
  CATEGORY_LABEL,
  dayOf,
  parseManualCities,
  parseManualDays,
  type ExpenseFormValue,
  type TravelDay,
  type TravelExpense,
  type TravelTrip,
  type TripManualDay,
} from './travel-utils';

interface TravelPlace {
  id: string;
  key: string;
  name: string;
  count?: number;
  is_home?: boolean;
  hidden?: boolean;
  archived?: boolean;
}

/**
 * 行程详情页（独立路由 /travel/trips/:id）。
 * 之前是行程列表里的弹窗，内容多时要在 85vh 弹窗里反复滚，还在弹窗里再叠弹窗；
 * 拆成整页后整屏滚动、浏览器返回键直接回行程列表，记一笔/删除只盖一层 Sheet。
 */
export function TripDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, partner } = useAuth();
  const tripsCol = useCollection<TravelTrip>('travel_trips', {
    sort: '-start_date',
    perPage: 100,
  });
  const expensesCol = useCollection<TravelExpense>('travel_expenses', {
    sort: '-spent_at,-created_at',
    perPage: 200,
  });
  const placesCol = useCollection<TravelPlace>('travel_places', {
    sort: '-count',
    perPage: 200,
  });

  const [minPhotos, setMinPhotos] = useState(10);
  const [allDays, setAllDays] = useState<TravelDay[]>([]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const s = await pb.send<{ minPhotos?: number }>('/api/zhijian/travel-settings', {
          method: 'GET',
        });
        if (alive && typeof s.minPhotos === 'number') setMinPhotos(s.minPhotos);
      } catch {
        /* 读不到设置就用默认阈值 10 */
      }
      try {
        const rows = await pb
          .collection('travel_days')
          .getFullList<TravelDay>({ sort: '-day,-count' });
        if (alive) setAllDays(rows);
      } catch {
        if (alive) setAllDays([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const trip = useMemo(
    () => (id ? tripsCol.allRecords.find((t) => t.id === id) ?? null : null),
    [id, tripsCol.allRecords],
  );
  const allPlaces = placesCol.allRecords;
  const placesByKey = useMemo(
    () => new Map(allPlaces.map((p) => [p.key, p])),
    [allPlaces],
  );
  const allExpenses = expensesCol.allRecords;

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

  const manualCities = useMemo(() => parseManualCities(trip?.manual_cities), [trip?.manual_cities]);
  const manualDays = useMemo(() => parseManualDays(trip?.manual_days), [trip?.manual_days]);
  /** 手动城市列表 = manual_cities ∪ 手动足迹里的城市 */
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

  const cityOptions = useMemo(() => {
    const names = new Set<string>();
    for (const p of allPlaces) {
      if (p.archived || p.is_home) continue;
      names.add(p.name);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [allPlaces]);

  /** MT 足迹里落在行程区间、且未被移除的城市 */
  const mtTripCities = useMemo(() => {
    if (!trip) return [];
    const start = trip.start_date.slice(0, 10);
    const end = trip.end_date.slice(0, 10);
    const excluded = new Set(
      (trip.excluded_place_keys || '')
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
    );
    const cityMap = new Map<string, { name: string; count: number }>();
    for (const d of timelineDays) {
      if (d.day < start || d.day > end || excluded.has(d.place_key)) continue;
      const cur = cityMap.get(d.place_key);
      if (cur) cur.count += Number(d.count) || 0;
      else cityMap.set(d.place_key, { name: d.place_name, count: Number(d.count) || 0 });
    }
    return Array.from(cityMap.values())
      .sort((a, b) => b.count - a.count)
      .map((c) => c.name);
  }, [trip, timelineDays]);

  /** 行程内的可选城市 + 日期范围（记一笔时预填/限制用）；合并手动添加的城市 */
  const expenseInfo = useMemo(() => {
    if (!trip) {
      return {
        minDate: '',
        maxDate: '',
        defaultDate: '',
        defaultCity: '',
        tripCities: [] as string[],
        cityOptions: [] as string[],
      };
    }
    const start = trip.start_date.slice(0, 10);
    const end = trip.end_date.slice(0, 10);
    const now = today();
    const defaultDate = now >= start && now <= end ? now : start;
    const tripCities = Array.from(new Set([...mtTripCities, ...manualCityList]));
    return {
      minDate: start,
      maxDate: end,
      defaultDate,
      defaultCity: tripCities[0] || '',
      tripCities,
      cityOptions: Array.from(new Set([...tripCities, ...cityOptions])),
    };
  }, [trip, mtTripCities, manualCityList, cityOptions]);

  const [tripEditing, setTripEditing] = useState(false);
  const [tripDraftName, setTripDraftName] = useState('');
  const [tripDraftNote, setTripDraftNote] = useState('');
  const [tripUpdateSaving, setTripUpdateSaving] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<TravelExpense | null>(null);
  const [expenseSaving, setExpenseSaving] = useState(false);
  const [expenseToDelete, setExpenseToDelete] = useState<TravelExpense | null>(null);
  const [expenseDeleting, setExpenseDeleting] = useState(false);

  const expenseToInitial = (expense: TravelExpense): Partial<ExpenseFormValue> => ({
    spent_at: dayOf(expense.spent_at),
    city_name: expense.city_name,
    category: expense.category,
    amount: Number(expense.amount) || 0,
    payer: expense.paid_by === user?.id ? 'me' : 'partner',
    note: expense.note || '',
  });

  const buildExpensePayload = (value: ExpenseFormValue) => {
    if (!user || !trip) return null;
    if (value.payer === 'partner' && !partner) {
      toast.error('还没有绑定伴侣');
      return null;
    }
    const paidBy = value.payer === 'partner' && partner ? partner.id : user.id;
    const firstCityName = value.city_name.split('、')[0]?.trim() || '';
    const matched = allPlaces.find((p) => p.name === firstCityName);
    return {
      spent_at: value.spent_at,
      city_key: matched?.key || '',
      city_name: value.city_name,
      category: value.category,
      amount: value.amount,
      paid_by: paidBy,
      note: value.note,
      trip_id: trip.id,
    };
  };

  const createExpense = async (value: ExpenseFormValue) => {
    const payload = buildExpensePayload(value);
    if (!payload) return;
    setExpenseSaving(true);
    try {
      await expensesCol.create(payload);
      toast.success('已记录');
      setFormOpen(false);
      setEditingExpense(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '记录失败');
    } finally {
      setExpenseSaving(false);
    }
  };

  const updateExpense = async (expenseId: string, value: ExpenseFormValue) => {
    const payload = buildExpensePayload(value);
    if (!payload) return;
    setExpenseSaving(true);
    try {
      await expensesCol.update(expenseId, payload);
      toast.success('已保存修改');
      setFormOpen(false);
      setEditingExpense(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setExpenseSaving(false);
    }
  };

  const confirmDeleteExpense = async () => {
    if (!expenseToDelete) return;
    const expenseId = expenseToDelete.id;
    setExpenseDeleting(true);
    try {
      await expensesCol.remove(expenseId);
      toast.success('已删除');
      if (editingExpense?.id === expenseId) {
        setFormOpen(false);
        setEditingExpense(null);
      }
      setExpenseToDelete(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    } finally {
      setExpenseDeleting(false);
    }
  };

  const updateTripExcluded = async (keys: string[]) => {
    if (!trip) return;
    try {
      await tripsCol.update(trip.id, { excluded_place_keys: keys.join(',') });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    }
  };

  const saveManual = async (
    nextCities: string[],
    nextDays: TripManualDay[],
  ): Promise<boolean> => {
    if (!trip) return false;
    try {
      await tripsCol.update(trip.id, {
        manual_cities: nextCities.join(','),
        manual_days: JSON.stringify(nextDays),
      });
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
      return false;
    }
  };

  const addManualCity = (name: string) => {
    if (!trip) return;
    const v = name.trim();
    if (!v) return;
    if (expenseInfo.tripCities.includes(v)) {
      toast.error('该城市已在行程中');
      return;
    }
    void saveManual([...manualCities, v], manualDays).then((ok) => {
      if (ok) toast.success(`已添加城市「${v}」`);
    });
  };

  const removeManualCity = (name: string) => {
    if (!trip) return;
    const nextDays = manualDays.filter((d) => d.name !== name);
    const nextCities = manualCities.filter((c) => c !== name);
    void saveManual(nextCities, nextDays).then((ok) => {
      if (ok) toast.success(`已移除「${name}」`);
    });
  };

  const addManualDay = (day: string, name: string) => {
    if (!trip) return;
    const city = name.trim();
    const start = dayOf(trip.start_date);
    const end = dayOf(trip.end_date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < start || day > end) {
      toast.error(`日期需在行程期间内（${start} ~ ${end}）`);
      return;
    }
    if (!city) {
      toast.error('请填写城市名');
      return;
    }
    if (timelineDays.some((d) => d.day === day && d.place_name === city)) {
      toast.error('这天的足迹里已有这个城市');
      return;
    }
    if (manualDays.some((d) => d.day === day && d.name === city)) {
      toast.error('这天的足迹里已有这个城市');
      return;
    }
    const nextDays = [...manualDays, { day, name: city }].sort((a, b) =>
      a.day < b.day ? -1 : a.day > b.day ? 1 : 0,
    );
    const alreadyCity = mtTripCities.includes(city) || manualCities.includes(city);
    const nextCities = alreadyCity ? manualCities : [...manualCities, city];
    void saveManual(nextCities, nextDays).then((ok) => {
      if (ok) toast.success(`已添加足迹：${day.slice(5)} ${city}`);
    });
  };

  const removeManualDay = (day: string, name: string) => {
    if (!trip) return;
    const nextDays = manualDays.filter((d) => !(d.day === day && d.name === name));
    const stillUsed = nextDays.some((d) => d.name === name);
    // 城市是随手动足迹自动加进去的：不在 MT 足迹里且没有其他手动足迹了就一起移除
    const nextCities =
      !mtTripCities.includes(name) && !stillUsed
        ? manualCities.filter((c) => c !== name)
        : manualCities;
    void saveManual(nextCities, nextDays).then((ok) => {
      if (ok) toast.success('已删除手动足迹');
    });
  };

  const startEditTrip = () => {
    if (!trip) return;
    setTripDraftName(trip.name);
    setTripDraftNote(trip.note || '');
    setTripEditing(true);
  };

  const saveTripEdit = async () => {
    if (!trip) return;
    const name = tripDraftName.trim();
    if (!name) {
      toast.error('请填写行程名称');
      return;
    }
    setTripUpdateSaving(true);
    try {
      await tripsCol.update(trip.id, { name, note: tripDraftNote.trim() });
      toast.success('行程已保存');
      setTripEditing(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setTripUpdateSaving(false);
    }
  };

  const loading = tripsCol.loading && !trip;

  return (
    <div className="space-y-4 pb-4">
      <SubPageHeader title="行程详情" backTo="/travel?tab=trips" />

      {loading ? (
        <LoadingText rows={4} />
      ) : !trip ? (
        <EmptyState
          text="行程不存在或已删除"
          action={
            <Button
              variant="outline"
              className="rounded-xl"
              onClick={() => navigate('/travel?tab=trips')}
            >
              返回行程列表
            </Button>
          }
        />
      ) : (
        <>
          {tripEditing ? (
            <div className="space-y-2 rounded-2xl bg-card p-4">
              <Input
                id="trip-edit-name"
                autoFocus
                value={tripDraftName}
                onChange={(e) => setTripDraftName(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void saveTripEdit();
                  }
                }}
                placeholder="行程名称"
                className="text-base font-medium"
              />
              <Input
                id="trip-edit-note"
                value={tripDraftNote}
                onChange={(e) => setTripDraftNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void saveTripEdit();
                  }
                }}
                placeholder="备注（可选）"
              />
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1 rounded-xl"
                  disabled={tripUpdateSaving}
                  onClick={() => setTripEditing(false)}
                >
                  取消
                </Button>
                <Button
                  className="flex-1 rounded-xl"
                  disabled={tripUpdateSaving}
                  onClick={() => void saveTripEdit()}
                >
                  {tripUpdateSaving ? '保存中…' : '保存'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-tight">
                <button
                  type="button"
                  title="点击编辑标题"
                  className="block max-w-full cursor-pointer truncate text-left underline decoration-dotted decoration-1 underline-offset-4 decoration-muted-foreground/50 transition-colors hover:text-primary hover:decoration-primary"
                  onClick={startEditTrip}
                >
                  {trip.name}
                </button>
              </h2>
              <p className="text-sm text-muted-foreground">行程汇总 · 点击标题可修改</p>
            </div>
          )}

          <Button
            variant="outline"
            className="w-full rounded-xl"
            onClick={() => {
              setEditingExpense(null);
              setFormOpen(true);
            }}
          >
            <PlusIcon className="mr-1 h-4 w-4" />
            记一笔花费
          </Button>

          <TripSummary
            trip={trip}
            expenses={allExpenses}
            days={timelineDays}
            userId={user?.id}
            onUpdateExcluded={updateTripExcluded}
            onEditExpense={(exp) => {
              setEditingExpense(exp);
              setFormOpen(true);
            }}
            onRemoveExpense={(exp) => setExpenseToDelete(exp)}
            showNote={!tripEditing}
            manualCities={manualCityList}
            manualDays={manualDays}
            onAddManualCity={addManualCity}
            onRemoveManualCity={removeManualCity}
            onAddManualDay={addManualDay}
            onRemoveManualDay={removeManualDay}
          />
        </>
      )}

      <ResponsiveFormDialog
        open={!!trip && formOpen}
        onOpenChange={(v) => {
          if (!v) {
            setFormOpen(false);
            setEditingExpense(null);
          }
        }}
        title={editingExpense ? '修改花费' : '记一笔花费'}
        description={editingExpense ? '修改后统计会自动更新' : '记录一笔行程花费'}
      >
        {trip && (
          <TravelExpenseForm
            key={editingExpense ? `edit-${editingExpense.id}` : `new-${trip.id}`}
            cityOptions={expenseInfo.cityOptions}
            citySelectOptions={expenseInfo.tripCities}
            hasPartner={!!partner}
            defaultCity={expenseInfo.defaultCity}
            initialDate={expenseInfo.defaultDate}
            minDate={expenseInfo.minDate}
            maxDate={expenseInfo.maxDate}
            initial={editingExpense ? expenseToInitial(editingExpense) : undefined}
            hideTitle
            onSubmit={(v) =>
              editingExpense ? updateExpense(editingExpense.id, v) : createExpense(v)
            }
            onCancel={() => {
              setFormOpen(false);
              setEditingExpense(null);
            }}
            submitting={expenseSaving}
          />
        )}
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
    </div>
  );
}
