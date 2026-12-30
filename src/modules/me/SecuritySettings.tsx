import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth-provider';
import { pb } from '@/lib/pocketbase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SubPageHeader } from '@/components/common/settings-list';

/** 二级页：账号安全（修改密码） */
export function SecuritySettingsPage() {
  const { user, login, logout } = useAuth();
  const navigate = useNavigate();

  const [oldPassword, setOldPassword] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ old?: string; password?: string; confirm?: string }>({});
  const clearError = (key: 'old' | 'password' | 'confirm') => {
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const submit = async () => {
    const next: { old?: string; password?: string; confirm?: string } = {};
    if (!oldPassword) next.old = '请输入原密码';
    if (!password) next.password = '请输入新密码';
    else if (password.length < 8) next.password = '新密码至少 8 位';
    if (!passwordConfirm) next.confirm = '请再次输入新密码';
    else if (password !== passwordConfirm) next.confirm = '两次输入的新密码不一致';
    setErrors(next);
    if (next.old || next.password || next.confirm) return;
    setBusy(true);
    try {
      await pb.collection('users').update(user!.id, {
        oldPassword,
        password,
        passwordConfirm,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '修改失败');
      setBusy(false);
      return;
    }

    /**
     * ⚠️ PocketBase 改密码后会立即作废当前 auth token。
     * 若不重新登录，之后所有请求都会 401/404：伴侣信息读不到 → 界面显示「未绑定」，
     * 各列表也会变空（看起来像数据丢了，其实只是登录态失效）。
     * 这里用刚设置的新密码重新认证，换一个新的 token。
     */
    setOldPassword('');
    setPassword('');
    setPasswordConfirm('');
    try {
      await login(user!.username, password);
      toast.success('密码已修改');
      navigate('/me', { replace: true });
    } catch {
      // 密码已经改成功了，只是自动登录失败：清掉失效登录态，让用户手动登一次
      toast.error('密码已修改，请重新登录');
      logout();
      navigate('/login', { replace: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 pb-4">
      <SubPageHeader title="账号安全" backTo="/me" />

      <Card className="rounded-2xl py-0">
        <CardContent className="space-y-4 py-5">
          <div className="space-y-2">
            <Label htmlFor="old-password">原密码</Label>
            <Input
              id="old-password"
              type="password"
              autoComplete="current-password"
              value={oldPassword}
              aria-invalid={!!errors.old}
              aria-describedby={errors.old ? 'old-password-error' : undefined}
              onChange={(e) => {
                setOldPassword(e.target.value);
                clearError('old');
              }}
              placeholder="当前使用的密码"
            />
            {errors.old && (
              <p id="old-password-error" role="alert" className="text-xs text-destructive">
                {errors.old}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="new-password">新密码（至少 8 位）</Label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              value={password}
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? 'new-password-error' : undefined}
              onChange={(e) => {
                setPassword(e.target.value);
                clearError('password');
              }}
              placeholder="至少 8 位字符"
            />
            {errors.password && (
              <p id="new-password-error" role="alert" className="text-xs text-destructive">
                {errors.password}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirm-password">确认新密码</Label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={passwordConfirm}
              aria-invalid={!!errors.confirm}
              aria-describedby={errors.confirm ? 'confirm-password-error' : undefined}
              onChange={(e) => {
                setPasswordConfirm(e.target.value);
                clearError('confirm');
              }}
              placeholder="再输入一次新密码"
            />
            {errors.confirm && (
              <p id="confirm-password-error" role="alert" className="text-xs text-destructive">
                {errors.confirm}
              </p>
            )}
          </div>

          <Button
            className="w-full rounded-xl"
            disabled={busy}
            onClick={() => void submit()}
          >
            {busy ? '保存中…' : '保存'}
          </Button>
        </CardContent>
      </Card>

      <p className="px-1 text-xs text-muted-foreground">
        迁移过来的账号使用临时密码登录，建议尽快改成自己的密码。
      </p>
    </div>
  );
}
