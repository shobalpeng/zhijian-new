import type { ComponentType } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BellAlertIcon,
  BookOpenIcon,
  CakeIcon,
  CalculatorIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  ClockIcon,
  HeartIcon,
  MapIcon,
  PaperAirplaneIcon,
  QueueListIcon,
  UserPlusIcon,
} from '@heroicons/react/24/outline';
import { useAuth } from '@/components/auth-provider';
import { useBalance } from '@/hooks/use-balance';
import { usePendingCount } from '@/hooks/use-pending-count';
import { useAnniversarySummary } from '@/hooks/use-anniversary-summary';
import { useRecentActivity } from '@/hooks/use-recent-activity';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/common/list-parts';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { relativeTime } from '@/lib/format';

/** 待处理角标：图标右上角的小圆点数字 */
function QuickBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-700 px-1.5 text-xs font-bold leading-none text-white ring-2 ring-card">
      {count > 99 ? '99+' : count}
    </span>
  );
}

/** 生活记录模块入口（底部导航只放 3 个，其余从这里进） */
const QUICK_LINKS: {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** 有值的模块会在图标上显示「待我处理」角标 */
  badgeKey?: 'tasks' | 'wishes';
}[] = [
  { to: '/tasks', label: '任务', icon: CheckCircleIcon, badgeKey: 'tasks' as const },
  { to: '/wishes', label: '心愿', icon: HeartIcon, badgeKey: 'wishes' as const },
  { to: '/recipes', label: '菜谱', icon: BookOpenIcon },
  { to: '/anniversaries', label: '纪念日', icon: CalendarDaysIcon },
  { to: '/travel', label: '旅游', icon: PaperAirplaneIcon },
  { to: '/wanders', label: '漫游', icon: MapIcon },
  { to: '/dines', label: '聚餐', icon: CakeIcon },
  { to: '/items', label: '日均成本', icon: CalculatorIcon },
  { to: '/todos', label: '待办', icon: QueueListIcon },
];

function displayName(user: { name?: string; username?: string } | null) {
  return user?.name || user?.username || '未命名';
}

/** 积分卡：我 / Ta + 置顶纪念日已过天数（对齐 V1 PointsOverview） */
function PointsCard({
  myPoints,
  partnerPoints,
  pinned,
  loading,
}: {
  myPoints: number;
  partnerPoints: number;
  pinned: { name: string; days: number } | null;
  loading?: boolean;
}) {
  const numberSkeleton = (
    <span
      aria-hidden="true"
      className="my-0.5 block h-7 w-12 animate-pulse rounded-md bg-muted motion-reduce:animate-none"
    />
  );
  return (
    <Card className="rounded-2xl py-2.5">
      <CardContent>
        <div className="flex items-center justify-around" aria-busy={loading || undefined}>
          <div className="flex flex-col items-center">
            <span className="text-sm text-muted-foreground">我</span>
            {loading ? (
              numberSkeleton
            ) : (
              <span className="text-2xl font-bold tabular-nums text-primary">{myPoints}</span>
            )}
            <span className="text-xs text-muted-foreground">积分</span>
          </div>
          <div className="h-10 w-px bg-border" />
          <div className="flex flex-col items-center">
            <span className="text-sm text-muted-foreground">Ta</span>
            {loading ? (
              numberSkeleton
            ) : (
              <span className="text-2xl font-bold tabular-nums text-foreground">
                {partnerPoints}
              </span>
            )}
            <span className="text-xs text-muted-foreground">积分</span>
          </div>
        </div>

        {loading ? (
          <div className="mt-2.5 border-t pt-2.5">
            <span
              aria-hidden="true"
              className="mx-auto block h-3 w-24 animate-pulse rounded bg-muted motion-reduce:animate-none"
            />
          </div>
        ) : (
          pinned !== null && (
            /* 垂直居中：文字行盒在「分隔线 ↔ 卡片外底边」之间上下留白相等（实测各 10px）。
               pb-0：卡片自身的 py-2.5 已提供底部空间，再加 pb 会把文字顶上去。 */
            <p className="mt-2.5 flex items-center justify-center gap-1 border-t pt-2.5 pb-0 text-xs font-medium text-primary">
              <span aria-hidden="true">💕</span>
              <span>
                {pinned.name}已经 {pinned.days} 天
              </span>
            </p>
          )
        )}
      </CardContent>
    </Card>
  );
}

/** 待处理卡（对齐 V1 PendingCard：四类合计 + 文字摘要） */
function PendingCard({
  pending,
  onOpen,
}: {
  pending: ReturnType<typeof usePendingCount>;
  onOpen: () => void;
}) {
  const parts: string[] = [];
  if (pending.pendingTasks > 0) parts.push(`${pending.pendingTasks}个任务待完成`);
  if (pending.submittedTasks > 0) parts.push(`${pending.submittedTasks}个任务待确认`);
  if (pending.pendingWishes > 0) parts.push(`${pending.pendingWishes}个心愿待实现`);
  if (pending.submittedWishes > 0) parts.push(`${pending.submittedWishes}个心愿待确认`);

  const clickable = pending.total > 0;
  const content = (
    <>
      <div className="flex items-center gap-2">
        <BellAlertIcon className="h-4 w-4 text-amber-600 dark:text-amber-400" />
        <span className="text-sm font-medium">待处理</span>
        {pending.total > 0 && (
          <span className="flex h-5 min-w-[22px] items-center justify-center rounded-full bg-amber-700 px-1.5 text-xs font-bold text-white">
            {pending.total > 99 ? '99+' : pending.total}
          </span>
        )}
        {clickable && (
          <ChevronRightIcon className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" />
        )}
      </div>
      {pending.loading ? (
        <span
          aria-hidden="true"
          className="ml-6 mt-2.5 block h-3 w-2/3 animate-pulse rounded bg-muted motion-reduce:animate-none"
        />
      ) : (
        <p className="ml-6 mt-2 text-sm text-muted-foreground">
          {parts.length > 0 ? parts.join(' · ') : '暂无待处理事项'}
        </p>
      )}
    </>
  );

  return (
    <Card className="rounded-2xl py-4.5">
      <CardContent aria-busy={pending.loading || undefined}>
        {clickable ? (
          <button
            type="button"
            onClick={onOpen}
            className="block w-full rounded-xl text-left transition-colors active:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {content}
          </button>
        ) : (
          <div>{content}</div>
        )}
      </CardContent>
    </Card>
  );
}

/** 最近动态卡（对齐 V1 ActivityTimeline：纪念日/生日倒计时 + 最近确认的任务/心愿） */
function RecentCard({
  upcoming,
  upcomingLoading,
}: {
  upcoming: { name: string; daysUntil: number; years: number; kind: 'anniversary' | 'birthday' } | null;
  upcomingLoading?: boolean;
}) {
  const { items: activities, loading: activityLoading } = useRecentActivity(2);
  const loading = !!upcomingLoading || activityLoading;
  const upcomingLabel = upcoming
    ? upcoming.kind === 'birthday'
      ? upcoming.years > 0
        ? `${upcoming.name}${upcoming.years}岁生日`
        : `${upcoming.name}生日`
      : upcoming.years > 0
        ? `${upcoming.name}${upcoming.years}周年纪念日`
        : `${upcoming.name}纪念日`
    : '';

  return (
    <Card className="rounded-2xl py-4.5">
      <CardContent className="space-y-3" aria-busy={loading || undefined}>
        <div className="flex items-center gap-2">
          <ClockIcon className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-medium">最近动态</span>
        </div>

        {loading ? (
          <div className="space-y-2.5" aria-hidden="true">
            <span className="block h-3 w-3/4 animate-pulse rounded bg-muted motion-reduce:animate-none" />
            <span className="block h-3 w-1/2 animate-pulse rounded bg-muted motion-reduce:animate-none" />
          </div>
        ) : (
          <>
        {upcoming && (
          <div
            className={`flex items-start gap-3 ${
              activities.length > 0 ? 'border-b pb-2.5' : ''
            }`}
          >
            <CalendarDaysIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
            <p className="text-sm leading-relaxed">
              <span className="text-muted-foreground">距离{upcomingLabel}还有</span>
              <span className="font-bold text-primary">
                {' '}
                {upcoming.daysUntil === 0 ? '0天，就是今天！' : `${upcoming.daysUntil}天`}
              </span>
            </p>
          </div>
        )}

        {activities.length > 0 && (
          <div className="space-y-2.5">
            {activities.map((a) => (
              <div key={`${a.type}-${a.id}`} className="flex items-start gap-3">
                {a.type === 'task' ? (
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
                ) : (
                  <HeartIcon className="mt-0.5 h-4 w-4 shrink-0 text-pink-500" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-relaxed">
                    <span className="text-muted-foreground">
                      {a.type === 'task' ? '任务' : '心愿'}「{a.title}」已确认
                    </span>
                    {/* 浅色 emerald-600 对白卡仅 3.77:1，深一档到 700；深色提亮到 400 */}
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      {a.type === 'task' ? ` +${a.points}` : ` -${a.points}`}
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground">{relativeTime(a.time)}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {!upcoming && activities.length === 0 && (
          <p className="text-sm text-muted-foreground">暂无动态</p>
        )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function Home() {
  const { user, partner } = useAuth();
  const { balance, loading: balanceLoading } = useBalance();
  const pending = usePendingCount();
  const { pinned, upcoming, loading: upcomingLoading } = useAnniversarySummary();
  const navigate = useNavigate();

  const copyCode = async () => {
    if (!user?.invite_code) return;
    try {
      await navigator.clipboard.writeText(user.invite_code);
      toast.success('邀请码已复制');
    } catch {
      toast.error('复制失败，请手动复制');
    }
  };

  /** 待处理卡点击：优先去「待我确认」的列表 */
  const openPending = () => {
    if (pending.submittedTasks > 0) return navigate('/tasks');
    if (pending.submittedWishes > 0) return navigate('/wishes');
    if (pending.pendingTasks > 0) return navigate('/tasks');
    if (pending.pendingWishes > 0) return navigate('/wishes');
    navigate('/tasks');
  };

  /** 九宫格角标：任务/心愿 = 待我完成 + 待我确认（都算「我待处理」） */
  const badges: Record<'tasks' | 'wishes', number> = {
    tasks: pending.pendingTasks + pending.submittedTasks,
    wishes: pending.pendingWishes + pending.submittedWishes,
  };

  return (
    <div className="space-y-2.5 pb-2">
      <PageHeader title="织间" subtitle={`你好，${displayName(user)}`} />

      {partner ? (
        <PointsCard
          myPoints={balance?.me ?? 0}
          partnerPoints={balance?.partner ?? 0}
          pinned={pinned}
          loading={balanceLoading}
        />
      ) : (
        /* 未配对：邀请码卡片（配对入口） */
        <Card className="rounded-2xl py-3">
          <CardContent className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">我的邀请码</p>
                <p className="font-mono text-lg tracking-widest text-primary">
                  {user?.invite_code || '—'}
                </p>
              </div>
              <Button variant="outline" className="h-11 rounded-xl px-4" onClick={copyCode}>
                复制
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">把邀请码给对方，绑定后就能一起记录生活。</p>
            <Button asChild className="h-11 w-full rounded-xl">
              <Link to="/pair">
                <UserPlusIcon className="mr-2 h-4 w-4" />
                绑定伴侣
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <PendingCard pending={pending} onOpen={openPending} />

      <RecentCard upcoming={upcoming} upcomingLoading={upcomingLoading} />

      {/* 生活记录入口 */}
      <Card className="rounded-2xl py-2.5">
        <CardContent>
          <div className="grid grid-cols-4 gap-2">
            {QUICK_LINKS.map((link) => {
              const count = link.badgeKey ? badges[link.badgeKey] : 0;
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  aria-label={count > 0 ? `${link.label}，${count}项待处理` : link.label}
                  className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl bg-muted/40 p-1 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-primary/10">
                    <link.icon className="h-4 w-4 text-primary" />
                    <QuickBadge count={count} />
                  </span>
                  <span className="text-xs font-medium">{link.label}</span>
                </Link>
              );
            })}
          </div>
        </CardContent>
      </Card>

    </div>
  );
}
