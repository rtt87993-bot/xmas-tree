/**
 * 把当前画面导出成一张可以直接发出去的图片。
 *
 * 用户把自己的照片挂上树之后，最自然的下一步就是截图分享 —— 与其让他们
 * 用系统截图拍到一堆按钮，不如直接给一张干净的、带标题的成品图。
 */
import { composer, renderer } from './scene.js';
import { getClient } from './personal.js';

const TITLE = 'Merry Christmas';
const WATERMARK = ''; // 留空 = 成品图不带任何水印；想打自己品牌就填这里（会小字印在右下角）

/**
 * @returns {Promise<boolean>} 是否成功触发保存
 */
export async function saveImage() {
    const gl = renderer.domElement;

    // WebGL 默认会在合成后清空绘制缓冲，所以必须在同一个任务里先重绘再取像素
    composer.render();

    // 高 DPR 屏上 gl.width 可能是 4K 甚至更大，超大画布在部分设备上 toBlob 会失败
    const MAX_PIXELS = 16_000_000;
    const rawPixels = gl.width * gl.height;
    const shrink = rawPixels > MAX_PIXELS ? Math.sqrt(MAX_PIXELS / rawPixels) : 1;

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(gl.width * shrink));
    canvas.height = Math.max(1, Math.round(gl.height * shrink));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        console.warn('[tree] 拿不到 2D 上下文，无法导出');
        return false;
    }

    let blob = null;
    try {
        // 必须先重绘再取像素：WebGL 默认在合成后清空绘制缓冲
        composer.render();
        ctx.drawImage(gl, 0, 0, canvas.width, canvas.height);
        drawTitle(ctx, canvas.width, canvas.height);
        blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    } catch (err) {
        // 画布被跨域图片污染时会抛 SecurityError —— 到这里说明图源有问题
        console.error('[tree] 画布无法导出（多半是跨域图片污染）', err);
        return false;
    }
    if (!blob) return false;

    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const filename = `christmas-tree-${stamp}.png`;

    // 微信内置浏览器（WKWebView / X5）既不吃 a[download]，也不认 window.open(blob:)，
    // 点了就是没反应。唯一可靠的路是把图贴到页面上，让用户长按存进相册。
    if (needsLongPressSave()) {
        return showLongPressOverlay(url) ? 'overlay' : false;
    }

    const opened = clickDownload(url, filename);

    // 给浏览器一点时间读完 blob 再释放
    setTimeout(() => URL.revokeObjectURL(url), 10000);

    return opened ? 'saved' : false;
}

/** iOS 和微信里都不能靠「下载」，只能长按保存。 */
function needsLongPressSave() {
    return isIOS() || /MicroMessenger/i.test(navigator.userAgent);
}

/**
 * 全屏展示成品图，引导长按保存。
 * @returns {boolean} 是否成功把图贴出来
 */
function showLongPressOverlay(url) {
    const overlay = document.getElementById('save-overlay');
    const img = document.getElementById('save-preview');
    const closeBtn = document.getElementById('save-close');

    // 结构缺失时退回新标签页，聊胜于无
    if (!overlay || !img || !closeBtn) {
        window.open(url, '_blank');
        return true;
    }

    img.src = url;
    overlay.hidden = false;

    const cleanup = () => {
        overlay.hidden = true;
        img.removeAttribute('src');
        URL.revokeObjectURL(url);
        closeBtn.removeEventListener('click', cleanup);
        overlay.removeEventListener('click', onBackdrop);
    };
    const onBackdrop = (e) => {
        if (e.target === overlay) cleanup();
    };

    closeBtn.addEventListener('click', cleanup);
    overlay.addEventListener('click', onBackdrop);

    return true;
}

function clickDownload(url, filename) {
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    link.click();
    return true;
}

function isIOS() {
    // iPadOS 13 起 userAgent 伪装成 Mac，得靠触摸点数量再确认一次
    const ua = navigator.userAgent;
    return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function drawTitle(ctx, width, height) {
    const scale = width / 1600;

    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(252, 238, 167, 0.5)';
    ctx.shadowBlur = 40 * scale;

    const size = Math.round(52 * scale);
    ctx.font = `400 ${size}px Cinzel, "Times New Roman", serif`;
    ctx.letterSpacing = `${Math.round(6 * scale)}px`;

    const gradient = ctx.createLinearGradient(0, 60 * scale, 0, 60 * scale + size);
    gradient.addColorStop(0, '#ffffff');
    gradient.addColorStop(1, '#eebb66');
    ctx.fillStyle = gradient;
    ctx.fillText(getClient().title || TITLE, width / 2, (60 + 52) * scale);

    ctx.shadowBlur = 0;
    ctx.letterSpacing = '0px';
    ctx.font = `400 ${Math.round(14 * scale)}px ui-monospace, Menlo, monospace`;
    ctx.fillStyle = 'rgba(212, 175, 55, 0.35)';
    ctx.textAlign = 'right';
    ctx.fillText(WATERMARK, width - 28 * scale, height - 24 * scale);
}
