const $ = (selector, root = document) => root.querySelector(selector);

const KIND_LABELS = {
  audio: '音频',
  video: '视频',
  image: '图片',
  document: '文档',
  markdown: 'Markdown',
  data: 'JSON',
  subtitle: '字幕',
  unknown: '文件',
};

const KIND_ICONS = {
  audio: '#i-music',
  video: '#i-film',
  image: '#i-image',
  document: '#i-file',
  markdown: '#i-file',
  data: '#i-file',
  subtitle: '#i-film',
  unknown: '#i-file',
};

const state = {
  files: [],
  env: null,
  uploadQueue: [],
  uploading: false,
};

const els = {
  drop: $('#drop'),
  input: $('#file-input'),
  list: $('#list'),
  queueSection: $('#queue-section'),
  emptyTip: $('#empty-tip'),
  count: $('#queue-count'),
  dock: $('#dock'),
  dockSummary: $('#dock-summary'),
  start: $('#btn-start'),
  zip: $('#btn-zip'),
  toast: $('#toast'),
  dialog: $('#formats-dialog'),
  template: $('#card-template'),
};

/* ------------------------------------------------------------------ utils */

function humanSize(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function shortVersion(value) {
  const match = /(\d+\.\d+(?:\.\d+)?)/.exec(value || '');
  return match ? match[1] : '';
}

function percent(value) {
  return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
}

async function api(url, options = {}) {
  const { method = 'GET', body } = options;
  const response = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try {
    data = await response.json();
  } catch {
    /* ignore */
  }
  if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
  return data;
}

let toastTimer = null;
function toast(message, bad = false) {
  els.toast.textContent = message;
  els.toast.classList.toggle('bad', bad);
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600);
}

/* ------------------------------------------------------------------ cards */

function createCard(file) {
  const fragment = els.template.content.cloneNode(true);
  const el = $('.card', fragment);
  const refs = {
    el,
    thumb: $('.thumb', el),
    thumbImg: $('.thumb img', el),
    thumbIcon: $('.thumb-icon', el),
    name: $('.name', el),
    badge: $('.badge', el),
    sub: $('.sub', el),
    meta: $('.meta', el),
    target: $('.target', el),
    quality: $('.quality', el),
    qualityField: $('.quality-field', el),
    convert: $('.convert', el),
    download: $('.download', el),
    reveal: $('.reveal', el),
    cancel: $('.cancel', el),
    progress: $('.progress', el),
    bar: $('.bar i', el),
    status: $('.status-text', el),
    error: $('.error', el),
  };
  file.refs = refs;

  refs.convert.addEventListener('click', () => {
    if (file.status === 'done' || file.status === 'error' || file.status === 'ready') convertFile(file);
  });
  refs.target.addEventListener('change', () => {
    file.target = refs.target.value;
    updateCard(file);
  });
  refs.quality.addEventListener('change', () => {
    file.quality = refs.quality.value;
  });
  refs.cancel.addEventListener('click', () => cancelFile(file));
  refs.reveal.addEventListener('click', () => {
    if (file.output) api('/api/reveal', { method: 'POST', body: { id: file.output.id } }).catch(() => {});
  });
  refs.thumbImg.addEventListener('load', () => {
    refs.thumbImg.hidden = false;
    refs.thumbIcon.hidden = true;
  });

  els.list.appendChild(fragment);
  updateCard(file);
}

function updateCard(file) {
  const { refs } = file;
  if (!refs) return;
  const el = refs.el;
  const info = file.info;

  el.dataset.status = file.status;
  refs.name.textContent = file.name;
  refs.name.title = file.name;

  const kind = info?.kind || (file.name.split('.').pop() || '').toLowerCase();
  refs.badge.textContent = (info?.ext || kind).toUpperCase().slice(0, 6);
  refs.sub.textContent = subtitle(file);
  refs.meta.textContent = metaLine(file);

  if (info?.coverUrl) {
    if (refs.thumbImg.getAttribute('src') !== info.coverUrl) refs.thumbImg.src = info.coverUrl;
    refs.thumb.dataset.kind = 'audio';
    refs.thumbImg.style.display = '';
    refs.thumbIcon.style.display = 'none';
  } else {
    refs.thumb.dataset.kind = info?.kind || 'unknown';
    refs.thumbImg.style.display = 'none';
    refs.thumbIcon.style.display = '';
    refs.thumbIcon.querySelector('use').setAttribute('href', KIND_ICONS[info?.kind] || KIND_ICONS.unknown);
  }

  if (info && !refs.target.dataset.filled) {
    fillTargets(file);
    refs.target.dataset.filled = '1';
  }

  const isDocument = info?.kind === 'document';
  refs.qualityField.hidden = isDocument;

  const supported = Boolean(info?.targets?.length);
  const uploading = file.status === 'uploading';
  const converting = file.status === 'converting';
  const done = file.status === 'done';

  refs.target.disabled = uploading || converting || !supported;
  refs.quality.disabled = uploading || converting;
  refs.convert.disabled = uploading || converting || !supported;
  refs.convert.hidden = uploading || converting || !info || !supported;
  refs.convert.textContent = done ? '再转一次' : file.status === 'error' ? '重试' : '开始转换';

  refs.download.hidden = !done;
  refs.reveal.hidden = !done;
  refs.cancel.hidden = !converting;

  if (done && file.output) {
    refs.download.href = file.output.url;
    refs.download.setAttribute('download', file.output.name);
  }

  if (info && !supported && !file.error) {
    refs.error.hidden = false;
    refs.error.textContent = '暂不支持这种文件格式，试试音频、视频、图片或文档。';
  } else {
    refs.error.hidden = !file.error;
    refs.error.textContent = file.error || '';
  }

  const showProgress = uploading || converting || file.status === 'queued';
  refs.progress.hidden = !showProgress;
  if (showProgress) {
    const value = uploading ? file.uploadProgress : file.progress;
    refs.bar.style.setProperty('--p', String(value || 0));
    refs.status.textContent = uploading
      ? `上传中 ${percent(value)}`
      : converting
        ? `转换中 ${percent(value)}${file.speed ? ` · ${file.speed}` : ''}`
        : '排队中…';
  } else if (done) {
    refs.status.textContent = '完成';
  }

  refs.error.hidden = !file.error;
  refs.error.textContent = file.error || '';

  if (info?.targets?.length && !file.target) {
    file.target = info.defaultTarget && info.targets.some((t) => t.id === info.defaultTarget)
      ? info.defaultTarget
      : info.targets[0].id;
  }
  if (file.target) refs.target.value = file.target;
  refs.quality.value = file.quality;
}

function subtitle(file) {
  const info = file.info;
  if (file.status === 'uploading') return '正在上传到本机服务…';
  if (file.status === 'error') return '转换失败，可调整参数后重试';
  if (file.status === 'done' && file.output) return `已生成 ${file.output.name}`;
  if (info?.meta?.title) {
    return info.meta.artist ? `${info.meta.title} — ${info.meta.artist}` : info.meta.title;
  }
  return info?.summary || KIND_LABELS[info?.kind] || '等待识别…';
}

function metaLine(file) {
  const parts = [humanSize(file.size)];
  const info = file.info;
  if (info?.meta?.bitrate) parts.push(`${Math.round(info.meta.bitrate / 1000)} kbps`);
  if (info?.duration) {
    const total = Math.round(info.duration);
    parts.push(`${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`);
  }
  const head = parts.filter(Boolean).join(' · ');
  if (file.output && file.status === 'done') {
    return `${head}　→　${humanSize(file.output.size)} · 已保存`;
  }
  return head;
}

function fillTargets(file) {
  const select = file.refs.target;
  select.innerHTML = '';
  const groups = [
    ['special', '加密音乐'],
    ['audio', '音频'],
    ['video', '视频'],
    ['image', '图片'],
    ['document', '文档'],
  ];
  for (const [group, label] of groups) {
    const items = file.info.targets.filter((t) => t.group === group);
    if (!items.length) continue;
    const optgroup = document.createElement('optgroup');
    optgroup.label = label;
    for (const target of items) {
      const option = document.createElement('option');
      option.value = target.id;
      option.textContent = target.label;
      option.title = target.desc || '';
      optgroup.appendChild(option);
    }
    select.appendChild(optgroup);
  }
  select.value = file.target || file.info.defaultTarget || file.info.targets[0].id;
}

/* ---------------------------------------------------------------- upload */

function addFiles(fileList) {
  const files = [...fileList].filter((f) => f.size > 0);
  if (!files.length) return;
  for (const raw of files) {
    const file = {
      key: crypto.randomUUID(),
      raw,
      name: raw.name,
      size: raw.size,
      status: 'uploading',
      uploadProgress: 0,
      progress: 0,
      quality: 'high',
      target: null,
      info: null,
      output: null,
      error: '',
      speed: '',
    };
    state.files.push(file);
    createCard(file);
    state.uploadQueue.push(file);
  }
  syncChrome();
  processUploadQueue();
}

async function processUploadQueue() {
  if (state.uploading) return;
  state.uploading = true;
  while (state.uploadQueue.length) {
    const file = state.uploadQueue.shift();
    try {
      const info = await uploadFile(file);
      file.info = info;
      file.id = info.id;
      file.status = 'ready';
      file.target =
        info.defaultTarget && info.targets.some((t) => t.id === info.defaultTarget)
          ? info.defaultTarget
          : info.targets[0]?.id || null;
      updateCard(file);
    } catch (error) {
      file.status = 'error';
      file.error = error.message || '上传失败';
      updateCard(file);
    }
    syncChrome();
  }
  state.uploading = false;
}

function uploadRaw(raw, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/upload?name=${encodeURIComponent(raw.name)}`);
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    });
    xhr.addEventListener('load', () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.file) resolve(data.file);
      else reject(new Error(data.error || `上传失败（${xhr.status}）`));
    });
    xhr.addEventListener('error', () => reject(new Error('无法连接本地服务')));
    xhr.send(raw);
  });
}

function uploadFile(file) {
  return uploadRaw(file.raw, (progress) => {
    file.uploadProgress = progress;
    updateCard(file);
  });
}

/* --------------------------------------------------------------- convert */

async function convertFile(file) {
  if (!file.id || file.status === 'converting' || file.status === 'uploading') return;
  if (!file.target) {
    toast('请先选择目标格式', true);
    return;
  }
  file.status = 'converting';
  file.progress = 0;
  file.error = '';
  file.output = null;
  file.speed = '';
  updateCard(file);
  syncChrome();

  try {
    const { job } = await api('/api/convert', {
      method: 'POST',
      body: { fileId: file.id, target: file.target, quality: file.quality },
    });
    file.jobId = job.id;
    pollJob(file);
  } catch (error) {
    file.status = 'error';
    file.error = error.message;
    updateCard(file);
    syncChrome();
  }
}

async function pollJob(file) {
  if (file.polling) return;
  file.polling = true;
  const tick = async () => {
    if (file.status !== 'converting') {
      file.polling = false;
      return;
    }
    try {
      const { job } = await api(`/api/job/${file.jobId}`);
      file.progress = job.progress || 0;
      file.speed = job.speed || '';
      if (job.status === 'done') {
        file.status = 'done';
        file.output = job.output;
        file.progress = 1;
        updateCard(file);
        syncChrome();
        toast(`「${file.name}」转换完成`);
        file.polling = false;
        return;
      }
      if (job.status === 'error') {
        file.status = 'error';
        file.error = job.error || '转换失败';
        updateCard(file);
        syncChrome();
        file.polling = false;
        return;
      }
      if (job.status === 'cancelled') {
        file.status = 'ready';
        file.progress = 0;
        updateCard(file);
        syncChrome();
        toast('已取消');
        file.polling = false;
        return;
      }
      updateCard(file);
      setTimeout(tick, 450);
    } catch {
      setTimeout(tick, 900);
    }
  };
  tick();
}

async function cancelFile(file) {
  if (!file.jobId) return;
  try {
    await api(`/api/job/${file.jobId}/cancel`, { method: 'POST', body: {} });
    file.status = 'ready';
    file.progress = 0;
    updateCard(file);
    syncChrome();
  } catch (error) {
    toast(error.message, true);
  }
}

function startAll() {
  const pending = state.files.filter((f) => ['ready', 'error'].includes(f.status) && f.info);
  if (!pending.length) {
    toast('没有待转换的文件');
    return;
  }
  pending.forEach((file) => convertFile(file));
}

async function downloadAll() {
  const done = state.files.filter((f) => f.output);
  if (!done.length) return;
  if (done.length === 1) {
    window.location.href = done[0].output.url;
    return;
  }
  try {
    const { output } = await api('/api/zip', { method: 'POST', body: { ids: done.map((f) => f.output.id) } });
    window.location.href = output.url;
  } catch (error) {
    toast(error.message, true);
  }
}

async function clearAll() {
  if (state.files.some((f) => f.status === 'converting')) {
    toast('还有文件在转换中，请先取消或等待完成', true);
    return;
  }
  const ids = state.files.map((f) => f.id).filter(Boolean);
  if (ids.length) {
    api('/api/clear', { method: 'POST', body: { fileIds: ids } }).catch(() => {});
  }
  state.files = [];
  state.uploadQueue = [];
  els.list.innerHTML = '';
  syncChrome();
  toast('列表已清空');
}

/* ----------------------------------------------------------------- chrome */

function syncChrome() {
  const total = state.files.length;
  const pending = state.files.filter((f) => ['ready', 'error'].includes(f.status)).length;
  const done = state.files.filter((f) => f.status === 'done').length;
  const converting = state.files.filter((f) => f.status === 'converting').length;

  els.queueSection.hidden = total === 0;
  els.emptyTip.hidden = total > 0;
  els.dock.hidden = total === 0;
  document.body.classList.toggle('has-dock', total > 0);
  els.count.textContent = total ? String(total) : '';

  if (total) {
    const bits = [`${total} 个文件`];
    if (done) bits.push(`${done} 个已完成`);
    if (pending) bits.push(`${pending} 个待转换`);
    if (converting) bits.push(`${converting} 个转换中`);
    els.dockSummary.textContent = bits.join(' · ');
  }

  els.start.disabled = pending === 0;
  els.start.textContent = converting ? '继续转换' : '开始转换';
  els.zip.disabled = done === 0;
}

/* ------------------------------------------------------------------- env */

async function loadEnv() {
  try {
    const env = await api('/api/env');
    state.env = env;

    const ffmpegPill = $('#pill-ffmpeg');
    const officePill = $('#pill-office');
    const ffText = ffmpegPill.querySelector('span');
    const officeText = officePill.querySelector('span');

    if (env.ffmpeg.available) {
      ffmpegPill.classList.add('ok');
      ffText.textContent = `FFmpeg ${shortVersion(env.ffmpeg.version)}`;
    } else {
      ffmpegPill.classList.add('bad');
      ffText.textContent = 'FFmpeg 未找到';
    }

    if (env.office.available) {
      officePill.classList.add('ok');
      officeText.textContent = 'Office 引擎就绪';
    } else {
      officePill.classList.add('bad');
      officeText.textContent = 'Office 不可用';
    }

    $('#dialog-env').textContent = [
      env.ffmpeg.available ? `FFmpeg ${shortVersion(env.ffmpeg.version)}` : 'FFmpeg 未安装',
      env.office.available ? 'LibreOffice 引擎就绪' : 'LibreOffice 引擎缺失',
      '本地服务运行中',
    ].join(' · ');
  } catch {
    $('#dialog-env').textContent = '无法连接本地服务';
  }
}

/* ------------------------------------------------------------- merge & gen */

const tools = {
  mergeFiles: [],
  mergeBusy: false,
  mergeOutput: null,
  generating: false,
};

const toolEls = {
  dialog: $('#tools-dialog'),
  mergeList: $('#merge-list'),
  mergeEmpty: $('#merge-empty'),
  mergeInput: $('#merge-input'),
  mergeDrop: $('#merge-drop'),
  mergeOutput: $('#merge-output'),
  mergeTitle: $('#merge-title'),
  mergeHint: $('#merge-hint'),
  mergeStart: $('#merge-start'),
  mergeProgress: $('#merge-progress'),
  mergeStatus: $('#merge-status'),
  mergeError: $('#merge-error'),
  mergeResult: $('#merge-result'),
  mergeDownload: $('#merge-download'),
  mergeReveal: $('#merge-reveal'),
  genMarkdown: $('#gen-markdown'),
  genTitle: $('#gen-title'),
  genTheme: $('#gen-theme'),
  genRatio: $('#gen-ratio'),
  genCount: $('#gen-count'),
  genOutline: $('#gen-outline'),
  genStart: $('#gen-start'),
  genProgress: $('#gen-progress'),
  genError: $('#gen-error'),
  genResult: $('#gen-result'),
  genDownload: $('#gen-download'),
  genReveal: $('#gen-reveal'),
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function syncThemeOptions() {
  const themes = state.env?.themes || [
    { id: 'ember', label: '朱砂' },
    { id: 'ocean', label: '墨蓝' },
    { id: 'forest', label: '松绿' },
    { id: 'midnight', label: '夜航' },
  ];
  if (toolEls.genTheme.options.length === themes.length) return;
  toolEls.genTheme.innerHTML = '';
  for (const theme of themes) {
    const option = document.createElement('option');
    option.value = theme.id;
    option.textContent = theme.label;
    toolEls.genTheme.appendChild(option);
  }
}

function openTools() {
  syncThemeOptions();
  renderMergeList();
  updateGenPreview();
  if (tools.mergeFiles.length && tools.mergeFiles.every((item) => ['ppt', 'pptx', 'odp'].includes(item.ext))) {
    toolEls.mergeOutput.value = 'pptx';
  }
  applyMergeOutput(toolEls.mergeOutput.value);
  if (!toolEls.dialog.open) toolEls.dialog.showModal();
}

function switchTab(name) {
  for (const tab of document.querySelectorAll('.tab')) {
    const active = tab.dataset.tab === name;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
  }
  $('#panel-merge').hidden = name !== 'merge';
  $('#panel-generate').hidden = name !== 'generate';
  if (name === 'generate') updateGenPreview();
}

function renderMergeList() {
  const list = toolEls.mergeList;
  list.innerHTML = '';
  toolEls.mergeEmpty.hidden = tools.mergeFiles.length > 0;
  list.hidden = tools.mergeFiles.length === 0;

  tools.mergeFiles.forEach((item, index) => {
    const li = document.createElement('li');
    li.className = 'merge-item';

    const num = document.createElement('span');
    num.className = 'merge-index';
    num.textContent = String(index + 1);

    const name = document.createElement('span');
    name.className = 'merge-name';
    name.textContent = item.name;
    name.title = item.name;

    const meta = document.createElement('span');
    meta.className = 'merge-size';
    if (item.error) meta.textContent = '失败';
    else if (item.uploading) meta.textContent = `上传中 ${Math.round(item.progress * 100)}%`;
    else meta.textContent = humanSize(item.size);

    const actions = document.createElement('div');
    actions.className = 'merge-actions';
    const makeButton = (label, title, handler, disabled) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.title = title;
      button.disabled = Boolean(disabled) || tools.mergeBusy;
      button.addEventListener('click', handler);
      return button;
    };
    actions.append(
      makeButton('↑', '上移', () => moveMergeFile(index, -1), index === 0),
      makeButton('↓', '下移', () => moveMergeFile(index, 1), index === tools.mergeFiles.length - 1),
      makeButton('×', '移除', () => {
        tools.mergeFiles.splice(index, 1);
        renderMergeList();
      }),
    );

    li.append(num, name, meta, actions);
    if (item.error) li.title = item.error;
    list.appendChild(li);
  });

  const readyCount = tools.mergeFiles.filter((item) => item.id && !item.error).length;
  toolEls.mergeStart.disabled = tools.mergeBusy || readyCount === 0;
  toolEls.mergeStart.textContent = tools.mergeBusy ? '合并中…' : tools.mergeFiles.length ? `开始合并（${readyCount}）` : '开始合并';
}

function moveMergeFile(index, delta) {
  const target = index + delta;
  if (target < 0 || target >= tools.mergeFiles.length) return;
  const [item] = tools.mergeFiles.splice(index, 1);
  tools.mergeFiles.splice(target, 0, item);
  renderMergeList();
}

function applyMergeOutput(format) {
  const current = toolEls.mergeTitle.value.trim();
  if (!current || current === '合并文档' || current === '合并演示文稿') {
    toolEls.mergeTitle.value = format === 'pptx' ? '合并演示文稿' : '合并文档';
  }
  toolEls.mergeHint.textContent =
    format === 'pptx'
      ? '每份 PPT 保留母版、版式与文字；PDF 会按页转成图片幻灯片，图片各占一页。'
      : 'PDF 页面保持矢量文字；PPT 会先转成 PDF 再合并，版式不变。';
}

async function addMergeFiles(fileList) {
  const allowed = new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'tif', 'tiff', 'gif', 'ppt', 'pptx', 'odp']);
  const incoming = [...fileList].filter((file) => {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    return allowed.has(ext) && file.size > 0;
  });
  if (!incoming.length) {
    toast('请选择 PDF、图片或 PPT 文件', true);
    return;
  }
  if (tools.mergeFiles.length + incoming.length > 40) {
    toast('一次最多合并 40 个文件', true);
    return;
  }

  for (const raw of incoming) {
    const item = {
      key: crypto.randomUUID(),
      raw,
      name: raw.name,
      size: raw.size,
      uploading: true,
      progress: 0,
      id: null,
      error: '',
    };
    tools.mergeFiles.push(item);
    renderMergeList();
    try {
      const info = await uploadRaw(raw, (progress) => {
        item.progress = progress;
        renderMergeList();
      });
      item.id = info.id;
      item.ext = info.ext;
      item.uploading = false;
    } catch (error) {
      item.uploading = false;
      item.error = error.message;
    }
    renderMergeList();
  }

  const ready = tools.mergeFiles.filter((item) => item.id && !item.error);
  if (ready.length && ready.every((item) => ['ppt', 'pptx', 'odp'].includes(item.ext))) {
    if (toolEls.mergeOutput.value !== 'pptx') {
      toolEls.mergeOutput.value = 'pptx';
      applyMergeOutput('pptx');
    }
  }
}

function setMergeBusy(busy) {
  tools.mergeBusy = busy;
  toolEls.mergeStart.disabled = busy;
  toolEls.mergeStart.textContent = busy ? '合并中…' : `开始合并（${tools.mergeFiles.filter((f) => f.id && !f.error).length}）`;
  if (!busy) renderMergeList();
}

function mergeFailure(message) {
  toolEls.mergeError.hidden = false;
  toolEls.mergeError.textContent = message;
  toolEls.mergeProgress.hidden = true;
}

async function startMerge() {
  if (tools.mergeBusy) return;
  const ready = tools.mergeFiles.filter((item) => item.id && !item.error);
  if (!ready.length) {
    toast('请先添加要合并的文件', true);
    return;
  }
  toolEls.mergeError.hidden = true;
  toolEls.mergeResult.hidden = true;
  toolEls.mergeProgress.hidden = false;
  toolEls.mergeStatus.textContent = '准备中…';
  toolEls.mergeProgress.querySelector('i').style.setProperty('--p', '0.03');
  setMergeBusy(true);

  try {
    const { job } = await api('/api/merge', {
      method: 'POST',
      body: {
        fileIds: ready.map((item) => item.id),
        output: toolEls.mergeOutput.value,
        title: toolEls.mergeTitle.value.trim() || undefined,
      },
    });
    await pollMergeJob(job.id);
  } catch (error) {
    mergeFailure(error.message);
    setMergeBusy(false);
  }
}

async function pollMergeJob(id) {
  let lastStatus = '';
  for (;;) {
    await sleep(400);
    let job;
    try {
      ({ job } = await api(`/api/job/${id}`));
    } catch {
      await sleep(800);
      continue;
    }
    toolEls.mergeProgress.querySelector('i').style.setProperty('--p', String(job.progress || 0.03));
    toolEls.mergeStatus.textContent = job.message || '处理中…';
    if (job.status === 'done') {
      toolEls.mergeProgress.hidden = true;
      toolEls.mergeResult.hidden = false;
      toolEls.mergeDownload.href = job.output.url;
      toolEls.mergeDownload.setAttribute('download', job.output.name);
      toolEls.mergeReveal.dataset.id = job.output.id;
      tools.mergeOutput = job.output;
      toast(`「${job.output.name}」已合并完成`);
      setMergeBusy(false);
      return;
    }
    if (job.status === 'error' || job.status === 'cancelled') {
      mergeFailure(job.error || '合并失败');
      setMergeBusy(false);
      return;
    }
    lastStatus = job.message || lastStatus;
  }
}

function updateGenPreview() {
  const markdown = toolEls.genMarkdown.value;
  const lines = markdown.split(/\r?\n/);
  const items = [];
  let markdownTitle = '';
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^#\s+/.test(trimmed)) {
      const text = trimmed.replace(/^#\s+/, '').trim();
      if (!markdownTitle) markdownTitle = text;
      else items.push({ type: 'section', text });
    } else if (/^##\s+/.test(trimmed)) {
      items.push({ type: 'content', text: trimmed.replace(/^##\s+/, '').trim() });
    }
  }

  const title = toolEls.genTitle.value.trim() || markdownTitle || '未命名演示文稿';
  const total = 1 + items.length;
  toolEls.genCount.textContent = `预计 ${total} 页`;

  toolEls.genOutline.innerHTML = '';
  const entries = [{ type: 'title', text: title }, ...items].slice(0, 12);
  for (const entry of entries) {
    const li = document.createElement('li');
    if (entry.type === 'section') li.className = 'section';
    const dot = document.createElement('i');
    const span = document.createElement('span');
    span.textContent = entry.text || '（无标题）';
    li.append(dot, span);
    toolEls.genOutline.appendChild(li);
  }
  if (items.length > 11) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = `… 还有 ${items.length - 11} 页`;
    li.appendChild(span);
    toolEls.genOutline.appendChild(li);
  }
}

async function startGenerate() {
  if (tools.generating) return;
  const markdown = toolEls.genMarkdown.value;
  if (markdown.trim().length < 2) {
    toolEls.genError.hidden = false;
    toolEls.genError.textContent = '请先写一点大纲内容';
    return;
  }
  tools.generating = true;
  toolEls.genError.hidden = true;
  toolEls.genResult.hidden = true;
  toolEls.genProgress.hidden = false;
  toolEls.genProgress.querySelector('i').style.setProperty('--p', '0.3');
  toolEls.genStart.disabled = true;
  toolEls.genStart.textContent = '生成中…';

  try {
    const response = await api('/api/generate-ppt', {
      method: 'POST',
      body: {
        markdown,
        title: toolEls.genTitle.value.trim() || undefined,
        theme: toolEls.genTheme.value,
        ratio: toolEls.genRatio.value,
      },
    });
    toolEls.genProgress.querySelector('i').style.setProperty('--p', '1');
    await sleep(200);
    toolEls.genProgress.hidden = true;
    toolEls.genResult.hidden = false;
    toolEls.genDownload.href = response.output.url;
    toolEls.genDownload.setAttribute('download', response.output.name);
    toolEls.genReveal.dataset.id = response.output.id;
    toast(`已生成 ${response.slideCount} 页「${response.title}」`);
    window.location.href = response.output.url;
  } catch (error) {
    toolEls.genError.hidden = false;
    toolEls.genError.textContent = error.message;
    toolEls.genProgress.hidden = true;
  } finally {
    tools.generating = false;
    toolEls.genStart.disabled = false;
    toolEls.genStart.textContent = '生成并下载';
  }
}

/* ------------------------------------------------------------------ events */

function hasFiles(event) {
  return Array.from(event.dataTransfer?.types || []).includes('Files');
}

let dragDepth = 0;

els.drop.addEventListener('click', () => els.input.click());
els.drop.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    els.input.click();
  }
});

els.input.addEventListener('change', () => {
  addFiles(els.input.files);
  els.input.value = '';
});

window.addEventListener('dragenter', (event) => {
  if (!hasFiles(event)) return;
  dragDepth += 1;
  els.drop.classList.add('dragging');
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) els.drop.classList.remove('dragging');
});
window.addEventListener('dragover', (event) => {
  if (hasFiles(event)) event.preventDefault();
});
window.addEventListener('drop', (event) => {
  if (!hasFiles(event)) return;
  if (toolEls.dialog.open) return;
  event.preventDefault();
  dragDepth = 0;
  els.drop.classList.remove('dragging');
  addFiles(event.dataTransfer.files);
});

document.addEventListener('paste', (event) => {
  const files = [...(event.clipboardData?.files || [])];
  if (files.length) addFiles(files);
});

$('#btn-pick').addEventListener('click', (event) => {
  event.stopPropagation();
  els.input.click();
});

els.start.addEventListener('click', startAll);
els.zip.addEventListener('click', downloadAll);
$('#btn-clear').addEventListener('click', clearAll);

$('#btn-formats').addEventListener('click', () => els.dialog.showModal());
$('#btn-close-dialog').addEventListener('click', () => els.dialog.close());
$('#btn-dialog-ok').addEventListener('click', () => els.dialog.close());
els.dialog.addEventListener('click', (event) => {
  if (event.target === els.dialog) els.dialog.close();
});

$('#btn-open-output').addEventListener('click', () => {
  api('/api/open-output', { method: 'POST', body: {} }).catch(() => toast('无法打开文件夹', true));
});

/* tools dialog */

$('#btn-tools').addEventListener('click', openTools);
$('#btn-close-tools').addEventListener('click', () => toolEls.dialog.close());
toolEls.dialog.addEventListener('click', (event) => {
  if (event.target === toolEls.dialog) toolEls.dialog.close();
});

for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('click', () => switchTab(tab.dataset.tab));
}

toolEls.mergeDrop.addEventListener('click', () => toolEls.mergeInput.click());
toolEls.mergeInput.addEventListener('change', () => {
  addMergeFiles(toolEls.mergeInput.files);
  toolEls.mergeInput.value = '';
});

toolEls.mergeDrop.addEventListener('dragover', (event) => {
  event.preventDefault();
  event.stopPropagation();
  toolEls.mergeDrop.classList.add('dragging');
});
toolEls.mergeDrop.addEventListener('dragleave', () => toolEls.mergeDrop.classList.remove('dragging'));
toolEls.mergeDrop.addEventListener('drop', (event) => {
  event.preventDefault();
  event.stopPropagation();
  toolEls.mergeDrop.classList.remove('dragging');
  addMergeFiles(event.dataTransfer.files);
});

toolEls.mergeOutput.addEventListener('change', () => {
  applyMergeOutput(toolEls.mergeOutput.value);
});

toolEls.mergeStart.addEventListener('click', startMerge);
toolEls.mergeReveal.addEventListener('click', () => {
  const id = toolEls.mergeReveal.dataset.id;
  if (id) api('/api/reveal', { method: 'POST', body: { id } }).catch(() => {});
});

toolEls.genMarkdown.addEventListener('input', updateGenPreview);
toolEls.genTitle.addEventListener('input', updateGenPreview);
toolEls.genStart.addEventListener('click', startGenerate);
toolEls.genReveal.addEventListener('click', () => {
  const id = toolEls.genReveal.dataset.id;
  if (id) api('/api/reveal', { method: 'POST', body: { id } }).catch(() => {});
});

loadEnv();
