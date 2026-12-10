const { invoke } = window.__TAURI__.core;
const ipcRenderer = {
  invoke: (name, patch) => invoke(name === 'widget:get' ? 'get_state' : 'update_state', { patch }),
  on: (_name, callback) => window.addEventListener('widget:changed', event => callback(null, event.detail)),
  send: (name, value) => {
    const commands = { 'widget:settings': 'open_settings', 'widget:cycle': 'cycle_face', 'widget:face-changed': 'face_changed' };
    if (commands[name]) invoke(commands[name], { value }).catch(console.error);
  }
};
const contextBridge = { exposeInMainWorld: (key, value) => { window[key] = value; } };
contextBridge.exposeInMainWorld('desktopWidget', {
  get: () => ipcRenderer.invoke('widget:get'),
  update: patch => ipcRenderer.invoke('widget:update', patch),
  settings: () => ipcRenderer.send('widget:settings'),
  onChange: callback => ipcRenderer.on('widget:changed', (_event, state) => callback(state))
});
window.addEventListener('DOMContentLoaded', () => {
  const isOriginal = location.pathname.endsWith('/index.html');
  const isWidget = location.pathname.endsWith('/widget.html');
  if (isOriginal || isWidget) {
    let pointer = null;
    const root = document.documentElement;
    const drag = (phase, event) => invoke('drag_window', { phase, x: event.screenX, y: event.screenY }).catch(console.error);
    window.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest?.('button,a,input,select,textarea,[role="button"]')) return;
      event.preventDefault();
      // 기본 클릭 동작을 막아도 시계 화면이 키보드 입력을 받도록 한다.
      root.tabIndex = -1;
      root.focus({ preventScroll: true });
      pointer = event.pointerId;
      root.setPointerCapture(pointer);
      drag('start', event);
    }, true);
    window.addEventListener('pointermove', event => {
      if (event.pointerId === pointer) drag('move', event);
    }, true);
    const finish = event => {
      if (event.pointerId !== pointer) return;
      drag('end', event);
      const id = pointer; pointer = null;
      if (root.hasPointerCapture(id)) root.releasePointerCapture(id);
    };
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', finish, true);
    window.addEventListener('click', event => {
      if (event.target.closest?.('button,a,input,select,textarea,[role="button"]')) return;
      event.preventDefault(); event.stopImmediatePropagation();
    }, true);
    window.addEventListener('contextmenu', event => { event.preventDefault(); invoke('show_menu').catch(console.error); });
    const opacity = state => { document.body.style.opacity = state.opacity; };
    window.desktopWidget.onChange(opacity);
    window.desktopWidget.get().then(opacity);
  }
  let resizeQueue = Promise.resolve();
  if (isOriginal || isWidget) window.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || event.target?.closest?.('input,select,textarea,[contenteditable="true"]')) return;
    const key = ({ KeyL: 'l', KeyM: 'm', KeyS: 's' })[event.code] || event.key.toLowerCase();
    const preset = { l: 480, m: 360, s: 240 }[key];
    if (!preset && !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    // Capture before the web clock's Android-only face cycling handler.
    event.stopImmediatePropagation();
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      ipcRenderer.send('widget:cycle', event.key === 'ArrowRight' ? 1 : -1);
      return;
    }
    // 키를 길게 눌러도 이전 크기 변경이 저장된 뒤 다음 단계를 계산한다.
    resizeQueue = resizeQueue.then(async () => {
      if (preset) return window.desktopWidget.update({ width: preset, height: Math.round(preset / (2316 / 904)), lockAspect: true });
      const state = await window.desktopWidget.get();
      const width = Math.max(180, Math.min(1600, state.width + (event.key === 'ArrowUp' ? 10 : -10)));
      const ratio = state.lockAspect ? (2316 / 904) : state.width / state.height;
      return window.desktopWidget.update({ width, height: Math.max(60, Math.min(1000, Math.round(width / ratio))) });
    }).catch(console.error);
  }, true);
  if (!location.pathname.endsWith('/index.html')) return;
  const frameStyle = document.createElement('link');
  frameStyle.rel = 'stylesheet';
  frameStyle.href = new URL('../desktop/widget-frame.css', location.href).href;
  document.head.append(frameStyle);
  const stage = document.getElementById('stage');
  stage.classList.add('widget-frame');
  const style = document.createElement('style');
  style.textContent = `html,body,body.widget-bg{background:transparent!important}
    .stage.widget-frame{inset:7px;overflow:hidden}
    body.widget-fg .face,body.widget-fg .face *{color:var(--widget-fg)!important}
    body.widget-bg .face{background:var(--widget-bg)!important}`;
  document.head.append(style);
  document.addEventListener('deskclock:face-changed', event => ipcRenderer.send('widget:face-changed', event.detail));
  const render = state => {
    document.body.classList.toggle('widget-fg', !!state.foreground); document.body.classList.toggle('widget-bg', !!state.background);
    document.body.style.setProperty('--widget-fg', state.foreground); document.body.style.setProperty('--widget-bg', state.background);
    const face = state.faces.find(item => item.id === state.originalFace);
    document.documentElement.style.setProperty('--widget-border-color', face?.borderColor || '#438b69');
    document.dispatchEvent(new CustomEvent('deskclock:select-face', { detail: state.originalFace }));
  };
  ipcRenderer.on('widget:changed', (_event, state) => render(state));
  ipcRenderer.invoke('widget:get').then(render);
  // The frame stylesheet arrives after the web clock's initial fit.
  frameStyle.addEventListener('load', () => window.dispatchEvent(new Event('resize')));
});
