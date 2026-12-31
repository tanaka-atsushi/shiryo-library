// 使う機能だけの型
declare namespace chrome {
  type Listen<A extends unknown[]> = { addListener(fn: (...args: A) => void): void };
  namespace downloads {
    function download(o: { url: string; filename: string; conflictAction: 'overwrite'; saveAs: boolean }): Promise<number>;
    function search(o: { id: number }): Promise<{ state: 'in_progress' | 'interrupted' | 'complete'; error?: string }[]>;
    function erase(o: { id: number }): Promise<number[]>;
    function setUiOptions(o: { enabled: boolean }): Promise<void>;
    const onChanged: Listen<[]> & { removeListener(fn: () => void): void };
  }
  namespace tabs {
    type Tab = { id?: number; url?: string; title?: string; windowId: number; active?: boolean };
    function query(q: { active?: boolean; currentWindow?: boolean; url?: string }): Promise<Tab[]>;
    /** 呼び出したページのタブ */
    function getCurrent(): Promise<Tab>;
    function update(id: number, o: { active?: boolean; url?: string }): Promise<Tab | undefined>;
  }
  namespace action {
    const onClicked: Listen<[tabs.Tab]>;
  }
  namespace windows {
    function getCurrent(): Promise<{ id?: number }>;
    function update(id: number, o: { focused: boolean }): Promise<unknown>;
    function create(o: { url: string; type: 'popup'; width: number; height: number; left: number; top: number }): Promise<unknown>;
  }
  namespace scripting {
    function executeScript<A extends unknown[], R>(o: { target: { tabId: number }; world?: 'MAIN'; func: (...args: A) => R; args: A }): Promise<{ result?: R }[]>;
  }
  namespace sidePanel {
    function setPanelBehavior(o: { openPanelOnActionClick: boolean }): Promise<void>;
    function open(o: { windowId: number }): Promise<void>;
  }
  namespace storage {
    const local: {
      get(name: string): Promise<Record<string, unknown>>; set(values: Record<string, unknown>): Promise<void>;
      remove(name: string): Promise<void>; setAccessLevel(o: { accessLevel: 'TRUSTED_CONTEXTS' }): Promise<void>;
    };
  }
  namespace identity {
    function getAuthToken(o: { interactive: boolean }): Promise<{ token?: string }>;
    function removeCachedAuthToken(o: { token: string }): Promise<void>;
    function clearAllCachedAuthTokens(): Promise<void>;
  }
  namespace alarms {
    function get(name: string): Promise<{ name: string } | undefined>;
    function create(name: string, o: { periodInMinutes: number }): Promise<void>;
    const onAlarm: Listen<[{ name: string }]>;
  }
  namespace runtime {
    const onStartup: Listen<[]>;
    const onInstalled: Listen<[]>;
    function getURL(path: string): string;
    /** ページに入れたスクリプトとパネルをつなぐ。パネルが閉じると切れる */
    function connect(): { onDisconnect: Listen<[]> };
    const onConnect: Listen<[]>;
    function sendMessage(m: unknown): Promise<unknown>;
    const onMessage: Listen<[unknown]> & { removeListener(fn: (m: unknown) => void): void };
  }
}
