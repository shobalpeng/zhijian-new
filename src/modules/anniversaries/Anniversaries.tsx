import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { CakeIcon, CalendarDaysIcon, PencilIcon, TrashIcon } from '@heroicons/react/24/outline';
import { useCollection } from '@/hooks/use-collection';
import { EmptyState, LoadingText, PageHeader } from '@/components/common/list-parts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Card, CardContent } from '@/components/ui/card';
import { daysSince, nextOccurrence } from '@/lib/lunar';
import { today } from '@/lib/format';

interface Anniversary {
  id: string;
  name: string;
  date: string;
  note?: string;
  is_lunar?: boolean;
  kind?: 'anniversary' | 'birthday';
  is_pinned?: boolean;
  /** 旧字段：升级前的「同一个在一起纪念日」，按置顶兼容 */
  is_together?: boolean;
  notify_enabled?: boolean;
  notify_days_before?: number;
  user?: string;
}

export function AnniversariesPage() {
  const navigate = useNavigate();
  const list = useCollection<Anniversary>('anniversaries', { sort: '-created_at' });

  // 按「距今天数」排序必须基于全量数据 —— 只用分页的 records 会把第二页之后更近的纪念日漏掉
  // 置顶项排在最前，其余按距今天数升序
  const sorted = useMemo(() => {
    const source = list.allRecords.length > 0 ? list.allRecords : list.records;
    return [...source].sort((a, b) => {
      const pin = Number(!!(b.kind !== 'birthday' && (b.is_pinned || b.is_together))) -
        Number(!!(a.kind !== 'birthday' && (a.is_pinned || a.is_together)));
      if (pin !== 0) return pin;
      const da = nextOccurrence(a.date, a.is_lunar).daysUntil;
      const db = nextOccurrence(b.date, b.is_lunar).daysUntil;
      return da - db;
    });
  }, [list.allRecords, list.records]);

  const [deleteTarget, setDeleteTarget] = useState<Anniversary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmRemove = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await list.remove(deleteTarget.id);
      toast.success('已删除');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4 pb-4">
      <PageHeader
        title="纪念日"
        subtitle={`共 ${list.total} 个`}
        action={
          <Button asChild className="rounded-xl">
            <Link to="/anniversaries/new">新增</Link>
          </Button>
        }
      />

      {list.loading && sorted.length === 0 ? (
        <LoadingText />
      ) : sorted.length === 0 ? (
        <EmptyState
          text="还没有纪念日，新增一个吧"
          action={
            <Button asChild className="rounded-xl">
              <Link to="/anniversaries/new">新增</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {sorted.map((a) => {
            const occ = nextOccurrence(a.date, a.is_lunar);
            const isToday = occ.daysUntil === 0;
            const isBirthday = a.kind === 'birthday';
            const isPinned = a.kind !== 'birthday' && !!(a.is_pinned || a.is_together);
            const Icon = isBirthday ? CakeIcon : CalendarDaysIcon;

            return (
              <Card key={a.id} className="rounded-2xl">
                <CardContent className="flex items-start gap-3 pt-4">
                  <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-medium">{a.name}</p>
                      {isPinned && (
                        <Badge className="rounded-full text-xs">置顶</Badge>
                      )}
                      {isBirthday && (
                        <Badge variant="secondary" className="rounded-full text-xs">
                          生日
                        </Badge>
                      )}
                      {a.is_lunar && (
                        <Badge variant="secondary" className="rounded-full text-xs">
                          农历
                        </Badge>
                      )}
                      {a.notify_enabled && (
                        <Badge variant="secondary" className="rounded-full text-xs">
                          提前 {a.notify_days_before || 7} 天起提醒
                        </Badge>
                      )}
                    </div>

                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {a.date.slice(0, 10)}
                      {a.is_lunar && ` · 公历 ${occ.solarDate}`}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Badge className={`rounded-full ${isToday ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>
                        {isToday ? '就是今天' : `还有 ${occ.daysUntil} 天`}
                      </Badge>
                      {isPinned ? (
                        <span className="text-xs text-muted-foreground">
                          已经 {daysSince(a.date, a.is_lunar)} 天
                        </span>
                      ) : isBirthday ? (
                        occ.years > 0 && (
                          <span className="text-xs text-muted-foreground">{occ.years} 岁生日</span>
                        )
                      ) : (
                        occ.years > 0 && (
                          <span className="text-xs text-muted-foreground">第 {occ.years} 周年</span>
                        )
                      )}
                    </div>

                    {a.note && <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{a.note}</p>}
                  </div>

                  <div className="flex shrink-0 flex-col gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="rounded-xl text-muted-foreground"
                      aria-label="编辑"
                      onClick={() => navigate(`/anniversaries/${a.id}/edit`)}
                    >
                      <PencilIcon className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="rounded-xl text-muted-foreground"
                      aria-label="删除"
                      onClick={() => setDeleteTarget(a)}
                    >
                      <TrashIcon className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

      )}

      <p className="pt-1 text-center text-xs text-muted-foreground">今天是 {today()}</p>

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>
              删除这个{deleteTarget?.kind === 'birthday' ? '生日' : '纪念日'}？
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.name ? `「${deleteTarget.name}」` : ''}
              删除后无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl" disabled={deleting}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              className="rounded-xl"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void confirmRemove();
              }}
            >
              {deleting ? '删除中…' : '删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
