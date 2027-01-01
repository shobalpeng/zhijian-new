/**
 * 构建期注入的应用版本号（见 vite.config.ts 的 resolveAppVersion）。
 * 这样 Docker 镜像里的版本跟着发布 tag 走，不用手改代码。
 */
declare const __APP_VERSION__: string;

const raw = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
export const APP_VERSION = raw.replace(/^v/i, '') || 'dev';
/** 开发 / 无 tag 构建显示「开发版」，正常发版显示 v1.2.1 */
export const APP_VERSION_LABEL = /^(dev|latest|main|master)$/i.test(APP_VERSION)
  ? '开发版'
  : `v${APP_VERSION}`;
