(function () {
    const undoSnapshots = new Map();

    function getState() {
        return window.appState || null;
    }

    function measureMediaDuration(file, fileType) {
        return new Promise((resolve) => {
            try {
                const url = URL.createObjectURL(file);
                const el = document.createElement(fileType === 'audio' ? 'audio' : 'video');
                el.preload = 'metadata';
                const done = (dur) => {
                    try { URL.revokeObjectURL(url); } catch (e) {}
                    resolve(dur);
                };
                el.onloadedmetadata = () => {
                    const dur = el.duration && isFinite(el.duration) && el.duration > 0 ? el.duration : 5;
                    done(dur);
                };
                el.onerror = () => done(5);
                el.src = url;
            } catch (e) {
                resolve(5);
            }
        });
    }

    function cloneSerializableBlocks(blocks) {
        if (!Array.isArray(blocks)) return [];
        return blocks.map((b) => {
            const copy = {};
            for (const key of Object.keys(b)) {
                if (key === 'mediaElement' || key === 'fileObj' || key === '_objectUrl') continue;
                copy[key] = b[key];
            }
            return JSON.parse(JSON.stringify(copy));
        });
    }

    function captureFullSnapshot(st) {
        return {
            blocks: cloneSerializableBlocks(st.blocks),
            tracks: JSON.parse(JSON.stringify(st.tracks || [])),
            projectWidth: st.projectWidth,
            projectHeight: st.projectHeight,
            fps: st.fps,
            canvasBg: st.canvasBg,
            playheadX: st.playheadX
        };
    }

    function restoreFullSnapshot(st, snap) {
        if (!st || !snap) return;
        const mediaCache = new Map();
        for (const b of (st.blocks || [])) {
            if (b.mediaElement || b.fileObj) {
                mediaCache.set(b.id, { mediaElement: b.mediaElement, fileObj: b.fileObj, _objectUrl: b._objectUrl });
                if (b.fileObj) {
                    mediaCache.set(`file:${b.fileObj.name}:${b.type}`, {
                        mediaElement: b.mediaElement,
                        fileObj: b.fileObj,
                        _objectUrl: b._objectUrl
                    });
                }
            }
        }

        st.tracks = JSON.parse(JSON.stringify(snap.tracks || st.tracks));
        st.projectWidth = snap.projectWidth || st.projectWidth;
        st.projectHeight = snap.projectHeight || st.projectHeight;
        st.fps = snap.fps || st.fps;
        st.canvasBg = snap.canvasBg || st.canvasBg;
        st.playheadX = typeof snap.playheadX === 'number' ? snap.playheadX : st.playheadX;

        const binItems = (window.mediaBinState && Array.isArray(window.mediaBinState.items))
            ? window.mediaBinState.items
            : [];

        st.blocks = (snap.blocks || []).map((raw) => {
            const b = JSON.parse(JSON.stringify(raw));
            const cached = mediaCache.get(b.id) || (b.name ? mediaCache.get(`file:${b.name}:${b.type}`) : null);
            if (cached) {
                b.mediaElement = cached.mediaElement;
                b.fileObj = cached.fileObj;
                b._objectUrl = cached._objectUrl;
            } else if (b.type === 'video' || b.type === 'audio' || b.type === 'image') {
                const item = binItems.find((m) => (b.mediaId && m.dbRecord && m.dbRecord.id === b.mediaId) || (m.file && m.file.name === b.name));
                if (item && item.file) {
                    b.fileObj = item.file;
                    const objUrl = URL.createObjectURL(item.file);
                    b._objectUrl = objUrl;
                    if (b.type === 'image') {
                        const img = new Image();
                        img.onload = () => { st.isDirty = true; };
                        img.src = objUrl;
                        b.mediaElement = img;
                    } else {
                        const el = document.createElement(b.type);
                        el.src = objUrl;
                        el.muted = Boolean(b.muted);
                        el.load();
                        b.mediaElement = el;
                    }
                }
            }
            if (b.type === 'video' && b.mediaElement) {
                b.mediaElement.muted = Boolean(b.muted);
            }
            return b;
        });

        st.targetBlock = null;
        st.selectedKeyframe = null;
        st.isDirty = true;

        syncActiveSequenceMeta(st);
        refreshStudioUI(st);
    }

    function syncActiveSequenceMeta(st) {
        if (window.ProjectManager && typeof window.ProjectManager.getActiveSequence === 'function') {
            const seq = window.ProjectManager.getActiveSequence();
            if (seq) {
                seq.width = st.projectWidth;
                seq.height = st.projectHeight;
                seq.fps = st.fps;
                seq.canvasBg = st.canvasBg;
            }
        }
    }

    function refreshStudioUI(st) {
        if (typeof window.updateTrackNames === 'function') window.updateTrackNames();
        if (typeof window.renderTrackHeaders === 'function') window.renderTrackHeaders();
        if (typeof window.updatePreviewBoxSize === 'function') window.updatePreviewBoxSize();
        if (typeof window.updateToolbarActionStates === 'function') window.updateToolbarActionStates();
        if (typeof window.updatePropertiesPanel === 'function') window.updatePropertiesPanel(st.targetBlock);
        if (window.ProjectManager && typeof window.ProjectManager.renderExportPanelSummary === 'function') {
            window.ProjectManager.renderExportPanelSummary();
        }
        const metaEl = document.getElementById('header-sequence-meta');
        if (metaEl && st) {
            metaEl.textContent = `${st.projectWidth || 1920}×${st.projectHeight || 1080} · ${st.fps || 30} fps`;
        }
        if (typeof window.saveProjectToDB === 'function') {
            window.saveProjectToDB();
        }
    }

    function ensureTrackForType(st, requiredType, startX, width, preferredTrackIdx) {
        const endX = startX + width;
        if (
            typeof preferredTrackIdx === 'number' &&
            st.tracks[preferredTrackIdx] &&
            st.tracks[preferredTrackIdx].type === requiredType
        ) {
            return preferredTrackIdx;
        }

        for (let i = 0; i < st.tracks.length; i++) {
            if (st.tracks[i].type !== requiredType) continue;
            const overlaps = st.blocks.some((b) => b.track === i && b.x < endX && (b.x + b.w) > startX);
            if (!overlaps) return i;
        }

        if (requiredType === 'video' || requiredType === 'vfx') {
            st.tracks.unshift({
                id: 'tr-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
                type: requiredType,
                name: ''
            });
            st.blocks.forEach((b) => { b.track += 1; });
            return 0;
        }

        st.tracks.push({
            id: 'tr-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
            type: requiredType,
            name: ''
        });
        return st.tracks.length - 1;
    }

    function findTargetBlock(st, action) {
        if (action.targetId) {
            const byId = st.blocks.find((b) => b.id === action.targetId);
            if (byId) return byId;
        }
        if (action.targetName) {
            const q = String(action.targetName).toLowerCase();
            const exact = st.blocks.find((b) => (b.name || '').toLowerCase() === q);
            if (exact) return exact;
            const partial = st.blocks.find((b) => (b.name || '').toLowerCase().includes(q));
            if (partial) return partial;
        }
        if (typeof action.targetIndex === 'number' && st.blocks[action.targetIndex]) {
            return st.blocks[action.targetIndex];
        }
        return st.targetBlock || null;
    }

    function findMediaItem(action) {
        const items = (window.mediaBinState && Array.isArray(window.mediaBinState.items))
            ? window.mediaBinState.items
            : [];
        if (action.mediaId !== undefined && action.mediaId !== null) {
            const byId = items.find((m) => m.dbRecord && String(m.dbRecord.id) === String(action.mediaId));
            if (byId) return byId;
        }
        if (action.mediaName) {
            const q = String(action.mediaName).toLowerCase();
            const exact = items.find((m) => m.file && m.file.name.toLowerCase() === q);
            if (exact) return exact;
            const partial = items.find((m) => m.file && m.file.name.toLowerCase().includes(q));
            if (partial) return partial;
        }
        return null;
    }

    async function applyPlan(yamlText, planKey = null) {
        const st = getState();
        if (!st) throw new Error('Editor state is not ready.');
        if (typeof window.HyperionYamlParser !== 'function') {
            throw new Error('Timeline plan engine is still loading.');
        }

        const doc = window.HyperionYamlParser(yamlText);
        if (!doc || typeof doc !== 'object' || !Array.isArray(doc.actions) || doc.actions.length === 0) {
            throw new Error('The edit plan did not contain any valid actions.');
        }

        st.isPlaying = false;
        if (typeof window.updatePlayPauseUI === 'function') window.updatePlayPauseUI();

        const fullSnap = captureFullSnapshot(st);
        if (planKey) {
            undoSnapshots.set(String(planKey), fullSnap);
        }
        st.undoStack.push(cloneSerializableBlocks(st.blocks));
        if (st.undoStack.length > 50) st.undoStack.shift();
        st.redoStack = [];

        let lastTouchedBlock = null;

        try {
            for (const act of doc.actions) {
                if (!act || typeof act !== 'object') continue;
                const op = String(act.op || '').trim();

                if (op === 'set_sequence') {
                    if (typeof act.width === 'number' && act.width >= 128) st.projectWidth = Math.round(act.width);
                    if (typeof act.height === 'number' && act.height >= 128) st.projectHeight = Math.round(act.height);
                    if (typeof act.fps === 'number' && act.fps > 0) st.fps = Number(act.fps);
                    if (typeof act.canvasBg === 'string' && act.canvasBg.trim()) st.canvasBg = act.canvasBg.trim();
                    syncActiveSequenceMeta(st);
                } else if (op === 'set_playhead') {
                    const sec = Number(act.timeSec);
                    if (isFinite(sec)) {
                        st.playheadX = Math.max(0, Math.round(sec * 100));
                    }
                } else if (op === 'add_track') {
                    const tType = ['video', 'audio', 'vfx'].includes(act.trackType) ? act.trackType : 'video';
                    const pos = act.position === 'bottom' ? 'bottom' : (tType === 'audio' ? 'bottom' : 'top');
                    const newTrack = {
                        id: 'tr-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
                        type: tType,
                        name: ''
                    };
                    if (pos === 'top') {
                        st.tracks.unshift(newTrack);
                        st.blocks.forEach((b) => { b.track += 1; });
                    } else {
                        st.tracks.push(newTrack);
                    }
                } else if (op === 'add_clip') {
                    const mediaItem = findMediaItem(act);
                    if (!mediaItem || !mediaItem.file) continue;

                    const file = mediaItem.file;
                    const rawType = file.type ? file.type.split('/')[0] : 'video';
                    const fileType = rawType === 'audio' ? 'audio' : (rawType === 'image' ? 'image' : 'video');
                    const requiredTrackType = fileType === 'audio' ? 'audio' : 'video';

                    let durSec = typeof act.durationSec === 'number' && act.durationSec > 0 ? act.durationSec : null;
                    if (!durSec) {
                        durSec = (fileType === 'video' || fileType === 'audio')
                            ? await measureMediaDuration(file, fileType)
                            : 5;
                    }

                    const startX = Math.max(0, Math.round((Number(act.startSec) || 0) * 100));
                    const w = Math.max(40, Math.round(durSec * 100));
                    const trackIdx = ensureTrackForType(
                        st,
                        requiredTrackType,
                        startX,
                        w,
                        typeof act.track === 'number' ? act.track : undefined
                    );

                    const objectUrl = URL.createObjectURL(file);
                    let mediaElement = null;
                    if (fileType === 'image') {
                        mediaElement = new Image();
                        mediaElement.onload = () => { st.isDirty = true; };
                        mediaElement.src = objectUrl;
                    } else {
                        mediaElement = document.createElement(fileType);
                        mediaElement.src = objectUrl;
                        mediaElement.muted = Boolean(act.muted);
                        mediaElement.preload = 'auto';
                        mediaElement.addEventListener('loadeddata', () => { st.isDirty = true; });
                        mediaElement.load();
                    }

                    const newBlock = {
                        id: 'b-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
                        track: trackIdx,
                        x: startX,
                        w,
                        sourceOffset: typeof act.sourceOffsetSec === 'number' ? Math.max(0, Math.round(act.sourceOffsetSec * 100)) : 0,
                        name: file.name || 'Media',
                        mediaId: mediaItem.dbRecord ? mediaItem.dbRecord.id : null,
                        color: fileType === 'audio' ? '#10b981' : (fileType === 'image' ? '#8b5cf6' : '#3b82f6'),
                        type: fileType,
                        mediaElement,
                        _objectUrl: objectUrl,
                        duration: durSec,
                        fileObj: file,
                        opacity: typeof act.opacity === 'number' ? Math.max(0, Math.min(1, act.opacity)) : 1,
                        rotation: typeof act.rotation === 'number' ? act.rotation : 0,
                        volume: typeof act.volume === 'number' ? Math.max(0, Math.min(1, act.volume)) : 1,
                        muted: Boolean(act.muted),
                        keyframes: {}
                    };
                    st.blocks.push(newBlock);
                    lastTouchedBlock = newBlock;
                } else if (op === 'add_text') {
                    const startX = typeof act.startSec === 'number'
                        ? Math.max(0, Math.round(act.startSec * 100))
                        : Math.max(0, Math.round(st.playheadX));
                    const durSec = typeof act.durationSec === 'number' && act.durationSec > 0 ? act.durationSec : 4;
                    const w = Math.max(40, Math.round(durSec * 100));
                    const trackIdx = ensureTrackForType(
                        st,
                        'video',
                        startX,
                        w,
                        typeof act.track === 'number' ? act.track : undefined
                    );
                    const textContent = String(act.text || 'Headline Text');
                    const snippet = textContent.trim().split('\n')[0].slice(0, 22);
                    const newTextBlock = {
                        id: 'b-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
                        track: trackIdx,
                        x: startX,
                        w,
                        name: snippet ? `Text: ${snippet}` : 'Text Layer',
                        color: '#ec4899',
                        type: 'text',
                        textContent,
                        fontFamily: act.fontFamily || window.__selectedDefaultFont || 'Satoshi',
                        fontSize: typeof act.fontSize === 'number' ? Math.max(12, Math.round(act.fontSize)) : 72,
                        fontWeight: String(act.fontWeight || '700'),
                        fontStyle: act.fontStyle === 'italic' ? 'italic' : 'normal',
                        textColor: act.textColor || '#ffffff',
                        textAlign: ['left', 'center', 'right'].includes(act.textAlign) ? act.textAlign : 'center',
                        bgEnabled: Boolean(act.bgEnabled),
                        bgColor: act.bgColor || 'rgba(0,0,0,0.65)',
                        bgPadding: typeof act.bgPadding === 'number' ? act.bgPadding : 16,
                        strokeWidth: typeof act.strokeWidth === 'number' ? act.strokeWidth : 0,
                        strokeColor: act.strokeColor || '#000000',
                        shadowEnabled: Boolean(act.shadowEnabled),
                        lineHeight: typeof act.lineHeight === 'number' ? act.lineHeight : 1.25,
                        letterSpacing: typeof act.letterSpacing === 'number' ? act.letterSpacing : 0,
                        placement: act.placement || null,
                        opacity: typeof act.opacity === 'number' ? Math.max(0, Math.min(1, act.opacity)) : 1,
                        rotation: typeof act.rotation === 'number' ? act.rotation : 0,
                        keyframes: {}
                    };
                    if (window.TextEngine) {
                        window.TextEngine.ensureTextTransformDefaults(newTextBlock, st.projectWidth || 1920, st.projectHeight || 1080);
                    }
                    st.blocks.push(newTextBlock);
                    lastTouchedBlock = newTextBlock;
                } else if (op === 'add_vfx') {
                    const effectId = String(act.effect || 'blur').toLowerCase();
                    const preset = (window.VFXEngine && Array.isArray(window.VFXEngine.availableEffects))
                        ? window.VFXEngine.availableEffects.find((e) => e.id === effectId)
                        : null;
                    const defaultParams = preset ? JSON.parse(JSON.stringify(preset.defaultParams)) : { type: effectId };
                    const mergedParams = { ...defaultParams, ...(act.params && typeof act.params === 'object' ? act.params : {}), type: effectId };

                    const startX = typeof act.startSec === 'number'
                        ? Math.max(0, Math.round(act.startSec * 100))
                        : Math.max(0, Math.round(st.playheadX));
                    const durSec = typeof act.durationSec === 'number' && act.durationSec > 0 ? act.durationSec : 3;
                    const w = Math.max(40, Math.round(durSec * 100));
                    const trackIdx = ensureTrackForType(
                        st,
                        'vfx',
                        startX,
                        w,
                        typeof act.track === 'number' ? act.track : undefined
                    );

                    const vfxBlock = {
                        id: 'block-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
                        track: trackIdx,
                        type: 'vfx',
                        name: preset ? preset.name : effectId,
                        x: startX,
                        w,
                        color: '#f59e0b',
                        vfxParams: mergedParams,
                        keyframes: {}
                    };
                    st.blocks.push(vfxBlock);
                    lastTouchedBlock = vfxBlock;
                } else if (op === 'update_clip') {
                    const target = findTargetBlock(st, act);
                    if (!target) continue;

                    if (typeof act.startSec === 'number') target.x = Math.max(0, Math.round(act.startSec * 100));
                    if (typeof act.durationSec === 'number' && act.durationSec > 0) target.w = Math.max(20, Math.round(act.durationSec * 100));
                    if (typeof act.track === 'number' && st.tracks[act.track]) target.track = act.track;
                    if (typeof act.opacity === 'number') target.opacity = Math.max(0, Math.min(1, act.opacity));
                    if (typeof act.rotation === 'number') target.rotation = act.rotation;
                    if (typeof act.volume === 'number') target.volume = Math.max(0, Math.min(1, act.volume));
                    if (typeof act.muted === 'boolean') {
                        target.muted = act.muted;
                        if (target.mediaElement) target.mediaElement.muted = act.muted;
                    }
                    if (target.type === 'text') {
                        if (typeof act.text === 'string') {
                            target.textContent = act.text;
                            const snip = act.text.trim().split('\n')[0].slice(0, 22);
                            target.name = snip ? `Text: ${snip}` : target.name;
                        }
                        if (typeof act.fontSize === 'number') target.fontSize = Math.max(12, Math.round(act.fontSize));
                        if (typeof act.fontFamily === 'string') target.fontFamily = act.fontFamily;
                        if (typeof act.textColor === 'string') target.textColor = act.textColor;
                        if (typeof act.fontWeight === 'string') target.fontWeight = act.fontWeight;
                        if (typeof act.textAlign === 'string') target.textAlign = act.textAlign;
                        if (typeof act.bgEnabled === 'boolean') target.bgEnabled = act.bgEnabled;
                        if (typeof act.bgColor === 'string') target.bgColor = act.bgColor;
                    }
                    if (typeof act.xPos === 'number') target.canvasX = act.xPos;
                    if (typeof act.yPos === 'number') target.canvasY = act.yPos;
                    if (typeof act.scale === 'number' && act.scale > 0) {
                        const baseW = target.canvasW || st.projectWidth || 1920;
                        const baseH = target.canvasH || st.projectHeight || 1080;
                        target.canvasW = Math.round(baseW * act.scale);
                        target.canvasH = Math.round(baseH * act.scale);
                    }
                    if (target.type === 'vfx' && act.vfxParams && typeof act.vfxParams === 'object') {
                        target.vfxParams = { ...(target.vfxParams || {}), ...act.vfxParams };
                    }
                    lastTouchedBlock = target;
                } else if (op === 'split_clip') {
                    const target = findTargetBlock(st, act);
                    if (!target) continue;
                    const cutX = typeof act.atSec === 'number' ? Math.round(act.atSec * 100) : Math.round(st.playheadX);
                    if (cutX <= target.x || cutX >= target.x + target.w) continue;

                    const splitPoint = cutX - target.x;
                    const originalW = target.w;
                    const rightPiece = { ...target };
                    rightPiece.id = 'b-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
                    rightPiece.x = cutX;
                    rightPiece.w = originalW - splitPoint;
                    rightPiece.sourceOffset = (target.sourceOffset || 0) + splitPoint;
                    if (rightPiece.vfxParams) rightPiece.vfxParams = JSON.parse(JSON.stringify(rightPiece.vfxParams));
                    if ((rightPiece.type === 'video' || rightPiece.type === 'audio') && rightPiece.fileObj) {
                        const url = URL.createObjectURL(rightPiece.fileObj);
                        const el = document.createElement(rightPiece.type);
                        el.src = url;
                        el.muted = Boolean(rightPiece.muted);
                        el.load();
                        rightPiece.mediaElement = el;
                        rightPiece._objectUrl = url;
                    }
                    if (window.KeyframeEngine) {
                        window.KeyframeEngine.splitKeyframes(target, rightPiece, splitPoint);
                    }
                    target.w = splitPoint;
                    st.blocks.push(rightPiece);
                    lastTouchedBlock = rightPiece;
                } else if (op === 'split_audio') {
                    const target = findTargetBlock(st, act);
                    if (!target || target.type !== 'video') continue;
                    target.muted = true;
                    if (target.mediaElement) target.mediaElement.muted = true;
                    const audioTrackIdx = ensureTrackForType(st, 'audio', target.x, target.w);
                    let audioEl = null;
                    let audioUrl = null;
                    if (target.fileObj) {
                        audioUrl = URL.createObjectURL(target.fileObj);
                        audioEl = document.createElement('audio');
                        audioEl.src = audioUrl;
                        audioEl.load();
                    }
                    const audioBlock = {
                        id: 'b-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
                        track: audioTrackIdx,
                        x: target.x,
                        w: target.w,
                        sourceOffset: target.sourceOffset || 0,
                        name: (target.name || 'Video') + ' (Audio)',
                        mediaId: target.mediaId || null,
                        color: '#10b981',
                        type: 'audio',
                        mediaElement: audioEl,
                        _objectUrl: audioUrl,
                        duration: target.duration,
                        fileObj: target.fileObj,
                        volume: target.volume !== undefined ? target.volume : 1,
                        keyframes: {}
                    };
                    st.blocks.push(audioBlock);
                    lastTouchedBlock = audioBlock;
                } else if (op === 'delete_clip') {
                    const target = findTargetBlock(st, act);
                    if (!target) continue;
                    if (target.mediaElement && typeof target.mediaElement.pause === 'function') {
                        target.mediaElement.pause();
                    }
                    st.blocks = st.blocks.filter((b) => b.id !== target.id);
                    if (st.targetBlock && st.targetBlock.id === target.id) {
                        st.targetBlock = null;
                    }
                } else if (op === 'add_keyframe') {
                    const target = findTargetBlock(st, act) || lastTouchedBlock;
                    if (!target || !window.KeyframeEngine) continue;
                    const prop = String(act.prop || 'opacity');
                    const offset = Math.max(0, Math.min(target.w, Math.round((Number(act.offsetSec) || 0) * 100)));
                    const easing = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold'].includes(act.easing)
                        ? act.easing
                        : 'easeInOut';
                    window.KeyframeEngine.setKeyframe(target, prop, offset, act.value, easing);
                    lastTouchedBlock = target;
                }
            }
        } catch (err) {
            restoreFullSnapshot(st, fullSnap);
            throw err;
        }

        if (lastTouchedBlock && st.blocks.some((b) => b.id === lastTouchedBlock.id)) {
            st.targetBlock = lastTouchedBlock;
        }
        st.selectedKeyframe = null;
        st.isDirty = true;
        refreshStudioUI(st);
        return true;
    }

    function undoPlan(planKey) {
        const st = getState();
        const snap = undoSnapshots.get(String(planKey));
        if (!st || !snap) return false;
        restoreFullSnapshot(st, snap);
        undoSnapshots.delete(String(planKey));
        return true;
    }

    function canUndoPlan(planKey) {
        return undoSnapshots.has(String(planKey));
    }

    window.HyperionYamlEngine = {
        applyPlan,
        undoPlan,
        canUndoPlan
    };
})();
