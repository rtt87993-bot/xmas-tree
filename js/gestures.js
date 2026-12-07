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
import { setStatus, setDebug } from './ui.js';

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

/** 首次调用会下载并初始化模型；之后复用。 */
async function ensureModel() {
    if (handLandmarker) return true;

    try {
        const vision = await FilesetResolver.forVisionTasks(WASM_PATH);
        handLandmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' },
            runningMode: 'VIDEO',
            numHands: 1,
        });
        return true;
    } catch (err) {
        console.warn('[tree] 手势模型加载失败', err);
        return false;
    }
}

/** @returns {Promise<boolean>} 手势是否成功启用 */
export async function startGestures() {
    if (running) return true;

    video = document.getElementById('webcam');
    const wrapper = document.getElementById('webcam-wrapper');

    setStatus('正在加载手势模型…');
    const ok = await ensureModel();
    if (!ok) {
        setStatus('手势模型加载失败，用按钮也行');
        return false;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('这个浏览器不支持摄像头，用按钮也行');
        return false;
    }

    try {
        stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
        });
    } catch (err) {
        console.warn('[tree] 摄像头不可用', err);
        setStatus('摄像头没打开，用按钮也行');
        return false;
    }

    video.srcObject = stream;
    if (wrapper) wrapper.style.display = 'block';

    // 等真正的视频帧就绪，否则第一帧 detectForVideo 会抛
    await new Promise((resolve) => {
        if (video.readyState >= 2) return resolve();
        video.addEventListener('loadeddata', resolve, { once: true });
    });

    running = true;
    lastVideoTime = -1;
    consecutiveErrors = 0;
    setStatus('摄像头已开启，伸手试试');
    predictWebcam();

    return true;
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

    const wrapper = document.getElementById('webcam-wrapper');
    if (wrapper) wrapper.style.display = 'none';

    STATE.hand.detected = false;
    setStatus('按键模式');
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
