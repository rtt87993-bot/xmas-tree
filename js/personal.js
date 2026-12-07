/**
 * 客户专属配置。
 *
 * 链接带 ?c=<编号> 时，从 ./clients/<编号>/data.json 读取标题、祝福语和照片清单。
 * 不带宽参数时完全保持原样（默认模板），所以老链接不会坏。
 *
 * 设计上刻意不复制整站：vendor 有 20 MB，每单复制一份仓库会被撑爆。
 */

const DEFAULTS = {
    title: 'Merry Christmas',
    subtitle: '',
    photos: [],
    base: './images/',
};

let client = { ...DEFAULTS };

/** 供 photos.js / capture.js 取当前客户配置。 */
export function getClient() {
    return client;
}

/**
 * 读取并套用客户配置。
 * 任何失败都必须安静地退回默认值 —— 配置挂了不能连累树不显示。
 */
export async function initPersonal() {
    const code = new URLSearchParams(location.search).get('c');
    // 只允许安全字符，挡住 ../ 之类的路径穿越
    if (!code || !/^[a-z0-9_-]{1,40}$/i.test(code)) return client;

    const base = `./clients/${code}/`;
    try {
        const ctrl = new AbortController();
        // 本地请求通常几十毫秒；万一文件不存在也别把首屏卡死
        const timer = setTimeout(() => ctrl.abort(), 3000);
        const res = await fetch(base + 'data.json', { cache: 'no-cache', signal: ctrl.signal });
        clearTimeout(timer);
        if (!res.ok) return client;
        const data = await res.json();
        client = { ...DEFAULTS, ...data, base };
    } catch {
        return client;
    }

    applyToPage(client);
    return client;
}

function applyToPage(c) {
    if (c.title) {
        document.title = c.title;
        const h1 = document.querySelector('#ui-layer h1');
        if (h1) h1.textContent = c.title;
        const og = document.querySelector('meta[property="og:title"]');
        if (og) og.setAttribute('content', c.title);
    }

    if (c.subtitle) {
        const sub = document.getElementById('subtitle');
        if (sub) {
            sub.textContent = c.subtitle;
            sub.hidden = false;
        }
    }
}
