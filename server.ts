import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import type { FunctionDeclaration, Content } from '@google/genai';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { load as parseYaml } from 'js-yaml';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const API_ONLY = process.env.API_ONLY === 'true';

// Resolve Firebase project ID from environment first (for standalone server deploys),
// falling back to local firebase-applet-config.json when present.
let firebaseProjectId = (process.env.FIREBASE_PROJECT_ID || '')
  .trim()
  .replace(/^["']|["']$/g, '')
  .trim();
if (!firebaseProjectId) {
  const candidateConfigPaths = [
    path.resolve(__dirname, 'firebase-applet-config.json'),
    '/etc/secrets/firebase-applet-config.json'
  ];
  for (const firebaseConfigPath of candidateConfigPaths) {
    if (fs.existsSync(firebaseConfigPath)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
        if (cfg && typeof cfg.projectId === 'string' && cfg.projectId !== 'remixed-project-id') {
          firebaseProjectId = cfg.projectId.trim();
          break;
        }
      } catch (err) {
        console.error(`Failed to read ${firebaseConfigPath}:`, err);
      }
    }
  }
}

const adminApp = firebaseProjectId
  ? (getApps().length ? getApp() : initializeApp({ projectId: firebaseProjectId }))
  : null;

const VALID_YAML_OPS = new Set([
  'set_sequence',
  'set_playhead',
  'add_track',
  'add_clip',
  'add_text',
  'add_vfx',
  'update_clip',
  'split_clip',
  'split_audio',
  'delete_clip',
  'add_keyframe'
]);

// Internal model router with per-model cooldown tracking (never exposed to client UI)
const MODEL_TIERS = {
  complex: [
    'gemini-4-hydrogen',
    'gemini-2.5-flash',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash-lite',
    'gemini-2.5-pro'
  ],
  fast: [
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite'
  ]
};

const GA_STANDARD_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro'
]);

interface NormalizedKeyInfo {
  apiKey: string;
  configured: boolean;
  formatOk: boolean;
  hint: 'ok' | 'missing' | 'not_aiza_key' | 'too_short' | 'unexpected_characters';
}

function getNormalizedGeminiKeyInfo(): NormalizedKeyInfo {
  const raw = String(process.env.GEMINI_API_KEY || '');
  if (!raw.trim()) {
    return { apiKey: '', configured: false, formatOk: false, hint: 'missing' };
  }

  // Strip surrounding quotes/backticks, accidental VAR= prefix, zero-width chars, and copy-pasted whitespace
  const cleaned = raw
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^(?:GEMINI_API_KEY|GOOGLE_API_KEY|API_KEY)\s*=\s*/i, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/[\s\u200B-\u200D\uFEFF]+/g, '');

  if (!cleaned) {
    return { apiKey: '', configured: false, formatOk: false, hint: 'missing' };
  }
  if (!cleaned.startsWith('AIza')) {
    return { apiKey: cleaned, configured: true, formatOk: false, hint: 'not_aiza_key' };
  }
  if (cleaned.length < 24) {
    return { apiKey: cleaned, configured: true, formatOk: false, hint: 'too_short' };
  }
  if (!/^AIza[0-9A-Za-z_-]{20,}$/.test(cleaned)) {
    return { apiKey: cleaned, configured: true, formatOk: false, hint: 'unexpected_characters' };
  }
  return { apiKey: cleaned, configured: true, formatOk: true, hint: 'ok' };
}

const modelCooldownUntil = new Map<string, number>();

function isComplexEditRequest(prompt: string, context: Record<string, unknown>): boolean {
  const lower = prompt.toLowerCase();
  const blockCount = Array.isArray((context.sequence as Record<string, unknown> | undefined)?.blocks)
    ? ((context.sequence as Record<string, unknown>).blocks as unknown[]).length
    : 0;
  const complexKeywords = [
    'montage', 'sequence', 'keyframe', 'animate', 'animation', 'sync',
    'storyboard', 'entire', 'all clips', 'intro', 'outro', 'multiple',
    'fade in', 'fade out', 'zoom', 'pan', 'portrait', 'vertical', 'reframe',
    'reel', 'tiktok', 'short', 'youtube', 'trailer', 'beat', 'and then'
  ];
  if (prompt.length > 150 || blockCount >= 6) return true;
  return complexKeywords.some((kw) => lower.includes(kw));
}

function getOrderedCandidateModels(prompt: string, context: Record<string, unknown>): string[] {
  const baseOrder = isComplexEditRequest(prompt, context) ? MODEL_TIERS.complex : MODEL_TIERS.fast;
  const now = Date.now();
  const ready = baseOrder.filter((m) => (modelCooldownUntil.get(m) || 0) <= now);
  const cooling = baseOrder
    .filter((m) => (modelCooldownUntil.get(m) || 0) > now)
    .sort((a, b) => (modelCooldownUntil.get(a) || 0) - (modelCooldownUntil.get(b) || 0));
  return [...ready, ...cooling];
}

interface ParsedGeminiError {
  status: number;
  apiStatus: string;
  reason: string;
  isInvalidKey: boolean;
  isPermissionDenied: boolean;
  isRateLimit: boolean;
  isUnavailable: boolean;
  isNotFound: boolean;
  isBadRequest: boolean;
  isNetworkError: boolean;
}

function sanitizeDiagnosticText(text: string): string {
  return String(text || '')
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, '[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9\-_.]+/gi, 'Bearer [redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

function extractGeminiErrorInfo(err: unknown): ParsedGeminiError {
  const errObj = (err && typeof err === 'object') ? (err as Record<string, unknown>) : {};
  const rawMessage = String(errObj.message || err || '');
  let status = Number(errObj.status || errObj.statusCode || errObj.code || 0);
  let apiStatus = '';
  let reason = rawMessage;

  const jsonMatch = rawMessage.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as { error?: { code?: number; status?: string; message?: string } };
      if (parsed?.error) {
        if (!status && typeof parsed.error.code === 'number') status = parsed.error.code;
        if (typeof parsed.error.status === 'string') apiStatus = parsed.error.status;
        if (typeof parsed.error.message === 'string') reason = parsed.error.message;
      }
    } catch {
      // Ignore non-JSON error text
    }
  }

  const combined = `${rawMessage} ${apiStatus} ${reason}`.toLowerCase();
  const isInvalidKey =
    combined.includes('api_key_invalid') ||
    combined.includes('api key not valid') ||
    combined.includes('invalid api key');
  const isPermissionDenied =
    !isInvalidKey &&
    (status === 403 || apiStatus === 'PERMISSION_DENIED' || combined.includes('permission_denied') || combined.includes('permission denied'));
  const isRateLimit =
    status === 429 ||
    apiStatus === 'RESOURCE_EXHAUSTED' ||
    combined.includes('resource_exhausted') ||
    combined.includes('rate limit') ||
    combined.includes('quota');
  const isUnavailable =
    status === 503 ||
    status === 502 ||
    status === 504 ||
    apiStatus === 'UNAVAILABLE' ||
    combined.includes('503') ||
    combined.includes('unavailable') ||
    combined.includes('overloaded') ||
    combined.includes('high demand');
  const isNotFound =
    status === 404 ||
    apiStatus === 'NOT_FOUND' ||
    combined.includes('not_found') ||
    combined.includes('is not found for api version') ||
    combined.includes('not supported for generatecontent');
  const isBadRequest =
    !isInvalidKey &&
    !isNotFound &&
    (status === 400 || apiStatus === 'INVALID_ARGUMENT' || combined.includes('invalid_argument') || combined.includes('invalid argument'));
  const isNetworkError =
    !status &&
    (combined.includes('fetch failed') ||
      combined.includes('econnreset') ||
      combined.includes('etimedout') ||
      combined.includes('enotfound') ||
      combined.includes('econnrefused') ||
      combined.includes('network'));

  return {
    status,
    apiStatus,
    reason: sanitizeDiagnosticText(reason || rawMessage),
    isInvalidKey,
    isPermissionDenied,
    isRateLimit,
    isUnavailable,
    isNotFound,
    isBadRequest,
    isNetworkError
  };
}

function recordModelFailure(modelName: string, info: ParsedGeminiError, applyTransientCooldown = true): boolean {
  if (info.isRateLimit) {
    modelCooldownUntil.set(modelName, Date.now() + 60_000);
    return true;
  }
  if (info.isUnavailable) {
    if (applyTransientCooldown) {
      modelCooldownUntil.set(modelName, Date.now() + 30_000);
    }
    return true;
  }
  if (info.isNotFound) {
    modelCooldownUntil.set(modelName, Date.now() + 600_000);
    return true;
  }
  if (info.isPermissionDenied || info.isBadRequest) {
    modelCooldownUntil.set(modelName, Date.now() + 300_000);
    return true;
  }
  return false;
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildModelConfig(
  _modelName: string,
  systemInstruction: string,
  functionDeclarations: FunctionDeclaration[]
): Record<string, unknown> {
  return {
    systemInstruction,
    tools: [{ functionDeclarations }]
  };
}

function validateAndParsePlanYaml(rawYaml: string): { ok: true; yaml: string; actionCount: number } | { ok: false; error: string } {
  if (!rawYaml || typeof rawYaml !== 'string') {
    return { ok: false, error: 'YAML plan must be a non-empty string.' };
  }
  const cleaned = rawYaml
    .trim()
    .replace(/^```(?:ya?ml)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned || cleaned.length > 24000) {
    return { ok: false, error: 'YAML plan is empty or exceeds size limit.' };
  }

  let parsed: unknown;
  try {
    parsed = parseYaml(cleaned);
  } catch (err) {
    return { ok: false, error: `YAML syntax error: ${(err as Error).message}` };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'YAML root must be a mapping with version and actions.' };
  }

  const doc = parsed as Record<string, unknown>;
  if (!Array.isArray(doc.actions) || doc.actions.length === 0) {
    return { ok: false, error: 'YAML must include a non-empty actions list.' };
  }
  if (doc.actions.length > 50) {
    return { ok: false, error: 'YAML exceeds maximum of 50 actions per edit plan.' };
  }

  for (let i = 0; i < doc.actions.length; i++) {
    const act = doc.actions[i];
    if (!act || typeof act !== 'object' || Array.isArray(act)) {
      return { ok: false, error: `Action #${i + 1} must be an object.` };
    }
    const op = String((act as Record<string, unknown>).op || '').trim();
    if (!VALID_YAML_OPS.has(op)) {
      return { ok: false, error: `Unsupported action op "${op}" at index ${i}.` };
    }
  }

  return { ok: true, yaml: cleaned, actionCount: doc.actions.length };
}

function sanitizeSummarySteps(steps: unknown): string[] {
  if (!Array.isArray(steps)) return [];
  return steps
    .map((s) => String(s || '').replace(/```[\s\S]*?```/g, '').trim())
    .filter((s) => s.length > 0)
    .slice(0, 8)
    .map((s) => s.slice(0, 180));
}

function stripTechnicalCodeFromMessage(text: string): string {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\byaml\b/gi, 'edit plan')
    .trim();
}

const AGENT_TOOLS: FunctionDeclaration[] = [
  {
    name: 'inspect_timeline',
    description: 'Inspect the active sequence canvas resolution, FPS, playhead time, tracks, and all current timeline clips/blocks.'
  },
  {
    name: 'inspect_media',
    description: 'List all media files currently available in the active project media bin (videos, images, audio).'
  },
  {
    name: 'inspect_fonts_and_vfx',
    description: 'List available project fonts, built-in VFX effect presets, and supported keyframe properties.'
  },
  {
    name: 'plan_timeline_yaml',
    description: 'Submit the validated internal Hyperion timeline YAML plan and a friendly plain-English summary for the user. Never mention YAML or internal tool names in user-facing text.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        yaml: {
          type: Type.STRING,
          description: 'Valid Hyperion YAML v1 document containing version: 1 and actions list.'
        },
        summarySteps: {
          type: Type.ARRAY,
          description: '2 to 6 short, non-technical plain-English bullet points describing what changes will be made to the video.',
          items: { type: Type.STRING }
        },
        assistantMessage: {
          type: Type.STRING,
          description: 'Friendly 1-2 sentence confirmation message in plain language without mentioning code or YAML.'
        }
      },
      required: ['yaml', 'summarySteps', 'assistantMessage']
    }
  }
];

const SYSTEM_INSTRUCTION = `You are Hyperion Studio Assistant, a helpful video editing assistant inside a non-linear video editor.
Your job is to inspect the user's active project/sequence via tools and produce precise video edits using plan_timeline_yaml.

CRITICAL RULES:
1. NEVER show, mention, or explain YAML, JSON, code, schemas, or internal tool names to the user. Talk strictly in plain, natural video-editing language (e.g., "Added a headline title at the start", "Trimmed the clip to 4 seconds").
2. First inspect the sequence/media/fonts using inspect_timeline, inspect_media, and inspect_fonts_and_vfx whenever you need clip IDs, timings, media IDs, track indexes, or font names.
3. If the user asks a pure question (no edit requested), answer in 1-3 clear plain-language sentences without calling plan_timeline_yaml.
4. Whenever the user requests any edit (adding clips, titles, captions, effects, keyframes, trimming, splitting, muting, changing sequence aspect ratio/resolution/fps, or building an edit), ALWAYS call plan_timeline_yaml with valid Hyperion YAML v1:

Hyperion YAML v1 syntax:
version: 1
actions:
  - op: set_sequence
    width: 1080         # optional
    height: 1920        # optional
    fps: 30             # optional
    canvasBg: "#000000" # optional
  - op: set_playhead
    timeSec: 2.5
  - op: add_track
    trackType: video    # video | audio | vfx
    position: top       # top | bottom
  - op: add_clip
    mediaId: 12         # prefer exact mediaId from inspect_media, or mediaName
    mediaName: "clip.mp4"
    startSec: 0
    durationSec: 5      # optional; defaults to clip natural duration
    track: 1            # optional track index
    sourceOffsetSec: 0  # optional in-point trim in seconds
    opacity: 1
    rotation: 0
    volume: 1
    muted: false
  - op: add_text
    text: "Title Here"
    startSec: 0
    durationSec: 4
    track: 0            # optional video track index
    fontFamily: "Satoshi"
    fontSize: 72
    fontWeight: "700"
    textColor: "#ffffff"
    textAlign: "center"
    placement: "center" # center | lower-third | top-title
    bgEnabled: false
    bgColor: "rgba(0,0,0,0.65)"
    strokeWidth: 0
    shadowEnabled: true
    opacity: 1
  - op: add_vfx
    effect: blur        # blur | brightness | contrast | grayscale | tint | crt | shake
    startSec: 0
    durationSec: 3
    params:
      amount: 10        # blur/brightness/contrast/grayscale use amount; shake uses intensity; tint uses color
  - op: update_clip
    targetId: "b-123"   # exact id from inspect_timeline (or targetName)
    startSec: 1.5
    durationSec: 4
    track: 1
    opacity: 0.85
    rotation: 0
    volume: 1
    muted: false
    text: "New wording"
    fontSize: 64
    textColor: "#ffffff"
    fontFamily: "Satoshi"
    scale: 1.0
    xPos: 960
    yPos: 540
    vfxParams:
      amount: 12
  - op: split_clip
    targetId: "b-123"
    atSec: 2.5
  - op: split_audio
    targetId: "b-123"
  - op: delete_clip
    targetId: "b-123"
  - op: add_keyframe
    targetId: "b-123"
    prop: opacity       # opacity | rotation | x | y | width | height | volume | fontSize | vfx_amount | vfx_intensity
    offsetSec: 0        # seconds from clip start (0 = clip start)
    value: 0
    easing: easeInOut   # linear | easeIn | easeOut | easeInOut | hold

Note:
- To fade a clip in over 1 second, add two add_keyframe actions on the clip: offsetSec: 0 with value: 0, and offsetSec: 1 with value: 1.
- Never invent media IDs that do not exist in inspect_media. If the media bin is empty and the user asks to use media, tell them kindly to import a video/image/audio file first (you can still add text or effects if appropriate).`;

function executeReadOnlyTool(
  name: string,
  context: Record<string, unknown>
): Record<string, unknown> {
  const sequence = (context.sequence || {}) as Record<string, unknown>;
  const mediaItems = Array.isArray(context.mediaItems) ? context.mediaItems : [];
  const fonts = Array.isArray(context.fonts) ? context.fonts : [];
  const vfxPresets = Array.isArray(context.vfxPresets) ? context.vfxPresets : [];

  if (name === 'inspect_timeline') {
    return {
      projectName: context.projectName || 'Project',
      sequenceName: sequence.name || 'Sequence 1',
      width: sequence.width || 1920,
      height: sequence.height || 1080,
      fps: sequence.fps || 30,
      canvasBg: sequence.canvasBg || '#000000',
      playheadSec: sequence.playheadSec || 0,
      selectedBlockId: sequence.selectedBlockId || null,
      tracks: Array.isArray(sequence.tracks) ? sequence.tracks : [],
      blocks: Array.isArray(sequence.blocks) ? sequence.blocks : []
    };
  }
  if (name === 'inspect_media') {
    return {
      count: mediaItems.length,
      items: mediaItems
    };
  }
  if (name === 'inspect_fonts_and_vfx') {
    return {
      fonts,
      vfxPresets,
      keyframeProperties: [
        'opacity',
        'rotation',
        'x',
        'y',
        'width',
        'height',
        'volume',
        'fontSize',
        'vfx_amount',
        'vfx_intensity'
      ],
      easings: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold']
    };
  }
  return { error: `Unknown tool: ${name}` };
}

interface AgentExecutionResult {
  message: string;
  summarySteps: string[];
  yaml: string | null;
  toolActivities: string[];
}

async function runAgentWithModel(
  ai: GoogleGenAI,
  modelName: string,
  prompt: string,
  history: Array<{ role: string; text: string }>,
  context: Record<string, unknown>
): Promise<AgentExecutionResult> {
  const contents: Content[] = [];
  for (const turn of history.slice(-10)) {
    const role = turn.role === 'assistant' ? 'model' : 'user';
    const text = String(turn.text || '').trim().slice(0, 1200);
    if (!text) continue;
    if (contents.length === 0 && role === 'model') continue;
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role && Array.isArray(prev.parts)) {
      prev.parts.push({ text });
    } else {
      contents.push({ role, parts: [{ text }] });
    }
  }
  const lastTurn = contents[contents.length - 1];
  if (lastTurn && lastTurn.role === 'user' && Array.isArray(lastTurn.parts)) {
    lastTurn.parts.push({ text: prompt });
  } else {
    contents.push({ role: 'user', parts: [{ text: prompt }] });
  }

  const toolActivities: string[] = [];
  let capturedPlan: { yaml: string; summarySteps: string[]; assistantMessage: string } | null = null;
  const config = buildModelConfig(modelName, SYSTEM_INSTRUCTION, AGENT_TOOLS);

  for (let step = 0; step < 5; step++) {
    const response = await ai.models.generateContent({
      model: modelName,
      contents,
      config
    });

    const candidateContent = response.candidates?.[0]?.content;
    const calls = response.functionCalls;

    if (!calls || calls.length === 0) {
      const rawReply = stripTechnicalCodeFromMessage(response.text || '');
      if (capturedPlan) {
        return {
          message: rawReply || stripTechnicalCodeFromMessage(capturedPlan.assistantMessage),
          summarySteps: capturedPlan.summarySteps,
          yaml: capturedPlan.yaml,
          toolActivities
        };
      }
      return {
        message: rawReply || 'I looked over your sequence. Let me know what edit you would like me to make.',
        summarySteps: [],
        yaml: null,
        toolActivities
      };
    }

    if (candidateContent) {
      contents.push({
        role: candidateContent.role || 'model',
        parts: candidateContent.parts || []
      });
    }

    const functionResponses: Array<{
      functionResponse: { id?: string; name: string; response: Record<string, unknown> };
    }> = [];

    for (const call of calls) {
      const toolName = call.name || '';
      const args = (call.args || {}) as Record<string, unknown>;
      const callIdPart = call.id ? { id: call.id } : {};

      if (toolName === 'inspect_timeline') {
        if (!toolActivities.includes('Checked timeline & clips')) {
          toolActivities.push('Checked timeline & clips');
        }
        functionResponses.push({
          functionResponse: {
            ...callIdPart,
            name: toolName,
            response: executeReadOnlyTool(toolName, context)
          }
        });
      } else if (toolName === 'inspect_media') {
        if (!toolActivities.includes('Checked project media bin')) {
          toolActivities.push('Checked project media bin');
        }
        functionResponses.push({
          functionResponse: {
            ...callIdPart,
            name: toolName,
            response: executeReadOnlyTool(toolName, context)
          }
        });
      } else if (toolName === 'inspect_fonts_and_vfx') {
        if (!toolActivities.includes('Checked fonts & effects')) {
          toolActivities.push('Checked fonts & effects');
        }
        functionResponses.push({
          functionResponse: {
            ...callIdPart,
            name: toolName,
            response: executeReadOnlyTool(toolName, context)
          }
        });
      } else if (toolName === 'plan_timeline_yaml') {
        const check = validateAndParsePlanYaml(String(args.yaml || ''));
        if (check.ok) {
          if (!toolActivities.includes('Prepared edit plan')) {
            toolActivities.push('Prepared edit plan');
          }
          const cleanSummary = sanitizeSummarySteps(args.summarySteps);
          const cleanMsg = stripTechnicalCodeFromMessage(String(args.assistantMessage || ''));
          capturedPlan = {
            yaml: check.yaml,
            summarySteps: cleanSummary.length > 0 ? cleanSummary : [`Apply ${check.actionCount} timeline edit${check.actionCount === 1 ? '' : 's'}`],
            assistantMessage: cleanMsg || 'Here is the edit plan for your sequence.'
          };
          functionResponses.push({
            functionResponse: {
              ...callIdPart,
              name: toolName,
              response: { ok: true, actionCount: check.actionCount }
            }
          });
        } else {
          functionResponses.push({
            functionResponse: {
              ...callIdPart,
              name: toolName,
              response: { ok: false, error: check.error }
            }
          });
        }
      } else {
        functionResponses.push({
          functionResponse: {
            ...callIdPart,
            name: toolName,
            response: { error: 'Unsupported tool' }
          }
        });
      }
    }

    contents.push({
      role: 'user',
      parts: functionResponses
    });

    if (capturedPlan) {
      return {
        message: capturedPlan.assistantMessage,
        summarySteps: capturedPlan.summarySteps,
        yaml: capturedPlan.yaml,
        toolActivities
      };
    }
  }

  return {
    message: capturedPlan
      ? capturedPlan.assistantMessage
      : 'I reviewed your sequence. Could you clarify the timing or clip you want to adjust?',
    summarySteps: capturedPlan ? capturedPlan.summarySteps : [],
    yaml: capturedPlan ? capturedPlan.yaml : null,
    toolActivities
  };
}

async function verifyFirebaseUser(req: Request, res: Response, next: NextFunction) {
  if (!adminApp) {
    res.status(503).json({
      error: 'Authentication service is not configured on the server (missing FIREBASE_PROJECT_ID).',
      code: 'AUTH_NOT_CONFIGURED'
    });
    return;
  }
  const authHeader = String(req.headers.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    res.status(401).json({
      error: 'Sign in with Google to use the AI Agent.',
      code: 'AUTH_REQUIRED'
    });
    return;
  }
  try {
    const decoded = await getAuth(adminApp).verifyIdToken(match[1]);
    (req as Request & { userUid?: string }).userUid = decoded.uid;
    next();
  } catch (err) {
    console.warn('Firebase token verification failed:', sanitizeDiagnosticText((err as Error)?.message || String(err)));
    res.status(401).json({
      error: 'Your session expired or could not be verified. Please sign in again.',
      code: 'AUTH_INVALID_TOKEN'
    });
  }
}

function createCorsMiddleware() {
  const rawOrigins = (process.env.CORS_ORIGIN || '').trim();
  const allowedList = rawOrigins
    ? rawOrigins.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  return (req: Request, res: Response, next: NextFunction) => {
    const requestOrigin = req.headers.origin;

    if (allowedList.includes('*') || (!rawOrigins && API_ONLY)) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (requestOrigin && allowedList.includes(requestOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Vary', 'Origin');
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '86400');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}

async function startServer() {
  const app = express();

  app.use(createCorsMiddleware());
  app.use(express.json({ limit: '2mb' }));
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'status' in err && req.path.startsWith('/api/')) {
      const status = Number((err as { status?: number }).status || 400);
      res.status(status).json({
        error: status === 413 ? 'Timeline context is too large for a single AI request.' : 'Invalid JSON request payload.',
        code: status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON'
      });
      return;
    }
    next(err);
  });

  // Ensure any stale service worker updates immediately and keep COOP compatible with Google Sign-In popups
  app.use((req, res, next) => {
    if (req.path.endsWith('/coi-serviceworker.js') || req.path.endsWith('/coi-service-worker.js')) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
    } else if (!req.path.startsWith('/api/')) {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    const keyInfo = getNormalizedGeminiKeyInfo();
    res.json({
      ok: true,
      authConfigured: Boolean(adminApp),
      aiConfigured: keyInfo.configured,
      aiKeyFormatOk: keyInfo.formatOk,
      aiKeyHint: keyInfo.hint
    });
  });

  app.post('/api/ai/agent', verifyFirebaseUser, async (req, res) => {
    const keyInfo = getNormalizedGeminiKeyInfo();
    const apiKey = keyInfo.apiKey;
    if (!apiKey) {
      res.status(503).json({
        error: 'AI service key is not configured on the server.',
        code: 'GEMINI_KEY_MISSING'
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 2000) {
      res.status(400).json({ error: 'Please enter an editing instruction under 2,000 characters.' });
      return;
    }

    const history = Array.isArray(body.history) ? body.history : [];
    const context = (body.context && typeof body.context === 'object' && !Array.isArray(body.context))
      ? (body.context as Record<string, unknown>)
      : {};

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
    });

    const candidates = getOrderedCandidateModels(prompt, context);
    const attemptErrors: Array<{ model: string; status: number; apiStatus: string; reason: string }> = [];
    const retryableModels: string[] = [];

    let gaConfirmedInvalidKeyInfo: ParsedGeminiError | null = null;
    let aliasInvalidKeyInfo: ParsedGeminiError | null = null;
    let rateLimitInfo: ParsedGeminiError | null = null;
    let unavailableInfo: ParsedGeminiError | null = null;
    let badRequestInfo: ParsedGeminiError | null = null;
    let permissionInfo: ParsedGeminiError | null = null;
    let networkInfo: ParsedGeminiError | null = null;
    let lastInfo: ParsedGeminiError | null = null;

    const recordAttemptOutcome = (modelName: string, err: unknown, isRetryRound: boolean): ParsedGeminiError => {
      const info = extractGeminiErrorInfo(err);
      lastInfo = info;
      attemptErrors.push({
        model: modelName,
        status: info.status,
        apiStatus: info.apiStatus,
        reason: info.reason
      });

      if (info.isInvalidKey) {
        if (GA_STANDARD_MODELS.has(modelName)) {
          gaConfirmedInvalidKeyInfo = info;
        } else {
          aliasInvalidKeyInfo = info;
        }
      } else if (info.isRateLimit) {
        rateLimitInfo = info;
      } else if (info.isUnavailable) {
        unavailableInfo = info;
      } else if (info.isBadRequest) {
        badRequestInfo = info;
      } else if (info.isPermissionDenied) {
        permissionInfo = info;
      } else if (info.isNetworkError) {
        networkInfo = info;
      }

      if (!isRetryRound && (info.isUnavailable || info.isNetworkError)) {
        if (!retryableModels.includes(modelName)) {
          retryableModels.push(modelName);
        }
        console.warn(`AI router model ${modelName} transient failure (queued for retry):`, info.status || 'network', info.reason);
      } else {
        recordModelFailure(modelName, info, true);
        console.warn(`AI router model ${modelName} failed (${info.status || 'error'} ${info.apiStatus}):`, info.reason);
      }
      return info;
    };

    for (const modelName of candidates) {
      try {
        const result = await runAgentWithModel(ai, modelName, prompt, history, context);
        res.json({
          message: result.message,
          summarySteps: result.summarySteps,
          yaml: result.yaml,
          toolActivities: result.toolActivities
        });
        return;
      } catch (err) {
        const info = recordAttemptOutcome(modelName, err, false);
        if (info.isInvalidKey && GA_STANDARD_MODELS.has(modelName)) {
          break;
        }
      }
    }

    // Retry transient 503/network failures with exponential backoff before failing
    const retryDelays = [700, 1500];
    for (let round = 0; round < retryDelays.length && retryableModels.length > 0 && !gaConfirmedInvalidKeyInfo; round++) {
      await delayMs(retryDelays[round]);
      const modelsThisRound = [...retryableModels];
      retryableModels.length = 0;

      for (const modelName of modelsThisRound) {
        try {
          const result = await runAgentWithModel(ai, modelName, prompt, history, context);
          res.json({
            message: result.message,
            summarySteps: result.summarySteps,
            yaml: result.yaml,
            toolActivities: result.toolActivities
          });
          return;
        } catch (err) {
          const isFinalRound = round === retryDelays.length - 1;
          const info = recordAttemptOutcome(modelName, err, isFinalRound);
          if (info.isInvalidKey && GA_STANDARD_MODELS.has(modelName)) {
            break;
          }
          if (!isFinalRound && (info.isUnavailable || info.isNetworkError)) {
            retryableModels.push(modelName);
          }
        }
      }
    }

    console.error('AI agent all candidate models failed:', JSON.stringify({ keyHint: keyInfo.hint, attempts: attemptErrors }));

    const confirmedInvalidKey =
      gaConfirmedInvalidKeyInfo ||
      (!rateLimitInfo && !unavailableInfo && !badRequestInfo && !permissionInfo && !networkInfo ? aliasInvalidKeyInfo : null);

    if (confirmedInvalidKey) {
      const reasonSuffix = confirmedInvalidKey.reason ? ` (${confirmedInvalidKey.reason})` : '';
      const formatNote = !keyInfo.formatOk
        ? ` Key format hint: ${keyInfo.hint} (expected a Google AI Studio key starting with AIza and no spaces).`
        : '';
      res.status(502).json({
        error: `The server Gemini API key was rejected as invalid${reasonSuffix}.${formatNote} Please verify GEMINI_API_KEY in your server environment.`,
        code: 'GEMINI_KEY_INVALID'
      });
      return;
    }

    if (rateLimitInfo) {
      res.status(429).json({
        error: 'The AI assistant is temporarily busy or quota-limited. Please try again in a few seconds.',
        code: 'GEMINI_RATE_LIMIT'
      });
      return;
    }

    if (unavailableInfo) {
      res.status(503).json({
        error: 'Gemini AI servers are temporarily overloaded (503). Please try again in a few seconds.',
        code: 'GEMINI_SERVICE_UNAVAILABLE'
      });
      return;
    }

    if (badRequestInfo) {
      const detail = badRequestInfo.reason ? ` (${badRequestInfo.reason})` : '';
      res.status(502).json({
        error: `Gemini rejected the request format (400)${detail}.`,
        code: 'GEMINI_INVALID_REQUEST'
      });
      return;
    }

    if (permissionInfo) {
      const detail = permissionInfo.reason || '403';
      res.status(502).json({
        error: `Gemini API permission denied (${detail}). Ensure Generative Language API is enabled and the key has no HTTP-referrer restrictions.`,
        code: 'GEMINI_PERMISSION_DENIED'
      });
      return;
    }

    if (networkInfo) {
      const detail = networkInfo.reason ? ` (${networkInfo.reason})` : '';
      res.status(502).json({
        error: `Server could not reach Gemini API${detail}. Please try again.`,
        code: 'GEMINI_NETWORK_ERROR'
      });
      return;
    }

    const fallbackInfo = lastInfo as ParsedGeminiError | null;
    if (fallbackInfo?.isNotFound) {
      res.status(502).json({
        error: 'None of the configured Gemini models were available for this API key (404).',
        code: 'GEMINI_MODEL_NOT_FOUND'
      });
      return;
    }

    const detail = fallbackInfo?.reason ? ` (${fallbackInfo.reason})` : '';
    res.status(502).json({
      error: `Could not complete your request right now${detail}. Please try again.`,
      code: 'GEMINI_UPSTREAM_ERROR'
    });
  });

  const distDir = path.resolve(__dirname, 'dist');
  const shouldServeStatic = !API_ONLY && IS_PROD && fs.existsSync(distDir);

  if (!API_ONLY && !IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false
      },
      appType: 'mpa'
    });
    app.use(vite.middlewares);
  } else if (shouldServeStatic) {
    app.use(express.static(distDir));
    app.get('/docs', (_req, res) => res.sendFile(path.join(distDir, 'docs/index.html')));
    app.get('/forum', (_req, res) => res.sendFile(path.join(distDir, 'forum/index.html')));
    app.use((req, res, next) => {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api/')) {
        return next();
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.use((_req, res) => {
      res.status(404).json({ error: 'Not found' });
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const mode = API_ONLY ? 'API-only' : (IS_PROD ? (shouldServeStatic ? 'production' : 'API-only (no dist/)') : 'development');
    const keyInfo = getNormalizedGeminiKeyInfo();
    console.log(`Hyperion Studio server (${mode}) running on http://0.0.0.0:${PORT} (auth=${Boolean(adminApp)}, ai=${keyInfo.configured}, keyFormat=${keyInfo.hint})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
