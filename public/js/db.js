var db = new Dexie('hyper');

db.version(1).stores({
  videoFiles: '++id, name, blobId',
  fileBlobs: '++id, fileType, blob'
});

db.version(2).stores({
  videoFiles: '++id, name, blobId',
  fileBlobs: '++id, fileType, blob',
  settings: 'id'
});

db.version(3).stores({
  videoFiles: '++id, name, blobId',
  fileBlobs: '++id, fileType, blob',
  settings: 'id',
  fonts: '++id, family, sourceType'
});

db.version(4).stores({
  videoFiles: '++id, name, blobId',
  fileBlobs: '++id, fileType, blob',
  settings: 'id',
  fonts: '++id, family, sourceType',
  projects: 'id, name, updatedAt, createdAt',
  sequences: 'id, projectId, order, updatedAt',
  projectMedia: '++id, projectId, blobId, name',
  projectFonts: '++id, projectId, family, sourceType'
});

db.version(5).stores({
  videoFiles: '++id, name, blobId',
  fileBlobs: '++id, fileType, blob',
  settings: 'id',
  fonts: '++id, family, sourceType',
  projects: 'id, name, updatedAt, createdAt',
  sequences: 'id, projectId, order, updatedAt',
  projectMedia: '++id, projectId, blobId, name',
  projectFonts: '++id, projectId, family, sourceType',
  aiMessages: '++id, projectId, sequenceId, [projectId+sequenceId], createdAt'
});

const DEFAULT_SETTINGS = {
  id: 'projectSettings',
  resolutionPreset: '1080p',
  width: 1920,
  height: 1080,
  fps: 30,
  canvasBg: '#000000',
  exportFormat: 'mp4',
  videoCodec: 'h264',
  compression: 'medium',
  videoBitrate: 12,
  audioResolution: '192',
  audioSampleRate: '48000',
  exportAudio: true,
  fastStart: true
};

window.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
window.ActiveProjectId = null;

function generateUid(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function getDefaultTracks() {
  return [
    { id: generateUid('tr'), type: 'video', name: 'V2' },
    { id: generateUid('tr'), type: 'video', name: 'V1' },
    { id: generateUid('tr'), type: 'audio', name: 'A1' }
  ];
}

function getActiveProjectId() {
  return window.ActiveProjectId;
}

function setActiveProjectId(projectId) {
  window.ActiveProjectId = projectId;
  try {
    if (projectId) localStorage.setItem('hyperedit_active_project_id', projectId);
  } catch (e) {}
}

/**
 * Initialize multi-project storage and migrate any legacy v3 single-project data once.
 */
async function ensureProjectsInitialized() {
  const existingProjects = await db.projects.orderBy('updatedAt').reverse().toArray();
  if (existingProjects.length > 0) {
    let preferredId = null;
    try {
      preferredId = localStorage.getItem('hyperedit_active_project_id');
    } catch (e) {}
    const valid = existingProjects.find((p) => p.id === preferredId);
    const activeId = valid ? valid.id : existingProjects[0].id;
    setActiveProjectId(activeId);
    return { projects: existingProjects, activeProjectId: activeId };
  }

  // One-time migration from legacy v1-v3 single-project tables
  const now = Date.now();
  const legacySettings = await db.settings.get('projectSettings').catch(() => null);
  const mergedSettings = legacySettings ? { ...DEFAULT_SETTINGS, ...legacySettings } : { ...DEFAULT_SETTINGS };
  delete mergedSettings.id;

  const defaultProjectId = generateUid('proj');
  const defaultSequenceId = generateUid('seq');

  const projectRecord = {
    id: defaultProjectId,
    name: 'Project 1',
    createdAt: now,
    updatedAt: now,
    activeSequenceId: defaultSequenceId,
    settings: mergedSettings
  };

  const sequenceRecord = {
    id: defaultSequenceId,
    projectId: defaultProjectId,
    name: 'Sequence 1',
    order: 0,
    width: mergedSettings.width || 1920,
    height: mergedSettings.height || 1080,
    fps: mergedSettings.fps || 30,
    canvasBg: mergedSettings.canvasBg || '#000000',
    zoom: 1.0,
    scrollX: 0,
    playheadX: 0,
    snappingEnabled: true,
    tracks: getDefaultTracks(),
    blocks: [],
    createdAt: now,
    updatedAt: now
  };

  await db.projects.put(projectRecord);
  await db.sequences.put(sequenceRecord);

  // Migrate legacy media files into Project 1
  const legacyMedia = await db.videoFiles.toArray().catch(() => []);
  for (const item of legacyMedia) {
    await db.projectMedia.add({
      projectId: defaultProjectId,
      name: item.name,
      blobId: item.blobId,
      type: item.type || '',
      size: item.size || 0,
      createdAt: now
    });
  }

  // Migrate legacy custom fonts into Project 1
  const legacyFonts = await db.fonts.toArray().catch(() => []);
  for (const f of legacyFonts) {
    await db.projectFonts.add({
      projectId: defaultProjectId,
      family: f.family,
      name: f.name || f.family,
      sourceType: f.sourceType || 'file',
      blob: f.blob || null,
      url: f.url || null,
      createdAt: f.createdAt || now
    });
  }

  setActiveProjectId(defaultProjectId);
  return { projects: [projectRecord], activeProjectId: defaultProjectId };
}

/**
 * Project CRUD
 */
async function getAllProjectsFromDB() {
  const list = await db.projects.orderBy('updatedAt').reverse().toArray();
  const enriched = [];
  for (const proj of list) {
    const [seqCount, mediaCount] = await Promise.all([
      db.sequences.where('projectId').equals(proj.id).count(),
      db.projectMedia.where('projectId').equals(proj.id).count()
    ]);
    enriched.push({
      ...proj,
      sequenceCount: seqCount,
      mediaCount: mediaCount
    });
  }
  return enriched;
}

async function getProjectFromDB(projectId) {
  if (!projectId) return null;
  return await db.projects.get(projectId);
}

async function createProjectInDB({ name, settings = {}, initialSequenceName = 'Sequence 1' } = {}) {
  const now = Date.now();
  const projectId = generateUid('proj');
  const sequenceId = generateUid('seq');
  const mergedSettings = { ...DEFAULT_SETTINGS, ...settings };
  delete mergedSettings.id;

  const projectRecord = {
    id: projectId,
    name: (name && name.trim()) || 'Untitled Project',
    createdAt: now,
    updatedAt: now,
    activeSequenceId: sequenceId,
    settings: mergedSettings
  };

  const sequenceRecord = {
    id: sequenceId,
    projectId,
    name: (initialSequenceName && initialSequenceName.trim()) || 'Sequence 1',
    order: 0,
    width: mergedSettings.width || 1920,
    height: mergedSettings.height || 1080,
    fps: mergedSettings.fps || 30,
    canvasBg: mergedSettings.canvasBg || '#000000',
    zoom: 1.0,
    scrollX: 0,
    playheadX: 0,
    snappingEnabled: true,
    tracks: getDefaultTracks(),
    blocks: [],
    createdAt: now,
    updatedAt: now
  };

  await db.projects.put(projectRecord);
  await db.sequences.put(sequenceRecord);
  return { project: projectRecord, sequence: sequenceRecord };
}

async function updateProjectInDB(projectId, patch) {
  if (!projectId) return null;
  const existing = await db.projects.get(projectId);
  if (!existing) return null;
  const updated = {
    ...existing,
    ...patch,
    id: projectId,
    updatedAt: Date.now()
  };
  await db.projects.put(updated);
  return updated;
}

async function duplicateProjectInDB(sourceProjectId) {
  const src = await db.projects.get(sourceProjectId);
  if (!src) return null;

  const now = Date.now();
  const newProjectId = generateUid('proj');

  const srcMedia = await db.projectMedia.where('projectId').equals(sourceProjectId).toArray();
  const mediaIdMap = new Map();
  for (const m of srcMedia) {
    const newMediaId = await db.projectMedia.add({
      projectId: newProjectId,
      name: m.name,
      blobId: m.blobId,
      type: m.type || '',
      size: m.size || 0,
      createdAt: now
    });
    mediaIdMap.set(m.id, newMediaId);
  }

  const srcFonts = await db.projectFonts.where('projectId').equals(sourceProjectId).toArray();
  for (const f of srcFonts) {
    await db.projectFonts.add({
      projectId: newProjectId,
      family: f.family,
      name: f.name,
      sourceType: f.sourceType,
      blob: f.blob || null,
      url: f.url || null,
      createdAt: now
    });
  }

  const srcSequences = await db.sequences.where('projectId').equals(sourceProjectId).sortBy('order');
  let newActiveSeqId = null;
  for (let i = 0; i < srcSequences.length; i++) {
    const seq = srcSequences[i];
    const newSeqId = generateUid('seq');
    if (seq.id === src.activeSequenceId || i === 0) {
      newActiveSeqId = newSeqId;
    }
    const remappedBlocks = (seq.blocks || []).map((b) => {
      const cloned = JSON.parse(JSON.stringify(b));
      cloned.id = generateUid('blk');
      if (cloned.mediaId && mediaIdMap.has(cloned.mediaId)) {
        cloned.mediaId = mediaIdMap.get(cloned.mediaId);
      }
      return cloned;
    });
    await db.sequences.put({
      ...JSON.parse(JSON.stringify(seq)),
      id: newSeqId,
      projectId: newProjectId,
      blocks: remappedBlocks,
      createdAt: now,
      updatedAt: now
    });
  }

  const newProject = {
    id: newProjectId,
    name: `${src.name} Copy`,
    createdAt: now,
    updatedAt: now,
    activeSequenceId: newActiveSeqId,
    settings: JSON.parse(JSON.stringify(src.settings || DEFAULT_SETTINGS))
  };
  await db.projects.put(newProject);
  return newProject;
}

async function cleanupUnreferencedBlob(blobId) {
  if (!blobId) return;
  const remainingProjectRefs = await db.projectMedia.where('blobId').equals(blobId).count();
  if (remainingProjectRefs === 0) {
    await db.fileBlobs.delete(blobId);
  }
}

async function deleteProjectFromDB(projectId) {
  if (!projectId) return;
  const mediaRecords = await db.projectMedia.where('projectId').equals(projectId).toArray();
  const blobIds = Array.from(new Set(mediaRecords.map((m) => m.blobId).filter(Boolean)));

  await db.projectMedia.where('projectId').equals(projectId).delete();
  await db.projectFonts.where('projectId').equals(projectId).delete();
  await db.sequences.where('projectId').equals(projectId).delete();
  await db.aiMessages.where('projectId').equals(projectId).delete();
  await db.projects.delete(projectId);

  for (const blobId of blobIds) {
    await cleanupUnreferencedBlob(blobId);
  }
}

/**
 * Sequence CRUD (strictly scoped by projectId)
 */
async function getSequencesForProject(projectId) {
  if (!projectId) return [];
  return await db.sequences.where('projectId').equals(projectId).sortBy('order');
}

async function getSequenceFromDB(sequenceId) {
  if (!sequenceId) return null;
  return await db.sequences.get(sequenceId);
}

async function createSequenceInDB(projectId, { name, width, height, fps, canvasBg } = {}) {
  const project = await db.projects.get(projectId);
  const existingSeqs = await getSequencesForProject(projectId);
  const projSettings = (project && project.settings) || DEFAULT_SETTINGS;
  const now = Date.now();
  const maxOrder = existingSeqs.reduce((acc, s) => Math.max(acc, s.order || 0), -1);

  const seq = {
    id: generateUid('seq'),
    projectId,
    name: (name && name.trim()) || `Sequence ${existingSeqs.length + 1}`,
    order: maxOrder + 1,
    width: width || projSettings.width || 1920,
    height: height || projSettings.height || 1080,
    fps: fps || projSettings.fps || 30,
    canvasBg: canvasBg || projSettings.canvasBg || '#000000',
    zoom: 1.0,
    scrollX: 0,
    playheadX: 0,
    snappingEnabled: true,
    tracks: getDefaultTracks(),
    blocks: [],
    createdAt: now,
    updatedAt: now
  };
  await db.sequences.put(seq);
  await updateProjectInDB(projectId, { activeSequenceId: seq.id });
  return seq;
}

async function saveSequenceToDB(sequenceRecord) {
  if (!sequenceRecord || !sequenceRecord.id || !sequenceRecord.projectId) return null;
  const updated = {
    ...sequenceRecord,
    updatedAt: Date.now()
  };
  await db.sequences.put(updated);
  await db.projects.update(sequenceRecord.projectId, { updatedAt: updated.updatedAt });
  return updated;
}

async function duplicateSequenceInDB(sequenceId) {
  const src = await db.sequences.get(sequenceId);
  if (!src) return null;
  const siblings = await getSequencesForProject(src.projectId);
  const maxOrder = siblings.reduce((acc, s) => Math.max(acc, s.order || 0), -1);
  const now = Date.now();
  const copy = {
    ...JSON.parse(JSON.stringify(src)),
    id: generateUid('seq'),
    name: `${src.name} Copy`,
    order: maxOrder + 1,
    blocks: (src.blocks || []).map((b) => ({ ...JSON.parse(JSON.stringify(b)), id: generateUid('blk') })),
    createdAt: now,
    updatedAt: now
  };
  await db.sequences.put(copy);
  await updateProjectInDB(src.projectId, { activeSequenceId: copy.id });
  return copy;
}

async function deleteSequenceFromDB(projectId, sequenceId) {
  const seqs = await getSequencesForProject(projectId);
  if (seqs.length <= 1) {
    throw new Error('A project must keep at least one sequence.');
  }
  await db.sequences.delete(sequenceId);
  await db.aiMessages.where('sequenceId').equals(sequenceId).delete();
  const remaining = seqs.filter((s) => s.id !== sequenceId);
  const nextActiveId = remaining[0] ? remaining[0].id : null;
  await updateProjectInDB(projectId, { activeSequenceId: nextActiveId });
  return remaining;
}

/**
 * Get active project settings from Dexie IndexedDB
 */
async function getSettingsFromDB(projectId = null) {
  try {
    const pid = projectId || getActiveProjectId();
    if (pid) {
      const proj = await db.projects.get(pid);
      if (proj && proj.settings) {
        return { ...DEFAULT_SETTINGS, ...proj.settings };
      }
    }
    const saved = await db.settings.get('projectSettings');
    return saved ? { ...DEFAULT_SETTINGS, ...saved } : { ...DEFAULT_SETTINGS };
  } catch (err) {
    console.error("Error fetching settings from Dexie DB:", err);
    if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { dbOp: 'getSettings' });
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * Save active project settings to Dexie IndexedDB
 */
async function saveSettingsToDB(settingsObj, projectId = null) {
  try {
    const pid = projectId || getActiveProjectId();
    const dataToSave = { ...DEFAULT_SETTINGS, ...settingsObj };
    delete dataToSave.id;
    if (pid) {
      await updateProjectInDB(pid, { settings: dataToSave });
      return dataToSave;
    }
    await db.settings.put({ ...dataToSave, id: 'projectSettings' });
    return dataToSave;
  } catch (err) {
    console.error("Error saving settings to Dexie DB:", err);
    if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { dbOp: 'saveSettings' });
    throw err;
  }
}

/**
 * Save an imported File/Blob into active project's isolated media bin
 */
async function saveFileToDB(file, projectId = null) {
  try {
    const pid = projectId || getActiveProjectId();
    const blobId = await db.fileBlobs.add({
      fileType: file.type || 'application/octet-stream',
      blob: file
    });
    const mediaId = await db.projectMedia.add({
      projectId: pid,
      name: file.name,
      blobId: blobId,
      type: file.type || '',
      size: file.size || 0,
      createdAt: Date.now()
    });
    if (pid) {
      await db.projects.update(pid, { updatedAt: Date.now() });
    }
    return {
      id: mediaId,
      projectId: pid,
      blobId: blobId,
      name: file.name,
      file: file
    };
  } catch (err) {
    console.error("Error saving file to Dexie DB:", err);
    if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { dbOp: 'saveFile' });
    throw err;
  }
}

/**
 * Retrieve all saved media files for a specific project ONLY
 */
async function getAllFilesFromDB(projectId = null) {
  try {
    const pid = projectId || getActiveProjectId();
    if (!pid) return [];
    const records = await db.projectMedia.where('projectId').equals(pid).toArray();
    const mediaItems = [];
    for (const record of records) {
      const blobRecord = await db.fileBlobs.get(record.blobId);
      if (blobRecord && blobRecord.blob) {
        const fileObj = new File([blobRecord.blob], record.name, {
          type: blobRecord.fileType || record.type || ''
        });
        mediaItems.push({
          id: record.id,
          projectId: record.projectId,
          blobId: record.blobId,
          name: record.name,
          file: fileObj
        });
      }
    }
    return mediaItems;
  } catch (err) {
    console.error("Error fetching files from Dexie DB:", err);
    if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { dbOp: 'getAllFiles' });
    return [];
  }
}

/**
 * Delete a media record from the active project and remove blob only if unreferenced elsewhere
 */
async function deleteFileFromDB(id, blobId) {
  try {
    if (id) await db.projectMedia.delete(id);
    if (blobId) await cleanupUnreferencedBlob(blobId);
  } catch (err) {
    console.error("Error deleting file from Dexie DB:", err);
    if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { dbOp: 'deleteFile' });
  }
}

/**
 * Save a custom or remote font into the active project's isolated font table
 */
async function saveFontToDB(fontRecord, projectId = null) {
  try {
    const pid = projectId || getActiveProjectId();
    if (!pid) return null;
    const existing = await db.projectFonts
      .where('projectId').equals(pid)
      .filter((f) => f.family === fontRecord.family)
      .first();

    if (existing) {
      await db.projectFonts.update(existing.id, {
        name: fontRecord.name,
        sourceType: fontRecord.sourceType,
        blob: fontRecord.blob || null,
        url: fontRecord.url || null,
        createdAt: Date.now()
      });
      return existing.id;
    }
    return await db.projectFonts.add({
      projectId: pid,
      family: fontRecord.family,
      name: fontRecord.name || fontRecord.family,
      sourceType: fontRecord.sourceType || 'file',
      blob: fontRecord.blob || null,
      url: fontRecord.url || null,
      createdAt: Date.now()
    });
  } catch (err) {
    console.error("Error saving font to Dexie DB:", err);
    if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { dbOp: 'saveFont' });
    throw err;
  }
}

/**
 * Retrieve all custom fonts for the active project ONLY
 */
async function getAllFontsFromDB(projectId = null) {
  try {
    const pid = projectId || getActiveProjectId();
    if (!pid) return [];
    return await db.projectFonts.where('projectId').equals(pid).toArray();
  } catch (err) {
    console.error("Error fetching fonts from Dexie DB:", err);
    if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { dbOp: 'getAllFonts' });
    return [];
  }
}

/**
 * Delete a custom font from the active project
 */
async function deleteFontFromDB(id) {
  try {
    if (id) await db.projectFonts.delete(id);
  } catch (err) {
    console.error("Error deleting font from Dexie DB:", err);
    if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { dbOp: 'deleteFont' });
  }
}

/**
 * AI Agent Message History (strictly isolated by projectId + sequenceId in Dexie)
 */
async function getAIMessagesFromDB(projectId, sequenceId) {
  if (!projectId || !sequenceId) return [];
  try {
    const rows = await db.aiMessages
      .where('[projectId+sequenceId]')
      .equals([projectId, sequenceId])
      .toArray();
    rows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    return rows;
  } catch (err) {
    console.error("Error loading AI messages from Dexie DB:", err);
    if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { dbOp: 'getAIMessages' });
    return [];
  }
}

async function saveAIMessageToDB(entry) {
  if (!entry || !entry.projectId || !entry.sequenceId) return null;
  const record = {
    projectId: entry.projectId,
    sequenceId: entry.sequenceId,
    role: entry.role || 'assistant',
    text: entry.text || '',
    summarySteps: Array.isArray(entry.summarySteps) ? entry.summarySteps : [],
    internalYaml: entry.internalYaml || null,
    status: entry.status || 'none', // 'none' | 'pending' | 'applied' | 'discarded'
    toolActivities: Array.isArray(entry.toolActivities) ? entry.toolActivities : [],
    createdAt: entry.createdAt || Date.now()
  };
  const id = await db.aiMessages.add(record);
  return { ...record, id };
}

async function updateAIMessageStatusInDB(id, status) {
  if (!id) return;
  try {
    await db.aiMessages.update(id, { status });
  } catch (err) {
    console.error("Error updating AI message status:", err);
    if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { dbOp: 'updateAIMessageStatus' });
  }
}

async function clearAIMessagesFromDB(projectId, sequenceId) {
  if (!projectId || !sequenceId) return;
  try {
    await db.aiMessages
      .where('[projectId+sequenceId]')
      .equals([projectId, sequenceId])
      .delete();
  } catch (err) {
    console.error("Error clearing AI messages:", err);
    if (window.HyperionErrorTracker) window.HyperionErrorTracker.trackError('storage_error', err, { dbOp: 'clearAIMessages' });
  }
}

