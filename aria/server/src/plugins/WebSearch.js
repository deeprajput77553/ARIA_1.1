// src/plugins/WebSearch.js
// Reliable parallel network web search plugin:
// - DuckDuckGo HTML for web links (block-paired titles + snippets, HTML entity decoding)
// - Bing Images (fast, clean image results)
// - DuckDuckGo VQD JSON for videos (and image fallback)
// Returns success:false cleanly whenever no results can be retrieved.

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function decodeHtmlEntities(str = '') {
    return String(str)
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
        .replace(/&#(\d+);/g, (_, n) => {
            const code = parseInt(n, 10);
            return Number.isFinite(code) ? String.fromCharCode(code) : '';
        })
        .replace(/\s+/g, ' ')
        .trim();
}

function stripTags(html = '') {
    return decodeHtmlEntities(String(html).replace(/<[^>]*>/g, ' '));
}

async function fetchWithTimeout(url, options = {}, timeout = 12_000) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeout);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(id);
    }
}

function unwrapDdgHref(rawHref = '') {
    let href = decodeHtmlEntities(rawHref);
    if (href.includes('uddg=')) {
        try {
            const parsed = new URL(href.startsWith('//') ? `https:${href}` : href);
            const target = parsed.searchParams.get('uddg');
            if (target) href = target;
        } catch {
            const part = href.split('uddg=')[1]?.split('&')[0];
            if (part) {
                try { href = decodeURIComponent(part); } catch {}
            }
        }
    }
    return href;
}

// Fast Bing Images scraper (safeSearch respected)
async function searchBingImages(query, page = 1, safe = false) {
    const headers = {
        'User-Agent': DEFAULT_UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Cookie': `SRCHHPGUSR=ADLT=${safe ? 'DEMOTE' : 'OFF'}`,
    };
    const first = (page - 1) * 30 + 1;
    const url = `https://www.bing.com/images/search?q=${encodeURIComponent(query)}&safeSearch=${safe ? 'moderate' : 'off'}&first=${first}`;
    try {
        console.log(`[Plugin: WebSearch] Fetching Bing Images: "${query}" (page ${page}, first=${first})`);
        const res = await fetchWithTimeout(url, { headers }, 8_000);
        if (!res.ok) return [];
        const html = await res.text();
        const results = [];
        const regex = /m="(\{[^"]+\})"/g;
        let match;
        while ((match = regex.exec(html)) !== null && results.length < 8) {
            try {
                const jsonStr = match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&');
                const m = JSON.parse(jsonStr);
                if (m?.murl && /^https?:\/\//i.test(m.murl)) {
                    results.push({
                        title: stripTags(m.t || query),
                        image: m.murl,
                        thumbnail: m.turl || m.murl,
                        url: m.purl || m.murl,
                    });
                }
            } catch {}
        }
        return results;
    } catch (e) {
        console.warn(`[Plugin: WebSearch] Bing Images failed: ${e.message}`);
        return [];
    }
}

// DuckDuckGo HTML web links (block-paired so snippets stay aligned with links)
async function searchDdgWebLinks(query, page = 1, safe = false) {
    const headers = {
        'User-Agent': DEFAULT_UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
    };
    if (!safe) headers['Cookie'] = 'p=-2';

    const params = new URLSearchParams({ q: query });
    if (!safe) params.set('kp', '-2');
    if (page > 1) {
        const start = String((page - 1) * 30);
        params.set('s', start);
        params.set('dc', start);
    }

    const webUrl = `https://html.duckduckgo.com/html/?${params.toString()}`;
    const res = await fetchWithTimeout(webUrl, { headers }, 12_000);
    if (!res.ok) throw new Error(`DuckDuckGo HTTP ${res.status}`);
    const html = await res.text();

    const blocks = html.match(/<div[^>]+class="[^"]*\bresult\b[^"]*"[\s\S]*?(?=<div[^>]+class="[^"]*\bresult\b|$)/g) || [];
    const webLinks = [];

    for (const block of blocks) {
        if (webLinks.length >= 10) break;
        const aMatch = block.match(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
        if (!aMatch) continue;
        const href = unwrapDdgHref(aMatch[1]);
        if (!/^https?:\/\//i.test(href) || href.includes('duckduckgo.com/y.js')) continue;

        const snipMatch = block.match(/<(?:a|div)[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div)>/);
        const title = stripTags(aMatch[2]);
        const snippet = snipMatch ? stripTags(snipMatch[1]) : '';
        if (title && !webLinks.some(l => l.url === href)) {
            webLinks.push({ title, url: href, snippet });
        }
    }

    // Fallback flat extraction if block structure differs
    if (webLinks.length === 0) {
        const linkRegex = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
        let match;
        while ((match = linkRegex.exec(html)) !== null && webLinks.length < 10) {
            const href = unwrapDdgHref(match[1]);
            if (!/^https?:\/\//i.test(href) || href.includes('duckduckgo.com/y.js')) continue;
            const title = stripTags(match[2]);
            if (title && !webLinks.some(l => l.url === href)) {
                webLinks.push({ title, url: href, snippet: '' });
            }
        }
    }

    return webLinks;
}

// DuckDuckGo VQD token for videos (and image fallback when Bing returns none)
async function searchDdgMedia(query, page = 1, safe = false, needImages = false) {
    const headers = {
        'User-Agent': DEFAULT_UA,
        'Accept-Language': 'en-US,en;q=0.9',
    };
    if (!safe) headers['Cookie'] = 'p=-2';

    const images = [];
    const videos = [];

    const tokenUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}${safe ? '' : '&kp=-2'}`;
    const res = await fetchWithTimeout(tokenUrl, { headers }, 10_000);
    if (!res.ok) return { images, videos };
    const html = await res.text();
    const vqdMatch = html.match(/vqd=(?:'|")?([\d-]+)(?:'|")?/);
    if (!vqdMatch?.[1]) return { images, videos };
    const vqd = vqdMatch[1];

    const tasks = [];

    if (needImages) {
        tasks.push((async () => {
            try {
                const batch = Math.floor(((page - 1) * 8) / 100);
                const sliceStart = ((page - 1) * 8) % 100;
                const imgUrl = `https://duckduckgo.com/i.js?q=${encodeURIComponent(query)}&vqd=${vqd}&o=json&s=${batch * 100}${safe ? '' : '&kp=-2'}`;
                const imgRes = await fetchWithTimeout(imgUrl, { headers: { ...headers, Accept: 'application/json' } }, 8_000);
                if (!imgRes.ok) return;
                const imgJson = await imgRes.json();
                for (const r of (imgJson.results || []).slice(sliceStart, sliceStart + 8)) {
                    images.push({
                        title: stripTags(r.title || query),
                        image: r.image,
                        thumbnail: r.thumbnail || r.image,
                        url: r.url || r.image,
                    });
                }
            } catch (err) {
                console.warn(`[Plugin: WebSearch] DDG Images failed: ${err.message}`);
            }
        })());
    }

    tasks.push((async () => {
        try {
            const batch = Math.floor(((page - 1) * 5) / 100);
            const sliceStart = ((page - 1) * 5) % 100;
            const videoUrl = `https://duckduckgo.com/v.js?q=${encodeURIComponent(query)}&vqd=${vqd}&o=json&s=${batch * 100}${safe ? '' : '&kp=-2'}`;
            const videoRes = await fetchWithTimeout(videoUrl, { headers: { ...headers, Accept: 'application/json' } }, 8_000);
            if (!videoRes.ok) return;
            const videoJson = await videoRes.json();
            for (const r of (videoJson.results || []).slice(sliceStart, sliceStart + 5)) {
                videos.push({
                    title: stripTags(r.title || 'Video'),
                    description: stripTags(r.description || ''),
                    url: r.content || r.url,
                    thumbnail: r.images?.large || r.image || '',
                    duration: r.duration || '',
                });
            }
        } catch (err) {
            console.warn(`[Plugin: WebSearch] DDG Videos failed: ${err.message}`);
        }
    })());

    await Promise.allSettled(tasks);
    return { images, videos };
}

export default {
    name: 'websearch',
    description: 'Searches the web in parallel (DuckDuckGo web/videos + Bing Images) for links, images, and videos. Params: { query: string, page?: number, safe?: boolean }',
    schema: {
        query: { type: 'string', required: true, description: 'Search query or topic' },
        page: { type: 'number', required: false, description: 'Page number (default: 1)' },
        safe: { type: 'boolean', required: false, description: 'Enable SafeSearch (default: false)' },
    },
    async execute(params) {
        const query = String(params?.query || params?.topic || '').trim();
        const page = Math.max(1, parseInt(params?.page, 10) || 1);
        const safe = params?.safe === undefined ? false : Boolean(params.safe);
        if (!query) {
            return JSON.stringify({ type: 'websearch', success: false, error: 'No query provided for search.' });
        }

        console.log(`[Plugin: WebSearch] Searching "${query}" (SafeSearch: ${safe ? 'ON' : 'OFF'}, Page: ${page})`);

        const errors = [];
        const [webSettled, bingImgSettled] = await Promise.allSettled([
            searchDdgWebLinks(query, page, safe),
            searchBingImages(query, page, safe),
        ]);

        const webLinks = webSettled.status === 'fulfilled' ? webSettled.value : [];
        if (webSettled.status === 'rejected') {
            errors.push(`DuckDuckGo web: ${webSettled.reason?.message || 'failed'}`);
            console.warn(`[Plugin: WebSearch] DuckDuckGo web failed: ${webSettled.reason?.message}`);
        }

        let images = bingImgSettled.status === 'fulfilled' ? bingImgSettled.value : [];
        let videos = [];

        try {
            const media = await searchDdgMedia(query, page, safe, images.length === 0);
            if (images.length === 0 && media.images.length > 0) images = media.images;
            videos = media.videos;
        } catch (err) {
            errors.push(`DuckDuckGo media: ${err.message}`);
            console.warn(`[Plugin: WebSearch] DuckDuckGo media failed: ${err.message}`);
        }

        const hasAny = webLinks.length > 0 || images.length > 0 || videos.length > 0;
        if (!hasAny) {
            return JSON.stringify({
                type: 'websearch',
                success: false,
                query,
                page,
                source: 'DuckDuckGo',
                webLinks: [],
                images: [],
                videos: [],
                error: errors.length
                    ? `Web search returned no results (${errors.join(' | ')}).`
                    : `No web, image, or video results found for "${query}".`,
            }, null, 2);
        }

        const sources = [];
        if (webLinks.length > 0 || videos.length > 0) sources.push('DuckDuckGo');
        if (images.length > 0 && bingImgSettled.status === 'fulfilled' && bingImgSettled.value.length > 0) sources.push('Bing Images');
        const source = sources.length > 0 ? sources.join(' + ') : 'DuckDuckGo';

        let md = `## Search Results for "${query}" (via ${source}, Page ${page})\n\n`;
        if (webLinks.length > 0) {
            md += `### Web Links\n`;
            webLinks.forEach((link, idx) => {
                const snip = link.snippet ? ` — ${link.snippet}` : '';
                md += `${idx + 1}. **[${link.title}](${link.url})**${snip}\n`;
            });
            md += '\n';
        } else {
            md += `*No web links returned.*\n\n`;
        }
        if (images.length > 0) {
            md += `### Images (${images.length})\n`;
            images.forEach((img) => {
                md += `- **[${img.title}](${img.url})**\n  ![${img.title}](${img.image || img.thumbnail})\n`;
            });
            md += '\n';
        }
        if (videos.length > 0) {
            md += `### Videos (${videos.length})\n`;
            videos.forEach((vid) => {
                const durationStr = vid.duration ? ` (${vid.duration})` : '';
                const desc = vid.description ? `\n  *${vid.description}*` : '';
                md += `- **[${vid.title}](${vid.url})**${durationStr}${desc}\n`;
            });
            md += '\n';
        }

        return JSON.stringify({
            type: 'websearch',
            success: true,
            query,
            page,
            source,
            webLinks,
            images,
            videos,
            markdown: md,
        }, null, 2);
    },
};
