// 使う機能だけの型
declare namespace chrome {
  namespace tabs {
    function query(q: { active: boolean; currentWindow: boolean }): Promise<{ id?: number; url?: string; title?: string }[]>;
  }
  namespace scripting {
    function executeScript<A extends unknown[], R>(o: { target: { tabId: number }; func: (...args: A) => R; args: A }): Promise<{ result?: R }[]>;
  }
  namespace sidePanel {
    function setPanelBehavior(o: { openPanelOnActionClick: boolean }): Promise<void>;
  }
}
