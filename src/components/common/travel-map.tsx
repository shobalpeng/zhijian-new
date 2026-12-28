import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsPointingInIcon,
  ArrowsPointingOutIcon,
} from '@heroicons/react/24/outline';
import { cn } from '@/lib/utils';

export interface MapPlace {
  key: string;
  name: string;
  kind: 'city' | 'country';
  country_code?: string;
  count: number;
}

interface TravelMapProps {
  places: MapPlace[];
  tmapKey: string;
  onSelect?: (key: string) => void;
}

const CHINA_GEO_URL = '/geo/china-cities.json';
const WORLD_GEO_URL = '/geo/world-countries.json';

type GeoFeature = {
  properties?: Record<string, unknown>;
  geometry?: { type?: string; coordinates?: unknown };
};

interface TMapInstance {
  setCenter(v: unknown): void;
  setZoom(z: number): void;
  resize?: () => void;
  destroy(): void;
}

interface TMapLayer {
  on(event: string, cb: (evt: { geometry?: { properties?: { key?: string } } }) => void): void;
  setGeometries(geoms: unknown[]): void;
  destroy?: () => void;
}

interface TMapApi {
  LatLng: new (lat: number, lng: number) => unknown;
  Map: new (el: HTMLElement, opts: Record<string, unknown>) => TMapInstance;
  MultiPolygon: new (opts: Record<string, unknown>) => TMapLayer;
  PolygonStyle: new (opts: Record<string, unknown>) => unknown;
}

let sdkKey = '';
let sdkPromise: Promise<void> | null = null;

function loadTMap(key: string): Promise<void> {
  if ((window as unknown as { TMap?: unknown }).TMap) return Promise.resolve();
  if (sdkPromise && sdkKey === key) return sdkPromise;
  sdkKey = key;
  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://map.qq.com/api/gljs?v=1.exp&key=${encodeURIComponent(key)}`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('腾讯地图脚本加载失败'));
    document.head.appendChild(script);
  });
  return sdkPromise;
}

let chinaGeoPromise: Promise<Map<string, GeoFeature>> | null = null;
let worldGeoPromise: Promise<Map<string, GeoFeature>> | null = null;

function loadGeo(url: string, keyField: 'name' | 'iso'): Promise<Map<string, GeoFeature>> {
  return fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`边界数据加载失败 (${res.status})`);
      return res.json() as Promise<{ features?: GeoFeature[] }>;
    })
    .then((data) => {
      const map = new Map<string, GeoFeature>();
      for (const feat of data.features ?? []) {
        const raw = feat.properties?.[keyField];
        if (raw === undefined || raw === null) continue;
        const key = String(raw).trim();
        if (key && !map.has(key)) map.set(key, feat);
      }
      return map;
    });
}

function loadChinaGeo() {
  if (!chinaGeoPromise) chinaGeoPromise = loadGeo(CHINA_GEO_URL, 'name');
  return chinaGeoPromise;
}

function loadWorldGeo() {
  if (!worldGeoPromise) worldGeoPromise = loadGeo(WORLD_GEO_URL, 'iso');
  return worldGeoPromise;
}

/** GeoJSON Polygon / MultiPolygon → TMap 的 LatLng[][][]（多部件 → 每个部件多个环） */
function toTMapPaths(TMap: TMapApi, geometry: GeoFeature['geometry']): unknown[] {
  if (!geometry || !geometry.coordinates) return [];
  const gtype = geometry.type;
  const coords = geometry.coordinates;
  const polygons = (gtype === 'Polygon' ? [coords] : gtype === 'MultiPolygon' ? coords : []) as number[][][][];
  const out: unknown[] = [];
  for (const poly of polygons) {
    const rings: unknown[] = [];
    for (const ring of poly) {
      const points = ring.map((pt) => new TMap.LatLng(pt[1], pt[0]));
      if (points.length > 0) rings.push(points);
    }
    if (rings.length > 0) out.push(rings);
  }
  return out;
}

/** 取当前主题主色的 RGB（把 CSS 的 oklch 变量通过 canvas 转成 rgb，腾讯地图样式只认 rgb/hex） */
function themeRgb(): { r: number; g: number; b: number } {
  try {
    const el = document.createElement('span');
    el.style.color = 'var(--primary)';
    el.style.display = 'none';
    document.body.appendChild(el);
    const computed = getComputedStyle(el).color;
    el.remove();
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { r: 221, g: 72, b: 100 };
    ctx.fillStyle = computed;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    return { r: data[0], g: data[1], b: data[2] };
  } catch {
    return { r: 221, g: 72, b: 100 };
  }
}

function makeStyles(TMap: TMapApi) {
  const { r, g, b } = themeRgb();
  const make = (alpha: number) =>
    new TMap.PolygonStyle({
      color: `rgba(${r},${g},${b},${alpha})`,
      showBorder: true,
      borderColor: `rgba(${r},${g},${b},0.85)`,
      borderWidth: 1,
    });
  return { l1: make(0.2), l2: make(0.34), l3: make(0.48), l4: make(0.65) };
}

function styleIdFor(count: number, maxCount: number) {
  const ratio = Math.log10(count + 1) / Math.log10(Math.max(1, maxCount) + 1);
  if (ratio > 0.75) return 'l4';
  if (ratio > 0.5) return 'l3';
  if (ratio > 0.25) return 'l2';
  return 'l1';
}

/** 足迹地图：腾讯地图 GL JS + 行政区多边形填色（国内按市，国外按国家） */
export function TravelMap({ places, tmapKey, onSelect }: TravelMapProps) {
  const [mode, setMode] = useState<'china' | 'world'>('china');
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [errorText, setErrorText] = useState('');
  const [expanded, setExpanded] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<TMapInstance | null>(null);
  const layerRef = useRef<TMapLayer | null>(null);
  const geosRef = useRef<{ china: Map<string, GeoFeature>; world: Map<string, GeoFeature> } | null>(
    null,
  );
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const visiblePlaces = useMemo(
    () =>
      places.filter((p) => (mode === 'china' ? p.kind === 'city' : p.kind === 'country')),
    [places, mode],
  );

  const maxCount = useMemo(
    () => Math.max(1, ...visiblePlaces.map((p) => p.count || 0)),
    [visiblePlaces],
  );

  useEffect(() => {
    if (!tmapKey || !containerRef.current) return;
    let cancelled = false;
    setState('loading');
    setErrorText('');

    void (async () => {
      try {
        await loadTMap(tmapKey);
        const [china, world] = await Promise.all([loadChinaGeo(), loadWorldGeo()]);
        if (cancelled || !containerRef.current) return;
        const TMap = (window as unknown as { TMap?: TMapApi }).TMap;
        if (!TMap) throw new Error('腾讯地图 SDK 未就绪');

        const map = new TMap.Map(containerRef.current, {
          center: new TMap.LatLng(35, 105),
          zoom: 4,
          viewMode: '2D',
        });
        const layer = new TMap.MultiPolygon({
          id: 'travel-footprint',
          map,
          zIndex: 5,
          styles: makeStyles(TMap),
          geometries: [],
        });
        layer.on('click', (evt) => {
          const key = evt?.geometry?.properties?.key;
          if (key) onSelectRef.current?.(String(key));
        });

        mapRef.current = map;
        layerRef.current = layer;
        geosRef.current = { china, world };
        setState('ready');
      } catch (err) {
        if (cancelled) return;
        setState('error');
        setErrorText(err instanceof Error ? err.message : '地图加载失败');
      }
    })();

    return () => {
      cancelled = true;
      try {
        layerRef.current?.destroy?.();
      } catch {
        /* ignore */
      }
      try {
        mapRef.current?.destroy?.();
      } catch {
        /* ignore */
      }
      layerRef.current = null;
      mapRef.current = null;
      geosRef.current = null;
    };
  }, [tmapKey]);

  // 切换视图时重置地图视野
  useEffect(() => {
    if (state !== 'ready' || !mapRef.current) return;
    const TMap = (window as unknown as { TMap?: TMapApi }).TMap;
    if (!TMap) return;
    try {
      if (mode === 'china') {
        mapRef.current.setCenter(new TMap.LatLng(35, 105));
        mapRef.current.setZoom(4);
      } else {
        mapRef.current.setCenter(new TMap.LatLng(20, 110));
        mapRef.current.setZoom(3);
      }
    } catch {
      /* ignore */
    }
  }, [mode, state]);

  // 数据变化时重绘多边形
  useEffect(() => {
    if (state !== 'ready' || !layerRef.current || !geosRef.current) return;
    const TMap = (window as unknown as { TMap?: TMapApi }).TMap;
    if (!TMap) return;
    const featureMap = mode === 'china' ? geosRef.current.china : geosRef.current.world;
    const geometries: unknown[] = [];
    for (const p of visiblePlaces) {
      const feat =
        mode === 'china'
          ? featureMap.get(p.name)
          : featureMap.get(String(p.country_code || '').toUpperCase());
      if (!feat) continue;
      const paths = toTMapPaths(TMap, feat.geometry);
      if (paths.length === 0) continue;
      geometries.push({
        id: p.key,
        styleId: styleIdFor(p.count || 0, maxCount),
        paths,
        properties: { key: p.key },
      });
    }
    try {
      layerRef.current.setGeometries(geometries);
    } catch {
      /* ignore */
    }
  }, [state, mode, visiblePlaces, maxCount]);

  // 展开全屏 / 退出全屏时让地图容器重新计算尺寸
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        mapRef.current?.resize?.();
      } catch {
        /* ignore */
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [expanded]);

  // 全屏状态按 Esc 退出
  useEffect(() => {
    if (!expanded) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  if (!tmapKey) {
    return (
      <div className="flex h-[320px] flex-col items-center justify-center gap-1.5 rounded-2xl bg-muted/40 px-6 text-center">
        <p className="text-sm text-muted-foreground">还没有配置腾讯地图 Key</p>
        <p className="text-xs text-muted-foreground/80">到「我的 → 照片足迹」填写后即可查看足迹地图</p>
      </div>
    );
  }

  return (
    <div
      className={
        expanded
          ? 'fixed inset-0 z-[45] flex flex-col bg-background p-4'
          : 'relative z-0'
      }
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm font-medium">足迹地图</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMode('china')}
            className={cn(
              'rounded-lg px-3 py-1 text-xs font-medium transition-colors',
              mode === 'china'
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-muted-foreground hover:text-foreground',
            )}
          >
            中国
          </button>
          <button
            type="button"
            onClick={() => setMode('world')}
            className={cn(
              'rounded-lg px-3 py-1 text-xs font-medium transition-colors',
              mode === 'world'
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-muted-foreground hover:text-foreground',
            )}
          >
            世界
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {expanded ? (
              <ArrowsPointingInIcon className="h-3.5 w-3.5" />
            ) : (
              <ArrowsPointingOutIcon className="h-3.5 w-3.5" />
            )}
            {expanded ? '退出全屏' : '全屏'}
          </button>
        </div>
      </div>

      <div
        className={`relative overflow-hidden rounded-2xl border border-border/60 bg-muted ${
          expanded ? 'min-h-0 flex-1' : 'h-[340px] sm:h-[420px]'
        }`}
      >
        <div ref={containerRef} className="h-full w-full" />
        {state === 'loading' && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/60 text-sm text-muted-foreground backdrop-blur-[2px]">
            地图加载中…
          </div>
        )}
        {state === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-background/80 px-6 text-center">
            <p className="text-sm text-destructive">{errorText || '地图加载失败'}</p>
            <p className="text-xs text-muted-foreground">请检查腾讯地图 Key 与域名白名单</p>
          </div>
        )}
        {state === 'ready' && visiblePlaces.length === 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-background/90 px-3 py-1 text-xs text-muted-foreground">
            {mode === 'china' ? '还没有国内城市足迹' : '还没有国外足迹'}
          </div>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-3 w-3 rounded-sm bg-primary/60" />
          已点亮 {visiblePlaces.length} 个{mode === 'china' ? '城市' : '国家'}
        </span>
        <span className="opacity-80">颜色越深表示照片越多</span>
      </div>
    </div>
  );
}
