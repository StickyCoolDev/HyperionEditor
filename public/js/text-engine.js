(function () {
    const BUILTIN_FONTS = [
        { family: 'Satoshi', label: 'Satoshi (Default)', sourceType: 'builtin', custom: false },
        { family: 'Arial', label: 'Arial', sourceType: 'builtin', custom: false },
        { family: 'Georgia', label: 'Georgia', sourceType: 'builtin', custom: false },
        { family: 'Times New Roman', label: 'Times New Roman', sourceType: 'builtin', custom: false },
        { family: 'Courier New', label: 'Courier New', sourceType: 'builtin', custom: false },
        { family: 'Verdana', label: 'Verdana', sourceType: 'builtin', custom: false },
        { family: 'Impact', label: 'Impact', sourceType: 'builtin', custom: false },
        { family: 'Trebuchet MS', label: 'Trebuchet MS', sourceType: 'builtin', custom: false }
    ];

    const customFonts = [];
    const loadedLinks = new Set();
    const loadedFontFaces = [];

    function sanitizeFontFamilyName(rawName) {
        if (!rawName) return 'Custom Font';
        return rawName
            .replace(/\.(ttf|otf|woff2?|eot)$/i, '')
            .replace(/[_-]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim() || 'Custom Font';
    }

    function isFontFile(file) {
        if (!file) return false;
        const name = (file.name || '').toLowerCase();
        const type = (file.type || '').toLowerCase();
        return (
            /\.(ttf|otf|woff|woff2)$/i.test(name) ||
            type.startsWith('font/') ||
            type.includes('font-woff') ||
            type.includes('truetype') ||
            type.includes('opentype')
        );
    }

    function notifyFontsChanged() {
        if (window.appState) {
            window.appState.isDirty = true;
        }
        window.dispatchEvent(new CustomEvent('fontsChanged', { detail: FontManager.getAllFonts() }));
    }

    async function registerFontFaceFromBlob(family, blob) {
        const buffer = await blob.arrayBuffer();
        const face = new FontFace(family, buffer);
        const loaded = await face.load();
        document.fonts.add(loaded);
        loadedFontFaces.push(loaded);
        return loaded;
    }

    function injectStylesheetUrl(url) {
        return new Promise((resolve, reject) => {
            if (loadedLinks.has(url)) {
                resolve();
                return;
            }
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = url;
            link.onload = () => {
                loadedLinks.add(url);
                resolve();
            };
            link.onerror = () => reject(new Error('Failed to load font stylesheet URL.'));
            document.head.appendChild(link);
        });
    }

    function extractGoogleFamiliesFromCssUrl(urlStr) {
        try {
            const parsed = new URL(urlStr);
            const rawFamilies = parsed.searchParams.getAll('family');
            return rawFamilies
                .map((f) => f.split(':')[0].replace(/\+/g, ' ').trim())
                .filter(Boolean);
        } catch (e) {
            return [];
        }
    }

    const FontManager = {
        isFontFile,
        sanitizeFontFamilyName,

        getAllFonts() {
            const seen = new Set();
            const result = [];
            for (const f of customFonts) {
                if (!seen.has(f.family.toLowerCase())) {
                    seen.add(f.family.toLowerCase());
                    result.push(f);
                }
            }
            for (const f of BUILTIN_FONTS) {
                if (!seen.has(f.family.toLowerCase())) {
                    seen.add(f.family.toLowerCase());
                    result.push(f);
                }
            }
            return result;
        },

        async loadSavedFonts(projectId = null) {
            if (typeof getAllFontsFromDB !== 'function') return;
            const pid = projectId || (typeof getActiveProjectId === 'function' ? getActiveProjectId() : null);
            if (!pid) return;
            try {
                const records = await getAllFontsFromDB(pid);
                for (const rec of records) {
                    if (!rec || !rec.family) continue;
                    try {
                        if (rec.sourceType === 'file' && rec.blob) {
                            await registerFontFaceFromBlob(rec.family, rec.blob);
                        } else if (rec.sourceType === 'font-url' && rec.url) {
                            const face = new FontFace(rec.family, `url(${rec.url})`);
                            const loaded = await face.load();
                            document.fonts.add(loaded);
                            loadedFontFaces.push(loaded);
                        } else if ((rec.sourceType === 'google' || rec.sourceType === 'css-url') && rec.url) {
                            await injectStylesheetUrl(rec.url);
                            await Promise.race([
                                document.fonts.load(`400 16px "${rec.family}"`),
                                new Promise((res) => setTimeout(res, 2500))
                            ]);
                        }
                        if (!customFonts.some((f) => f.family.toLowerCase() === rec.family.toLowerCase())) {
                            customFonts.push({
                                id: rec.id,
                                family: rec.family,
                                label: rec.family,
                                sourceType: rec.sourceType,
                                url: rec.url || null,
                                custom: true
                            });
                        }
                    } catch (err) {
                        console.warn('Could not restore saved font:', rec.family, err);
                        if (window.HyperionErrorTracker) {
                            window.HyperionErrorTracker.trackError('font_error', err, { action: 'restore_font', sourceType: rec.sourceType || '' });
                        }
                    }
                }
                notifyFontsChanged();
            } catch (err) {
                console.error('Failed loading saved fonts:', err);
                if (window.HyperionErrorTracker) {
                    window.HyperionErrorTracker.trackError('font_error', err, { action: 'load_saved_fonts' });
                }
            }
        },

        async resetAndReloadForProject(projectId) {
            customFonts.length = 0;
            while (loadedFontFaces.length > 0) {
                const face = loadedFontFaces.pop();
                try {
                    document.fonts.delete(face);
                } catch (e) {}
            }
            await this.loadSavedFonts(projectId);
        },

        async importFontFile(file, customFamilyName = '') {
            if (!file) throw new Error('No font file provided.');
            if (!isFontFile(file)) {
                throw new Error('Unsupported font format. Use .ttf, .otf, .woff, or .woff2.');
            }
            const family = (customFamilyName && customFamilyName.trim()) || sanitizeFontFamilyName(file.name);
            await registerFontFaceFromBlob(family, file);

            let savedId = null;
            if (typeof saveFontToDB === 'function') {
                savedId = await saveFontToDB({
                    family,
                    name: file.name,
                    sourceType: 'file',
                    blob: file
                });
            }

            const existingIdx = customFonts.findIndex((f) => f.family.toLowerCase() === family.toLowerCase());
            const entry = {
                id: savedId,
                family,
                label: family,
                sourceType: 'file',
                custom: true
            };
            if (existingIdx >= 0) {
                customFonts[existingIdx] = entry;
            } else {
                customFonts.unshift(entry);
            }

            notifyFontsChanged();
            return entry;
        },

        async importFontFromInput(rawInput, optionalFamilyName = '') {
            const input = (rawInput || '').trim();
            if (!input) throw new Error('Enter a Google Font name or font URL.');

            const isUrl = /^https?:\/\//i.test(input);
            const isDirectFontUrl = isUrl && /\.(ttf|otf|woff2?)(\?.*)?$/i.test(input);

            if (isDirectFontUrl) {
                const urlObj = new URL(input);
                const lastSeg = urlObj.pathname.split('/').pop() || 'RemoteFont';
                const family = (optionalFamilyName && optionalFamilyName.trim()) || sanitizeFontFamilyName(decodeURIComponent(lastSeg));
                const face = new FontFace(family, `url(${input})`);
                const loaded = await face.load();
                document.fonts.add(loaded);
                loadedFontFaces.push(loaded);

                let savedId = null;
                if (typeof saveFontToDB === 'function') {
                    savedId = await saveFontToDB({
                        family,
                        name: family,
                        sourceType: 'font-url',
                        url: input
                    });
                }
                const entry = { id: savedId, family, label: family, sourceType: 'font-url', url: input, custom: true };
                const idx = customFonts.findIndex((f) => f.family.toLowerCase() === family.toLowerCase());
                if (idx >= 0) customFonts[idx] = entry;
                else customFonts.unshift(entry);

                notifyFontsChanged();
                return entry;
            }

            let cssUrl = input;
            let families = [];
            if (isUrl) {
                families = extractGoogleFamiliesFromCssUrl(input);
                if (families.length === 0 && optionalFamilyName.trim()) {
                    families = [optionalFamilyName.trim()];
                }
                if (families.length === 0) {
                    throw new Error('Could not detect font family name from CSS URL. Provide a family name.');
                }
            } else {
                const cleanName = input.replace(/\s+/g, ' ').trim();
                const encoded = encodeURIComponent(cleanName).replace(/%20/g, '+');
                cssUrl = `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400;1,700&display=swap`;
                families = [cleanName];
            }

            await injectStylesheetUrl(cssUrl);

            const addedEntries = [];
            for (const family of families) {
                try {
                    await Promise.race([
                        Promise.all([
                            document.fonts.load(`400 24px "${family}"`),
                            document.fonts.load(`700 24px "${family}"`)
                        ]),
                        new Promise((res) => setTimeout(res, 3000))
                    ]);
                } catch (e) {}

                let savedId = null;
                if (typeof saveFontToDB === 'function') {
                    savedId = await saveFontToDB({
                        family,
                        name: family,
                        sourceType: isUrl ? 'css-url' : 'google',
                        url: cssUrl
                    });
                }

                const entry = {
                    id: savedId,
                    family,
                    label: family,
                    sourceType: isUrl ? 'css-url' : 'google',
                    url: cssUrl,
                    custom: true
                };
                const idx = customFonts.findIndex((f) => f.family.toLowerCase() === family.toLowerCase());
                if (idx >= 0) customFonts[idx] = entry;
                else customFonts.unshift(entry);
                addedEntries.push(entry);
            }

            notifyFontsChanged();
            return addedEntries[0];
        },

        async removeFont(id, family) {
            if (id && typeof deleteFontFromDB === 'function') {
                await deleteFontFromDB(id);
            }
            const idx = customFonts.findIndex((f) => (id && f.id === id) || (family && f.family === family));
            if (idx >= 0) customFonts.splice(idx, 1);
            notifyFontsChanged();
        }
    };

    const TEXT_PRESETS = [
        {
            id: 'title',
            label: 'Title',
            textContent: 'TITLE TEXT',
            fontSize: 96,
            fontWeight: '700',
            fontStyle: 'normal',
            textColor: '#ffffff',
            textAlign: 'center',
            bgEnabled: false,
            bgColor: 'rgba(0,0,0,0.65)',
            bgPadding: 20,
            strokeWidth: 0,
            strokeColor: '#000000',
            shadowEnabled: true
        },
        {
            id: 'lower-third',
            label: 'Lower Third',
            textContent: 'Speaker Name\nRole or Subtitle',
            fontSize: 48,
            fontWeight: '600',
            fontStyle: 'normal',
            textColor: '#ffffff',
            textAlign: 'left',
            bgEnabled: true,
            bgColor: 'rgba(15,23,42,0.82)',
            bgPadding: 24,
            strokeWidth: 0,
            strokeColor: '#000000',
            shadowEnabled: false,
            placement: 'bottom-left'
        },
        {
            id: 'subtitle',
            label: 'Subtitle',
            textContent: 'Subtitle caption goes here',
            fontSize: 44,
            fontWeight: '500',
            fontStyle: 'normal',
            textColor: '#ffffff',
            textAlign: 'center',
            bgEnabled: true,
            bgColor: 'rgba(0,0,0,0.72)',
            bgPadding: 14,
            strokeWidth: 0,
            strokeColor: '#000000',
            shadowEnabled: false,
            placement: 'bottom-center'
        },
        {
            id: 'outline',
            label: 'Bold Outline',
            textContent: 'BOLD HEADLINE',
            fontSize: 84,
            fontWeight: '800',
            fontStyle: 'normal',
            textColor: '#facc15',
            textAlign: 'center',
            bgEnabled: false,
            bgColor: 'rgba(0,0,0,0.65)',
            bgPadding: 16,
            strokeWidth: 6,
            strokeColor: '#000000',
            shadowEnabled: true
        }
    ];

    function evalProp(block, prop, playheadX, fallback) {
        if (window.KeyframeEngine && typeof playheadX === 'number') {
            return window.KeyframeEngine.evaluate(block, prop, playheadX, fallback);
        }
        return fallback;
    }

    function ensureTextTransformDefaults(block, projW = 1920, projH = 1080) {
        if (!block || block.type !== 'text') return;
        if (block.mediaW === undefined) {
            block.mediaW = Math.round(projW * 0.65);
        }
        if (block.mediaH === undefined) {
            block.mediaH = Math.round(projH * 0.22);
        }
        if (block.mediaX === undefined) {
            if (block.placement === 'bottom-left') {
                block.mediaX = Math.round(projW * 0.06);
            } else {
                block.mediaX = Math.round((projW - block.mediaW) / 2);
            }
        }
        if (block.mediaY === undefined) {
            if (block.placement === 'bottom-left' || block.placement === 'bottom-center') {
                block.mediaY = Math.round(projH - block.mediaH - projH * 0.08);
            } else {
                block.mediaY = Math.round((projH - block.mediaH) / 2);
            }
        }
        if (block.opacity === undefined) block.opacity = 1;
        if (block.rotation === undefined) block.rotation = 0;
        if (block.fontSize === undefined) block.fontSize = 72;
        if (block.fontFamily === undefined) block.fontFamily = 'Satoshi';
        if (block.fontWeight === undefined) block.fontWeight = '700';
        if (block.fontStyle === undefined) block.fontStyle = 'normal';
        if (block.textColor === undefined) block.textColor = '#ffffff';
        if (block.textAlign === undefined) block.textAlign = 'center';
        if (block.lineHeight === undefined) block.lineHeight = 1.25;
        if (block.letterSpacing === undefined) block.letterSpacing = 0;
        if (block.bgPadding === undefined) block.bgPadding = 16;
        if (block.bgColor === undefined) block.bgColor = 'rgba(0,0,0,0.65)';
        if (block.strokeWidth === undefined) block.strokeWidth = 0;
        if (block.strokeColor === undefined) block.strokeColor = '#000000';
    }

    function wrapTextLines(ctx, text, maxWidth) {
        const rawParagraphs = String(text || '').split('\n');
        const lines = [];
        const safeMaxW = Math.max(20, maxWidth);

        for (const para of rawParagraphs) {
            if (para === '') {
                lines.push('');
                continue;
            }
            const words = para.split(/\s+/);
            let currentLine = '';

            for (const word of words) {
                const testLine = currentLine ? `${currentLine} ${word}` : word;
                if (ctx.measureText(testLine).width <= safeMaxW) {
                    currentLine = testLine;
                } else {
                    if (currentLine) {
                        lines.push(currentLine);
                        currentLine = '';
                    }
                    if (ctx.measureText(word).width <= safeMaxW) {
                        currentLine = word;
                    } else {
                        // Break long word by characters
                        let chunk = '';
                        for (const ch of word) {
                            if (ctx.measureText(chunk + ch).width > safeMaxW && chunk) {
                                lines.push(chunk);
                                chunk = ch;
                            } else {
                                chunk += ch;
                            }
                        }
                        currentLine = chunk;
                    }
                }
            }
            if (currentLine) {
                lines.push(currentLine);
            }
        }
        return lines.length > 0 ? lines : [''];
    }

    function renderTextBlock(ctx, block, playheadX, projW = 1920, projH = 1080) {
        if (!ctx || !block || block.type !== 'text') return null;
        ensureTextTransformDefaults(block, projW, projH);

        const drawX = evalProp(block, 'mediaX', playheadX, block.mediaX ?? 0);
        const drawY = evalProp(block, 'mediaY', playheadX, block.mediaY ?? 0);
        const drawW = Math.max(20, evalProp(block, 'mediaW', playheadX, block.mediaW ?? projW * 0.65));
        const drawH = Math.max(20, evalProp(block, 'mediaH', playheadX, block.mediaH ?? projH * 0.22));
        const curOpacity = Math.max(0, Math.min(1, evalProp(block, 'opacity', playheadX, block.opacity ?? 1)));
        const curRot = evalProp(block, 'rotation', playheadX, block.rotation ?? 0);
        const fontSize = Math.max(8, evalProp(block, 'fontSize', playheadX, block.fontSize ?? 72));

        const fontFamily = block.fontFamily || 'Satoshi';
        const fontWeight = block.fontWeight || '700';
        const fontStyle = block.fontStyle || 'normal';
        const textAlign = block.textAlign || 'center';
        const lineHeightMult = Math.max(0.8, Number(block.lineHeight) || 1.25);
        const letterSpacing = Number(block.letterSpacing) || 0;
        const pad = Number(block.bgPadding) >= 0 ? Number(block.bgPadding) : 16;

        ctx.save();
        ctx.globalAlpha = curOpacity;
        const cx = drawX + drawW / 2;
        const cy = drawY + drawH / 2;
        ctx.translate(cx, cy);
        ctx.rotate((curRot * Math.PI) / 180);

        if (block.bgEnabled) {
            ctx.fillStyle = block.bgColor || 'rgba(0,0,0,0.65)';
            const r = Math.min(12, drawW / 4, drawH / 4);
            if (ctx.roundRect) {
                ctx.beginPath();
                ctx.roundRect(-drawW / 2, -drawH / 2, drawW, drawH, r);
                ctx.fill();
            } else {
                ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
            }
        }

        ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px "${fontFamily}", sans-serif`;
        if ('letterSpacing' in ctx) {
            ctx.letterSpacing = `${letterSpacing}px`;
        }
        ctx.textBaseline = 'middle';
        ctx.textAlign = textAlign;

        const maxTextWidth = Math.max(20, drawW - pad * 2);
        const lines = wrapTextLines(ctx, block.textContent || '', maxTextWidth);
        const lineStep = fontSize * lineHeightMult;
        const totalTextHeight = lines.length * lineStep;
        const startY = -totalTextHeight / 2 + lineStep / 2;

        let anchorX = 0;
        if (textAlign === 'left') anchorX = -drawW / 2 + pad;
        else if (textAlign === 'right') anchorX = drawW / 2 - pad;

        if (block.shadowEnabled) {
            ctx.shadowColor = block.shadowColor || 'rgba(0,0,0,0.75)';
            ctx.shadowBlur = Math.max(2, Math.round(fontSize * 0.16));
            ctx.shadowOffsetX = 0;
            ctx.shadowOffsetY = Math.max(2, Math.round(fontSize * 0.06));
        }

        const strokeW = Math.max(0, Number(block.strokeWidth) || 0);
        if (strokeW > 0) {
            ctx.strokeStyle = block.strokeColor || '#000000';
            ctx.lineWidth = strokeW;
            ctx.lineJoin = 'round';
        }
        ctx.fillStyle = block.textColor || '#ffffff';

        for (let i = 0; i < lines.length; i++) {
            const ly = startY + i * lineStep;
            if (strokeW > 0) {
                ctx.strokeText(lines[i], anchorX, ly);
            }
            ctx.fillText(lines[i], anchorX, ly);
        }

        ctx.restore();
        return { drawX, drawY, drawW, drawH, curRot };
    }

    const TextEngine = {
        TEXT_PRESETS,
        ensureTextTransformDefaults,
        wrapTextLines,
        renderTextBlock
    };

    window.FontManager = FontManager;
    window.TextEngine = TextEngine;
})();
