const pendingScripts = new Map<string, Promise<void>>();

const loadScript = (url: string, id: string): Promise<void> => {
  const pending = pendingScripts.get(id);
  if (pending) return pending;
  if (document.getElementById(id)) return Promise.resolve();
  const task = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.id = id;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error('即时编辑器资源加载失败，请重试'));
    };
    document.head.appendChild(script);
  }).finally(() => pendingScripts.delete(id));
  pendingScripts.set(id, task);
  return task;
};

// 使用 Vite 输出的本地资源，提前加载以接管 Vditor 的 CDN 和同步 XHR 加载流程。
export const loadVditorAssets = async () => {
  const base = '/vditor';
  const luteUrl = `${base}/dist/js/lute/lute.min.js`;
  await Promise.all([
    loadScript(luteUrl, 'vditorLuteScript'),
    loadScript(`${base}/dist/js/i18n/zh_CN.js`, 'vditorI18nScriptzh_CN'),
    loadScript(`${base}/dist/js/icons/ant.js`, 'vditorIconScript'),
  ]);
  return luteUrl;
};
