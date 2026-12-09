document.addEventListener('DOMContentLoaded', () => {
    const exportBtn = document.getElementById('export-btn');
    if (!exportBtn) return;

    function getFFmpegClass() {
        if (window.FFmpegWASM && window.FFmpegWASM.FFmpeg) {
            return window.FFmpegWASM.FFmpeg;
        }
        if (window.FFmpeg && window.FFmpeg.FFmpeg) {
            return window.FFmpeg.FFmpeg;
        }
        if (typeof window.FFmpeg === 'function') {
            return window.FFmpeg;
        }
        return null;
    }

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const existing = document.querySelector(`script[src="${src}"]`);
            if (existing) {
                if (existing.dataset.loaded === 'true' || window.FFmpegWASM || window.FFmpegUtil) {
                    return resolve();
                }
                existing.addEventListener('load', () => resolve());
                existing.addEventListener('error', (err) => reject(err));
                return;
            }
            const script = document.createElement('script');
            script.src = src;
            script.onload = () => {
                script.dataset.loaded = 'true';
                resolve();
            };
            script.onerror = (err) => reject(err);
            document.head.appendChild(script);
        });
    }

    function getFFmpegBaseURL() {
        const path = window.location.pathname;
        const dir = path.substring(0, path.lastIndexOf('/'));
        return (dir === '' ? '' : dir) + '/vendor/ffmpeg';
    }

    async function ensureFFmpegLoaded() {
        let FFmpegClass = getFFmpegClass();
        if (FFmpegClass && window.FFmpegUtil) {
            return { FFmpegClass, FFmpegUtil: window.FFmpegUtil };
        }

        const baseURL = getFFmpegBaseURL();
        try {
            await Promise.all([
                loadScript(`${baseURL}/ffmpeg.js`),
                loadScript(`${baseURL}/ffmpeg-util.js`)
            ]);
        } catch (e) {
            console.error('Error loading FFmpeg scripts:', e);
            if (window.HyperionErrorTracker) {
                window.HyperionErrorTracker.trackError('export_error', e, { stage: 'load_scripts' });
            }
        }

        FFmpegClass = getFFmpegClass();
        return { FFmpegClass, FFmpegUtil: window.FFmpegUtil };
    }

    function evaluateBlockProp(block, prop, playheadX, fallbackValue) {
        if (window.KeyframeEngine && typeof playheadX === 'number') {
            return window.KeyframeEngine.evaluate(block, prop, playheadX, fallbackValue);
        }
        return fallbackValue;
    }

    function ensureExportTransformDefaults(block, projW, projH, naturalW, naturalH) {
        if (block.mediaW !== undefined && block.mediaH !== undefined) {
            return {
                x: block.mediaX !== undefined ? block.mediaX : 0,
                y: block.mediaY !== undefined ? block.mediaY : 0,
                w: block.mediaW,
                h: block.mediaH
            };
        }
        if (naturalW && naturalH) {
            const scale = Math.min(projW / naturalW, projH / naturalH);
            const w = Math.round(naturalW * scale);
            const h = Math.round(naturalH * scale);
            const x = Math.round((projW - w) / 2);
            const y = Math.round((projH - h) / 2);
            return { x, y, w, h };
        }
        return { x: 0, y: 0, w: projW, h: projH };
    }

    function hasVisualKeyframes(block) {
        if (!window.KeyframeEngine || !block || !block.keyframes) return false;
        const visualProps = ['mediaX', 'mediaY', 'mediaW', 'mediaH', 'opacity', 'rotation'];
        return visualProps.some((p) => window.KeyframeEngine.hasKeyframes(block, p));
    }

    function buildPiecewiseInterpExpr(t0, t1, v0, v1, easing) {
        const dt = Math.max(0.0001, t1 - t0);
        const dv = v1 - v0;
        const p = `((t-${t0.toFixed(4)})/${dt.toFixed(4)})`;
        const v0s = v0.toFixed(4);
        const dvs = dv.toFixed(4);

        switch (easing) {
            case 'hold':
                return v0s;
            case 'easeIn':
                return `(${v0s}+${dvs}*${p}*${p})`;
            case 'easeOut':
                return `(${v0s}+${dvs}*(1-(1-${p})*(1-${p})))`;
            case 'easeInOut':
                return `(${v0s}+${dvs}*if(lt(${p},0.5),2*${p}*${p},1-pow(-2*${p}+2,2)/2))`;
            case 'linear':
            default:
                return `(${v0s}+${dvs}*${p})`;
        }
    }

    function buildFFmpegVolumeFilter(block) {
        const baseVol = Math.max(0, Math.min(2, block.volume !== undefined ? block.volume : 1));
        if (!window.KeyframeEngine || !window.KeyframeEngine.hasKeyframes(block, 'volume')) {
            return `volume=${baseVol.toFixed(3)}`;
        }
        const kfs = window.KeyframeEngine.getKeyframes(block, 'volume');
        if (kfs.length === 0) return `volume=${baseVol.toFixed(3)}`;
        if (kfs.length === 1) {
            const v = Math.max(0, Math.min(2, Number(kfs[0].value)));
            return `volume=${(isNaN(v) ? baseVol : v).toFixed(3)}`;
        }

        const points = kfs.map((kf) => ({
            t: Math.max(0, kf.timeOffset / 100),
            v: Math.max(0, Math.min(2, isNaN(Number(kf.value)) ? baseVol : Number(kf.value))),
            easing: kf.easing || 'linear'
        }));

        let expr = points[points.length - 1].v.toFixed(4);
        for (let i = points.length - 2; i >= 0; i--) {
            const a = points[i];
            const b = points[i + 1];
            const seg = buildPiecewiseInterpExpr(a.t, b.t, a.v, b.v, a.easing);
            expr = `if(lt(t,${b.t.toFixed(4)}),${seg},${expr})`;
        }
        expr = `if(lt(t,${points[0].t.toFixed(4)}),${points[0].v.toFixed(4)},${expr})`;
        return `volume='${expr}':eval=frame`;
    }

    function loadImageElement(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => resolve({ element: img, url });
            img.onerror = (err) => {
                URL.revokeObjectURL(url);
                reject(err);
            };
            img.src = url;
        });
    }

    function loadVideoElement(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const video = document.createElement('video');
            video.muted = true;
            video.playsInline = true;
            video.preload = 'auto';
            const cleanupListeners = () => {
                video.removeEventListener('loadeddata', onLoaded);
                video.removeEventListener('error', onError);
            };
            const onLoaded = () => {
                cleanupListeners();
                resolve({ element: video, url });
            };
            const onError = (err) => {
                cleanupListeners();
                URL.revokeObjectURL(url);
                reject(err);
            };
            video.addEventListener('loadeddata', onLoaded);
            video.addEventListener('error', onError);
            video.src = url;
            video.load();
        });
    }

    function seekVideoToTime(video, targetTime) {
        return new Promise((resolve) => {
            const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : targetTime + 1;
            const clamped = Math.max(0, Math.min(Math.max(0, dur - 0.001), targetTime));

            if (Math.abs(video.currentTime - clamped) < 0.008 && video.readyState >= 2) {
                return resolve();
            }

            let settled = false;
            const done = () => {
                if (settled) return;
                settled = true;
                video.removeEventListener('seeked', done);
                clearTimeout(timer);
                resolve();
            };
            const timer = setTimeout(done, 1500);
            video.addEventListener('seeked', done);
            try {
                video.currentTime = clamped;
            } catch (e) {
                done();
            }
        });
    }

    function canvasToJpegUint8(canvas, quality = 0.92) {
        return new Promise((resolve, reject) => {
            canvas.toBlob(async (blob) => {
                if (!blob) return reject(new Error('Failed to encode canvas frame.'));
                const buf = await blob.arrayBuffer();
                resolve(new Uint8Array(buf));
            }, 'image/jpeg', quality);
        });
    }

    function normalizeHexColorForFFmpeg(hex) {
        if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex.trim())) {
            return '0x' + hex.trim().slice(1);
        }
        return 'black';
    }

    exportBtn.addEventListener('click', async () => {
        let toast = document.getElementById('export-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'export-toast';
            toast.style.position = 'fixed';
            toast.style.bottom = '20px';
            toast.style.right = '20px';
            toast.style.backgroundColor = '#2e2e2e';
            toast.style.color = '#f5f5f5';
            toast.style.padding = '12px 18px';
            toast.style.borderRadius = '8px';
            if (window.CSS && typeof CSS.supports === 'function' && CSS.supports('corner-shape', 'squircle')) {
                toast.style.cornerShape = 'squircle';
            }
            toast.style.border = '1px solid #444';
            toast.style.fontFamily = "var(--font-satoshi, 'Satoshi', sans-serif)";
            toast.style.fontSize = '13px';
            toast.style.fontWeight = '500';
            toast.style.zIndex = '99999';
            toast.style.boxShadow = '0 4px 12px rgba(0,0,0,0.5)';
            toast.style.transition = 'all 0.2s ease';
            document.body.appendChild(toast);
        }
        toast.style.display = 'block';
        toast.innerText = 'Preparing FFmpeg engine...';

        const state = window.appState;
        if (!state || !state.blocks || state.blocks.length === 0) {
            toast.innerText = 'Timeline is empty. Please add media first.';
            setTimeout(() => { if (toast) toast.remove(); }, 3500);
            return;
        }

        // Restore missing fileObj references from active project's Dexie DB if needed
        if (typeof getAllFilesFromDB === 'function') {
            let savedFiles = null;
            for (const block of state.blocks) {
                if (!block.fileObj && block.type !== 'vfx' && block.type !== 'text' && (block.mediaId || block.name)) {
                    if (!savedFiles) savedFiles = await getAllFilesFromDB();
                    const found = block.mediaId
                        ? (savedFiles.find(sf => sf.id === block.mediaId) || savedFiles.find(sf => sf.name === block.name))
                        : savedFiles.find(sf => sf.name === block.name);
                    if (found && found.file) {
                        block.fileObj = found.file;
                    }
                }
            }
        }

        const uniqueFiles = new Map();
        for (const block of state.blocks) {
            if (block.fileObj && !uniqueFiles.has(block.fileObj.name)) {
                uniqueFiles.set(block.fileObj.name, block.fileObj);
            }
        }
        const hasTextBlocks = state.blocks.some((b) => b.type === 'text');

        if (uniqueFiles.size === 0 && !hasTextBlocks) {
            toast.innerText = 'No media or text layers found on timeline.';
            setTimeout(() => { if (toast) toast.remove(); }, 3500);
            return;
        }

        let maxEndTime = 0;
        for (const block of state.blocks) {
            const end = block.x + block.w;
            if (end > maxEndTime) maxEndTime = end;
        }
        const totalDurationNum = maxEndTime / 100;
        const totalDurationSec = totalDurationNum.toFixed(2);

        if (totalDurationNum <= 0) {
            toast.innerText = 'Timeline duration is 0 seconds.';
            setTimeout(() => { if (toast) toast.remove(); }, 3500);
            return;
        }

        const settings = (typeof getSettingsFromDB === 'function')
            ? await getSettingsFromDB()
            : {
                exportFormat: 'mp4',
                videoCodec: 'h264',
                videoBitrate: 12,
                audioResolution: '192',
                audioSampleRate: '48000',
                exportAudio: true,
                fastStart: true,
                canvasBg: '#000000'
            };

        const rawProjW = state.projectWidth || settings.width || 1920;
        const rawProjH = state.projectHeight || settings.height || 1080;
        const projW = rawProjW % 2 === 0 ? rawProjW : rawProjW + 1;
        const projH = rawProjH % 2 === 0 ? rawProjH : rawProjH + 1;
        const fps = Math.max(1, state.fps || settings.fps || 30);
        const canvasBg = state.canvasBg || settings.canvasBg || '#000000';
        const includeAudio = settings.exportAudio !== false;

        const createdObjectUrls = [];
        const tempFrames = [];
        let ffmpeg = null;

        try {
            toast.innerText = 'Loading FFmpeg WASM module...';
            const { FFmpegClass, FFmpegUtil } = await ensureFFmpegLoaded();

            if (!FFmpegClass) {
                if (window.HyperionErrorTracker) {
                    window.HyperionErrorTracker.trackError('export_error', 'FFmpeg engine failed to load', { stage: 'ffmpeg_missing' });
                }
                toast.innerText = 'FFmpeg engine failed to load. Please check your internet connection.';
                setTimeout(() => { if (toast) toast.remove(); }, 4000);
                return;
            }

            ffmpeg = new FFmpegClass();
            let logLines = [];
            let captureLogs = false;
            let showEncodeProgress = false;

            ffmpeg.on('log', ({ message }) => {
                if (captureLogs) logLines.push(message);
                console.log('[ffmpeg]', message);
            });

            ffmpeg.on('progress', ({ progress }) => {
                if (!showEncodeProgress) return;
                const pct = Math.round(progress * 100);
                if (toast && isFinite(pct)) {
                    toast.innerText = `Encoding: ${Math.min(100, Math.max(0, pct))}%`;
                }
            });

            const { toBlobURL, fetchFile } = FFmpegUtil || {};
            const baseURL = getFFmpegBaseURL();
            const cdnURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd';

            let coreURL, wasmURL;
            if (toBlobURL) {
                try {
                    toast.innerText = 'Initializing WASM core binaries...';
                    coreURL = await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript');
                    wasmURL = await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm');
                } catch (err) {
                    console.warn('Local WASM load error, attempting CDN fallback', err);
                    try {
                        coreURL = await toBlobURL(`${cdnURL}/ffmpeg-core.js`, 'text/javascript');
                        wasmURL = await toBlobURL(`${cdnURL}/ffmpeg-core.wasm`, 'application/wasm');
                    } catch (cdnErr) {
                        coreURL = `${baseURL}/ffmpeg-core.js`;
                        wasmURL = `${baseURL}/ffmpeg-core.wasm`;
                    }
                }
            } else {
                coreURL = `${baseURL}/ffmpeg-core.js`;
                wasmURL = `${baseURL}/ffmpeg-core.wasm`;
            }

            try {
                await ffmpeg.load({ coreURL, wasmURL });
            } catch (loadErr) {
                console.warn('First FFmpeg load attempt failed, trying CDN fallback...', loadErr);
                if (toBlobURL && coreURL !== `${cdnURL}/ffmpeg-core.js`) {
                    const altCoreURL = await toBlobURL(`${cdnURL}/ffmpeg-core.js`, 'text/javascript');
                    const altWasmURL = await toBlobURL(`${cdnURL}/ffmpeg-core.wasm`, 'application/wasm');
                    await ffmpeg.load({ coreURL: altCoreURL, wasmURL: altWasmURL });
                } else {
                    throw loadErr;
                }
            }

            toast.innerText = 'Processing media files...';
            for (const [name, file] of uniqueFiles.entries()) {
                let fileData;
                if (fetchFile) {
                    fileData = await fetchFile(file);
                } else {
                    const arrayBuffer = await file.arrayBuffer();
                    fileData = new Uint8Array(arrayBuffer);
                }
                await ffmpeg.writeFile(name, fileData);
            }

            // Probe which unique files have audio streams when audio export is enabled
            const fileHasAudio = {};
            if (includeAudio) {
                const candidateAudioFiles = new Set();
                for (const b of state.blocks) {
                    if (!b.fileObj) continue;
                    if (b.type === 'audio' || (b.type === 'video' && !b.muted)) {
                        candidateAudioFiles.add(b.fileObj.name);
                    }
                }
                for (const fname of candidateAudioFiles) {
                    logLines = [];
                    captureLogs = true;
                    try {
                        await ffmpeg.exec(['-i', fname]);
                    } catch (probeErr) {
                        // Expected non-zero exit when probing without an output target
                    }
                    captureLogs = false;
                    fileHasAudio[fname] = logLines.some((line) => /Stream\s+#\d+:\d+.*:\s*Audio:/i.test(line));
                }
            }

            // Collect ordered visual blocks (bottom track -> top track so higher tracks render on top)
            const tracks = Array.isArray(state.tracks) ? state.tracks : [];
            const orderedVisualBlocks = [];
            for (let tIdx = tracks.length - 1; tIdx >= 0; tIdx--) {
                const tr = tracks[tIdx];
                if (!tr || tr.type !== 'video') continue;
                const matches = state.blocks.filter(
                    (b) => b.track === tIdx && (((b.type === 'video' || b.type === 'image') && b.fileObj) || b.type === 'text')
                );
                for (const b of matches) orderedVisualBlocks.push(b);
            }
            // Fallback in case any visual block references a track index outside tracks array
            for (const b of state.blocks) {
                if ((((b.type === 'video' || b.type === 'image') && b.fileObj) || b.type === 'text') && !orderedVisualBlocks.includes(b)) {
                    orderedVisualBlocks.push(b);
                }
            }

            const hasVfxBlocks = state.blocks.some((b) => {
                const tr = tracks[b.track];
                return tr && tr.type === 'vfx' && b.type === 'vfx';
            });

            const needsCanvasRender = orderedVisualBlocks.length > 0 && (
                hasVfxBlocks ||
                orderedVisualBlocks.some((b) =>
                    b.type === 'text' ||
                    Math.abs(b.rotation || 0) > 0.001 ||
                    (b.opacity !== undefined && Math.abs(b.opacity - 1) > 0.001) ||
                    hasVisualKeyframes(b)
                )
            );

            // Collect active audio blocks (dedicated audio clips + unmuted video clips that contain audio)
            const audioBlocks = includeAudio
                ? state.blocks.filter((b) => {
                    if (!b.fileObj) return false;
                    if (b.type === 'audio') return Boolean(fileHasAudio[b.fileObj.name]);
                    if (b.type === 'video' && !b.muted) return Boolean(fileHasAudio[b.fileObj.name]);
                    return false;
                })
                : [];

            let inputs = [];
            let filterComplexParts = [];
            let videoMap = '';
            let audioMap = '';

            if (needsCanvasRender) {
                toast.innerText = 'Preparing media for frame rendering...';
                const blockMediaMap = new Map();
                for (const b of orderedVisualBlocks) {
                    if (b.type === 'image') {
                        const loaded = await loadImageElement(b.fileObj);
                        createdObjectUrls.push(loaded.url);
                        blockMediaMap.set(b, {
                            element: loaded.element,
                            natW: loaded.element.naturalWidth,
                            natH: loaded.element.naturalHeight
                        });
                    } else if (b.type === 'video') {
                        const loaded = await loadVideoElement(b.fileObj);
                        createdObjectUrls.push(loaded.url);
                        blockMediaMap.set(b, {
                            element: loaded.element,
                            natW: loaded.element.videoWidth,
                            natH: loaded.element.videoHeight
                        });
                    }
                }

                if (document.fonts && document.fonts.ready) {
                    await document.fonts.ready;
                }

                const offCanvas = document.createElement('canvas');
                offCanvas.width = projW;
                offCanvas.height = projH;
                const offCtx = offCanvas.getContext('2d');

                const totalFrames = Math.max(1, Math.ceil(totalDurationNum * fps));
                for (let f = 0; f < totalFrames; f++) {
                    const tSec = f / fps;
                    const playheadX = tSec * 100;

                    const activeVisuals = orderedVisualBlocks.filter(
                        (b) => playheadX >= b.x && playheadX <= b.x + b.w
                    );
                    const activeVfx = state.blocks.filter((b) => {
                        const tr = tracks[b.track];
                        return tr && tr.type === 'vfx' && b.type === 'vfx' && playheadX >= b.x && playheadX <= b.x + b.w;
                    });

                    // Seek active videos sequentially/concurrently to exact frame time
                    const seekPromises = [];
                    for (const b of activeVisuals) {
                        if (b.type === 'video') {
                            const mediaInfo = blockMediaMap.get(b);
                            if (mediaInfo && mediaInfo.element) {
                                const relTime = Math.max(0, ((playheadX - b.x) + (b.sourceOffset || 0)) / 100);
                                seekPromises.push(seekVideoToTime(mediaInfo.element, relTime));
                            }
                        }
                    }
                    if (seekPromises.length > 0) {
                        await Promise.all(seekPromises);
                    }

                    // Render frame identically to preview canvas
                    offCtx.setTransform(1, 0, 0, 1, 0, 0);
                    offCtx.filter = 'none';
                    offCtx.globalAlpha = 1;
                    offCtx.fillStyle = canvasBg;
                    offCtx.fillRect(0, 0, projW, projH);

                    offCtx.save();
                    if (window.VFXEngine && activeVfx.length > 0) {
                        window.VFXEngine.preApplyVFX(offCtx, activeVfx, projW, projH, playheadX);
                    }

                    for (const b of activeVisuals) {
                        if (b.type === 'text') {
                            if (window.TextEngine) {
                                window.TextEngine.renderTextBlock(offCtx, b, playheadX, projW, projH);
                            }
                            continue;
                        }
                        const mediaInfo = blockMediaMap.get(b);
                        if (!mediaInfo || !mediaInfo.element) continue;

                        const defT = ensureExportTransformDefaults(b, projW, projH, mediaInfo.natW, mediaInfo.natH);
                        const drawX = evaluateBlockProp(b, 'mediaX', playheadX, defT.x);
                        const drawY = evaluateBlockProp(b, 'mediaY', playheadX, defT.y);
                        const drawW = Math.max(1, evaluateBlockProp(b, 'mediaW', playheadX, defT.w));
                        const drawH = Math.max(1, evaluateBlockProp(b, 'mediaH', playheadX, defT.h));
                        const curOpacity = Math.max(0, Math.min(1, evaluateBlockProp(b, 'opacity', playheadX, b.opacity !== undefined ? b.opacity : 1)));
                        const curRot = evaluateBlockProp(b, 'rotation', playheadX, b.rotation || 0);

                        offCtx.save();
                        offCtx.globalAlpha = curOpacity;
                        const cx = drawX + drawW / 2;
                        const cy = drawY + drawH / 2;
                        offCtx.translate(cx, cy);
                        offCtx.rotate((curRot * Math.PI) / 180);
                        offCtx.drawImage(mediaInfo.element, -drawW / 2, -drawH / 2, drawW, drawH);
                        offCtx.restore();
                    }

                    if (window.VFXEngine && activeVfx.length > 0) {
                        window.VFXEngine.postApplyVFX(offCtx, activeVfx, projW, projH, playheadX);
                    }
                    offCtx.restore();

                    const frameName = `frame_${String(f).padStart(6, '0')}.jpg`;
                    const frameData = await canvasToJpegUint8(offCanvas, 0.92);
                    await ffmpeg.writeFile(frameName, frameData);
                    tempFrames.push(frameName);

                    if (f % 3 === 0 || f === totalFrames - 1) {
                        const pct = Math.round(((f + 1) / totalFrames) * 100);
                        toast.innerText = `Rendering frames: ${f + 1}/${totalFrames} (${pct}%)`;
                    }
                }

                inputs.push('-framerate', String(fps), '-i', 'frame_%06d.jpg');
                videoMap = '0:v';

                let inputIdx = 1;
                const audioStreams = [];
                for (let i = 0; i < audioBlocks.length; i++) {
                    const b = audioBlocks[i];
                    inputs.push('-i', b.fileObj.name);
                    const startMs = Math.max(0, Math.round((b.x / 100) * 1000));
                    const durSec = Math.max(0.01, b.w / 100).toFixed(3);
                    const sourceOffsetSec = Math.max(0, (b.sourceOffset || 0) / 100).toFixed(3);
                    const volFilter = buildFFmpegVolumeFilter(b);

                    filterComplexParts.push(
                        `[${inputIdx}:a] atrim=start=${sourceOffsetSec}:duration=${durSec},asetpts=PTS-STARTPTS,aformat=channel_layouts=stereo,${volFilter},adelay=${startMs}|${startMs} [a${i}]`
                    );
                    audioStreams.push(`[a${i}]`);
                    inputIdx++;
                }

                if (audioStreams.length === 1) {
                    audioMap = audioStreams[0];
                } else if (audioStreams.length > 1) {
                    filterComplexParts.push(
                        `${audioStreams.join('')} amix=inputs=${audioStreams.length}:duration=longest:normalize=0 [aout]`
                    );
                    audioMap = '[aout]';
                }
            } else {
                // Fast direct FFmpeg filtergraph path (static transforms, no VFX/rotation/opacity)
                const bgColor = normalizeHexColorForFFmpeg(canvasBg);
                filterComplexParts.push(`color=c=${bgColor}:s=${projW}x${projH}:r=${fps}:d=${totalDurationSec} [bg]`);
                let lastOverlay = '[bg]';
                let overlayIdx = 1;
                let inputIdx = 0;

                const makeEven = (n) => {
                    const r = Math.max(2, Math.round(n));
                    return r % 2 === 0 ? r : r + 1;
                };

                const blockInputMap = new Map();
                for (const b of orderedVisualBlocks) {
                    const curIdx = inputIdx++;
                    inputs.push('-i', b.fileObj.name);
                    blockInputMap.set(b, curIdx);

                    const startSec = Math.max(0, b.x / 100).toFixed(3);
                    const durSec = Math.max(0.01, b.w / 100).toFixed(3);
                    const endSec = ((b.x + b.w) / 100).toFixed(3);
                    const sourceOffsetSec = Math.max(0, (b.sourceOffset || 0) / 100).toFixed(3);

                    const outW = makeEven(b.mediaW || projW);
                    const outH = makeEven(b.mediaH || projH);
                    const outX = Math.round(b.mediaX || 0);
                    const outY = Math.round(b.mediaY || 0);

                    if (b.type === 'video') {
                        filterComplexParts.push(
                            `[${curIdx}:v] trim=start=${sourceOffsetSec}:duration=${durSec},setpts=PTS-STARTPTS+${startSec}/TB,scale=${outW}:${outH},setsar=1 [v${curIdx}]`
                        );
                    } else {
                        filterComplexParts.push(
                            `[${curIdx}:v] loop=loop=-1:size=1,setpts=N/FRAME_RATE/TB+${startSec}/TB,trim=start=${startSec}:duration=${durSec},scale=${outW}:${outH},setsar=1 [v${curIdx}]`
                        );
                    }

                    filterComplexParts.push(
                        `${lastOverlay}[v${curIdx}] overlay=x=${outX}:y=${outY}:enable='between(t,${startSec},${endSec})' [ov${overlayIdx}]`
                    );
                    lastOverlay = `[ov${overlayIdx}]`;
                    overlayIdx++;
                }

                videoMap = lastOverlay;

                const audioStreams = [];
                for (let i = 0; i < audioBlocks.length; i++) {
                    const b = audioBlocks[i];
                    let curIdx = blockInputMap.get(b);
                    if (curIdx === undefined) {
                        curIdx = inputIdx++;
                        inputs.push('-i', b.fileObj.name);
                    }
                    const startMs = Math.max(0, Math.round((b.x / 100) * 1000));
                    const durSec = Math.max(0.01, b.w / 100).toFixed(3);
                    const sourceOffsetSec = Math.max(0, (b.sourceOffset || 0) / 100).toFixed(3);
                    const volFilter = buildFFmpegVolumeFilter(b);

                    filterComplexParts.push(
                        `[${curIdx}:a] atrim=start=${sourceOffsetSec}:duration=${durSec},asetpts=PTS-STARTPTS,aformat=channel_layouts=stereo,${volFilter},adelay=${startMs}|${startMs} [a${i}]`
                    );
                    audioStreams.push(`[a${i}]`);
                }

                if (audioStreams.length === 1) {
                    audioMap = audioStreams[0];
                } else if (audioStreams.length > 1) {
                    filterComplexParts.push(
                        `${audioStreams.join('')} amix=inputs=${audioStreams.length}:duration=longest:normalize=0 [aout]`
                    );
                    audioMap = '[aout]';
                }
            }

            const exportFmt = settings.exportFormat === 'webm' ? 'webm' : (settings.exportFormat === 'mov' ? 'mov' : 'mp4');
            const outFileName = `export.${exportFmt}`;
            const videoBitrateM = Math.max(1, Number(settings.videoBitrate) || 12);
            const audioBitrateK = settings.audioResolution || '192';
            const audioSampleRate = settings.audioSampleRate || '48000';

            const ffmpegArgs = [...inputs];
            if (filterComplexParts.length > 0) {
                ffmpegArgs.push('-filter_complex', filterComplexParts.join('; '));
            }
            ffmpegArgs.push('-map', videoMap);
            if (audioMap) {
                ffmpegArgs.push('-map', audioMap);
            }

            ffmpegArgs.push('-t', String(totalDurationSec));

            if (exportFmt === 'webm') {
                ffmpegArgs.push('-c:v', 'libvpx', '-b:v', `${videoBitrateM}M`);
                if (audioMap) {
                    ffmpegArgs.push('-c:a', 'libvorbis', '-b:a', `${audioBitrateK}k`, '-ar', String(audioSampleRate));
                }
            } else {
                ffmpegArgs.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', '-b:v', `${videoBitrateM}M`);
                if (audioMap) {
                    ffmpegArgs.push('-c:a', 'aac', '-b:a', `${audioBitrateK}k`, '-ar', String(audioSampleRate));
                }
                if (settings.fastStart !== false && exportFmt === 'mp4') {
                    ffmpegArgs.push('-movflags', '+faststart');
                }
            }

            ffmpegArgs.push(outFileName);

            showEncodeProgress = true;
            toast.innerText = 'Encoding video with FFmpeg...';
            await ffmpeg.exec(ffmpegArgs);
            showEncodeProgress = false;

            toast.innerText = 'Preparing download...';
            const data = await ffmpeg.readFile(outFileName);
            const mimeType = exportFmt === 'webm' ? 'video/webm' : (exportFmt === 'mov' ? 'video/quicktime' : 'video/mp4');
            const blob = new Blob([data.buffer || data], { type: mimeType });
            const url = URL.createObjectURL(blob);

            const activeSeq = window.ProjectManager && typeof window.ProjectManager.getActiveSequence === 'function'
                ? window.ProjectManager.getActiveSequence()
                : null;
            const seqSlug = activeSeq && activeSeq.name
                ? activeSeq.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
                : 'export';
            const a = document.createElement('a');
            a.href = url;
            a.download = `${seqSlug || 'export'}.${exportFmt}`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 10000);

            toast.innerText = 'Export Complete!';
            setTimeout(() => { if (toast) toast.remove(); }, 4000);
        } catch (e) {
            console.error('Export Error:', e);
            if (window.HyperionErrorTracker) {
                window.HyperionErrorTracker.trackError('export_error', e, {
                    stage: 'render_encode',
                    format: settings.exportFormat || 'mp4',
                    codec: settings.videoCodec || 'h264'
                });
            }
            if (toast) {
                toast.innerText = 'Export Failed. Check console for details.';
                setTimeout(() => { if (toast) toast.remove(); }, 4000);
            }
        } finally {
            for (const objUrl of createdObjectUrls) {
                try { URL.revokeObjectURL(objUrl); } catch (err) {}
            }
            if (ffmpeg) {
                for (const frameName of tempFrames) {
                    try { await ffmpeg.deleteFile(frameName); } catch (err) {}
                }
            }
        }
    });
});
