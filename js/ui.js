/**
 * 界面：加载遮罩、按钮、模式切换、首次引导、保存图片、快捷键、状态条。
 *
 * 手机上没有键盘，所以形态切换一律走屏幕按钮（#action-bar）；
 * 键盘 T/S 只是桌面端的额外便利，不再作为唯一入口。
 */
import { STATE } from './config.js';
import { handleImageUpload } from './photos.js';
import { saveImage } from './capture.js';
import { isDemoMode } from './demo.js';
import { particleSystem } from './particle.js';
import { startGestures, stopGestures, isGestureRunning } from './gestures.js';

const SEEN_KEY = 'grand-luxury-tree:onboarded';

let statusEl = null;
let debugEl = null;
let onboardingEl = null;
let modeBtn = null;
let actionBar = null;

export function initUI() {
    statusEl = document.getElementById('status-info');
    debugEl = document.getElementById('debug-info');
    onboardingEl = document.getElementById('onboarding');
    modeBtn = document.getElementById('mode-btn');
    actionBar = document.getElementById('action-bar');

    document.getElementById('file-input').addEventListener('change', handleImageUpload);
    document.getElementById('folder-input').addEventListener('change', handleImageUpload);
    document.getElementById('save-btn').addEventListener('click', onSave);
    document.getElementById('help-btn').addEventListener('click', () => toggleOnboarding(true));
    document.getElementById('onboarding-close').addEventListener('click', () => toggleOnboarding(false));

    modeBtn.addEventListener('click', onModeToggle);

    // 事件委托：以后加按钮不用再改这里
    actionBar.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-mode]');
        if (btn) setMode(btn.dataset.mode);
    });

    window.addEventListener('keydown', onKeyDown);
    syncModeButtons();

    if (!isDemoMode() && !hasSeenOnboarding()) toggleOnboarding(true);
}

/* ---------- 形态切换 ---------- */

function setMode(mode) {
    if (mode === 'FOCUS') {
        const photos = particleSystem.filter((p) => p.type === 'PHOTO');
        if (!photos.length) {
            setStatus('还没有照片，先选几张');
            return;
        }
        STATE.mode = 'FOCUS';
        STATE.focusTarget = photos[Math.floor(Math.random() * photos.length)].mesh;
    } else {
        STATE.mode = mode;
        STATE.focusTarget = null;
    }
    syncModeButtons();
}

function syncModeButtons() {
    if (!actionBar) return;
    for (const btn of actionBar.querySelectorAll('button[data-mode]')) {
        btn.classList.toggle('is-active', btn.dataset.mode === STATE.mode);
    }
}

/* ---------- 手势开关 ---------- */

async function onModeToggle() {
    if (isGestureRunning()) {
        stopGestures();
        modeBtn.textContent = '✋ 手势模式';
        modeBtn.classList.remove('is-on');
        return;
    }

    modeBtn.textContent = '开启中…';
    modeBtn.disabled = true;

    const ok = await startGestures();

    modeBtn.disabled = false;
    modeBtn.textContent = ok ? '关闭手势' : '✋ 手势模式';
    modeBtn.classList.toggle('is-on', ok);
}

/* ---------- 首次引导 ---------- */

function hasSeenOnboarding() {
    // 隐私模式下 localStorage 会直接抛异常，读不到就当没看过，无伤大雅
    try {
        return localStorage.getItem(SEEN_KEY) === '1';
    } catch {
        return false;
    }
}

function toggleOnboarding(show) {
    if (!onboardingEl) return;
    onboardingEl.hidden = !show;

    if (show) return;
    try {
        localStorage.setItem(SEEN_KEY, '1');
    } catch {
        // 存不下就算了，下次再弹一遍也不是什么大问题
    }
}

/* ---------- 保存图片 ---------- */

async function onSave(e) {
    const btn = e.currentTarget;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = '保存中…';

    let ok = false;
    try {
        ok = await saveImage();
    } catch (err) {
        console.error('[tree] 保存图片失败', err);
    }

    btn.textContent = ok ? '已保存' : '保存失败';

    setTimeout(() => {
        btn.textContent = label;
        btn.disabled = false;
    }, 1600);
}

/* ---------- 快捷键（桌面端可选，不是唯一入口） ---------- */

function onKeyDown(e) {
    // 在输入框里打字时不触发快捷键
    if (e.target instanceof HTMLInputElement) return;
    // 放过一切组合键：Cmd/Ctrl+S 是「保存网页」，不该把树炸开
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // 演示模式接管了形态切换，按键掺和进来只会打架
    if (isDemoMode()) return;

    if (e.key === 'Escape') {
        toggleOnboarding(false);
        return;
    }

    switch (e.key.toLowerCase()) {
        case 'h':
            // 隐藏全部 UI，方便截图 / 录屏当壁纸
            document.body.classList.toggle('ui-hidden-all');
            break;
        case 'd':
            document.body.classList.toggle('debug-visible');
            break;
        case 't':
            setMode('TREE');
            break;
        case 's':
            setMode('SCATTER');
            break;
    }
}

/* ---------- 状态显示 ---------- */

/** 面向用户的一行提示。 */
export function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
}

/** 手势原始数值，只有按过 D 才可见。 */
export function setDebug(text) {
    if (debugEl) debugEl.textContent = text;
}

export function hideLoader() {
    const loader = document.getElementById('loader');
    if (!loader) return;
    loader.style.opacity = '0';
    setTimeout(() => loader.remove(), 800);
}
