export type Locale = 'en' | 'zh-Hant' | 'ja';

export const LOCALE_ORDER: readonly Locale[] = ['en', 'zh-Hant', 'ja'];

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'EN',
  'zh-Hant': '繁中',
  ja: '日本語',
};

const STORAGE_KEY = 'bishoujo_anti_drone_locale';

export function resolveInitialLocale(): Locale {
  try {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('lang');
    if (q === 'en' || q === 'zh-Hant' || q === 'ja') return q;
    if (q === 'zh') return 'zh-Hant';

    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'zh-Hant' || saved === 'ja') return saved;
  } catch {
    // Ignore storage errors inside sandboxed iframes
  }
  return 'en';
}

export function saveLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Ignore storage errors inside sandboxed iframes
  }
}

export interface UiCopy {
  gameTitle: string;
  skip: string;
  play: string;
  demo: string;
  jammingOn: string;
  acquiring: string;
  tracking: string;
  wreckage: string;
  downed: string;
  paused: string;
  resume: string;
  restart: string;
  gameOver: string;
  retry: string;
  overheat: string;
  ewStatic: string;
  aimHint: string;
  fireHint: string;
  bandHint: string;
  hit: string;
}

export const UI_COPY: Record<Locale, UiCopy> = {
  en: {
    gameTitle: 'Bishoujo Anti-Drone',
    skip: 'Skip',
    play: 'PLAY',
    demo: 'DEMO',
    jammingOn: 'JAMMING ON',
    acquiring: 'ACQUIRING',
    tracking: 'TRACKING',
    wreckage: 'TARGET WRECKAGE',
    downed: 'DOWNED',
    paused: 'PAUSED',
    resume: 'RESUME',
    restart: 'RESTART',
    gameOver: 'BASE BREACHED',
    retry: 'RETRY',
    overheat: 'OVERHEAT',
    ewStatic: 'EW JAMMING',
    aimHint: 'AIM',
    fireHint: 'HOLD / SPACE',
    bandHint: '1·2·3 / WHEEL',
    hit: 'HIT!',
  },
  'zh-Hant': {
    gameTitle: '美少女反無人機',
    skip: '跳過',
    play: '出擊',
    demo: '演示',
    jammingOn: '干擾啟動',
    acquiring: '鎖定中',
    tracking: '追蹤鎖定',
    wreckage: '目標殘骸',
    downed: '擊落墜毀',
    paused: '暫停',
    resume: '繼續',
    restart: '重來',
    gameOver: '防線失守',
    retry: '再戰',
    overheat: '過熱冷卻',
    ewStatic: '電子干擾',
    aimHint: '瞄準',
    fireHint: '按住 / SPACE',
    bandHint: '1·2·3 / 滾輪',
    hit: '命中!',
  },
  ja: {
    gameTitle: '美少女アンチドローン',
    skip: 'スキップ',
    play: '出撃',
    demo: 'デモ',
    jammingOn: 'ジャミングON',
    acquiring: '捕捉中',
    tracking: '追尾ロック',
    wreckage: '撃墜残骸',
    downed: '撃墜確認',
    paused: '一時停止',
    resume: '再開',
    restart: 'やり直す',
    gameOver: '防衛線突破',
    retry: '再出撃',
    overheat: 'オーバーヒート',
    ewStatic: '妨害電波',
    aimHint: '照準',
    fireHint: '長押し / SPACE',
    bandHint: '1·2·3 / ホイール',
    hit: 'HIT!',
  },
};
