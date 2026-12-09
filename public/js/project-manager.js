(function () {
    const pmState = {
        initialized: false,
        activeProject: null,
        sequences: [],
        activeSequenceId: null,
        workspaceMode: 'editing', // 'assembly' | 'editing' | 'effects' | 'text' | 'export'
        sequenceRuntimeCache: new Map(), // seqId -> { undoStack, redoStack, targetBlockId }
        saveTimer: null,
        hubSearch: '',
        contextSequenceId: null
    };

    try {
        const savedWs = localStorage.getItem('hyperedit_workspace');
        if (['assembly', 'editing', 'effects', 'text', 'export'].includes(savedWs)) {
            pmState.workspaceMode = savedWs;
        }
    } catch (e) {}

    function getEditorState() {
        return window.appState || null;
    }

    function showStudioToast(message, isError = false) {
        let toast = document.getElementById('studio-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'studio-toast';
            toast.className = 'fixed bottom-5 right-5 z-[9999] px-4 py-2.5 rounded-xl border text-xs font-medium transition-all duration-200 pointer-events-none';
            document.body.appendChild(toast);
        }
        toast.style.backgroundColor = 'var(--panel-bg)';
        toast.style.borderColor = isError ? '#ef4444' : 'var(--border-color)';
        toast.style.color = isError ? '#fca5a5' : 'var(--text-main)';
        toast.textContent = message;
        toast.classList.remove('hidden', 'opacity-0');
        clearTimeout(toast._hideTimer);
        toast._hideTimer = setTimeout(() => {
            toast.classList.add('opacity-0');
            setTimeout(() => toast.classList.add('hidden'), 200);
        }, 2600);
    }

    function teardownTimelineRuntime() {
        const st = getEditorState();
        if (!st) return;

        st.isPlaying = false;
        if (typeof window.updatePlayPauseUI === 'function') {
            window.updatePlayPauseUI();
        }

        if (Array.isArray(st.blocks)) {
            for (const block of st.blocks) {
                if (block.mediaElement) {
                    try {
                        if (typeof block.mediaElement.pause === 'function') {
                            block.mediaElement.pause();
                        }
                        if ('src' in block.mediaElement) {
                            block.mediaElement.removeAttribute('src');
                            if (typeof block.mediaElement.load === 'function') {
                                block.mediaElement.load();
                            }
                        }
                    } catch (e) {}
                }
                if (block._objectUrl) {
                    try { URL.revokeObjectURL(block._objectUrl); } catch (e) {}
                    delete block._objectUrl;
                }
            }
        }

        st.dragging = false;
        st.action = null;
        st.activeSnapX = null;
        st.targetBlock = null;
        st.selectedKeyframe = null;
    }

    function serializeBlocksForStorage(blocks) {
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

    function captureActiveSequenceSnapshot() {
        const st = getEditorState();
        const currentSeq = pmState.sequences.find((s) => s.id === pmState.activeSequenceId);
        if (!st || !currentSeq) return null;

        pmState.sequenceRuntimeCache.set(currentSeq.id, {
            undoStack: Array.isArray(st.undoStack) ? JSON.parse(JSON.stringify(st.undoStack)) : [],
            redoStack: Array.isArray(st.redoStack) ? JSON.parse(JSON.stringify(st.redoStack)) : [],
            targetBlockId: st.targetBlock ? st.targetBlock.id : null
        });

        const updatedSeq = {
            ...currentSeq,
            width: st.projectWidth || currentSeq.width || 1920,
            height: st.projectHeight || currentSeq.height || 1080,
            fps: st.fps || currentSeq.fps || 30,
            canvasBg: st.canvasBg || currentSeq.canvasBg || '#000000',
            zoom: typeof st.zoom === 'number' ? st.zoom : 1.0,
            scrollX: typeof st.scrollX === 'number' ? st.scrollX : 0,
            playheadX: typeof st.playheadX === 'number' ? st.playheadX : 0,
            snappingEnabled: Boolean(st.snappingEnabled),
            tracks: JSON.parse(JSON.stringify(st.tracks || [])),
            blocks: serializeBlocksForStorage(st.blocks || [])
        };

        const idx = pmState.sequences.findIndex((s) => s.id === currentSeq.id);
        if (idx >= 0) pmState.sequences[idx] = updatedSeq;
        return updatedSeq;
    }

    async function saveActiveSequenceNow() {
        if (pmState.saveTimer) {
            clearTimeout(pmState.saveTimer);
            pmState.saveTimer = null;
        }
        const snapshot = captureActiveSequenceSnapshot();
        if (snapshot && typeof saveSequenceToDB === 'function') {
            await saveSequenceToDB(snapshot);
        }
    }

    function scheduleSequenceSave() {
        if (!pmState.initialized || !pmState.activeSequenceId) return;
        clearTimeout(pmState.saveTimer);
        pmState.saveTimer = setTimeout(() => {
            saveActiveSequenceNow().catch((err) => {
                console.error('Auto-save sequence failed:', err);
                if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { action: 'autosave_sequence' });
            });
        }, 320);
    }

    function resolveMediaFileForBlock(block) {
        const items = (window.mediaBinState && Array.isArray(window.mediaBinState.items))
            ? window.mediaBinState.items
            : [];
        if (block.mediaId) {
            const byId = items.find((m) => m.dbRecord && m.dbRecord.id === block.mediaId);
            if (byId) return byId;
        }
        if (block.name) {
            const byName = items.find((m) => m.file && m.file.name === block.name);
            if (byName) return byName;
        }
        return null;
    }

    function hydrateSequenceIntoEditor(seq) {
        const st = getEditorState();
        if (!st || !seq) return;

        pmState.activeSequenceId = seq.id;
        const projSettings = (pmState.activeProject && pmState.activeProject.settings) || window.DEFAULT_SETTINGS || {};

        st.projectWidth = seq.width || projSettings.width || 1920;
        st.projectHeight = seq.height || projSettings.height || 1080;
        st.fps = seq.fps || projSettings.fps || 30;
        st.canvasBg = seq.canvasBg || projSettings.canvasBg || '#000000';
        st.zoom = typeof seq.zoom === 'number' ? seq.zoom : 1.0;
        st.scrollX = typeof seq.scrollX === 'number' ? seq.scrollX : 0;
        st.playheadX = typeof seq.playheadX === 'number' ? seq.playheadX : 0;
        st.snappingEnabled = seq.snappingEnabled !== undefined ? Boolean(seq.snappingEnabled) : true;
        st.tracks = Array.isArray(seq.tracks) && seq.tracks.length > 0
            ? JSON.parse(JSON.stringify(seq.tracks))
            : [
                { id: 't-v2', type: 'video', name: 'V2' },
                { id: 't-v1', type: 'video', name: 'V1' },
                { id: 't-a1', type: 'audio', name: 'A1' }
            ];

        const hydratedBlocks = [];
        const rawBlocks = Array.isArray(seq.blocks) ? seq.blocks : [];
        for (const raw of rawBlocks) {
            const block = JSON.parse(JSON.stringify(raw));
            if (block.type === 'video' || block.type === 'audio' || block.type === 'image') {
                const mediaItem = resolveMediaFileForBlock(block);
                if (mediaItem && mediaItem.file) {
                    block.fileObj = mediaItem.file;
                    if (mediaItem.dbRecord && mediaItem.dbRecord.id) {
                        block.mediaId = mediaItem.dbRecord.id;
                    }
                    const objUrl = URL.createObjectURL(mediaItem.file);
                    block._objectUrl = objUrl;
                    if (block.type === 'image') {
                        const img = new Image();
                        img.onload = () => { st.isDirty = true; };
                        img.src = objUrl;
                        block.mediaElement = img;
                    } else {
                        const el = document.createElement(block.type);
                        el.src = objUrl;
                        el.muted = Boolean(block.muted);
                        el.preload = 'auto';
                        el.addEventListener('loadeddata', () => { st.isDirty = true; });
                        el.load();
                        block.mediaElement = el;
                    }
                }
            }
            hydratedBlocks.push(block);
        }
        st.blocks = hydratedBlocks;

        const cached = pmState.sequenceRuntimeCache.get(seq.id);
        if (cached) {
            st.undoStack = JSON.parse(JSON.stringify(cached.undoStack || []));
            st.redoStack = JSON.parse(JSON.stringify(cached.redoStack || []));
            st.targetBlock = cached.targetBlockId
                ? st.blocks.find((b) => b.id === cached.targetBlockId) || null
                : null;
        } else {
            st.undoStack = [];
            st.redoStack = [];
            st.targetBlock = null;
        }
        st.selectedKeyframe = null;

        if (typeof window.updateTrackNames === 'function') window.updateTrackNames();
        if (typeof window.renderTrackHeaders === 'function') window.renderTrackHeaders();
        if (typeof window.updateZoomUI === 'function') window.updateZoomUI();
        if (typeof window.updateToolbarActionStates === 'function') window.updateToolbarActionStates();
        if (typeof window.updatePropertiesPanel === 'function') window.updatePropertiesPanel(st.targetBlock);
        if (typeof window.updatePreviewBoxSize === 'function') window.updatePreviewBoxSize();

        st.isDirty = true;
        renderSequenceTabs();
        renderExportPanelSummary();
        updateHeaderProjectUI();
        window.dispatchEvent(new CustomEvent('hyperion-sequence-activated', {
            detail: {
                projectId: pmState.activeProject ? pmState.activeProject.id : null,
                sequenceId: seq.id
            }
        }));
    }

    function updateHeaderProjectUI() {
        const nameEl = document.getElementById('header-project-name');
        const proj = pmState.activeProject;

        if (nameEl) {
            nameEl.textContent = proj ? proj.name : 'Project';
        }
    }

    function formatRatioBadge(w, h) {
        if (!w || !h) return '16:9';
        const r = w / h;
        if (Math.abs(r - 16 / 9) < 0.08) return '16:9';
        if (Math.abs(r - 9 / 16) < 0.08) return '9:16';
        if (Math.abs(r - 1) < 0.06) return '1:1';
        if (Math.abs(r - 4 / 3) < 0.08) return '4:3';
        return `${w}×${h}`;
    }

    function renderSequenceTabs() {
        const listEl = document.getElementById('sequence-tabs-list');
        if (!listEl) return;
        listEl.innerHTML = '';

        pmState.sequences.forEach((seq) => {
            const isActive = seq.id === pmState.activeSequenceId;
            const tab = document.createElement('div');
            tab.className = `group flex items-center gap-2 px-3 py-1 rounded-xl text-xs cursor-pointer transition-all shrink-0 select-none border ${
                isActive
                    ? 'bg-[var(--element-bg)] text-[var(--text-main)] border-[var(--border-color)] font-semibold'
                    : 'bg-transparent text-[var(--text-muted)] border-transparent hover:bg-[var(--element-bg)]/60 hover:text-[var(--text-main)] font-medium'
            }`;

            const clipCount = Array.isArray(seq.blocks) ? seq.blocks.length : 0;
            tab.innerHTML = `
                <i data-lucide="clapperboard" class="w-3.5 h-3.5 shrink-0 ${isActive ? 'text-blue-400' : 'text-[var(--text-muted)]'} pointer-events-none"></i>
                <span class="truncate max-w-[140px]">${escapeHtml(seq.name)}</span>
                <span class="text-[10px] font-mono tabular-nums text-[var(--text-muted)]">${formatRatioBadge(seq.width, seq.height)}</span>
                <button type="button" class="seq-menu-trigger opacity-60 hover:opacity-100 p-0.5 rounded-md hover:bg-[var(--panel-bg)] transition-opacity cursor-pointer" title="Sequence options">
                    <i data-lucide="more-horizontal" class="w-3 h-3 pointer-events-none"></i>
                </button>
            `;

            tab.addEventListener('click', (e) => {
                if (e.target.closest('.seq-menu-trigger')) return;
                if (seq.id !== pmState.activeSequenceId) {
                    switchSequence(seq.id);
                }
            });

            tab.addEventListener('dblclick', (e) => {
                if (e.target.closest('.seq-menu-trigger')) return;
                promptRenameSequence(seq);
            });

            tab.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                showSequenceContextMenu(e.clientX, e.clientY, seq.id);
            });

            const menuBtn = tab.querySelector('.seq-menu-trigger');
            if (menuBtn) {
                menuBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const rect = menuBtn.getBoundingClientRect();
                    showSequenceContextMenu(rect.left, rect.bottom + 6, seq.id);
                });
            }

            listEl.appendChild(tab);
        });

        if (window.lucide) window.lucide.createIcons();
    }

    function showSequenceContextMenu(clientX, clientY, sequenceId) {
        pmState.contextSequenceId = sequenceId;
        const menu = document.getElementById('sequence-context-menu');
        if (!menu) return;

        const delBtn = document.getElementById('seq-menu-delete');
        if (delBtn) {
            const disabled = pmState.sequences.length <= 1;
            delBtn.disabled = disabled;
            delBtn.classList.toggle('opacity-40', disabled);
        }

        const w = 170;
        const h = 150;
        menu.style.left = `${Math.min(window.innerWidth - w - 12, Math.max(12, clientX))}px`;
        menu.style.top = `${Math.min(window.innerHeight - h - 12, Math.max(12, clientY))}px`;
        menu.classList.remove('hidden');
        if (window.lucide) window.lucide.createIcons();
    }

    function hideSequenceContextMenu() {
        const menu = document.getElementById('sequence-context-menu');
        if (menu) menu.classList.add('hidden');
        pmState.contextSequenceId = null;
    }

    function setWorkspaceMode(mode) {
        if (!['assembly', 'editing', 'effects', 'text', 'export'].includes(mode)) {
            mode = 'editing';
        }
        pmState.workspaceMode = mode;
        try {
            localStorage.setItem('hyperedit_workspace', mode);
        } catch (e) {}

        document.querySelectorAll('.workspace-mode-btn').forEach((btn) => {
            const active = btn.getAttribute('data-workspace') === mode;
            btn.classList.toggle('bg-[var(--panel-bg)]', active);
            btn.classList.toggle('text-[var(--text-main)]', active);
            btn.classList.toggle('border-[var(--border-color)]', active);
            btn.classList.toggle('text-[var(--text-muted)]', !active);
            btn.classList.toggle('border-transparent', !active);
        });

        document.querySelectorAll('[data-workspace-menu]').forEach((btn) => {
            const active = btn.getAttribute('data-workspace-menu') === mode;
            const check = btn.querySelector('.workspace-menu-check');
            if (check) {
                check.classList.toggle('hidden', !active);
            }
        });

        const mediaAside = document.getElementById('media-bin-aside');
        const rightAside = document.getElementById('right-inspector-aside');
        const exportDrawer = document.getElementById('export-panel-content');

        if (mediaAside && !mediaAside.dataset.customWidth) {
            mediaAside.classList.remove('md:w-64', 'md:w-80', 'md:w-56');
            if (mode === 'assembly') {
                mediaAside.classList.add('md:w-80');
            } else if (mode === 'effects' || mode === 'text') {
                mediaAside.classList.add('md:w-56');
            } else {
                mediaAside.classList.add('md:w-64');
            }
        }

        if (rightAside && !rightAside.dataset.customWidth) {
            rightAside.classList.remove('md:w-72', 'md:w-80');
            if (mode === 'effects' || mode === 'text' || mode === 'export') {
                rightAside.classList.add('md:w-80');
            } else {
                rightAside.classList.add('md:w-72');
            }
        }

        if (typeof window.switchRightPanelTab === 'function') {
            if (mode === 'effects') {
                window.switchRightPanelTab('vfx');
            } else if (mode === 'text') {
                window.switchRightPanelTab('text');
                if (typeof window.renderFontsLibraryList === 'function') window.renderFontsLibraryList();
            } else if (mode === 'export') {
                window.switchRightPanelTab('export');
                renderExportPanelSummary();
            } else {
                window.switchRightPanelTab('properties');
            }
        } else if (exportDrawer) {
            exportDrawer.classList.toggle('hidden', mode !== 'export');
        }

        setTimeout(() => {
            if (typeof window.updatePreviewBoxSize === 'function') window.updatePreviewBoxSize();
            const st = getEditorState();
            if (st) st.isDirty = true;
            window.dispatchEvent(new Event('resize'));
        }, 40);
    }

    async function renderExportPanelSummary() {
        const seqNameEl = document.getElementById('export-panel-seq-name');
        const resEl = document.getElementById('export-panel-resolution');
        const durEl = document.getElementById('export-panel-duration');
        const fmtEl = document.getElementById('export-panel-format');

        const seq = pmState.sequences.find((s) => s.id === pmState.activeSequenceId);
        const st = getEditorState();
        const settings = typeof getSettingsFromDB === 'function'
            ? await getSettingsFromDB(pmState.activeProject?.id)
            : (window.DEFAULT_SETTINGS || {});

        if (seqNameEl) seqNameEl.textContent = seq ? seq.name : 'Sequence 1';
        if (resEl && st) resEl.textContent = `${st.projectWidth || 1920}×${st.projectHeight || 1080} · ${st.fps || 30} fps`;
        if (durEl && st) {
            let maxEnd = 0;
            for (const b of (st.blocks || [])) {
                if (b.x + b.w > maxEnd) maxEnd = b.x + b.w;
            }
            const totalSec = Math.floor(maxEnd / 100);
            const mins = Math.floor(totalSec / 60);
            const secs = totalSec % 60;
            durEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }
        if (fmtEl) {
            const fmt = (settings.exportFormat || 'mp4').toUpperCase();
            const codec = (settings.videoCodec || 'h264').toUpperCase();
            fmtEl.textContent = `${fmt} · ${codec} · ${settings.videoBitrate || 12} Mbps`;
        }
    }

    async function switchSequence(sequenceId) {
        if (!sequenceId || sequenceId === pmState.activeSequenceId) return;
        await saveActiveSequenceNow();
        teardownTimelineRuntime();

        const targetSeq = pmState.sequences.find((s) => s.id === sequenceId) || await getSequenceFromDB(sequenceId);
        if (!targetSeq) return;

        if (pmState.activeProject) {
            await updateProjectInDB(pmState.activeProject.id, { activeSequenceId: targetSeq.id });
            pmState.activeProject.activeSequenceId = targetSeq.id;
        }
        hydrateSequenceIntoEditor(targetSeq);
    }

    async function openProject(projectId, options = {}) {
        if (!projectId) return;
        if (!options.skipSaveOutgoing && pmState.activeProject) {
            await saveActiveSequenceNow();
        }

        teardownTimelineRuntime();
        pmState.sequenceRuntimeCache.clear();

        setActiveProjectId(projectId);
        const project = await getProjectFromDB(projectId);
        if (!project) return;
        pmState.activeProject = project;

        let sequences = await getSequencesForProject(projectId);
        if (!sequences || sequences.length === 0) {
            const created = await createSequenceInDB(projectId, { name: 'Sequence 1' });
            sequences = [created];
        }
        pmState.sequences = sequences;

        if (window.FontManager && typeof window.FontManager.resetAndReloadForProject === 'function') {
            await window.FontManager.resetAndReloadForProject(projectId);
        }

        if (typeof window.loadSavedMedia === 'function') {
            await window.loadSavedMedia(projectId);
        }

        const activeSeq = sequences.find((s) => s.id === project.activeSequenceId) || sequences[0];
        hydrateSequenceIntoEditor(activeSeq);

        const settings = await getSettingsFromDB(projectId);
        window.dispatchEvent(new CustomEvent('settingsChanged', { detail: settings }));
        closeProjectHubModal();
    }

    async function createAndOpenProject(payload) {
        if (pmState.activeProject) {
            await saveActiveSequenceNow();
        }
        const { project } = await createProjectInDB(payload);
        await openProject(project.id, { skipSaveOutgoing: true });
        showStudioToast(`Created "${project.name}"`);
    }

    async function createAndOpenSequence(options = {}) {
        if (!pmState.activeProject) return;
        await saveActiveSequenceNow();
        teardownTimelineRuntime();
        const seq = await createSequenceInDB(pmState.activeProject.id, options);
        pmState.sequences = await getSequencesForProject(pmState.activeProject.id);
        pmState.activeProject.activeSequenceId = seq.id;
        hydrateSequenceIntoEditor(seq);
        showStudioToast(`Created "${seq.name}"`);
    }

    async function duplicateSequence(sequenceId) {
        if (!pmState.activeProject) return;
        await saveActiveSequenceNow();
        teardownTimelineRuntime();
        const copy = await duplicateSequenceInDB(sequenceId);
        pmState.sequences = await getSequencesForProject(pmState.activeProject.id);
        if (copy) {
            pmState.activeProject.activeSequenceId = copy.id;
            hydrateSequenceIntoEditor(copy);
        }
    }

    async function deleteSequence(sequenceId) {
        if (!pmState.activeProject) return;
        if (pmState.sequences.length <= 1) {
            showStudioToast('At least one sequence is required', true);
            return;
        }
        if (sequenceId === pmState.activeSequenceId) {
            teardownTimelineRuntime();
        } else {
            await saveActiveSequenceNow();
        }
        pmState.sequenceRuntimeCache.delete(sequenceId);
        const remaining = await deleteSequenceFromDB(pmState.activeProject.id, sequenceId);
        pmState.sequences = remaining;
        const nextSeq = remaining.find((s) => s.id === pmState.activeProject.activeSequenceId) || remaining[0];
        if (nextSeq) {
            pmState.activeProject.activeSequenceId = nextSeq.id;
            hydrateSequenceIntoEditor(nextSeq);
        }
    }

    function promptRenameSequence(seq) {
        if (!seq) return;
        openNameDialog({
            title: 'Rename Sequence',
            initialValue: seq.name,
            confirmLabel: 'Save',
            onConfirm: async (newName) => {
                seq.name = newName;
                await saveSequenceToDB(seq);
                pmState.sequences = await getSequencesForProject(pmState.activeProject.id);
                renderSequenceTabs();
                renderExportPanelSummary();
            }
        });
    }

    function openSequenceSettingsModal(seq) {
        const modal = document.getElementById('sequence-settings-modal');
        if (!modal || !seq) return;
        const nameInp = document.getElementById('seq-setting-name');
        const presetSel = document.getElementById('seq-setting-preset');
        const wInp = document.getElementById('seq-setting-width');
        const hInp = document.getElementById('seq-setting-height');
        const fpsSel = document.getElementById('seq-setting-fps');
        const bgInp = document.getElementById('seq-setting-bg');

        modal.dataset.sequenceId = seq.id;
        if (nameInp) nameInp.value = seq.name || 'Sequence';
        if (wInp) wInp.value = seq.width || 1920;
        if (hInp) hInp.value = seq.height || 1080;
        if (fpsSel) fpsSel.value = String(seq.fps || 30);
        if (bgInp) bgInp.value = seq.canvasBg || '#000000';
        if (presetSel) {
            const w = seq.width || 1920;
            const h = seq.height || 1080;
            if (w === 1920 && h === 1080) presetSel.value = '1080p';
            else if (w === 1080 && h === 1920) presetSel.value = 'vertical_1080p';
            else if (w === 1080 && h === 1080) presetSel.value = 'square_1080p';
            else if (w === 3840 && h === 2160) presetSel.value = '4k';
            else presetSel.value = 'custom';
        }
        modal.classList.remove('hidden');
        if (window.lucide) window.lucide.createIcons();
    }

    // --- Export / Import Portable .hyperproj Bundle ---
    function blobToBase64(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                const res = String(reader.result || '');
                const idx = res.indexOf(',');
                resolve(idx >= 0 ? res.slice(idx + 1) : res);
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }

    function base64ToBlob(base64, mimeType) {
        const binary = atob(base64);
        const len = binary.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
    }

    async function exportProjectBundle(projectId) {
        try {
            if (pmState.activeProject && pmState.activeProject.id === projectId) {
                await saveActiveSequenceNow();
            }
            const proj = await getProjectFromDB(projectId);
            if (!proj) return;

            showStudioToast('Packaging project...');
            const sequences = await getSequencesForProject(projectId);
            const mediaItems = await db.projectMedia.where('projectId').equals(projectId).toArray();
            const fonts = await db.projectFonts.where('projectId').equals(projectId).toArray();

            const exportedMedia = [];
            for (const m of mediaItems) {
                const blobRec = await db.fileBlobs.get(m.blobId);
                if (!blobRec || !blobRec.blob) continue;
                exportedMedia.push({
                    legacyMediaId: m.id,
                    name: m.name,
                    type: blobRec.fileType || m.type || 'application/octet-stream',
                    size: m.size || blobRec.blob.size,
                    dataBase64: await blobToBase64(blobRec.blob)
                });
            }

            const exportedFonts = [];
            for (const f of fonts) {
                exportedFonts.push({
                    family: f.family,
                    name: f.name,
                    sourceType: f.sourceType,
                    url: f.url || null,
                    dataBase64: f.blob ? await blobToBase64(f.blob) : null
                });
            }

            const bundle = {
                format: 'hyperion-project',
                version: 1,
                exportedAt: Date.now(),
                project: {
                    name: proj.name,
                    settings: proj.settings || window.DEFAULT_SETTINGS
                },
                sequences: sequences.map((s) => ({
                    ...s,
                    isActive: s.id === proj.activeSequenceId
                })),
                media: exportedMedia,
                fonts: exportedFonts
            };

            const jsonBlob = new Blob([JSON.stringify(bundle)], { type: 'application/json' });
            const url = URL.createObjectURL(jsonBlob);
            const slug = (proj.name || 'project').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
            const a = document.createElement('a');
            a.href = url;
            a.download = `${slug}.hyperproj`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 5000);
            showStudioToast(`Exported "${proj.name}.hyperproj"`);
        } catch (err) {
            console.error('Project export failed:', err);
            if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('project_io_error', err, { action: 'export_hyperproj' });
            showStudioToast('Failed to export project', true);
        }
    }

    async function importProjectBundle(file) {
        try {
            showStudioToast('Importing project...');
            const text = await file.text();
            const bundle = JSON.parse(text);
            if (!bundle || bundle.format !== 'hyperion-project' || !bundle.project) {
                throw new Error('Invalid .hyperproj file');
            }

            const now = Date.now();
            const newProjId = `proj-${now}-${Math.random().toString(36).slice(2, 7)}`;

            const mediaIdMap = new Map();
            for (const m of (bundle.media || [])) {
                const blob = base64ToBlob(m.dataBase64, m.type);
                const blobId = await db.fileBlobs.add({ fileType: m.type, blob });
                const newMediaId = await db.projectMedia.add({
                    projectId: newProjId,
                    name: m.name,
                    blobId,
                    type: m.type,
                    size: m.size || blob.size,
                    createdAt: now
                });
                mediaIdMap.set(m.legacyMediaId, newMediaId);
            }

            for (const f of (bundle.fonts || [])) {
                await db.projectFonts.add({
                    projectId: newProjId,
                    family: f.family,
                    name: f.name || f.family,
                    sourceType: f.sourceType || 'file',
                    blob: f.dataBase64 ? base64ToBlob(f.dataBase64, 'font/ttf') : null,
                    url: f.url || null,
                    createdAt: now
                });
            }

            let activeSeqId = null;
            const rawSeqs = Array.isArray(bundle.sequences) && bundle.sequences.length > 0
                ? bundle.sequences
                : [{ name: 'Sequence 1', order: 0, tracks: [], blocks: [] }];

            for (let i = 0; i < rawSeqs.length; i++) {
                const s = rawSeqs[i];
                const newSeqId = `seq-${now}-${i}-${Math.random().toString(36).slice(2, 6)}`;
                if (s.isActive || i === 0) activeSeqId = newSeqId;

                const remappedBlocks = (s.blocks || []).map((b) => {
                    const cloned = JSON.parse(JSON.stringify(b));
                    cloned.id = `blk-${now}-${Math.random().toString(36).slice(2, 7)}`;
                    if (cloned.mediaId && mediaIdMap.has(cloned.mediaId)) {
                        cloned.mediaId = mediaIdMap.get(cloned.mediaId);
                    }
                    return cloned;
                });

                await db.sequences.put({
                    id: newSeqId,
                    projectId: newProjId,
                    name: s.name || `Sequence ${i + 1}`,
                    order: s.order !== undefined ? s.order : i,
                    width: s.width || bundle.project.settings?.width || 1920,
                    height: s.height || bundle.project.settings?.height || 1080,
                    fps: s.fps || bundle.project.settings?.fps || 30,
                    canvasBg: s.canvasBg || bundle.project.settings?.canvasBg || '#000000',
                    zoom: s.zoom ?? 1.0,
                    scrollX: s.scrollX ?? 0,
                    playheadX: s.playheadX ?? 0,
                    snappingEnabled: s.snappingEnabled !== false,
                    tracks: Array.isArray(s.tracks) && s.tracks.length > 0 ? s.tracks : [
                        { id: 't-v2', type: 'video', name: 'V2' },
                        { id: 't-v1', type: 'video', name: 'V1' },
                        { id: 't-a1', type: 'audio', name: 'A1' }
                    ],
                    blocks: remappedBlocks,
                    createdAt: now,
                    updatedAt: now
                });
            }

            await db.projects.put({
                id: newProjId,
                name: bundle.project.name || 'Imported Project',
                createdAt: now,
                updatedAt: now,
                activeSequenceId: activeSeqId,
                settings: { ...(window.DEFAULT_SETTINGS || {}), ...(bundle.project.settings || {}) }
            });

            await openProject(newProjId);
            showStudioToast(`Imported "${bundle.project.name}"`);
        } catch (err) {
            console.error('Project import failed:', err);
            if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('project_io_error', err, { action: 'import_hyperproj' });
            showStudioToast(err.message || 'Invalid project file', true);
        }
    }

    // --- Project Hub Modal ---
    function openNameDialog({ title, initialValue, confirmLabel = 'Save', onConfirm }) {
        const dialog = document.getElementById('studio-name-dialog');
        const titleEl = document.getElementById('studio-name-dialog-title');
        const inp = document.getElementById('studio-name-dialog-input');
        const confirmBtn = document.getElementById('studio-name-dialog-confirm');
        const cancelBtn = document.getElementById('studio-name-dialog-cancel');
        if (!dialog || !inp || !confirmBtn) return;

        if (titleEl) titleEl.textContent = title;
        confirmBtn.textContent = confirmLabel;
        inp.value = initialValue || '';
        dialog.classList.remove('hidden');
        setTimeout(() => {
            inp.focus();
            inp.select();
        }, 20);

        const cleanup = () => {
            dialog.classList.add('hidden');
            confirmBtn.onclick = null;
            if (cancelBtn) cancelBtn.onclick = null;
            inp.onkeydown = null;
        };

        const submit = async () => {
            const val = inp.value.trim();
            if (!val) return;
            cleanup();
            if (onConfirm) await onConfirm(val);
        };

        confirmBtn.onclick = submit;
        if (cancelBtn) cancelBtn.onclick = cleanup;
        inp.onkeydown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                submit();
            } else if (e.key === 'Escape') {
                cleanup();
            }
        };
    }

    function openConfirmDialog({ title, message, confirmLabel = 'Delete', onConfirm }) {
        const dialog = document.getElementById('studio-confirm-dialog');
        const titleEl = document.getElementById('studio-confirm-title');
        const msgEl = document.getElementById('studio-confirm-message');
        const confirmBtn = document.getElementById('studio-confirm-ok');
        const cancelBtn = document.getElementById('studio-confirm-cancel');
        if (!dialog || !confirmBtn) return;

        if (titleEl) titleEl.textContent = title;
        if (msgEl) msgEl.textContent = message;
        confirmBtn.textContent = confirmLabel;
        dialog.classList.remove('hidden');

        const cleanup = () => {
            dialog.classList.add('hidden');
            confirmBtn.onclick = null;
            if (cancelBtn) cancelBtn.onclick = null;
        };

        confirmBtn.onclick = async () => {
            cleanup();
            if (onConfirm) await onConfirm();
        };
        if (cancelBtn) cancelBtn.onclick = cleanup;
    }

    async function renderProjectHubGrid() {
        const grid = document.getElementById('project-hub-grid');
        if (!grid) return;

        const projects = await getAllProjectsFromDB();
        const q = pmState.hubSearch.trim().toLowerCase();
        const filtered = q ? projects.filter((p) => (p.name || '').toLowerCase().includes(q)) : projects;

        grid.innerHTML = '';

        if (filtered.length === 0) {
            grid.innerHTML = `
                <div class="col-span-full py-12 text-center text-xs text-[var(--text-muted)] space-y-3">
                    <p class="text-[var(--text-main)] font-medium">No matching projects</p>
                    <button type="button" id="hub-empty-new-btn" class="px-4 py-2 rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer">
                        New Project
                    </button>
                </div>
            `;
            const emptyBtn = grid.querySelector('#hub-empty-new-btn');
            if (emptyBtn) emptyBtn.addEventListener('click', openNewProjectSheet);
            return;
        }

        filtered.forEach((proj) => {
            const isActive = pmState.activeProject && pmState.activeProject.id === proj.id;
            const s = proj.settings || {};
            const w = s.width || 1920;
            const h = s.height || 1080;
            const fps = s.fps || 30;
            const updatedStr = new Date(proj.updatedAt || Date.now()).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

            const card = document.createElement('div');
            card.className = `group rounded-2xl border p-4 flex flex-col justify-between gap-4 transition-all cursor-pointer ${
                isActive
                    ? 'bg-[var(--element-bg)] border-blue-500/70'
                    : 'bg-[var(--bg-main)] border-[var(--border-color)] hover:border-[var(--border-hover)] hover:bg-[var(--element-bg)]/50'
            }`;

            card.innerHTML = `
                <div class="flex items-start justify-between gap-3">
                    <div class="w-11 h-11 rounded-xl bg-[var(--panel-bg)] border border-[var(--border-color)] flex items-center justify-center shrink-0">
                        <i data-lucide="film" class="w-5 h-5 ${isActive ? 'text-blue-400' : 'text-[var(--text-muted)]'}"></i>
                    </div>
                    <div class="flex items-center gap-1 opacity-70 group-hover:opacity-100 transition-opacity">
                        <button type="button" class="proj-rename-btn p-1.5 rounded-lg hover:bg-[var(--panel-bg)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer" title="Rename">
                            <i data-lucide="pencil" class="w-3.5 h-3.5 pointer-events-none"></i>
                        </button>
                        <button type="button" class="proj-dup-btn p-1.5 rounded-lg hover:bg-[var(--panel-bg)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer" title="Duplicate">
                            <i data-lucide="copy" class="w-3.5 h-3.5 pointer-events-none"></i>
                        </button>
                        <button type="button" class="proj-export-btn p-1.5 rounded-lg hover:bg-[var(--panel-bg)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer" title="Export .hyperproj">
                            <i data-lucide="download" class="w-3.5 h-3.5 pointer-events-none"></i>
                        </button>
                        <button type="button" class="proj-del-btn p-1.5 rounded-lg hover:bg-[var(--panel-bg)] text-red-400 hover:text-red-300 cursor-pointer" title="Delete">
                            <i data-lucide="trash-2" class="w-3.5 h-3.5 pointer-events-none"></i>
                        </button>
                    </div>
                </div>
                <div class="space-y-1 min-w-0">
                    <div class="flex items-center justify-between gap-2">
                        <h3 class="text-sm font-semibold text-[var(--text-main)] truncate">${escapeHtml(proj.name)}</h3>
                        ${isActive ? '<span class="text-[11px] font-medium text-blue-400 shrink-0">Open</span>' : ''}
                    </div>
                    <div class="text-xs text-[var(--text-muted)] font-mono tabular-nums truncate">
                        ${w}×${h} · ${fps} fps
                    </div>
                    <div class="text-[11px] text-[var(--text-muted)] tabular-nums truncate">
                        ${proj.sequenceCount || 1} ${proj.sequenceCount === 1 ? 'sequence' : 'sequences'} · ${proj.mediaCount || 0} media · ${updatedStr}
                    </div>
                </div>
            `;

            card.addEventListener('click', (e) => {
                if (e.target.closest('button')) return;
                openProject(proj.id);
            });

            card.querySelector('.proj-rename-btn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                openNameDialog({
                    title: 'Rename Project',
                    initialValue: proj.name,
                    confirmLabel: 'Save',
                    onConfirm: async (newName) => {
                        await updateProjectInDB(proj.id, { name: newName });
                        if (pmState.activeProject && pmState.activeProject.id === proj.id) {
                            pmState.activeProject.name = newName;
                            updateHeaderProjectUI();
                        }
                        await renderProjectHubGrid();
                    }
                });
            });

            card.querySelector('.proj-dup-btn')?.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (pmState.activeProject && pmState.activeProject.id === proj.id) {
                    await saveActiveSequenceNow();
                }
                const cloned = await duplicateProjectInDB(proj.id);
                await renderProjectHubGrid();
                if (cloned) showStudioToast(`Duplicated "${cloned.name}"`);
            });

            card.querySelector('.proj-export-btn')?.addEventListener('click', async (e) => {
                e.stopPropagation();
                await exportProjectBundle(proj.id);
            });

            card.querySelector('.proj-del-btn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                openConfirmDialog({
                    title: `Delete "${proj.name}"?`,
                    message: 'Its isolated media, fonts, and sequences will be permanently removed.',
                    confirmLabel: 'Delete',
                    onConfirm: async () => {
                        const wasActive = pmState.activeProject && pmState.activeProject.id === proj.id;
                        if (wasActive) teardownTimelineRuntime();
                        await deleteProjectFromDB(proj.id);
                        const remaining = await getAllProjectsFromDB();
                        if (remaining.length === 0) {
                            const created = await createProjectInDB({ name: 'Project 1' });
                            await openProject(created.project.id, { skipSaveOutgoing: true });
                        } else if (wasActive) {
                            await openProject(remaining[0].id, { skipSaveOutgoing: true });
                        }
                        await renderProjectHubGrid();
                    }
                });
            });

            grid.appendChild(card);
        });

        if (window.lucide) window.lucide.createIcons();
    }

    async function openProjectHubModal() {
        if (pmState.activeProject) {
            await saveActiveSequenceNow();
        }
        const modal = document.getElementById('project-hub-modal');
        if (!modal) return;
        modal.classList.remove('hidden');
        await renderProjectHubGrid();
    }

    function closeProjectHubModal() {
        const modal = document.getElementById('project-hub-modal');
        if (modal) modal.classList.add('hidden');
        const newSheet = document.getElementById('new-project-sheet');
        if (newSheet) newSheet.classList.add('hidden');
    }

    function openNewProjectSheet() {
        const sheet = document.getElementById('new-project-sheet');
        const nameInp = document.getElementById('new-proj-name');
        const seqInp = document.getElementById('new-proj-seq-name');
        if (!sheet) return;
        if (nameInp) nameInp.value = '';
        if (seqInp) seqInp.value = 'Sequence 1';
        sheet.classList.remove('hidden');
        if (nameInp) setTimeout(() => nameInp.focus(), 20);
    }

    function openNewSequenceModal() {
        const modal = document.getElementById('new-sequence-modal');
        const nameInp = document.getElementById('new-seq-name-input');
        const presetSel = document.getElementById('new-seq-preset-select');
        const fpsSel = document.getElementById('new-seq-fps-select');
        if (!modal) return;
        if (nameInp) nameInp.value = `Sequence ${pmState.sequences.length + 1}`;
        const projSettings = (pmState.activeProject && pmState.activeProject.settings) || {};
        if (presetSel) presetSel.value = projSettings.resolutionPreset || '1080p';
        if (fpsSel) fpsSel.value = String(projSettings.fps || 30);
        modal.classList.remove('hidden');
        if (nameInp) setTimeout(() => { nameInp.focus(); nameInp.select(); }, 20);
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function wireUIEvents() {
        document.getElementById('project-hub-btn')?.addEventListener('click', openProjectHubModal);
        document.getElementById('close-project-hub-btn')?.addEventListener('click', closeProjectHubModal);

        document.getElementById('header-project-name-btn')?.addEventListener('click', () => {
            if (!pmState.activeProject) return;
            openNameDialog({
                title: 'Rename Project',
                initialValue: pmState.activeProject.name,
                confirmLabel: 'Save',
                onConfirm: async (newName) => {
                    await updateProjectInDB(pmState.activeProject.id, { name: newName });
                    pmState.activeProject.name = newName;
                    updateHeaderProjectUI();
                }
            });
        });

        const hubModal = document.getElementById('project-hub-modal');
        if (hubModal) {
            hubModal.addEventListener('click', (e) => {
                if (e.target === hubModal) closeProjectHubModal();
            });
        }

        document.getElementById('hub-search-input')?.addEventListener('input', (e) => {
            pmState.hubSearch = e.target.value || '';
            renderProjectHubGrid();
        });

        document.getElementById('hub-new-project-btn')?.addEventListener('click', openNewProjectSheet);
        document.getElementById('cancel-new-project-btn')?.addEventListener('click', () => {
            document.getElementById('new-project-sheet')?.classList.add('hidden');
        });

        document.getElementById('new-project-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const name = (document.getElementById('new-proj-name')?.value || '').trim() || 'Untitled Project';
            const seqName = (document.getElementById('new-proj-seq-name')?.value || '').trim() || 'Sequence 1';
            const preset = document.getElementById('new-proj-preset')?.value || '1080p';
            const fps = parseFloat(document.getElementById('new-proj-fps')?.value || '30') || 30;

            let width = 1920;
            let height = 1080;
            if (preset === 'vertical_1080p') { width = 1080; height = 1920; }
            else if (preset === 'square_1080p') { width = 1080; height = 1080; }
            else if (preset === '4k') { width = 3840; height = 2160; }
            else if (preset === '720p') { width = 1280; height = 720; }

            await createAndOpenProject({
                name,
                initialSequenceName: seqName,
                settings: { resolutionPreset: preset, width, height, fps }
            });
        });

        document.getElementById('hub-import-project-btn')?.addEventListener('click', () => {
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.accept = '.hyperproj,.json,application/json';
            inp.onchange = async (e) => {
                const file = e.target.files?.[0];
                if (file) await importProjectBundle(file);
            };
            inp.click();
        });

        document.getElementById('header-export-proj-btn')?.addEventListener('click', () => {
            if (pmState.activeProject) exportProjectBundle(pmState.activeProject.id);
        });

        // Workspace Mode Buttons
        document.querySelectorAll('.workspace-mode-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const mode = btn.getAttribute('data-workspace');
                setWorkspaceMode(mode);
            });
        });

        // Sequence Tabs & Context Menu
        document.getElementById('add-sequence-btn')?.addEventListener('click', openNewSequenceModal);
        document.getElementById('cancel-new-seq-btn')?.addEventListener('click', () => {
            document.getElementById('new-sequence-modal')?.classList.add('hidden');
        });
        document.getElementById('new-sequence-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const name = (document.getElementById('new-seq-name-input')?.value || '').trim() || `Sequence ${pmState.sequences.length + 1}`;
            const preset = document.getElementById('new-seq-preset-select')?.value || '1080p';
            const fps = parseFloat(document.getElementById('new-seq-fps-select')?.value || '30') || 30;
            let width = 1920;
            let height = 1080;
            if (preset === 'vertical_1080p') { width = 1080; height = 1920; }
            else if (preset === 'square_1080p') { width = 1080; height = 1080; }
            else if (preset === '4k') { width = 3840; height = 2160; }
            else if (preset === '720p') { width = 1280; height = 720; }
            document.getElementById('new-sequence-modal')?.classList.add('hidden');
            await createAndOpenSequence({ name, width, height, fps });
        });

        document.addEventListener('pointerdown', (e) => {
            if (!e.target.closest('#sequence-context-menu') && !e.target.closest('.seq-menu-trigger')) {
                hideSequenceContextMenu();
            }
        });

        document.getElementById('seq-menu-rename')?.addEventListener('click', () => {
            const seq = pmState.sequences.find((s) => s.id === pmState.contextSequenceId);
            hideSequenceContextMenu();
            if (seq) promptRenameSequence(seq);
        });

        document.getElementById('seq-menu-settings')?.addEventListener('click', () => {
            const seq = pmState.sequences.find((s) => s.id === pmState.contextSequenceId);
            hideSequenceContextMenu();
            if (seq) openSequenceSettingsModal(seq);
        });

        document.getElementById('seq-menu-duplicate')?.addEventListener('click', async () => {
            const id = pmState.contextSequenceId;
            hideSequenceContextMenu();
            if (id) await duplicateSequence(id);
        });

        document.getElementById('seq-menu-delete')?.addEventListener('click', async () => {
            const id = pmState.contextSequenceId;
            hideSequenceContextMenu();
            if (id) await deleteSequence(id);
        });

        // Sequence Settings Modal
        const seqModal = document.getElementById('sequence-settings-modal');
        const seqPresetSel = document.getElementById('seq-setting-preset');
        const seqWInp = document.getElementById('seq-setting-width');
        const seqHInp = document.getElementById('seq-setting-height');

        if (seqPresetSel) {
            seqPresetSel.addEventListener('change', () => {
                const p = seqPresetSel.value;
                if (p === '1080p') { seqWInp.value = 1920; seqHInp.value = 1080; }
                else if (p === 'vertical_1080p') { seqWInp.value = 1080; seqHInp.value = 1920; }
                else if (p === 'square_1080p') { seqWInp.value = 1080; seqHInp.value = 1080; }
                else if (p === '4k') { seqWInp.value = 3840; seqHInp.value = 2160; }
                else if (p === '720p') { seqWInp.value = 1280; seqHInp.value = 720; }
            });
        }
        document.getElementById('cancel-seq-settings-btn')?.addEventListener('click', () => {
            seqModal?.classList.add('hidden');
        });
        document.getElementById('sequence-settings-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const seqId = seqModal?.dataset.sequenceId;
            const seq = pmState.sequences.find((s) => s.id === seqId);
            if (!seq) return;
            seq.name = (document.getElementById('seq-setting-name')?.value || '').trim() || seq.name;
            seq.width = Math.max(128, parseInt(seqWInp?.value || '1920', 10) || 1920);
            seq.height = Math.max(128, parseInt(seqHInp?.value || '1080', 10) || 1080);
            seq.fps = parseFloat(document.getElementById('seq-setting-fps')?.value || '30') || 30;
            seq.canvasBg = document.getElementById('seq-setting-bg')?.value || '#000000';
            await saveSequenceToDB(seq);
            seqModal.classList.add('hidden');
            if (seq.id === pmState.activeSequenceId) {
                const st = getEditorState();
                if (st) {
                    st.projectWidth = seq.width;
                    st.projectHeight = seq.height;
                    st.fps = seq.fps;
                    st.canvasBg = seq.canvasBg;
                    st.isDirty = true;
                }
                if (typeof window.updatePreviewBoxSize === 'function') window.updatePreviewBoxSize();
            }
            renderSequenceTabs();
            updateHeaderProjectUI();
            renderExportPanelSummary();
        });

        // Export Workspace Trigger
        document.getElementById('export-workspace-render-btn')?.addEventListener('click', () => {
            document.getElementById('export-btn')?.click();
        });
        document.getElementById('export-workspace-settings-btn')?.addEventListener('click', () => {
            if (typeof window.openStudioSettings === 'function') {
                window.openStudioSettings('export-tab');
            } else {
                document.getElementById('settings-btn')?.click();
            }
        });

        window.addEventListener('settingsChanged', (e) => {
            if (e.detail && e.detail._fromSettingsSave && pmState.activeProject) {
                const { _fromSettingsSave, ...cleanSettings } = e.detail;
                pmState.activeProject.settings = { ...(pmState.activeProject.settings || {}), ...cleanSettings };
                const activeSeq = pmState.sequences.find((s) => s.id === pmState.activeSequenceId);
                if (activeSeq) {
                    activeSeq.width = cleanSettings.width || activeSeq.width;
                    activeSeq.height = cleanSettings.height || activeSeq.height;
                    activeSeq.fps = cleanSettings.fps || activeSeq.fps;
                    activeSeq.canvasBg = cleanSettings.canvasBg || activeSeq.canvasBg;
                }
                renderSequenceTabs();
                updateHeaderProjectUI();
                renderExportPanelSummary();
            }
        });

        // Save sequence before page unload
        window.addEventListener('beforeunload', () => {
            captureActiveSequenceSnapshot();
            const seq = pmState.sequences.find((s) => s.id === pmState.activeSequenceId);
            if (seq && typeof saveSequenceToDB === 'function') {
                saveSequenceToDB(seq).catch(() => {});
            }
        });
    }

    async function init() {
        if (pmState.initialized) return;
        wireUIEvents();
        const { activeProjectId } = await ensureProjectsInitialized();
        await openProject(activeProjectId, { skipSaveOutgoing: true });
        setWorkspaceMode(pmState.workspaceMode);
        pmState.initialized = true;
    }

    const ProjectManager = {
        init,
        openProject,
        switchSequence,
        createAndOpenProject,
        createAndOpenSequence,
        openProjectHubModal,
        closeProjectHubModal,
        setWorkspaceMode,
        openActiveSequenceSettings: () => {
            const seq = pmState.sequences.find((s) => s.id === pmState.activeSequenceId);
            if (seq) openSequenceSettingsModal(seq);
        },
        scheduleSequenceSave,
        saveActiveSequenceNow,
        renderExportPanelSummary,
        getActiveProject: () => pmState.activeProject,
        getActiveSequence: () => pmState.sequences.find((s) => s.id === pmState.activeSequenceId) || null
    };

    window.ProjectManager = ProjectManager;
    window.saveProjectToDB = scheduleSequenceSave;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            init().catch((err) => {
                console.error('ProjectManager init error:', err);
                if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('init_error', err, { module: 'ProjectManager' });
            });
        });
    } else {
        init().catch((err) => {
            console.error('ProjectManager init error:', err);
            if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('init_error', err, { module: 'ProjectManager' });
        });
    }
})();
