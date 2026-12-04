/**
 * PhotoFrame — 会话持久化（IndexedDB）
 *
 * 数据库结构：
 *   files   — { id, name, type, lastModified, buf: ArrayBuffer }
 *   jobs    — job 的所有元数据字段（不含 File 对象）
 *   session — { key: 'state', activePresetId, activeJobId }
 *
 * 恢复兼容 Blob 和 ArrayBuffer 两种二进制记录。
 */
window.SessionStore = (() => {
  const DB_NAME    = 'PhotoFrameDB';
  const DB_VERSION = 3;
  let _db = null;
  const pendingFileWrites = new Map();
  let bufferedWrite = Promise.resolve();

  // ── 打开数据库 ───────────────────────────────────────────────────────────
  function open() {
    return new Promise((resolve, reject) => {
      if (_db) { resolve(_db); return; }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('fonts')) db.createObjectStore('fonts', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files'))
          db.createObjectStore('files', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('jobs'))
          db.createObjectStore('jobs',  { keyPath: 'id' });
        if (!db.objectStoreNames.contains('session'))
          db.createObjectStore('session', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('stickers'))
          db.createObjectStore('stickers', { keyPath: 'id' });
      };
      req.onsuccess = e => { _db = e.target.result; resolve(_db); };
      req.onerror   = e => reject(e.target.error);
    });
  }

  // ── 通用 IDB 操作 ────────────────────────────────────────────────────────
  function idbPut(storeName, value) {
    return new Promise((resolve, reject) => {
      const tx = _db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror    = e => reject(e.target.error);
    });
  }

  function idbDelete(storeName, key) {
    return new Promise((resolve, reject) => {
      const tx = _db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror    = e => reject(e.target.error);
    });
  }

  function idbGetAll(storeName) {
    return new Promise((resolve, reject) => {
      const tx  = _db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = e => resolve(e.target.result || []);
      req.onerror   = e => reject(e.target.error);
    });
  }

  function idbGet(storeName, key) {
    return new Promise((resolve, reject) => {
      const tx  = _db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = e => resolve(e.target.result || null);
      req.onerror   = e => reject(e.target.error);
    });
  }

  function idbClear(storeName) {
    return new Promise((resolve, reject) => {
      const tx = _db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror    = e => reject(e.target.error);
    });
  }

  // ── 公开 API ─────────────────────────────────────────────────────────────

  /**
   * 保存文件二进制（每张照片导入时调用一次）
   * @param {string} id   job.id
   * @param {File}   file 原始 File 对象
   */
  async function saveFile(id, file) {
    const record = { id, name: file.name, type: file.type, lastModified: file.lastModified };
    function saveBuffer() {
      const pending = bufferedWrite.then(async () => {
        await idbPut('files', { ...record, buf: await file.arrayBuffer() });
      });
      bufferedWrite = pending.catch(() => {});
      return pending;
    }
    const write = open().then(() => {
      // Safari can terminate its content process when an on-disk File is stored as a Blob.
      if (navigator.vendor === 'Apple Computer, Inc.') return saveBuffer();
      return idbPut('files', { ...record, blob: file }).catch(error => {
        if (!/preparing Blob\/File/i.test(error?.message || '')) throw error;
        return saveBuffer();
      });
    });
    pendingFileWrites.set(id, write);
    try { await write; }
    finally { if (pendingFileWrites.get(id) === write) pendingFileWrites.delete(id); }
  }

  /**
   * 保存 job 元数据（不含 File 对象）
   * @param {Object} jobMeta  job 对象去掉 .file 后的所有字段
   */
  async function saveJob(jobMeta) {
    await open();
    await idbPut('jobs', jobMeta);
  }

  /**
   * 删除某张照片的文件与元数据
   * @param {string} id  job.id
   */
  async function deleteJob(id) {
    await Promise.allSettled([pendingFileWrites.get(id)]);
    await open();
    await Promise.all([
      idbDelete('files', id),
      idbDelete('jobs',  id),
    ]);
  }

  /**
   * 保存会话状态（当前激活的 preset / job 等）
   * @param {Object} data  { activePresetId, activeJobId }
   */
  async function saveSessionState(data) {
    await open();
    await idbPut('session', { key: 'state', ...data });
  }

  /**
   * 恢复上次会话
   * @returns {{ jobs: Object[], sessionState: Object|null }}
   *   jobs 中的每项已重建 .file（File 对象）
   */
  async function restoreSession() {
    await open();
    const [fileRecords, jobRecords, sessionState] = await Promise.all([
      idbGetAll('files'),
      idbGetAll('jobs'),
      idbGet('session', 'state'),
    ]);

    // 重建 File 对象
    const fileMap = {};
    for (const rec of fileRecords) {
      fileMap[rec.id] = new File([rec.blob ?? rec.buf], rec.name, {
        type:         rec.type,
        lastModified: rec.lastModified,
      });
    }

    // 合并 job 元数据与重建的 File
    const jobs = jobRecords
      .filter(meta => fileMap[meta.id])        // 只保留有对应文件的 job
      .map(meta => ({ ...meta, file: fileMap[meta.id] }));

    return { jobs, sessionState: sessionState || null };
  }

  /**
   * 清除所有持久化数据
   */
  async function clearAll() {
    await Promise.allSettled(pendingFileWrites.values());
    await open();
    await Promise.all([
      idbClear('files'),
      idbClear('jobs'),
      idbClear('session'),
    ]);
  }

  async function estimate() {
    if (!navigator.storage?.estimate) return null;
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    return { usage, quota };
  }

  async function saveSticker(sticker) {
    await open();
    await idbPut('stickers', sticker);
  }

  async function listStickers() {
    await open();
    return idbGetAll('stickers');
  }

  async function deleteSticker(id) {
    await open();
    await idbDelete('stickers', id);
  }

  async function replaceSession(jobs, sessionState, persistOriginals = true) {
    await Promise.allSettled(pendingFileWrites.values());
    await open();
    return new Promise((resolve, reject) => {
      const tx = _db.transaction(['files', 'jobs', 'session'], 'readwrite');
      try {
      for (const name of ['files', 'jobs', 'session']) tx.objectStore(name).clear();
      for (const job of jobs) {
        const { file, ...meta } = job;
        tx.objectStore('jobs').put(meta);
        if (persistOriginals) tx.objectStore('files').put({ id: job.id, name: file.name, type: file.type, lastModified: file.lastModified, blob: file });
      }
      tx.objectStore('session').put({ key: 'state', ...sessionState });
      } catch (error) { tx.abort(); reject(error); return; }
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error('工程保存失败，已保留原会话'));
      tx.onerror = () => {}; // onabort reports the final transaction result.
    });
  }
  async function saveFont(font) { await open(); await idbPut('fonts', font); }
  async function listFonts() { await open(); return idbGetAll('fonts'); }
  return { replaceSession, saveFont, listFonts, open, saveFile, saveJob, deleteJob, saveSessionState, restoreSession, clearAll, estimate, saveSticker, listStickers, deleteSticker };
})();
