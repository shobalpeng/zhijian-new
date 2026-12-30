import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { pb } from '@/lib/pocketbase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SubPageHeader } from '@/components/common/settings-list';
import { LoadingText } from '@/components/common/list-parts';
import { formatDateTime } from '@/lib/format';

interface PlaceSettingsResp {
  ok: boolean;
  baseUrl: string;
  hasApiKey: boolean;
  galleryIds: string;
  homeCity: string;
  minPhotos: number;
  tmapKey: string;
  lastSyncAt: string;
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

/** 二级页：照片足迹（MT Photos 只读同步 + 腾讯地图） */
export function TravelSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncStage, setSyncStage] = useState('');

  const [saved, setSaved] = useState<PlaceSettingsResp | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [galleryIds, setGalleryIds] = useState('');
  const [homeCity, setHomeCity] = useState('');
  const [minPhotos, setMinPhotos] = useState('10');
  const [tmapKey, setTmapKey] = useState('');
  const [testMsg, setTestMsg] = useState('');

  const applyResp = (data: PlaceSettingsResp) => {
    setSaved(data);
    setBaseUrl(data.baseUrl || '');
    setGalleryIds(data.galleryIds || '');
    setHomeCity(data.homeCity || '');
    setMinPhotos(String(typeof data.minPhotos === 'number' ? data.minPhotos : 10));
    setTmapKey(data.tmapKey || '');
  };

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const data = await pb.send<PlaceSettingsResp>('/api/zhijian/travel-settings', {
          method: 'GET',
        });
        if (alive) applyResp(data);
      } catch (err) {
        if (alive) toast.error('读取配置失败：' + errMessage(err));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const save = async () => {
    if (!baseUrl.trim()) return toast.error('请填写 MT Photos 地址');
    if (!saved?.hasApiKey && !apiKey.trim()) return toast.error('请填写 API Key');
    const n = Number(minPhotos);
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
      return toast.error('阈值需为不小于 0 的整数');
    }
    setSaving(true);
    try {
      await pb.send('/api/zhijian/travel-settings', {
        method: 'POST',
        body: {
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
          galleryIds: galleryIds.trim(),
          homeCity: homeCity.trim(),
          minPhotos: n,
          tmapKey: tmapKey.trim(),
        },
      });
      setApiKey('');
      setTestMsg('');
      const data = await pb.send<PlaceSettingsResp>('/api/zhijian/travel-settings', {
        method: 'GET',
      });
      applyResp(data);
      toast.success('已保存');
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async () => {
    if (!baseUrl.trim()) return toast.error('请填写 MT Photos 地址');
    if (!saved?.hasApiKey && !apiKey.trim()) return toast.error('请填写 API Key');
    setTesting(true);
    setTestMsg('');
    try {
      const res = await pb.send<{ ok: boolean; galleries: { id: number; name: string }[] }>(
        '/api/zhijian/travel-test',
        {
          method: 'POST',
          body: { baseUrl: baseUrl.trim(), apiKey: apiKey.trim() },
        },
      );
      const names = (res.galleries || []).map((g) => `${g.name}(#${g.id})`).join('、');
      setTestMsg(`连接成功，共 ${(res.galleries || []).length} 个图库${names ? `：${names}` : ''}`);
      toast.success('MT Photos 连接成功');
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setTesting(false);
    }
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
        skipped: number;
      }>('/api/zhijian/travel-sync', { method: 'POST' });
      toast.success(`同步完成：${res.cities} 个城市、${res.countries} 个国家`);
      const data = await pb.send<PlaceSettingsResp>('/api/zhijian/travel-settings', {
        method: 'GET',
      });
      applyResp(data);
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      window.clearInterval(timer);
      setSyncStage('');
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-4 pb-4">
      <SubPageHeader title="照片足迹" backTo="/me" />

      {loading ? (
        <LoadingText rows={3} />
      ) : (
        <>
          <p className="px-1 text-xs text-muted-foreground">MT Photos（只读）</p>
          <Card className="rounded-2xl py-0">
            <CardContent className="space-y-4 py-5">
              <div className="space-y-2">
                <Label htmlFor="mt-base-url">MT Photos 地址</Label>
                <Input
                  id="mt-base-url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="http://10.10.10.10:9906"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="mt-api-key">
                  API Key
                  {saved?.hasApiKey && <span className="ml-2 font-normal text-muted-foreground">已配置</span>}
                </Label>
                <Input
                  id="mt-api-key"
                  type="password"
                  autoComplete="new-password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={saved?.hasApiKey ? '已配置，留空表示不修改' : 'sk_live_...'}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="mt-gallery-ids">图库 ID</Label>
                <Input
                  id="mt-gallery-ids"
                  value={galleryIds}
                  onChange={(e) => setGalleryIds(e.target.value)}
                  placeholder="默认 1；多个用下划线分隔"
                />
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                织间只调用 MT Photos 的只读查询接口，不会修改或删除照片。API Key 只保存在服务端，
                不会发送到浏览器。
              </p>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1 rounded-xl" onClick={() => void testConnection()} disabled={testing || saving}>
                  {testing ? '连接中…' : '测试连接'}
                </Button>
                <Button className="flex-1 rounded-xl" onClick={() => void save()} disabled={saving}>
                  {saving ? '保存中…' : '保存配置'}
                </Button>
              </div>
              {testMsg && <p className="text-xs text-emerald-700 dark:text-emerald-400">{testMsg}</p>}
            </CardContent>
          </Card>

          <p className="px-1 text-xs text-muted-foreground">足迹规则与地图</p>
          <Card className="rounded-2xl py-0">
            <CardContent className="space-y-4 py-5">
              <div className="space-y-2">
                <Label htmlFor="mt-home-city">常驻城市</Label>
                <Input
                  id="mt-home-city"
                  value={homeCity}
                  onChange={(e) => setHomeCity(e.target.value)}
                  placeholder="如：深圳市（该城市不计入旅游足迹）"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="mt-min-photos">照片阈值 N</Label>
                <Input
                  id="mt-min-photos"
                  type="number"
                  min={0}
                  step="1"
                  inputMode="numeric"
                  value={minPhotos}
                  onChange={(e) => setMinPhotos(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">城市/国家的照片数大于 N 才计入足迹（默认 10）</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="tmap-key">腾讯地图 Key（JavaScript API GL）</Label>
                <Input
                  id="tmap-key"
                  value={tmapKey}
                  onChange={(e) => setTmapKey(e.target.value)}
                  placeholder="用于足迹地图底图与行政区填色"
                />
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-2xl py-0">
            <CardContent className="space-y-3 py-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-muted-foreground">上次同步</span>
                <span className="text-sm">
                  {saved?.lastSyncAt ? formatDateTime(saved.lastSyncAt) : '还没有同步'}
                </span>
              </div>
              <Button
                variant="outline"
                className="w-full rounded-xl"
                onClick={() => void syncNow()}
                disabled={syncing || saving}
              >
                {syncing ? syncStage || '同步中…' : '立即同步足迹'}
              </Button>
              {syncing && syncStage && (
                <p className="text-center text-xs text-muted-foreground">{syncStage}</p>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
