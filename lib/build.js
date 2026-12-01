import { APP_VERSION } from './version';
/* Identitas build: berubah tiap deploy (commit) walau versi sama → memicu pembaruan service worker */
export const BUILD_ID = (process.env.VERCEL_GIT_COMMIT_SHA || process.env.BUILD_ID || '').slice(0, 12) || `v${APP_VERSION}`;
export { APP_VERSION };
