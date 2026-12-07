/**
 * MediaPipe 手势识别（按需开启）。
 *
 * 默认不启动：客户只是想看棵树，一进门就被要求授权摄像头会直接劝退。
 * 由右上角「手势模式」按钮显式调用 startGestures()，关掉时 stopGestures()
 * 会真正释放摄像头（指示灯熄灭），而不是只隐藏预览框。
 *
 * 设计前提：这一整块都是「锦上添花」。模型失败、拒绝授权、没有摄像头，
 * 都只影响手势，键盘/按钮模式照常可用。
 */
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { CONFIG, STATE } from './config.js';
import { particleSystem } from './particle.js';
import { setStatus, setDebug, showToast } from './ui.js';

const WASM_PATH = './vendor/mediapipe/wasm';
const MODEL_PATH = './vendor/models/hand_landmarker.task';

const MODE_LABEL = {
    TREE: '握拳 · 聚成树',
    SCATTER: '张开 · 星云',
    FOCUS: '捏合 · 看照片',
};

// 连续出错多少帧才提示用户（偶发单帧失败不值得打扰）
const ERROR_LIMIT = 30;

let handLandmarker = null;
let stream = null;
let video = null;
let lastVideoTime = -1;
let consecutiveErrors = 0;
let running = false;

export function isGestureRunning() {
    return running;
}

/** 给任何可能永远不 resolve 的 Promise 加个上限，否则按钮会永远卡在「开启中…」。 */
function withTimeout(promise, ms, label) {
    return Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error(label + '超过 ' + ms / 1000 + 's')), ms)),
    ]);
}

let tickTimer = null;

/** 加载期间每秒刷新一次「已等待 Ns」，否则用户分不清是在下载还是卡死。 */
function startTick(label) {
    stopTick();
    const t0 = performance.now();
    const paint = () => {
        const s = Math.round((performance.now() - t0) / 1000);
        setStatus(`${label}（已等待 ${s}s）`);
    };
    paint();
    tickTimer = setInterval(paint, 1000);
}

function stopTick() {
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
}

/** 首次调用会下载并初始化模型；之后复用。 */
async function ensureModel() {
    if (handLandmarker) return { ok: true };

    try {
        // 首次要下 8MB 左右，先把预期讲清楚，免得用户以为卡死了
        showToast('首次加载手势模型约 8MB，建议连 WiFi，大约需 1 分钟', 6000);

        startTick('正在加载手势引擎');
        const vision = await withTimeout(FilesetResolver.forVisionTasks(WASM_PATH), 60000, '手势引擎');

        // 模型 7.8MB（gzip 后 5.9MB），国内移动网络下 40–90 秒很常见，
        // 原来的 40 秒上限会把「慢」误判成「坏」
        startTick('正在加载手势模型 · 首次约 8MB');
        try {
            handLandmarker = await withTimeout(createLandmarker(vision, 'GPU'), 120000, 'GPU 模式');
        } catch (gpuErr) {
            // 移动端 GPU delegate 失败很常见（驱动/WebGL2 限制），回退 CPU
            console.warn('[tree] GPU 模式失败，回退 CPU', gpuErr);
            startTick('GPU 不可用，改用 CPU 加载');
            handLandmarker = await withTimeout(createLandmarker(vision, 'CPU'), 60000, 'CPU 模式');
        }

        stopTick();
        return { ok: true };
    } catch (err) {
        stopTick();
        console.warn('[tree] 手势模型加载失败', err);
        return { ok: false, reason: '模型加载失败：' + (err?.message || '未知错误') };
    }
}

function createLandmarker(vision, delegate) {
    return HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_PATH, delegate },
        runningMode: 'VIDEO',
        numHands: 1,
    });
}

/** @returns {Promise<{ok: boolean, reason?: string}>} */
export async function startGestures() {
    if (running) return { ok: true };

    video = document.getElementById('webcam');
    const wrapper = document.getElementById('webcam-wrapper');

    // 先把预览框露出来，否则状态文字被 display:none 遮住，
    // 用户只看到按钮卡在「开启中…」，不知道到底在等什么
    if (wrapper) wrapper.style.display = 'block';

    const model = await ensureModel();
    if (!model.ok) {
        hideWrapper();
        return { ok: false, reason: model.reason };
    }

    if (!navigator.mediaDevices?.getUserMedia) {
        hideWrapper();
        return { ok: false, reason: '这个浏览器不支持摄像头' };
    }

    setStatus('等待摄像头授权…');
    try {
        stream = await withTimeout(
            navigator.mediaDevices.getUserMedia({
                video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
            }),
            30000,
            '摄像头授权'
        );
    } catch (err) {
        console.warn('[tree] 摄像头不可用', err);
        hideWrapper();
        const name = err?.name || '';
        const reason =
            name === 'NotAllowedError'
                ? '摄像头被拒绝：在浏览器设置里允许本页面使用摄像头'
                : name === 'NotFoundError'
                  ? '没找到摄像头设备'
                  : '摄像头打开失败：' + (err?.message || name || '未知错误');
        return { ok: false, reason };
    }

    video.srcObject = stream;
    // 某些浏览器（尤其 iOS）不会自动播，必须显式调用，否则永远没有 loadeddata
    video.play().catch(() => {});

    // 最多等 6 秒首帧；等不到也继续，predictWebcam 会在 currentTime 变化后才真正开始
    await Promise.race([
        new Promise((resolve) => {
            if (video.readyState >= 2) return resolve();
            video.addEventListener('loadeddata', resolve, { once: true });
        }),
        new Promise((resolve) => setTimeout(resolve, 6000)),
    ]);

    running = true;
    lastVideoTime = -1;
    consecutiveErrors = 0;
    setStatus('摄像头已开启，伸手试试');
    predictWebcam();

    return { ok: true };
}

/** 关掉手势并释放摄像头。 */
export function stopGestures() {
    running = false;

    if (stream) {
        for (const track of stream.getTracks()) track.stop();
        stream = null;
    }
    if (video) {
        video.srcObject = null;
    }

    hideWrapper();

    STATE.hand.detected = false;
    setStatus('按键模式');
}

function hideWrapper() {
    const wrapper = document.getElementById('webcam-wrapper');
    if (wrapper) wrapper.style.display = 'none';
}

function predictWebcam() {
    if (!running) return;

    // rAF 必须排在最前：一旦 detectForVideo 抛错，循环就再也排不上队
    requestAnimationFrame(predictWebcam);

    if (!handLandmarker || !video || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;

    try {
        processGestures(handLandmarker.detectForVideo(video, performance.now()));
    } catch (err) {
        // 偶发一帧失败无所谓，下一帧再来；连续失败才值得提醒
        if (++consecutiveErrors === ERROR_LIMIT) {
            console.warn(`[tree] 手势识别连续 ${ERROR_LIMIT} 帧出错，已降级`, err);
            setStatus('手势识别异常，用按钮也行');
        }
        return;
    }

    consecutiveErrors = 0;
}

/**
 * 用「相对比例」而非绝对像素距离判定手势，
 * 这样手离摄像头远近不同也能稳定识别。
 */
function processGestures(result) {
    if (!result.landmarks?.length) {
        STATE.hand.detected = false;
        setStatus('未检测到手');
        setDebug('—');
        return;
    }

    const lm = result.landmarks[0];
    const wrist = lm[0];
    const middleMCP = lm[9]; // 中指指根

    // 以「手腕→中指指根」为基准长度，抵消远近带来的尺度差异。
    const handSize = Math.hypot(middleMCP.x - wrist.x, middleMCP.y - wrist.y);
    if (handSize < CONFIG.gestures.minHandSize) {
        STATE.hand.detected = false;
        return;
    }

    STATE.hand.detected = true;

    // 取负号做镜像：预览画面用 CSS scaleX(-1) 翻转过（照镜子的直觉）
    STATE.hand.x = -(middleMCP.x - 0.5) * 2;
    STATE.hand.y = (middleMCP.y - 0.5) * 2;

    const tips = [lm[8], lm[12], lm[16], lm[20]];
    const avgTipDist =
        tips.reduce((sum, t) => sum + Math.hypot(t.x - wrist.x, t.y - wrist.y), 0) / tips.length;

    const extensionRatio = avgTipDist / handSize;
    const pinchRatio = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y) / handSize;

    setDebug(
        `size ${handSize.toFixed(3)} · ext ${extensionRatio.toFixed(2)} · pinch ${pinchRatio.toFixed(2)}`
    );

    const g = CONFIG.gestures;

    // 先判握拳：否则大拇指贴近食指时会被误判成「捏合」
    if (extensionRatio < g.fistExtensionRatio) {
        STATE.mode = 'TREE';
        STATE.focusTarget = null;
    } else if (pinchRatio < g.pinchRatio) {
        if (STATE.mode !== 'FOCUS') {
            STATE.mode = 'FOCUS';
            const photos = particleSystem.filter((p) => p.type === 'PHOTO');
            STATE.focusTarget = photos.length
                ? photos[Math.floor(Math.random() * photos.length)].mesh
                : null;
        }
    } else if (extensionRatio > g.openExtensionRatio) {
        STATE.mode = 'SCATTER';
        STATE.focusTarget = null;
    }

    setStatus(MODE_LABEL[STATE.mode] ?? STATE.mode);
}
