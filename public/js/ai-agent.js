(function () {
    const agentState = {
        projectId: null,
        sequenceId: null,
        messages: [],
        isBusy: false,
        renderedOnce: false
    };

    const QUICK_SUGGESTIONS = [
        'Add an opening headline title at 0s',
        'Fade in the first clip over 1 second',
        'Make this sequence 9:16 vertical',
        'Add a subtle blur effect'
    ];

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function getApiUrl(path) {
        const meta = document.querySelector('meta[name="hyperion-api-base"]');
        const rawBase = String(window.__HYPERION_API_BASE__ || (meta && meta.content) || '')
            .trim()
            .replace(/\/+$/, '');
        return `${rawBase}${path}`;
    }

    function getActiveContextIds() {
        const proj = window.ProjectManager && typeof window.ProjectManager.getActiveProject === 'function'
            ? window.ProjectManager.getActiveProject()
            : null;
        const seq = window.ProjectManager && typeof window.ProjectManager.getActiveSequence === 'function'
            ? window.ProjectManager.getActiveSequence()
            : null;
        return {
            projectId: proj ? proj.id : (typeof getActiveProjectId === 'function' ? getActiveProjectId() : null),
            sequenceId: seq ? seq.id : null
        };
    }

    function buildSequenceSnapshotContext() {
        const st = window.appState || {};
        const proj = window.ProjectManager && typeof window.ProjectManager.getActiveProject === 'function'
            ? window.ProjectManager.getActiveProject()
            : null;
        const seq = window.ProjectManager && typeof window.ProjectManager.getActiveSequence === 'function'
            ? window.ProjectManager.getActiveSequence()
            : null;

        const tracks = (st.tracks || []).map((t, index) => ({
            index,
            name: t.name || `T${index + 1}`,
            type: t.type
        }));

        const blocks = (st.blocks || []).map((b, index) => ({
            index,
            id: b.id,
            type: b.type,
            name: b.name || b.type,
            track: b.track,
            startSec: Number(((b.x || 0) / 100).toFixed(2)),
            durationSec: Number(((b.w || 0) / 100).toFixed(2)),
            muted: Boolean(b.muted),
            opacity: b.opacity !== undefined ? b.opacity : 1,
            rotation: b.rotation || 0,
            volume: b.volume !== undefined ? b.volume : 1,
            textContent: b.type === 'text' ? (b.textContent || '') : undefined,
            fontFamily: b.type === 'text' ? b.fontFamily : undefined,
            vfxParams: b.type === 'vfx' ? (b.vfxParams || null) : undefined,
            hasKeyframes: Boolean(b.keyframes && Object.keys(b.keyframes).length > 0)
        }));

        const mediaItems = (window.mediaBinState && Array.isArray(window.mediaBinState.items)
            ? window.mediaBinState.items
            : [])
            .filter((m) => !m.isFont && m.file)
            .map((m) => ({
                mediaId: m.dbRecord ? m.dbRecord.id : null,
                name: m.file.name,
                mediaType: m.mediaType || (m.file.type ? m.file.type.split('/')[0] : 'video'),
                orientation: m.orientation || 'unknown',
                width: m.width || null,
                height: m.height || null
            }));

        const fonts = (window.FontManager && typeof window.FontManager.getAllFonts === 'function'
            ? window.FontManager.getAllFonts()
            : []).map((f) => ({ family: f.family, custom: Boolean(f.custom) }));

        const vfxPresets = (window.VFXEngine && Array.isArray(window.VFXEngine.availableEffects)
            ? window.VFXEngine.availableEffects
            : []).map((e) => ({ id: e.id, name: e.name, defaultParams: e.defaultParams }));

        return {
            projectName: proj ? proj.name : 'Project',
            sequence: {
                name: seq ? seq.name : 'Sequence 1',
                width: st.projectWidth || 1920,
                height: st.projectHeight || 1080,
                fps: st.fps || 30,
                canvasBg: st.canvasBg || '#000000',
                playheadSec: Number(((st.playheadX || 0) / 100).toFixed(2)),
                selectedBlockId: st.targetBlock ? st.targetBlock.id : null,
                tracks,
                blocks
            },
            mediaItems,
            fonts,
            vfxPresets
        };
    }

    async function loadMessagesForActiveSequence() {
        const { projectId, sequenceId } = getActiveContextIds();
        agentState.projectId = projectId;
        agentState.sequenceId = sequenceId;
        if (!projectId || !sequenceId || typeof getAIMessagesFromDB !== 'function') {
            agentState.messages = [];
            renderAgentPanel();
            return;
        }
        agentState.messages = await getAIMessagesFromDB(projectId, sequenceId);
        renderAgentPanel();
    }

    function renderAgentPanel() {
        const container = document.getElementById('agent-panel-content');
        if (!container) return;

        const authApi = window.HyperionAuth;
        const user = authApi && typeof authApi.getUser === 'function' ? authApi.getUser() : null;
        const authReady = authApi && typeof authApi.isReady === 'function' ? authApi.isReady() : true;

        if (!authReady) {
            container.innerHTML = `
                <div class="flex-1 flex items-center justify-center p-6 text-xs text-[var(--text-muted)]">
                    Checking account...
                </div>
            `;
            return;
        }

        if (!user) {
            container.innerHTML = `
                <div class="flex-1 flex flex-col items-center justify-center p-5 text-center gap-4">
                    <div class="w-11 h-11 rounded-2xl bg-[var(--element-bg)] border border-[var(--border-color)] flex items-center justify-center">
                        <i data-lucide="wand-sparkles" class="w-5 h-5 text-blue-400"></i>
                    </div>
                    <div class="space-y-1.5 max-w-[220px]">
                        <h3 class="text-xs font-semibold text-[var(--text-main)]">AI Assistant</h3>
                        <p class="text-[11px] text-[var(--text-muted)] leading-relaxed">
                            Sign in with Google to edit timelines with AI. Your projects and media stay saved locally.
                        </p>
                    </div>
                    <button type="button" id="agent-google-signin-btn" class="w-full max-w-[210px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)] hover:opacity-90 text-xs font-semibold cursor-pointer transition-opacity">
                        <i data-lucide="log-in" class="w-3.5 h-3.5 pointer-events-none"></i>
                        <span>Continue with Google</span>
                    </button>
                    <p id="agent-signin-error" class="hidden text-[11px] text-red-400"></p>
                </div>
            `;

            const signInBtn = container.querySelector('#agent-google-signin-btn');
            const errEl = container.querySelector('#agent-signin-error');
            signInBtn?.addEventListener('click', async () => {
                if (!window.HyperionAuth) return;
                signInBtn.setAttribute('disabled', 'true');
                if (errEl) errEl.classList.add('hidden');
                try {
                    await window.HyperionAuth.signIn();
                } catch (err) {
                    const code = err && err.code ? String(err.code) : '';
                    if (code !== 'auth/cancelled-popup-request') {
                        if (window.HyperionErrorTracker) {
                            window.HyperionErrorTracker.trackError('auth_error', err, {
                                stage: 'agent_signin',
                                code: code || 'unknown',
                                host: window.location.hostname
                            });
                        }
                    }
                    if (errEl) {
                        const msg = window.HyperionAuth && typeof window.HyperionAuth.getSignInErrorMessage === 'function'
                            ? window.HyperionAuth.getSignInErrorMessage(err)
                            : 'Sign-in could not be completed. Please try again.';
                        errEl.textContent = msg;
                        errEl.classList.remove('hidden');
                    }
                    signInBtn.removeAttribute('disabled');
                }
            });

            if (window.lucide) window.lucide.createIcons();
            return;
        }

        const seqName = (window.ProjectManager && window.ProjectManager.getActiveSequence?.()?.name) || 'Sequence 1';

        container.innerHTML = `
            <div class="flex items-center justify-between px-3.5 py-2 border-b border-[var(--border-color)] shrink-0">
                <div class="flex items-center gap-1.5 min-w-0">
                    <i data-lucide="wand-sparkles" class="w-3.5 h-3.5 text-blue-400 shrink-0"></i>
                    <span class="text-[11px] font-medium text-[var(--text-muted)] truncate">${escapeHtml(seqName)}</span>
                </div>
                ${agentState.messages.length > 0 ? `
                    <button type="button" id="agent-clear-chat-btn" class="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer px-1.5 py-0.5 rounded-md hover:bg-[var(--element-bg)] transition-colors">
                        Clear
                    </button>
                ` : ''}
            </div>
            <div id="agent-messages-list" class="flex-1 overflow-y-auto p-3 space-y-3 min-h-0"></div>
            <div class="p-3 border-t border-[var(--border-color)] space-y-2 shrink-0 bg-[var(--panel-bg)]">
                <div class="flex items-end gap-1.5 rounded-2xl border border-[var(--border-color)] bg-[var(--input-bg)] p-2 focus-within:border-[var(--border-hover)] transition-colors">
                    <textarea id="agent-prompt-input" rows="2" placeholder="Describe an edit..." class="flex-1 bg-transparent border-0 text-xs text-[var(--text-main)] resize-none focus:outline-none leading-relaxed px-1" style="background: transparent !important; border: none !important;"></textarea>
                    <button type="button" id="agent-send-btn" class="w-8 h-8 rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)] hover:opacity-90 flex items-center justify-center shrink-0 cursor-pointer transition-opacity ${agentState.isBusy ? 'opacity-50 pointer-events-none' : ''}" title="Send">
                        <i data-lucide="${agentState.isBusy ? 'loader-2' : 'arrow-up'}" class="w-4 h-4 ${agentState.isBusy ? 'animate-spin' : ''} pointer-events-none"></i>
                    </button>
                </div>
            </div>
        `;

        const listEl = container.querySelector('#agent-messages-list');
        if (listEl) {
            if (agentState.messages.length === 0) {
                const emptyWrap = document.createElement('div');
                emptyWrap.className = 'py-4 space-y-3';
                emptyWrap.innerHTML = `
                    <p class="text-[11px] text-[var(--text-muted)] leading-relaxed">
                        Ask to add titles, trim clips, apply effects, animate fades, or resize this sequence.
                    </p>
                    <div class="flex flex-col gap-1.5" id="agent-suggestions-list"></div>
                `;
                const sugList = emptyWrap.querySelector('#agent-suggestions-list');
                QUICK_SUGGESTIONS.forEach((text) => {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'w-full text-left px-3 py-2 rounded-xl bg-[var(--element-bg)] hover:bg-[var(--element-hover)] border border-[var(--border-color)] text-[11px] text-[var(--text-main)] transition-colors cursor-pointer';
                    btn.textContent = text;
                    btn.addEventListener('click', () => sendAgentPrompt(text));
                    sugList?.appendChild(btn);
                });
                listEl.appendChild(emptyWrap);
            } else {
                agentState.messages.forEach((msg) => {
                    const item = document.createElement('div');
                    if (msg.role === 'user') {
                        item.className = 'flex justify-end';
                        item.innerHTML = `
                            <div class="max-w-[88%] rounded-2xl px-3 py-2 bg-[var(--element-bg)] border border-[var(--border-color)] text-xs text-[var(--text-main)] leading-relaxed whitespace-pre-wrap">${escapeHtml(msg.text)}</div>
                        `;
                    } else {
                        item.className = 'space-y-2';
                        const activitiesHtml = Array.isArray(msg.toolActivities) && msg.toolActivities.length > 0
                            ? `<div class="flex flex-wrap gap-1">${msg.toolActivities.map((a) => `<span class="text-[10px] text-[var(--text-muted)] bg-[var(--bg-main)] border border-[var(--border-color)] rounded-md px-1.5 py-0.5">${escapeHtml(a)}</span>`).join('')}</div>`
                            : '';

                        const hasPlan = Boolean(msg.internalYaml) && Array.isArray(msg.summarySteps) && msg.summarySteps.length > 0;
                        let planCardHtml = '';
                        if (hasPlan) {
                            const stepsHtml = msg.summarySteps
                                .map((step) => `<li class="text-[11px] text-[var(--text-main)] leading-snug flex items-start gap-1.5"><span class="text-blue-400 mt-0.5">•</span><span>${escapeHtml(step)}</span></li>`)
                                .join('');

                            let actionsHtml = '';
                            if (msg.status === 'pending') {
                                actionsHtml = `
                                    <div class="flex items-center gap-1.5 pt-1">
                                        <button type="button" class="agent-apply-btn flex-1 px-3 py-1.5 rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)] hover:opacity-90 text-[11px] font-semibold cursor-pointer transition-opacity">Apply Changes</button>
                                        <button type="button" class="agent-discard-btn px-2.5 py-1.5 rounded-xl border border-[var(--border-color)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer transition-colors">Discard</button>
                                    </div>
                                `;
                            } else if (msg.status === 'applied') {
                                const canUndo = window.HyperionYamlEngine && window.HyperionYamlEngine.canUndoPlan(msg.id);
                                actionsHtml = `
                                    <div class="flex items-center justify-between pt-1">
                                        <span class="text-[11px] text-emerald-400 font-medium flex items-center gap-1">
                                            <i data-lucide="check" class="w-3 h-3"></i>
                                            Applied
                                        </span>
                                        ${canUndo ? `<button type="button" class="agent-undo-btn text-[11px] text-[var(--text-muted)] hover:text-[var(--text-main)] underline cursor-pointer">Undo</button>` : ''}
                                    </div>
                                `;
                            } else if (msg.status === 'discarded') {
                                actionsHtml = `<div class="pt-1 text-[11px] text-[var(--text-muted)]">Dismissed</div>`;
                            }

                            planCardHtml = `
                                <div class="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-main)] p-3 space-y-2">
                                    <ul class="space-y-1">${stepsHtml}</ul>
                                    ${actionsHtml}
                                </div>
                            `;
                        }

                        item.innerHTML = `
                            ${activitiesHtml}
                            <div class="text-xs text-[var(--text-main)] leading-relaxed whitespace-pre-wrap">${escapeHtml(msg.text)}</div>
                            ${planCardHtml}
                        `;

                        if (hasPlan) {
                            item.querySelector('.agent-apply-btn')?.addEventListener('click', () => handleApplyPlan(msg));
                            item.querySelector('.agent-discard-btn')?.addEventListener('click', () => handleDiscardPlan(msg));
                            item.querySelector('.agent-undo-btn')?.addEventListener('click', () => handleUndoPlan(msg));
                        }
                    }
                    listEl.appendChild(item);
                });

                if (agentState.isBusy) {
                    const typing = document.createElement('div');
                    typing.className = 'flex items-center gap-2 text-[11px] text-[var(--text-muted)] py-1';
                    typing.innerHTML = `
                        <i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin text-blue-400"></i>
                        <span>Reviewing sequence & preparing edit...</span>
                    `;
                    listEl.appendChild(typing);
                }

                listEl.scrollTop = listEl.scrollHeight;
            }
        }

        const promptInp = container.querySelector('#agent-prompt-input');
        const sendBtn = container.querySelector('#agent-send-btn');
        const clearBtn = container.querySelector('#agent-clear-chat-btn');

        sendBtn?.addEventListener('click', () => {
            const val = promptInp ? promptInp.value.trim() : '';
            if (val) sendAgentPrompt(val);
        });

        promptInp?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                const val = promptInp.value.trim();
                if (val) sendAgentPrompt(val);
            }
        });

        clearBtn?.addEventListener('click', async () => {
            if (!agentState.projectId || !agentState.sequenceId) return;
            await clearAIMessagesFromDB(agentState.projectId, agentState.sequenceId);
            agentState.messages = [];
            renderAgentPanel();
        });

        if (window.lucide) window.lucide.createIcons();
    }

    async function handleApplyPlan(msg) {
        if (!msg || !msg.internalYaml || !window.HyperionYamlEngine) return;
        try {
            await window.HyperionYamlEngine.applyPlan(msg.internalYaml, msg.id);
            msg.status = 'applied';
            await updateAIMessageStatusInDB(msg.id, 'applied');
            renderAgentPanel();
        } catch (err) {
            console.error('Failed to apply AI plan:', err);
            if (window.HyperionErrorTracker) {
                window.HyperionErrorTracker.trackError('ai_plan_apply_error', err, { stage: 'apply_plan' });
            }
        }
    }

    async function handleDiscardPlan(msg) {
        if (!msg) return;
        msg.status = 'discarded';
        await updateAIMessageStatusInDB(msg.id, 'discarded');
        renderAgentPanel();
    }

    async function handleUndoPlan(msg) {
        if (!msg || !window.HyperionYamlEngine) return;
        const ok = window.HyperionYamlEngine.undoPlan(msg.id);
        if (ok) {
            msg.status = 'pending';
            await updateAIMessageStatusInDB(msg.id, 'pending');
            renderAgentPanel();
        }
    }

    async function sendAgentPrompt(rawPrompt) {
        const prompt = String(rawPrompt || '').trim();
        if (!prompt || agentState.isBusy) return;

        const { projectId, sequenceId } = getActiveContextIds();
        if (!projectId || !sequenceId) return;

        const token = window.HyperionAuth ? await window.HyperionAuth.getIdToken() : null;
        if (!token) {
            renderAgentPanel();
            return;
        }

        agentState.projectId = projectId;
        agentState.sequenceId = sequenceId;
        agentState.isBusy = true;

        try {
            if (window.umami && typeof window.umami.track === 'function') {
                window.umami.track('ai_agent_message', {
                    promptLength: prompt.length
                });
            }
        } catch (_umamiErr) {
            // Analytics must never interrupt sending a prompt
        }

        const userMsg = await saveAIMessageToDB({
            projectId,
            sequenceId,
            role: 'user',
            text: prompt,
            status: 'none'
        });
        if (userMsg) agentState.messages.push(userMsg);
        renderAgentPanel();

        try {
            const history = agentState.messages
                .slice(-12, -1)
                .map((m) => ({ role: m.role, text: m.text }));

            const res = await fetch(getApiUrl('/api/ai/agent'), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({
                    prompt,
                    history,
                    context: buildSequenceSnapshotContext()
                })
            });

            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                const apiErr = new Error(data.error || `Server error (HTTP ${res.status}). Please try again.`);
                apiErr.httpStatus = res.status;
                apiErr.errorCode = data.code || '';
                throw apiErr;
            }

            const hasPlan = Boolean(data.yaml);
            const assistantMsg = await saveAIMessageToDB({
                projectId,
                sequenceId,
                role: 'assistant',
                text: data.message || 'Done.',
                summarySteps: Array.isArray(data.summarySteps) ? data.summarySteps : [],
                internalYaml: data.yaml || null,
                status: hasPlan ? 'pending' : 'none',
                toolActivities: Array.isArray(data.toolActivities) ? data.toolActivities : []
            });
            if (assistantMsg) agentState.messages.push(assistantMsg);
        } catch (err) {
            if (window.HyperionErrorTracker) {
                window.HyperionErrorTracker.trackError('ai_agent_error', err, {
                    status: err && err.httpStatus ? err.httpStatus : 'network',
                    code: err && err.errorCode ? err.errorCode : ''
                });
            }
            const errMsg = await saveAIMessageToDB({
                projectId,
                sequenceId,
                role: 'assistant',
                text: (err && err.message) ? err.message : 'Something went wrong. Please try again.',
                status: 'none'
            });
            if (errMsg) agentState.messages.push(errMsg);
        } finally {
            agentState.isBusy = false;
            renderAgentPanel();
        }
    }

    function wireEvents() {
        window.addEventListener('hyperion-auth-changed', () => {
            renderAgentPanel();
        });
        window.addEventListener('hyperion-sequence-activated', () => {
            loadMessagesForActiveSequence().catch(() => {});
        });
    }

    window.HyperionAgent = {
        loadMessagesForActiveSequence,
        renderAgentPanel,
        sendAgentPrompt
    };

    wireEvents();
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            loadMessagesForActiveSequence().catch(() => {});
        });
    } else {
        loadMessagesForActiveSequence().catch(() => {});
    }
})();
