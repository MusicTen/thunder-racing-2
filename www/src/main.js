import { Storage } from './storage.js';
import { AudioManager } from './audio.js';
import { Game } from './game.js';
import { RaceRoom } from './room.js';
import { UI } from './ui.js';
import { preloadCarModels } from './model-assets.js';

function fatal(message) {
  const boot = document.getElementById('boot');
  if (!boot) return;
  boot.classList.remove('gone');
  boot.innerHTML = `
    <div style="max-width:360px;text-align:center;padding:24px">
      <div style="font-size:42px;margin-bottom:10px">⚠️</div>
      <strong style="display:block;font-size:16px;margin-bottom:8px">无法启动游戏</strong>
      <p style="color:#8fa3bf;font-size:12px;line-height:1.6">${message}</p>
    </div>`;
}

async function boot() {
  const canvas = document.getElementById('scene');
  if (!canvas) return fatal('找不到渲染画布。');

  const storage = new Storage();
  const audio = new AudioManager();
  audio.applySettings(storage.settings.sfx, storage.settings.music);
  audio.setVolume(storage.settings.volume ?? 0.85);

  let game;
  try {
    game = new Game(canvas, storage, audio);
  } catch (err) {
    console.error(err);
    return fatal('你的浏览器可能不支持 WebGL。请使用较新的 Chrome / Safari / Edge 打开，或在系统设置中开启硬件加速。<br><br><code style="font-size:10px;color:#ff9a9a">' + String(err.message || err) + '</code>');
  }

  const ui = new UI(storage, audio);
  game.ui = ui;
  ui.setGame(game);
  game.room = new RaceRoom(game,ui);
  game.applySettings();
  game.start();

  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // Unlock audio and start menu music on the first gesture.
  window.addEventListener('pointerdown', () => {
    audio.ensure();
    if (game.state === 'menu') audio.setMode('menu');
  }, { once: true, passive: true });

  // Try to lock orientation once the user interacts (required by some browsers).
  const lockLandscape = () => {
    try {
      if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(() => {});
      }
    } catch { /* ignore */ }
    window.removeEventListener('pointerdown', lockLandscape);
  };
  window.addEventListener('pointerdown', lockLandscape, { passive: true });

  // PWA install prompt
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    ui.setInstallPrompt(async () => {
      try {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
      } catch { /* ignore */ }
      deferredPrompt = null;
      ui.setInstallPrompt(null);
    });
  });
  window.addEventListener('appinstalled', () => {
    ui.setInstallPrompt(null);
    ui.toast('已安装到桌面', 'info');
  });

  // Load the optional Kenney car models in the background. The procedural
  // models are used until they are ready (and forever if loading fails).
  preloadCarModels().then((ok) => {
    if (!ok) return;
    game.refreshCarModels();
    window.dispatchEvent(new CustomEvent('thunder-models-ready'));
  });

  // expose for debugging
  window.__game = game;
  window.__ui = ui;
  window.__storage = storage;

  // Hide boot screen after the first rendered frames.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      setTimeout(() => {
        document.getElementById('boot')?.classList.add('gone');
      }, 350);
    });
  });
}

boot().catch((err) => {
  console.error(err);
  fatal(String(err?.message || err));
});
