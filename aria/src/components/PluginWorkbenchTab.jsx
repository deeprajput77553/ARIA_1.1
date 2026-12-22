import { useState, useEffect, useRef, useCallback } from 'react';
import { Play, RefreshCw, Terminal, Image, ZoomIn, Download, Info, Search, Plus, ChevronDown, Copy, Eye, Code, Check, Clock, HardDrive, Globe, ExternalLink, Film, Trash2, AlertCircle } from './animated-icons/lucide';
import { getBackendHttpBase } from '../utils/backendUrl';

function getServerHttpBase() {
    return getBackendHttpBase();
}

function buildProxyUrl(rawUrl, download = false) {
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return rawUrl || '';
    const base = getServerHttpBase();
    return `${base}/proxy?url=${encodeURIComponent(rawUrl)}${download ? '&download=1' : ''}`;
}

function formatBytes(bytes = 0) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function SafeSearchImageCard({ img, onInspect }) {
    const primaryUrl = buildProxyUrl(img.image || img.thumbnail);
    const thumbUrl = img.thumbnail && img.thumbnail !== img.image ? buildProxyUrl(img.thumbnail) : '';
    const originalUrl = img.image || img.thumbnail || img.url;
    const downloadUrl = buildProxyUrl(originalUrl, true);

    const [stage, setStage] = useState('primary'); // 'primary' | 'thumb' | 'failed'
    const currentSrc = stage === 'primary' ? primaryUrl : thumbUrl;

    const handleImgError = () => {
        if (stage === 'primary' && thumbUrl) setStage('thumb');
        else setStage('failed');
    };

    if (stage === 'failed' || !currentSrc) {
        return (
            <div className="search-image-card is-fallback">
                <div className="image-fallback-box">
                    <AlertCircle size={18} />
                    <span>Preview unavailable</span>
                    <span className="image-fallback-hint">Blocked or unsupported format</span>
                    <div className="image-fallback-actions">
                        <a href={img.url || originalUrl} target="_blank" rel="noopener noreferrer" className="img-mini-btn">
                            <ExternalLink size={11} /> Open
                        </a>
                        <a href={downloadUrl} download className="img-mini-btn">
                            <Download size={11} /> Save
                        </a>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="search-image-card" onClick={() => onInspect(currentSrc)}>
            <img src={currentSrc} alt={img.title || 'Image'} loading="lazy" referrerPolicy="no-referrer" onError={handleImgError} />
            <div className="image-card-hover-actions" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="img-mini-btn" title="Zoom image" onClick={() => onInspect(currentSrc)}>
                    <ZoomIn size={11} />
                </button>
                <a href={downloadUrl} download className="img-mini-btn" title="Download image">
                    <Download size={11} />
                </a>
            </div>
            <div className="image-tooltip">{img.title}</div>
        </div>
    );
}

function SafeVideoThumb({ thumbnail, title, duration }) {
    const [failed, setFailed] = useState(!thumbnail);
    const proxied = thumbnail ? buildProxyUrl(thumbnail) : '';

    if (failed || !proxied) {
        return (
            <div className="video-thumbnail-placeholder">
                <Film size={24} />
                <span>Video</span>
                {duration && <span className="video-duration">{duration}</span>}
            </div>
        );
    }
    return (
        <div className="video-thumbnail-wrapper">
            <img
                src={proxied}
                alt={title}
                className="video-thumbnail"
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setFailed(true)}
            />
            {duration && <span className="video-duration">{duration}</span>}
        </div>
    );
}

function PluginWorkbenchTab({ connected, wsRef, profile, setGeneratedImgPath, generatedImgPath, setShowZoomImage }) {
    const dropdownRef = useRef(null);
    const mediaSessionIdRef = useRef(`wb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const [pluginsList, setPluginsList] = useState(() => window.aria_synced_plugins || []);
    const [selectedPlugin, setSelectedPlugin] = useState(() => {
        const list = window.aria_synced_plugins || [];
        return list.length > 0 ? list[0].name : '';
    });
    const [pluginParams, setPluginParams] = useState({});
    const [toolRunning, setToolRunning] = useState(false);
    const [toolResult, setToolResult] = useState('');

    // Cumulative search results states
    const [cumulativeWeb, setCumulativeWeb] = useState([]);
    const [cumulativeImages, setCumulativeImages] = useState([]);
    const [cumulativeVideos, setCumulativeVideos] = useState([]);
    const [webPage, setWebPage] = useState(1);
    const [imagesPage, setImagesPage] = useState(1);
    const [videosPage, setVideosPage] = useState(1);
    const [mediaFilter, setMediaFilter] = useState('all'); // 'all' | 'web' | 'images' | 'videos'

    // Temp video preview & download state
    const [extractingVideoUrl, setExtractingVideoUrl] = useState(null);
    const [activeTempVideo, setActiveTempVideo] = useState(null);
    const [videoExtractNotice, setVideoExtractNotice] = useState(null);

    // Advanced developer utility states
    const [viewMode, setViewMode] = useState('visual'); // 'visual' | 'raw_json' | 'raw_markdown'
    const [showSchema, setShowSchema] = useState(false);
    const [executionTime, setExecutionTime] = useState(null);
    const [copied, setCopied] = useState(false);

    // Refs to trace pagination category and start time
    const lastRequestCategoryRef = useRef('fresh');
    const lastExecutionStartTimeRef = useRef(null);

    const cleanupTempMedia = useCallback((useBeacon = false) => {
        const sessionId = mediaSessionIdRef.current;
        const base = getServerHttpBase();
        const payload = JSON.stringify({ sessionId });

        if (useBeacon && navigator.sendBeacon) {
            try {
                const blob = new Blob([payload], { type: 'application/json' });
                navigator.sendBeacon(`${base}/api/media/cleanup`, blob);
                return;
            } catch {}
        }

        if (wsRef?.current?.readyState === WebSocket.OPEN) {
            try { wsRef.current.send(JSON.stringify({ type: 'media:cleanup_temp', sessionId })); } catch {}
        }
        fetch(`${base}/api/media/cleanup`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
            keepalive: true,
        }).catch(() => {});
    }, [wsRef]);

    // Register media session with WS + delete all temp videos on tab change / unmount / close
    useEffect(() => {
        const sessionId = mediaSessionIdRef.current;
        if (wsRef?.current?.readyState === WebSocket.OPEN) {
            try { wsRef.current.send(JSON.stringify({ type: 'media:register_session', sessionId })); } catch {}
        }
        const handleBeforeUnload = () => cleanupTempMedia(true);
        window.addEventListener('beforeunload', handleBeforeUnload);
        window.addEventListener('pagehide', handleBeforeUnload);
        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
            window.removeEventListener('pagehide', handleBeforeUnload);
            cleanupTempMedia(false);
        };
    }, [wsRef, cleanupTempMedia]);

    const handleExtractVideo = async (vid) => {
        if (!vid?.url || extractingVideoUrl) return;
        setExtractingVideoUrl(vid.url);
        setVideoExtractNotice(null);
        // Clean up any previous temp video first so temp folder stays tiny
        if (activeTempVideo?.id) {
            cleanupTempMedia(false);
            setActiveTempVideo(null);
        }
        try {
            const base = getServerHttpBase();
            const res = await fetch(`${base}/api/media/extract`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    url: vid.url,
                    sessionId: mediaSessionIdRef.current,
                    title: vid.title || 'video',
                }),
            });
            const data = await res.json();
            if (data.success) {
                setActiveTempVideo({
                    ...data,
                    fullStreamUrl: `${base}${data.streamUrl}`,
                    fullDownloadUrl: `${base}${data.downloadUrl}`,
                    sourceUrl: vid.url,
                });
            } else {
                setVideoExtractNotice({
                    title: vid.title,
                    error: data.error || 'Could not extract video.',
                    hint: data.hint || '',
                    sourceUrl: vid.url,
                });
            }
        } catch (err) {
            setVideoExtractNotice({
                title: vid.title,
                error: err.message || 'Video extraction request failed.',
                sourceUrl: vid.url,
            });
        } finally {
            setExtractingVideoUrl(null);
        }
    };

    const handleDeleteTempVideo = async () => {
        if (!activeTempVideo?.id) return;
        try {
            await fetch(`${getServerHttpBase()}/api/media/temp/${activeTempVideo.sessionId}/${activeTempVideo.id}`, {
                method: 'DELETE',
            });
        } catch {}
        setActiveTempVideo(null);
    };

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
                setDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // WebSocket events listener
    useEffect(() => {
        const handleExecuteDone = (e) => {
            const res = e.detail;
            setToolRunning(false);

            if (lastExecutionStartTimeRef.current) {
                setExecutionTime(Date.now() - lastExecutionStartTimeRef.current);
            }

            if (res.success) {
                setToolResult(res.result);
                if (res.name === 'generate_image') {
                    const match = res.result.match(/Saved to:\s*`?images\/([a-zA-Z0-9_\-.]+)/i);
                    if (match && match[1]) {
                        setGeneratedImgPath(`images/${match[1]}`);
                    }
                }

                if (res.name === 'websearch') {
                    try {
                        const parsed = JSON.parse(res.result);
                        if (parsed.type === 'websearch' && parsed.success) {
                            if (lastRequestCategoryRef.current === 'web') {
                                setCumulativeWeb(prev => [...prev, ...(parsed.webLinks || [])]);
                                setWebPage(parsed.page || 1);
                            } else if (lastRequestCategoryRef.current === 'images') {
                                setCumulativeImages(prev => [...prev, ...(parsed.images || [])]);
                                setImagesPage(parsed.page || 1);
                            } else if (lastRequestCategoryRef.current === 'videos') {
                                setCumulativeVideos(prev => [...prev, ...(parsed.videos || [])]);
                                setVideosPage(parsed.page || 1);
                            } else {
                                // Fresh search
                                setCumulativeWeb(parsed.webLinks || []);
                                setCumulativeImages(parsed.images || []);
                                setCumulativeVideos(parsed.videos || []);
                                setWebPage(parsed.page || 1);
                                setImagesPage(parsed.page || 1);
                                setVideosPage(parsed.page || 1);
                                setMediaFilter('all');
                            }
                        } else if (lastRequestCategoryRef.current === 'fresh') {
                            setCumulativeWeb([]);
                            setCumulativeImages([]);
                            setCumulativeVideos([]);
                        }
                    } catch (err) {
                        console.error('Failed to parse websearch payload:', err);
                    }
                }
            } else {
                setToolResult(`[Error executing plugin]: ${res.error}`);
                setExecutionTime(null);
            }
        };

        const handleSystemSync = (e) => {
            if (e.detail?.plugins) {
                setPluginsList(e.detail.plugins);
                if (e.detail.plugins.length > 0 && !selectedPlugin) {
                    setSelectedPlugin(e.detail.plugins[0].name);
                }
            }
        };

        window.addEventListener('workbench:execute_done', handleExecuteDone);
        window.addEventListener('system:sync_data', handleSystemSync);

        return () => {
            window.removeEventListener('workbench:execute_done', handleExecuteDone);
            window.removeEventListener('system:sync_data', handleSystemSync);
        };
    }, [selectedPlugin, setGeneratedImgPath]);

    const activePlugin = pluginsList.find(p => p.name === selectedPlugin);

    let isWebSearchResult = false;
    let searchData = null;
    try {
        if (toolResult && toolResult.trim().startsWith('{')) {
            const parsed = JSON.parse(toolResult);
            if (parsed.type === 'websearch') {
                isWebSearchResult = true;
                searchData = parsed;
            }
        }
    } catch (e) {}

    const handleCopyToClipboard = () => {
        if (!toolResult) return;
        navigator.clipboard.writeText(toolResult);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const handleDownloadOutput = () => {
        if (!toolResult) return;
        const blob = new Blob([toolResult], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `plugin_${selectedPlugin}_output.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    const handleLoadMoreCategory = (category, nextPage) => {
        if (!connected) return;
        setToolRunning(true);
        lastRequestCategoryRef.current = category;
        lastExecutionStartTimeRef.current = Date.now();
        wsRef.current.send(JSON.stringify({
            type: 'workbench:execute_tool',
            name: 'websearch',
            params: {
                query: searchData?.query || '',
                page: nextPage,
                safe: false
            }
        }));
    };

    const handleParamChange = (name, val) => {
        setPluginParams(prev => ({
            ...prev,
            [name]: val
        }));
    };

    const handleExecuteTool = () => {
        if (!selectedPlugin || !connected) return;
        setToolRunning(true);
        setToolResult('Executing plugin on backend...');
        setGeneratedImgPath(null);
        setExecutionTime(null);
        setVideoExtractNotice(null);
        if (activeTempVideo?.id) {
            cleanupTempMedia(false);
            setActiveTempVideo(null);
        }
        lastRequestCategoryRef.current = 'fresh';
        lastExecutionStartTimeRef.current = Date.now();

        const schema = activePlugin?.schema || {};
        const sanitized = {};
        for (const [key, rules] of Object.entries(schema)) {
            let val = pluginParams[key];
            if (val === undefined) {
                val = '';
            }
            if (rules.type === 'number') {
                sanitized[key] = parseFloat(val) || 0;
            } else if (rules.type === 'boolean') {
                sanitized[key] = val === true || val === 'true';
            } else {
                sanitized[key] = String(val);
            }
        }

        wsRef.current.send(JSON.stringify({
            type: 'workbench:execute_tool',
            name: selectedPlugin,
            params: sanitized
        }));
    };

    const renderWebSearchResults = (data) => {
        const { query, source, success, error } = data;

        if (success === false) {
            return <div className="search-error-alert">{error}</div>;
        }

        const showImages = (mediaFilter === 'all' || mediaFilter === 'images') && cumulativeImages.length > 0;
        const showVideos = (mediaFilter === 'all' || mediaFilter === 'videos') && cumulativeVideos.length > 0;
        const showWeb = (mediaFilter === 'all' || mediaFilter === 'web') && cumulativeWeb.length > 0;

        return (
            <div className="gorgeous-search-results">
                <div className="search-results-header">
                    <div className="search-title-group">
                        <span className="search-badge">LIVE WEB RESULTS</span>
                        <h3>Search Results for <span className="query-highlight">"{query}"</span></h3>
                    </div>
                    <div className="search-engine-attribution">
                        <span className="attribution-label">Source:</span>
                        <div className="engine-badge ddg-badge" title={`Results via ${source || 'DuckDuckGo'}`}>
                            <Globe size={12} />
                            <span className="badge-text">{source || 'DuckDuckGo'}</span>
                        </div>
                    </div>
                </div>

                {/* Category Filter Chips */}
                <div className="search-filter-bar">
                    {[
                        { id: 'all', label: 'All', count: cumulativeWeb.length + cumulativeImages.length + cumulativeVideos.length },
                        { id: 'web', label: 'Web', count: cumulativeWeb.length },
                        { id: 'images', label: 'Images', count: cumulativeImages.length },
                        { id: 'videos', label: 'Videos', count: cumulativeVideos.length },
                    ].map(chip => (
                        <button
                            key={chip.id}
                            type="button"
                            className={`search-filter-chip ${mediaFilter === chip.id ? 'active' : ''}`}
                            onClick={() => setMediaFilter(chip.id)}
                        >
                            <span>{chip.label}</span>
                            <span className="chip-count">{chip.count}</span>
                        </button>
                    ))}
                </div>

                {/* Active Temp Video Player */}
                {activeTempVideo && (
                    <div className="temp-video-player-card">
                        <div className="temp-video-header">
                            <div className="temp-video-title-wrap">
                                <Film size={15} />
                                <span className="temp-video-title" title={activeTempVideo.title}>{activeTempVideo.title}</span>
                                <span className="temp-video-meta">
                                    {formatBytes(activeTempVideo.size)} · {activeTempVideo.method} · auto-deletes on tab switch
                                </span>
                            </div>
                            <div className="temp-video-actions">
                                <a href={activeTempVideo.fullDownloadUrl} download={activeTempVideo.filename} className="image-action-btn download">
                                    <Download size={13} /> Download
                                </a>
                                <a href={activeTempVideo.sourceUrl} target="_blank" rel="noopener noreferrer" className="image-action-btn">
                                    <ExternalLink size={13} /> Source
                                </a>
                                <button type="button" className="image-action-btn danger" onClick={handleDeleteTempVideo}>
                                    <Trash2 size={13} /> Delete Temp
                                </button>
                            </div>
                        </div>
                        <video
                            controls
                            autoPlay
                            src={activeTempVideo.fullStreamUrl}
                            className="temp-video-element"
                        />
                    </div>
                )}

                {videoExtractNotice && (
                    <div className="video-extract-notice">
                        <AlertCircle size={15} />
                        <div className="video-extract-notice-body">
                            <strong>{videoExtractNotice.error}</strong>
                            {videoExtractNotice.hint && <span>{videoExtractNotice.hint}</span>}
                        </div>
                        <a href={videoExtractNotice.sourceUrl} target="_blank" rel="noopener noreferrer" className="img-mini-btn">
                            <ExternalLink size={12} /> Open Video
                        </a>
                    </div>
                )}

                {showImages && (
                    <div className="search-images-section">
                        <h4 className="section-subtitle"><Image size={15} /> Visual Assets ({cumulativeImages.length})</h4>
                        <div className="search-images-grid">
                            {cumulativeImages.map((img, idx) => (
                                <SafeSearchImageCard
                                    key={`${img.image || img.url}-${idx}`}
                                    img={img}
                                    onInspect={(url) => {
                                        setGeneratedImgPath(url);
                                        setShowZoomImage(true);
                                    }}
                                />
                            ))}
                        </div>
                        <div className="category-pagination-row">
                            <button 
                                className="pagination-btn load-more-btn"
                                onClick={() => handleLoadMoreCategory('images', imagesPage + 1)}
                                disabled={toolRunning}
                            >
                                {toolRunning && lastRequestCategoryRef.current === 'images' ? (
                                    <RefreshCw size={14} className="spin" />
                                ) : (
                                    <Plus size={14} />
                                )} 
                                Load Next Images (Page {imagesPage + 1})
                            </button>
                        </div>
                    </div>
                )}

                {showVideos && (
                    <div className="search-videos-section">
                        <h4 className="section-subtitle"><Play size={15} /> Video Assets ({cumulativeVideos.length})</h4>
                        <div className="search-videos-grid">
                            {cumulativeVideos.map((vid, idx) => {
                                const isExtracting = extractingVideoUrl === vid.url;
                                return (
                                    <div key={`${vid.url}-${idx}`} className="search-video-card">
                                        <a href={vid.url} target="_blank" rel="noopener noreferrer" className="video-thumb-link">
                                            <SafeVideoThumb thumbnail={vid.thumbnail} title={vid.title} duration={vid.duration} />
                                        </a>
                                        <div className="video-info">
                                            <a href={vid.url} target="_blank" rel="noopener noreferrer" className="video-title" title={vid.title}>
                                                {vid.title}
                                            </a>
                                            {vid.description && <div className="video-description" title={vid.description}>{vid.description}</div>}
                                            <div className="video-card-actions">
                                                <button
                                                    type="button"
                                                    className="video-action-btn primary"
                                                    disabled={Boolean(extractingVideoUrl)}
                                                    onClick={() => handleExtractVideo(vid)}
                                                >
                                                    {isExtracting ? <RefreshCw size={12} className="spin" /> : <Film size={12} />}
                                                    <span>{isExtracting ? 'Extracting...' : 'Temp Preview'}</span>
                                                </button>
                                                <a href={vid.url} target="_blank" rel="noopener noreferrer" className="video-action-btn">
                                                    <ExternalLink size={12} /> Open
                                                </a>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        <div className="category-pagination-row">
                            <button 
                                className="pagination-btn load-more-btn"
                                onClick={() => handleLoadMoreCategory('videos', videosPage + 1)}
                                disabled={toolRunning}
                            >
                                {toolRunning && lastRequestCategoryRef.current === 'videos' ? (
                                    <RefreshCw size={14} className="spin" />
                                ) : (
                                    <Plus size={14} />
                                )} 
                                Load Next Videos (Page {videosPage + 1})
                            </button>
                        </div>
                    </div>
                )}

                {showWeb ? (
                    <div className="search-links-section">
                        <h4 className="section-subtitle"><Search size={15} /> Web Results ({cumulativeWeb.length})</h4>
                        <div className="search-links-list">
                            {cumulativeWeb.map((link, idx) => (
                                <a key={`${link.url}-${idx}`} href={link.url} target="_blank" rel="noopener noreferrer" className="search-link-card">
                                    <div className="link-index">{idx + 1}</div>
                                    <div className="link-content">
                                        <div className="link-title">{link.title}</div>
                                        <div className="link-url-display">{link.url}</div>
                                        {link.snippet && <div className="link-snippet">{link.snippet}</div>}
                                    </div>
                                </a>
                            ))}
                        </div>
                        <div className="category-pagination-row">
                            <button 
                                className="pagination-btn load-more-btn"
                                onClick={() => handleLoadMoreCategory('web', webPage + 1)}
                                disabled={toolRunning}
                            >
                                {toolRunning && lastRequestCategoryRef.current === 'web' ? (
                                    <RefreshCw size={14} className="spin" />
                                ) : (
                                    <Plus size={14} />
                                )} 
                                Load Next Web Results (Page {webPage + 1})
                            </button>
                        </div>
                    </div>
                ) : mediaFilter === 'web' ? (
                    <div className="no-links-placeholder">No web results found.</div>
                ) : null}
            </div>
        );
    };

    const renderLineInline = (str) => {
        const regex = /(!\[.*?\]\(.*?\))|(\[.*?\]\(.*?\))|(\*\*.*?\*\*)|(\`.*?\`)/g;
        const parts = str.split(regex);

        return parts.map((part, partIdx) => {
            if (!part) return null;

            if (part.startsWith('![') && part.endsWith(')')) {
                const imgMatch = part.match(/!\[(.*?)\]\((.*?)\)/);
                if (imgMatch) {
                    const alt = imgMatch[1];
                    const url = imgMatch[2];
                    const isExternal = url && (url.startsWith('http://') || url.startsWith('https://'));
                    const displayUrl = isExternal ? `${getBackendHttpBase()}/proxy?url=${encodeURIComponent(url)}` : url;
                    return (
                        <div key={partIdx} className="scraped-image-card-inline">
                            <div className="scraped-image-wrapper">
                                <img
                                    src={displayUrl}
                                    alt={alt}
                                    className="scraped-image-element"
                                    onError={(e) => {
                                        e.target.style.display = 'none';
                                        e.target.nextSibling.style.display = 'flex';
                                    }}
                                />
                                <div className="scraped-image-error" style={{ display: 'none' }}>
                                    <span>Failed to load image</span>
                                </div>
                            </div>
                            <div className="scraped-image-title">{alt || 'Scraped Image'}</div>
                        </div>
                    );
                }
            }

            if (part.startsWith('[') && part.endsWith(')')) {
                const linkMatch = part.match(/\[(.*?)\]\((.*?)\)/);
                if (linkMatch) {
                    const label = linkMatch[1];
                    const url = linkMatch[2];
                    return (
                        <a
                            key={partIdx}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="scraped-link-element"
                        >
                            {label}
                        </a>
                    );
                }
            }

            if (part.startsWith('**') && part.endsWith('**')) {
                return <strong key={partIdx} className="md-bold">{part.slice(2, -2)}</strong>;
            }

            if (part.startsWith('`') && part.endsWith('`')) {
                return <code key={partIdx} className="md-inline-code">{part.slice(1, -1)}</code>;
            }

            return <span key={partIdx}>{part}</span>;
        });
    };

    const parseMarkdownToReact = (text) => {
        if (!text) return '';
        const lines = text.split('\n');
        return lines.map((line, lineIdx) => {
            if (line.startsWith('### ')) {
                return <h4 key={lineIdx} className="md-h4">{renderLineInline(line.slice(4))}</h4>;
            }
            if (line.startsWith('## ')) {
                return <h3 key={lineIdx} className="md-h3">{renderLineInline(line.slice(3))}</h3>;
            }
            if (line.startsWith('# ')) {
                return <h2 key={lineIdx} className="md-h2">{renderLineInline(line.slice(2))}</h2>;
            }

            if (line.startsWith('- ') || line.startsWith('* ')) {
                return (
                    <div key={lineIdx} className="md-list-item">
                        <span className="md-bullet">•</span>
                        <span className="md-list-text">{renderLineInline(line.slice(2))}</span>
                    </div>
                );
            }

            const numListMatch = line.match(/^(\d+)\.\s(.*)/);
            if (numListMatch) {
                const num = numListMatch[1];
                const content = numListMatch[2];
                return (
                    <div key={lineIdx} className="md-list-item numbered">
                        <span className="md-number">{num}.</span>
                        <span className="md-list-text">{renderLineInline(content)}</span>
                    </div>
                );
            }

            return <div key={lineIdx} className="chat-text-line">{renderLineInline(line)}</div>;
        });
    };

    return (
        <div className="workbench-tools-layout">
            <div className="tools-sidebar-params">
                <h3 className="section-title"><Play size={16} /> Execute Backend Plugins</h3>
                <p className="section-desc">Run server plugins manually outside of the conversational pipeline flow. Specify inputs to debug results directly.</p>

                <div className="form-group mt-16" ref={dropdownRef}>
                    <label className="form-label">Select Plugin Tool</label>
                    <div className="custom-dropdown-container">
                        <div 
                            className={`custom-dropdown-trigger ${dropdownOpen ? 'open' : ''}`}
                            onClick={() => setDropdownOpen(!dropdownOpen)}
                        >
                            <span className="dropdown-selected-value">
                                {selectedPlugin || 'Select a plugin...'}
                            </span>
                            <ChevronDown size={16} className={`dropdown-chevron ${dropdownOpen ? 'rotate' : ''}`} />
                        </div>
                        {dropdownOpen && (
                            <div className="custom-dropdown-menu">
                                {pluginsList.length === 0 ? (
                                    <div className="custom-dropdown-item empty">
                                        No plugins synchronized
                                    </div>
                                ) : (
                                    pluginsList.map(p => (
                                        <div 
                                            key={p.name} 
                                            className={`custom-dropdown-item ${selectedPlugin === p.name ? 'active' : ''}`}
                                            onClick={() => {
                                                setSelectedPlugin(p.name);
                                                setPluginParams({});
                                                setToolResult('');
                                                setGeneratedImgPath(null);
                                                setDropdownOpen(false);
                                                setCumulativeWeb([]);
                                                setCumulativeImages([]);
                                                setCumulativeVideos([]);
                                                setWebPage(1);
                                                setImagesPage(1);
                                                setVideosPage(1);
                                                setMediaFilter('all');
                                                setVideoExtractNotice(null);
                                                if (activeTempVideo?.id) {
                                                    cleanupTempMedia(false);
                                                    setActiveTempVideo(null);
                                                }
                                                setExecutionTime(null);
                                                setViewMode('visual');
                                            }}
                                        >
                                            <div className="dropdown-item-name">{p.name}</div>
                                            {p.description && (
                                                <div className="dropdown-item-desc">{p.description.split('.')[0]}</div>
                                            )}
                                        </div>
                                    ))
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {activePlugin && (
                    <div className="plugin-description-panel" style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'flex-start' }}>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                            <Info size={14} />
                            <span>{activePlugin.description}</span>
                        </div>
                        {activePlugin.schema && (
                            <div className="plugin-schema-expander" style={{ width: '100%' }}>
                                <div 
                                    className="schema-expander-trigger"
                                    onClick={() => setShowSchema(!showSchema)}
                                >
                                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <Code size={13} /> {showSchema ? 'Hide JSON Schema' : 'View JSON Schema'}
                                    </span>
                                    <ChevronDown size={13} style={{ transform: showSchema ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
                                </div>
                                {showSchema && (
                                    <pre className="schema-content-block">
                                        {JSON.stringify(activePlugin.schema, null, 2)}
                                    </pre>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {activePlugin && activePlugin.schema && (
                    <div className="plugin-params-form mt-16">
                        <span className="section-title-mini">Parameters Form</span>
                        {Object.entries(activePlugin.schema).map(([key, rules]) => (
                            <div className="form-group" key={key}>
                                <label className="form-label">
                                    {key} {rules.required && <span className="text-red">*</span>}
                                </label>

                                {rules.type === 'boolean' ? (
                                    <select
                                        className="form-input"
                                        value={pluginParams[key] || 'false'}
                                        onChange={(e) => handleParamChange(key, e.target.value === 'true')}
                                    >
                                        <option value="false">False</option>
                                        <option value="true">True</option>
                                    </select>
                                ) : ['prompt', 'args', 'content', 'code', 'text'].includes(key) ? (
                                    <textarea
                                        className="form-input text-area"
                                        placeholder={rules.description}
                                        value={pluginParams[key] || ''}
                                        onChange={(e) => handleParamChange(key, e.target.value)}
                                        required={rules.required}
                                    />
                                ) : (
                                    <input
                                        type={rules.type === 'number' ? 'number' : 'text'}
                                        className="form-input"
                                        placeholder={rules.description}
                                        value={pluginParams[key] || ''}
                                        onChange={(e) => handleParamChange(key, e.target.value)}
                                        required={rules.required}
                                    />
                                )}
                            </div>
                        ))}
                    </div>
                )}

                <button
                    className="execute-tool-btn mt-16"
                    onClick={handleExecuteTool}
                    disabled={toolRunning || !selectedPlugin || !connected}
                >
                    {toolRunning ? (
                        <>
                            <RefreshCw size={14} className="spin" /> Executing plugin...
                        </>
                    ) : (
                        <>
                            <Play size={14} /> Run Plugin Tool
                        </>
                    )}
                </button>
            </div>

            <div className="tools-console-panel">
                <div className="console-header">
                    <span className="console-title"><Terminal size={14} /> Console Output Log</span>
                    <button className="console-clear-btn" onClick={() => {
                        setToolResult('');
                        setGeneratedImgPath(null);
                        setExecutionTime(null);
                        setVideoExtractNotice(null);
                        setCumulativeWeb([]);
                        setCumulativeImages([]);
                        setCumulativeVideos([]);
                        if (activeTempVideo?.id) {
                            cleanupTempMedia(false);
                            setActiveTempVideo(null);
                        }
                    }}>
                        Clear Console
                    </button>
                </div>
                <div className="console-body">
                    {toolResult && (
                        <div className="console-result-options-bar">
                            <div className="view-modes-group">
                                <button 
                                    className={`view-mode-btn ${viewMode === 'visual' ? 'active' : ''}`}
                                    onClick={() => setViewMode('visual')}
                                >
                                    <Eye size={13} /> Visual Render
                                </button>
                                <button 
                                    className={`view-mode-btn ${viewMode === 'raw_json' ? 'active' : ''}`}
                                    onClick={() => setViewMode('raw_json')}
                                >
                                    <Code size={13} /> Raw JSON
                                </button>
                                <button 
                                    className={`view-mode-btn ${viewMode === 'raw_markdown' ? 'active' : ''}`}
                                    onClick={() => setViewMode('raw_markdown')}
                                >
                                    <Terminal size={13} /> Raw Text
                                </button>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                {executionTime !== null && (
                                    <div className="execution-perf-meta">
                                        <div className="perf-stat-item">
                                            <Clock size={12} />
                                            <span className="perf-stat-val">{executionTime}ms</span>
                                        </div>
                                        <div className="perf-stat-item">
                                            <HardDrive size={12} />
                                            <span className="perf-stat-val">{(toolResult.length / 1024).toFixed(2)} KB</span>
                                        </div>
                                    </div>
                                )}

                                <div className="console-action-buttons">
                                    <button 
                                        className={`console-action-icon-btn ${copied ? 'success' : ''}`}
                                        onClick={handleCopyToClipboard}
                                        title="Copy output to clipboard"
                                    >
                                        {copied ? <Check size={13} /> : <Copy size={13} />}
                                    </button>
                                    <button 
                                        className="console-action-icon-btn"
                                        onClick={handleDownloadOutput}
                                        title="Download output as file"
                                    >
                                        <Download size={13} />
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {toolResult ? (
                        viewMode === 'visual' ? (
                            isWebSearchResult && searchData ? (
                                renderWebSearchResults(searchData)
                            ) : (
                                <div className="console-output-rich">
                                    {parseMarkdownToReact(toolResult)}
                                </div>
                            )
                        ) : viewMode === 'raw_json' ? (
                            <pre className="schema-content-block" style={{ maxHeight: 'none', color: '#10b981' }}>
                                {(() => {
                                    try {
                                        return JSON.stringify(JSON.parse(toolResult), null, 2);
                                    } catch (e) {
                                        return toolResult;
                                    }
                                })()}
                            </pre>
                        ) : (
                            <pre className="schema-content-block" style={{ maxHeight: 'none', color: '#f59e0b' }}>
                                {toolResult}
                            </pre>
                        )
                    ) : (
                        <div className="console-empty">
                            <Terminal size={32} className="text-slate" />
                            <span>Terminal is idle. Trigger a plugin execution on the left to see debug outputs.</span>
                        </div>
                    )}

                    {generatedImgPath && (
                        <div className="console-image-card">
                            <div className="image-card-header">
                                <span className="image-card-title"><Image size={14} /> Generated Graphic Visualizer</span>
                                <div className="image-card-actions">
                                    <button className="image-action-btn" onClick={() => setShowZoomImage(true)}>
                                        <ZoomIn size={14} /> Inspect
                                    </button>
                                    <a
                                        href={(() => {
                                            if (generatedImgPath.startsWith('http://') || generatedImgPath.startsWith('https://') || generatedImgPath.startsWith('data:')) {
                                                return generatedImgPath;
                                            }
                                            return `${getBackendHttpBase()}/workspace/${encodeURIComponent(generatedImgPath)}`;
                                        })()}
                                        download
                                        className="image-action-btn download"
                                    >
                                        <Download size={14} /> Save
                                    </a>
                                </div>
                            </div>
                            <div className="image-card-preview-viewport">
                                <img
                                    src={(() => {
                                        if (generatedImgPath.startsWith('http://') || generatedImgPath.startsWith('https://') || generatedImgPath.startsWith('data:')) {
                                            return generatedImgPath;
                                        }
                                        return `${getBackendHttpBase()}/workspace/${encodeURIComponent(generatedImgPath)}`;
                                    })()}
                                    alt="Plugin generated graph"
                                    className="generated-preview-image"
                                />
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default PluginWorkbenchTab;
