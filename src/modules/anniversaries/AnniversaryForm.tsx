import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth-provider';
import { pb } from '@/lib/pocketbase';
import { cn } from '@/lib/utils';
import { FormPage, Field } from '@/components/common/form-page';
import { LoadingText } from '@/components/common/list-parts';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

interface Anniversary {
  id: string;
  name: string;
  date: string;
  note?: string;
  is_lunar?: boolean;
  kind?: 'anniversary' | 'birthday';
  is_pinned?: boolean;
  is_together?: boolean;
  notify_enabled?: boolean;
  notify_days_before?: number;
  notify_time?: string;
  notify_target?: 'self' | 'both';
}

function SwitchRow({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between rounded-xl bg-muted/40 p-4">
      <div>
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

const KIND_OPTIONS: { value: 'anniversary' | 'birthday'; label: string }[] = [
  { value: 'anniversary', label: '纪念日' },
  { value: 'birthday', label: '生日' },
];

/** 添加 / 编辑纪念日或生日（对齐 V1 的 /anniversaries/create） */
export function AnniversaryFormPage() {
  const { id } = useParams();
  const isEdit = !!id;
  const navigate = useNavigate();
  const { user } = useAuth();

  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [isLunar, setIsLunar] = useState(false);
  const [kind, setKind] = useState<'anniversary' | 'birthday'>('anniversary');
  const [isPinned, setIsPinned] = useState(false);
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [notifyDays, setNotifyDays] = useState('7');
  const [notifyTime, setNotifyTime] = useState('09:00');
  const [notifyTarget, setNotifyTarget] = useState<'self' | 'both'>('self');

  const [loading, setLoading] = useState(isEdit);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<{
    name?: string;
    date?: string;
    days?: string;
    time?: string;
  }>({});
  const clearError = (key: 'name' | 'date' | 'days' | 'time') => {
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  useEffect(() => {
    if (!id) return;
    void (async () => {
      try {
        const rec = await pb.collection('anniversaries').getOne<Anniversary>(id, {
          $autoCancel: false,
        });
        setName(rec.name ?? '');
        setDate(rec.date?.slice(0, 10) ?? '');
        setNote(rec.note ?? '');
        setIsLunar(!!rec.is_lunar);
        setKind(rec.kind === 'birthday' ? 'birthday' : 'anniversary');
        setIsPinned(rec.kind === 'birthday' ? false : !!(rec.is_pinned || rec.is_together));
        setNotifyEnabled(!!rec.notify_enabled);
        setNotifyDays(String(rec.notify_days_before || 7));
        setNotifyTime(rec.notify_time || '09:00');
        setNotifyTarget(rec.notify_target === 'both' ? 'both' : 'self');
      } catch {
        toast.error('找不到这个纪念日');
        navigate('/anniversaries', { replace: true });
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const submit = async () => {
    const next: { name?: string; date?: string; days?: string; time?: string } = {};
    if (!name.trim()) {
      next.name = kind === 'birthday' ? '请填写姓名' : '请填写名称';
    }
    if (!date) next.date = '请选择日期';
    const daysNum = Number(notifyDays);
    if (notifyEnabled) {
      if (!Number.isInteger(daysNum) || daysNum < 1 || daysNum > 365) {
        next.days = '提前天数需为 1~365 的整数';
      }
      if (!notifyTime) next.time = '请选择提醒时间';
    }
    setErrors(next);
    if (next.name || next.date || next.days || next.time) return;
    setSubmitting(true);
    try {
      const pinnedEffective = kind !== 'birthday' && isPinned;

      // 置顶只能有一个：先把其余置顶取消（后端钩子也会兜底）
      if (pinnedEffective) {
        const filter = isEdit
          ? `(is_pinned = true || is_together = true) && id != "${id}"`
          : 'is_pinned = true || is_together = true';
        const others = await pb.collection('anniversaries').getFullList<Anniversary>({
          filter,
          $autoCancel: false,
        });
        for (const o of others) {
          await pb.collection('anniversaries').update(o.id, {
            is_pinned: false,
            is_together: false,
          });
        }
      }

      const fd = new FormData();
      fd.append('name', name.trim());
      fd.append('date', date);
      fd.append('note', note.trim());
      fd.append('is_lunar', isLunar ? 'true' : 'false');
      fd.append('kind', kind);
      fd.append('is_pinned', pinnedEffective ? 'true' : 'false');
      fd.append('is_together', 'false');
      fd.append('notify_enabled', notifyEnabled ? 'true' : 'false');
      fd.append('notify_days_before', String(daysNum || 7));
      fd.append('notify_time', notifyTime || '09:00');
      fd.append('notify_target', notifyTarget);

      if (isEdit) {
        await pb.collection('anniversaries').update(id!, fd);
        toast.success('已保存');
      } else {
        if (user?.id) fd.append('user', user.id);
        await pb.collection('anniversaries').create(fd);
        toast.success('已添加');
      }
      navigate('/anniversaries', { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingText />;

  return (
    <FormPage
      title={
        isEdit
          ? kind === 'birthday'
            ? '编辑生日'
            : '编辑纪念日'
          : kind === 'birthday'
            ? '添加生日'
            : '添加纪念日'
      }
      onSubmit={submit}
      submitLabel={isEdit ? '保存修改' : kind === 'birthday' ? '添加生日' : '添加纪念日'}
      submitting={submitting}
      submittingLabel={isEdit ? '保存中…' : '添加中…'}
    >
      <Field
        label={kind === 'birthday' ? '姓名 *' : '名称 *'}
        htmlFor="anniv-name"
        error={errors.name}
      >
        <Input
          id="anniv-name"
          value={name}
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? 'anniv-name-error' : undefined}
          onChange={(e) => {
            setName(e.target.value);
            clearError('name');
          }}
          placeholder={kind === 'birthday' ? '如：张三' : '如：在一起纪念日'}
        />
      </Field>

      <Field label="类型 *">
        <div className="grid grid-cols-2 gap-2">
          {KIND_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                setKind(opt.value);
                // 生日不支持置顶
                if (opt.value === 'birthday') setIsPinned(false);
              }}
              aria-pressed={kind === opt.value}
              className={cn(
                'h-11 rounded-xl text-sm font-medium transition-colors',
                kind === opt.value
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted/60 text-muted-foreground hover:bg-muted',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </Field>

      <Field label="日期 *" htmlFor="anniv-date" error={errors.date}>
        <Input
          id="anniv-date"
          type="date"
          value={date}
          aria-invalid={!!errors.date}
          aria-describedby={errors.date ? 'anniv-date-error' : undefined}
          onChange={(e) => {
            setDate(e.target.value);
            clearError('date');
          }}
        />
      </Field>

      <SwitchRow
        id="anniv-lunar"
        label="农历日期"
        hint="日期为农历，提醒按农历计算"
        checked={isLunar}
        onChange={setIsLunar}
      />

      <Field label="备注（可选）" htmlFor="anniv-note">
        <Textarea
          id="anniv-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
        />
      </Field>

      {kind !== 'birthday' && (
        <SwitchRow
          id="anniv-pinned"
          label="置顶"
          hint="首页显示已过天数，列表排在最前；同时只能有一个置顶"
          checked={isPinned}
          onChange={setIsPinned}
        />
      )}

      <SwitchRow
        id="anniv-notify"
        label="微信提醒"
        hint="在纪念日/生日前通过企业微信发送提醒"
        checked={notifyEnabled}
        onChange={setNotifyEnabled}
      />

      {notifyEnabled && (
        <div className="space-y-4 rounded-xl bg-muted/40 p-4">
          <div className="space-y-2">
            <Label htmlFor="anniv-notify-days">提前天数</Label>
            <div className="flex items-center gap-2">
              <Input
                id="anniv-notify-days"
                type="number"
                inputMode="numeric"
                min={1}
                max={365}
                step={1}
                value={notifyDays}
                aria-invalid={!!errors.days}
                aria-describedby={errors.days ? 'anniv-notify-days-error' : undefined}
                onChange={(e) => {
                  setNotifyDays(e.target.value);
                  clearError('days');
                }}
                placeholder="7"
              />
              <span className="shrink-0 text-sm text-muted-foreground">天</span>
            </div>
            {errors.days ? (
              <p id="anniv-notify-days-error" role="alert" className="text-xs text-destructive">
                {errors.days}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                距纪念日小于等于该天数后，每天到点提醒直到当天；1~365，默认 7 天
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="anniv-notify-time">提醒时间</Label>
            <Input
              id="anniv-notify-time"
              type="time"
              value={notifyTime}
              aria-invalid={!!errors.time}
              aria-describedby={errors.time ? 'anniv-notify-time-error' : undefined}
              onChange={(e) => {
                setNotifyTime(e.target.value);
                clearError('time');
              }}
            />
            {errors.time ? (
              <p id="anniv-notify-time-error" role="alert" className="text-xs text-destructive">
                {errors.time}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">按北京时间推送，默认 09:00</p>
            )}
          </div>

          <div className="space-y-2">
            <Label>提醒对象</Label>
            <div className="grid grid-cols-2 gap-2">
              {([
                { value: 'self' as const, label: '只提醒自己' },
                { value: 'both' as const, label: '我们俩都发' },
              ]).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setNotifyTarget(opt.value)}
                  aria-pressed={notifyTarget === opt.value}
                  className={cn(
                    'h-11 rounded-xl text-sm font-medium transition-colors',
                    notifyTarget === opt.value
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-card text-muted-foreground hover:bg-muted',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              「自己」指记录创建者；接收人需先在「我的 → 消息推送」里各自设置，未设置的会跳过。
            </p>
          </div>
        </div>
      )}
    </FormPage>
  );
}
