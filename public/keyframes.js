(function () {
    const EASINGS = [
        { id: 'linear', label: 'Linear' },
        { id: 'easeIn', label: 'Ease In' },
        { id: 'easeOut', label: 'Ease Out' },
        { id: 'easeInOut', label: 'Ease In-Out' },
        { id: 'hold', label: 'Hold (Step)' }
    ];

    function applyEasing(t, easing) {
        const clamped = Math.max(0, Math.min(1, t));
        switch (easing) {
            case 'easeIn':
                return clamped * clamped;
            case 'easeOut':
                return 1 - (1 - clamped) * (1 - clamped);
            case 'easeInOut':
                return clamped < 0.5
                    ? 2 * clamped * clamped
                    : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
            case 'hold':
                return 0;
            case 'linear':
            default:
                return clamped;
        }
    }

    function parseRgba(str) {
        if (typeof str !== 'string') return null;
        const rgbaMatch = str.match(/rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d*(?:\.\d+)?))?\s*\)/i);
        if (rgbaMatch) {
            return {
                r: parseFloat(rgbaMatch[1]),
                g: parseFloat(rgbaMatch[2]),
                b: parseFloat(rgbaMatch[3]),
                a: rgbaMatch[4] !== undefined ? parseFloat(rgbaMatch[4]) : 1
            };
        }
        if (str.startsWith('#') && (str.length === 7 || str.length === 9)) {
            const r = parseInt(str.slice(1, 3), 16);
            const g = parseInt(str.slice(3, 5), 16);
            const b = parseInt(str.slice(5, 7), 16);
            const a = str.length === 9 ? parseInt(str.slice(7, 9), 16) / 255 : 1;
            return { r, g, b, a };
        }
        return null;
    }

    function interpolateValue(valA, valB, easedT) {
        if (typeof valA === 'number' && typeof valB === 'number') {
            return valA + (valB - valA) * easedT;
        }
        const colA = parseRgba(valA);
        const colB = parseRgba(valB);
        if (colA && colB) {
            const r = Math.round(colA.r + (colB.r - colA.r) * easedT);
            const g = Math.round(colA.g + (colB.g - colA.g) * easedT);
            const b = Math.round(colA.b + (colB.b - colA.b) * easedT);
            const a = +(colA.a + (colB.a - colA.a) * easedT).toFixed(3);
            return `rgba(${r}, ${g}, ${b}, ${a})`;
        }
        return easedT < 1 ? valA : valB;
    }

    function sortKeyframes(list) {
        list.sort((a, b) => a.timeOffset - b.timeOffset);
    }

    const KeyframeEngine = {
        EASINGS,
        TOLERANCE: 2.5,

        hasKeyframes(block, prop) {
            return Boolean(block && block.keyframes && Array.isArray(block.keyframes[prop]) && block.keyframes[prop].length > 0);
        },

        hasAnyKeyframes(block) {
            if (!block || !block.keyframes) return false;
            return Object.keys(block.keyframes).some((k) => Array.isArray(block.keyframes[k]) && block.keyframes[k].length > 0);
        },

        getKeyframes(block, prop) {
            if (!this.hasKeyframes(block, prop)) return [];
            return block.keyframes[prop];
        },

        getAllUniqueOffsets(block, tolerance = 1.5) {
            if (!block || !block.keyframes) return [];
            const offsets = [];
            for (const prop of Object.keys(block.keyframes)) {
                const list = block.keyframes[prop];
                if (!Array.isArray(list)) continue;
                for (const kf of list) {
                    const existing = offsets.find((o) => Math.abs(o - kf.timeOffset) <= tolerance);
                    if (existing === undefined) {
                        offsets.push(kf.timeOffset);
                    }
                }
            }
            offsets.sort((a, b) => a - b);
            return offsets;
        },

        getKeyframeAtOffset(block, prop, timeOffset, tolerance = 2.5) {
            const list = this.getKeyframes(block, prop);
            let best = null;
            let bestDist = Infinity;
            for (const kf of list) {
                const dist = Math.abs(kf.timeOffset - timeOffset);
                if (dist <= tolerance && dist < bestDist) {
                    best = kf;
                    bestDist = dist;
                }
            }
            return best;
        },

        getPrevNextOffsets(block, prop, currentOffset) {
            const list = this.getKeyframes(block, prop);
            let prev = null;
            let next = null;
            for (const kf of list) {
                if (kf.timeOffset < currentOffset - 1.0) {
                    prev = kf.timeOffset;
                } else if (kf.timeOffset > currentOffset + 1.0 && next === null) {
                    next = kf.timeOffset;
                }
            }
            return { prev, next };
        },

        evaluate(block, prop, playheadX, fallbackValue) {
            if (!block) return fallbackValue;
            const list = this.getKeyframes(block, prop);
            if (list.length === 0) return fallbackValue;

            const maxW = Math.max(0, block.w || 0);
            const rel = Math.max(0, Math.min(maxW, playheadX - (block.x || 0)));

            if (list.length === 1 || rel <= list[0].timeOffset) {
                return list[0].value;
            }
            const last = list[list.length - 1];
            if (rel >= last.timeOffset) {
                return last.value;
            }

            for (let i = 0; i < list.length - 1; i++) {
                const kfA = list[i];
                const kfB = list[i + 1];
                if (rel >= kfA.timeOffset && rel <= kfB.timeOffset) {
                    const span = kfB.timeOffset - kfA.timeOffset;
                    if (span <= 0.0001) return kfB.value;
                    const t = (rel - kfA.timeOffset) / span;
                    const easedT = applyEasing(t, kfA.easing || 'linear');
                    return interpolateValue(kfA.value, kfB.value, easedT);
                }
            }

            return fallbackValue;
        },

        setKeyframe(block, prop, timeOffset, value, easing) {
            if (!block) return null;
            if (!block.keyframes) block.keyframes = {};
            if (!Array.isArray(block.keyframes[prop])) block.keyframes[prop] = [];

            const clampedOffset = Math.max(0, Math.min(block.w || 0, timeOffset));
            const existing = this.getKeyframeAtOffset(block, prop, clampedOffset, this.TOLERANCE);
            if (existing) {
                existing.value = value;
                if (easing) existing.easing = easing;
                sortKeyframes(block.keyframes[prop]);
                return existing;
            }

            const newKf = {
                id: 'kf-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
                timeOffset: clampedOffset,
                value,
                easing: easing || 'linear'
            };
            block.keyframes[prop].push(newKf);
            sortKeyframes(block.keyframes[prop]);
            return newKf;
        },

        setKeyframeEasing(block, prop, timeOffset, easing) {
            const kf = this.getKeyframeAtOffset(block, prop, timeOffset, this.TOLERANCE);
            if (kf) {
                kf.easing = easing;
                return true;
            }
            return false;
        },

        removeKeyframe(block, prop, timeOffset, tolerance = 2.5) {
            if (!this.hasKeyframes(block, prop)) return false;
            const target = this.getKeyframeAtOffset(block, prop, timeOffset, tolerance);
            if (!target) return false;
            block.keyframes[prop] = block.keyframes[prop].filter((kf) => kf !== target);
            if (block.keyframes[prop].length === 0) {
                delete block.keyframes[prop];
            }
            return true;
        },

        removeAllKeyframesAtOffset(block, timeOffset, tolerance = 1.5) {
            if (!block || !block.keyframes) return false;
            let removed = false;
            for (const prop of Object.keys(block.keyframes)) {
                const before = block.keyframes[prop].length;
                block.keyframes[prop] = block.keyframes[prop].filter((kf) => Math.abs(kf.timeOffset - timeOffset) > tolerance);
                if (block.keyframes[prop].length !== before) {
                    removed = true;
                }
                if (block.keyframes[prop].length === 0) {
                    delete block.keyframes[prop];
                }
            }
            return removed;
        },

        moveKeyframesAtOffset(block, oldOffset, newOffset, tolerance = 1.5) {
            if (!block || !block.keyframes) return;
            const clampedNew = Math.max(0, Math.min(block.w || 0, newOffset));
            for (const prop of Object.keys(block.keyframes)) {
                const list = block.keyframes[prop];
                if (!Array.isArray(list)) continue;
                let changed = false;
                for (const kf of list) {
                    if (Math.abs(kf.timeOffset - oldOffset) <= tolerance) {
                        kf.timeOffset = clampedNew;
                        changed = true;
                    }
                }
                if (changed) sortKeyframes(list);
            }
        },

        clearPropertyKeyframes(block, prop) {
            if (!block || !block.keyframes) return;
            delete block.keyframes[prop];
        },

        splitKeyframes(leftBlock, rightBlock, splitPoint) {
            if (!leftBlock || !leftBlock.keyframes) return;
            const rightKfs = {};
            const leftKfs = {};

            for (const prop of Object.keys(leftBlock.keyframes)) {
                const list = leftBlock.keyframes[prop];
                if (!Array.isArray(list) || list.length === 0) continue;

                const cutGlobalX = leftBlock.x + splitPoint;
                const cutValue = this.evaluate(leftBlock, prop, cutGlobalX, list[0].value);

                const leftList = [];
                const rightList = [];
                let hasBefore = false;
                let hasAfter = false;
                let crossingEasing = 'linear';

                for (const kf of list) {
                    if (kf.timeOffset < splitPoint - 0.5) {
                        hasBefore = true;
                        crossingEasing = kf.easing || 'linear';
                        leftList.push({ ...kf });
                    } else if (kf.timeOffset > splitPoint + 0.5) {
                        hasAfter = true;
                        rightList.push({
                            ...kf,
                            id: 'kf-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
                            timeOffset: kf.timeOffset - splitPoint
                        });
                    } else {
                        leftList.push({ ...kf, timeOffset: splitPoint });
                        rightList.push({
                            ...kf,
                            id: 'kf-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
                            timeOffset: 0
                        });
                    }
                }

                if (hasBefore && hasAfter) {
                    if (!leftList.some((k) => Math.abs(k.timeOffset - splitPoint) <= 0.5)) {
                        leftList.push({
                            id: 'kf-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
                            timeOffset: splitPoint,
                            value: cutValue,
                            easing: crossingEasing
                        });
                    }
                    if (!rightList.some((k) => Math.abs(k.timeOffset) <= 0.5)) {
                        rightList.push({
                            id: 'kf-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
                            timeOffset: 0,
                            value: cutValue,
                            easing: crossingEasing
                        });
                    }
                }

                if (leftList.length > 0) {
                    sortKeyframes(leftList);
                    leftKfs[prop] = leftList;
                }
                if (rightList.length > 0) {
                    sortKeyframes(rightList);
                    rightKfs[prop] = rightList;
                }
            }

            leftBlock.keyframes = leftKfs;
            rightBlock.keyframes = rightKfs;
        },

        adjustKeyframesForLeftTrim(block, initialKeyframes, widthDiff) {
            if (!initialKeyframes) return;
            const adjusted = {};
            const maxW = Math.max(0, block.w || 0);
            for (const prop of Object.keys(initialKeyframes)) {
                const list = initialKeyframes[prop];
                if (!Array.isArray(list)) continue;
                const mapped = list.map((kf) => ({
                    ...kf,
                    timeOffset: Math.max(0, Math.min(maxW, kf.timeOffset + widthDiff))
                }));
                sortKeyframes(mapped);
                adjusted[prop] = mapped;
            }
            block.keyframes = adjusted;
        }
    };

    window.KeyframeEngine = KeyframeEngine;
})();
