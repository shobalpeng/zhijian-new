import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { pb } from '@/lib/pocketbase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SubPageHeader } from '@/components/common/settings-list';
import { LoadingText } from '@/components/common/list-parts';

interface NotifySettings {
  corpid: string;
  agentid: string;
  touser: string;
  mediaId: string;
  hasSecret: boolean;
}

/** 从 PocketBase 的报错里取后端返回的 error 文案 */
function errMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { response?: { error?: unknown }; message?: unknown };
    if (e.response && typeof e.response.error === 'string') return e.response.error;
    if (typeof e.message === 'string') return e.message;
  }
  return '操作失败';
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3.5">
      <span className="shrink-0 text-sm text-muted-foreground">{label}</span>
      <span className="truncate text-sm font-medium">{value}</span>
    </div>
  );
}

/**
 * 二级页：消息推送（企业微信自建应用）。
 *
 * 两部分配置分开：
 *  - 企业配置（企业ID / Secret / AgentId / 封面素材）：存在 app_settings 单例，两人共用、共享编辑
 *  - 我的接收人：存在各自 user_settings.wecom_touser，按账号独立，互相看不到、互不影响
 */
export function NotifySettingsPage() {
  const [saved, setSaved] = useState<NotifySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  const [editing, setEditing] = useState(false);
  const [corpid, setCorpid] = useState('');
  const [secret, setSecret] = useState('');
  const [agentid, setAgentid] = useState('');
  const [mediaId, setMediaId] = useState('');

  const [ownTouser, setOwnTouser] = useState('');
  const [editingTouser, setEditingTouser] = useState(false);
  const [touserDraft, setTouserDraft] = useState('');
  const [savingTouser, setSavingTouser] = useState(false);
  const [errors, setErrors] = useState<{ corpid?: string; agentid?: string; secret?: string }>({});
  const [touserError, setTouserError] = useState('');

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const data = await pb.send<NotifySettings>('/api/zhijian/notify-settings', {
          method: 'GET',
        });
        if (!alive) return;
        const cfg: NotifySettings = {
          corpid: data.corpid || '',
          agentid: data.agentid || '',
          touser: data.touser || '',
          mediaId: data.mediaId || '',
          hasSecret: !!data.hasSecret,
        };
        setSaved(cfg);
        setOwnTouser(cfg.touser);
        // 从未配置过共用配置：直接进编辑态引导填写；否则停在只读展示
        if (!cfg.hasSecret) {
          setCorpid(cfg.corpid);
          setAgentid(cfg.agentid);
          setMediaId(cfg.mediaId);
          setEditing(true);
        }
      } catch (err) {
        if (!alive) return;
        toast.error('读取配置失败：' + errMessage(err));
        setEditing(true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const startEdit = () => {
    if (saved) {
      setCorpid(saved.corpid);
      setAgentid(saved.agentid);
      setMediaId(saved.mediaId);
    }
    setSecret('');
    setErrors({});
    setEditing(true);
  };

  const cancelEdit = () => {
    setSecret('');
    setErrors({});
    setEditing(false);
  };

  const submit = async () => {
    const next: { corpid?: string; agentid?: string; secret?: string } = {};
    if (!corpid.trim()) next.corpid = '请填写企业ID';
    if (!agentid.trim()) next.agentid = '请填写应用 AgentId';
    if (!saved?.hasSecret && !secret.trim()) next.secret = '请填写应用 Secret';
    setErrors(next);
    if (next.corpid || next.agentid || next.secret) return;

    setBusy(true);
    try {
      const res = await pb.send<{ ok: boolean; hasSecret: boolean }>(
        '/api/zhijian/notify-settings',
        {
          method: 'POST',
          body: {
            corpid: corpid.trim(),
            corpsecret: secret.trim(),
            agentid: agentid.trim(),
            mediaId: mediaId.trim(),
          },
        },
      );
      setSaved({
        corpid: corpid.trim(),
        agentid: agentid.trim(),
        touser: ownTouser,
        mediaId: mediaId.trim(),
        hasSecret: !!res.hasSecret,
      });
      setSecret('');
      setEditing(false);
      toast.success('已保存');
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const startEditTouser = () => {
    setTouserDraft(ownTouser);
    setTouserError('');
    setEditingTouser(true);
  };

  const saveTouser = async () => {
    if (!touserDraft.trim()) {
      setTouserError('请填写接收人');
      return;
    }
    setTouserError('');
    setSavingTouser(true);
    try {
      const res = await pb.send<{ ok: boolean; touser: string }>('/api/zhijian/notify-touser', {
        method: 'POST',
        body: { touser: touserDraft.trim() },
      });
      setOwnTouser(res.touser || touserDraft.trim());
      setEditingTouser(false);
      toast.success('接收人已保存');
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setSavingTouser(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      await pb.send('/api/zhijian/notify', {
        method: 'POST',
        body: {
          title: '织间 · 测试',
          content: '这是一条测试消息，收到说明企业微信推送配置成功。',
        },
      });
      toast.success('测试消息已发送，请查收企业微信');
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-4 pb-4">
      <SubPageHeader title="消息推送" backTo="/me" />

      {loading ? (
        <LoadingText rows={2} />
      ) : (
        <>
          <p className="px-1 text-xs text-muted-foreground">企业配置（两人共用）</p>
          <Card className="rounded-2xl py-0">
            <CardContent className="py-0">
              {editing ? (
                <div className="space-y-4 py-5">
                  <div className="space-y-2">
                    <Label htmlFor="wecom-corpid">企业ID</Label>
                    <Input
                      id="wecom-corpid"
                      value={corpid}
                      aria-invalid={!!errors.corpid}
                      aria-describedby={errors.corpid ? 'wecom-corpid-error' : undefined}
                      onChange={(e) => {
                        setCorpid(e.target.value);
                        if (errors.corpid) setErrors((prev) => ({ ...prev, corpid: undefined }));
                      }}
                      placeholder="ww1234567890abcdef"
                      autoComplete="off"
                    />
                    {errors.corpid && (
                      <p id="wecom-corpid-error" role="alert" className="text-xs text-destructive">
                        {errors.corpid}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="wecom-secret">应用 Secret</Label>
                    <Input
                      id="wecom-secret"
                      type="password"
                      value={secret}
                      aria-invalid={!!errors.secret}
                      aria-describedby={errors.secret ? 'wecom-secret-error' : undefined}
                      onChange={(e) => {
                        setSecret(e.target.value);
                        if (errors.secret) setErrors((prev) => ({ ...prev, secret: undefined }));
                      }}
                      placeholder={saved?.hasSecret ? '已配置，留空表示不修改' : '填写应用 Secret'}
                      autoComplete="new-password"
                    />
                    {errors.secret && (
                      <p id="wecom-secret-error" role="alert" className="text-xs text-destructive">
                        {errors.secret}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="wecom-agentid">应用 AgentId</Label>
                    <Input
                      id="wecom-agentid"
                      inputMode="numeric"
                      value={agentid}
                      aria-invalid={!!errors.agentid}
                      aria-describedby={errors.agentid ? 'wecom-agentid-error' : undefined}
                      onChange={(e) => {
                        setAgentid(e.target.value);
                        if (errors.agentid) setErrors((prev) => ({ ...prev, agentid: undefined }));
                      }}
                      placeholder="1000002"
                      autoComplete="off"
                    />
                    {errors.agentid && (
                      <p id="wecom-agentid-error" role="alert" className="text-xs text-destructive">
                        {errors.agentid}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="wecom-media-id">封面素材 Media ID</Label>
                    <Input
                      id="wecom-media-id"
                      value={mediaId}
                      onChange={(e) => setMediaId(e.target.value)}
                      placeholder="留空则发送纯文本消息"
                      autoComplete="off"
                    />
                    <p className="text-xs text-muted-foreground">
                      填写后发送图文消息（mpnews），该值是图文封面的素材 ID（thumb_media_id）。
                      留空则发送纯文本消息。注意临时素材 3 天后会失效，需重新获取。
                    </p>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  <InfoRow label="企业ID" value={saved?.corpid || '—'} />
                  <InfoRow label="应用 Secret" value={saved?.hasSecret ? '••••••••' : '未配置'} />
                  <InfoRow label="应用 AgentId" value={saved?.agentid || '—'} />
                  <InfoRow
                    label="封面素材"
                    value={saved?.mediaId ? '已设置（发图文消息）' : '未设置（发纯文本）'}
                  />
                </div>
              )}
            </CardContent>
          </Card>

          {editing ? (
            <div className="flex gap-3">
              {saved?.hasSecret && (
                <Button
                  variant="outline"
                  className="h-11 flex-1 rounded-xl"
                  disabled={busy}
                  onClick={cancelEdit}
                >
                  取消
                </Button>
              )}
              <Button
                className="h-11 flex-1 rounded-xl"
                disabled={busy}
                onClick={() => void submit()}
              >
                {busy ? '保存中…' : '保存'}
              </Button>
            </div>
          ) : (
            <div className="flex gap-3">
              <Button
                variant="outline"
                className="h-11 flex-1 rounded-xl"
                onClick={startEdit}
              >
                编辑
              </Button>
              <Button
                className="h-11 flex-1 rounded-xl"
                disabled={testing}
                onClick={() => void sendTest()}
              >
                {testing ? '发送中…' : '发送测试'}
              </Button>
            </div>
          )}

          <p className="px-1 text-xs text-muted-foreground">我的接收人（仅当前账号）</p>
          <Card className="rounded-2xl py-0">
            <CardContent className="py-0">
              {editingTouser ? (
                <div className="space-y-3 py-5">
                  <div className="space-y-2">
                    <Label htmlFor="wecom-touser">接收人</Label>
                    <Input
                      id="wecom-touser"
                      value={touserDraft}
                      aria-invalid={!!touserError}
                      aria-describedby={touserError ? 'wecom-touser-error' : undefined}
                      onChange={(e) => {
                        setTouserDraft(e.target.value);
                        if (touserError) setTouserError('');
                      }}
                      placeholder="成员账号（UserID），如 PengXiaoBo"
                      autoComplete="off"
                    />
                    {touserError && (
                      <p id="wecom-touser-error" role="alert" className="text-xs text-destructive">
                        {touserError}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      填成员账号（UserID），多个用 | 分隔；@all 表示应用可见范围内所有人。
                      只对当前账号生效，对方看不到也改不了你的接收人。
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <Button
                      variant="outline"
                      className="h-11 flex-1 rounded-xl"
                      disabled={savingTouser}
                      onClick={() => setEditingTouser(false)}
                    >
                      取消
                    </Button>
                    <Button
                      className="h-11 flex-1 rounded-xl"
                      disabled={savingTouser}
                      onClick={() => void saveTouser()}
                    >
                      {savingTouser ? '保存中…' : '保存'}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 py-4">
                  <div className="min-w-0">
                    <p className="text-sm text-muted-foreground">接收人</p>
                    <p className="mt-0.5 truncate text-sm font-medium">
                      {ownTouser || '未设置'}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0 rounded-xl"
                    onClick={startEditTouser}
                  >
                    修改
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <p className="px-1 text-xs text-muted-foreground">
            企业ID、Secret、AgentId 与封面素材为两人共用的应用配置；接收人按账号各自设置，
            推送时默认发给自己的接收人。在企业微信管理后台「应用管理 → 自建应用」里获取相关参数。
          </p>
        </>
      )}
    </div>
  );
}
