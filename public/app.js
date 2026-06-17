'use strict';

const socket = io();

// ----- Elementos -----
const connPill = document.getElementById('connPill');
const connDot = document.getElementById('connDot');
const connText = document.getElementById('connText');
const btnConnect = document.getElementById('btnConnect');
const btnDisconnect = document.getElementById('btnDisconnect');
const qrImg = document.getElementById('qrImg');
const qrPlaceholder = document.getElementById('qrPlaceholder');
const connectedBadge = document.getElementById('connectedBadge');
const meInfo = document.getElementById('meInfo');

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const uploadSummary = document.getElementById('uploadSummary');

const btnPreview = document.getElementById('btnPreview');
const previewEl = document.getElementById('preview');
const delay = document.getElementById('delay');
const delayVal = document.getElementById('delayVal');
const memberBatch = document.getElementById('memberBatch');
const memberBatchVal = document.getElementById('memberBatchVal');
const memberDelay = document.getElementById('memberDelay');
const memberDelayVal = document.getElementById('memberDelayVal');

const grupoCriarBox = document.getElementById('grupoCriarBox');
const grupoExistenteBox = document.getElementById('grupoExistenteBox');
const groupDelayRow = document.getElementById('groupDelayRow');
const existingGroupSelect = document.getElementById('existingGroupSelect');
const btnRefreshGroups = document.getElementById('btnRefreshGroups');

const btnStart = document.getElementById('btnStart');
const logEl = document.getElementById('log');
const progressWrap = document.getElementById('progressWrap');
const progressFill = document.getElementById('progressFill');
const progressText = document.getElementById('progressText');

let connected = false;
let hasData = false;

// ----- Bases de origem -----
const basesPicker = document.getElementById('basesPicker');
const baseSearch = document.getElementById('baseSearch');
const basesDropdown = document.getElementById('basesDropdown');
const basesChips = document.getElementById('basesChips');
const basesCount = document.getElementById('basesCount');
const baseSelAll = document.getElementById('baseSelAll');
const baseClear = document.getElementById('baseClear');

let allBases = [];
const selectedBases = new Set();

function norm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

async function loadBases() {
  try {
    const res = await fetch('/bases');
    allBases = await res.json();
  } catch (_) { allBases = []; }
}

function basesMatching() {
  const q = norm(baseSearch.value);
  if (!q) return allBases;
  return allBases.filter((b) => norm(b.raw).includes(q) || norm(b.label).includes(q) || norm(b.ufNome).includes(q));
}

function renderDropdown() {
  const list = basesMatching();
  if (!list.length) {
    basesDropdown.innerHTML = '<div class="base-empty">Nenhuma base encontrada</div>';
  } else {
    basesDropdown.innerHTML = list.map((b) => {
      const sel = selectedBases.has(b.id) ? ' is-sel' : '';
      return `<div class="base-item${sel}" data-id="${b.id}">
        <span class="base-uf">${b.uf || '?'}</span>
        <span class="base-name">${b.label}</span>
        ${selectedBases.has(b.id) ? '<span class="base-check">✓</span>' : ''}
      </div>`;
    }).join('');
  }
  basesDropdown.hidden = false;
}

function renderChips() {
  const sel = allBases.filter((b) => selectedBases.has(b.id));
  basesChips.innerHTML = sel.map((b) =>
    `<span class="chip" data-id="${b.id}"><span class="chip-uf">${b.uf || '?'}</span>${b.label}<button class="chip-x" data-id="${b.id}">×</button></span>`
  ).join('');
  basesCount.textContent = `${sel.length} selecionada(s)`;
}

function toggleBase(id) {
  if (selectedBases.has(id)) selectedBases.delete(id);
  else selectedBases.add(id);
  renderChips();
  renderDropdown();
  updateStartEnabled();
  if (hasData) doPreview();
}

baseSearch.addEventListener('focus', renderDropdown);
baseSearch.addEventListener('input', renderDropdown);
document.addEventListener('click', (e) => {
  if (!basesPicker.contains(e.target)) basesDropdown.hidden = true;
});
basesDropdown.addEventListener('click', (e) => {
  const item = e.target.closest('.base-item');
  if (item) toggleBase(item.dataset.id);
});
basesChips.addEventListener('click', (e) => {
  if (e.target.classList.contains('chip-x')) toggleBase(e.target.dataset.id);
});
baseSelAll.addEventListener('click', () => {
  basesMatching().forEach((b) => selectedBases.add(b.id));
  renderChips(); renderDropdown(); updateStartEnabled();
  if (hasData) doPreview();
});
baseClear.addEventListener('click', () => {
  selectedBases.clear();
  renderChips(); renderDropdown(); updateStartEnabled();
  if (hasData) doPreview();
});

// ----- Helpers -----
function getMode() {
  const r = document.querySelector('input[name="mode"]:checked');
  return r ? r.value : 'estado';
}
function getAction() {
  const r = document.querySelector('input[name="acao"]:checked');
  return r ? r.value : 'criar';
}
function modeReady() {
  if (getAction() === 'existente') return !!existingGroupSelect.value;
  if (getMode() === 'bases') return selectedBases.size > 0;
  return true;
}
function updateStartEnabled() {
  const previewAvailable = getAction() === 'criar';
  btnStart.disabled = !(connected && hasData && modeReady());
  btnPreview.disabled = !(previewAvailable && hasData && modeReady());
}
function addLog(level, message, ts) {
  const line = document.createElement('div');
  line.className = 'log-line ' + (level || 'info');
  const time = new Date(ts || Date.now()).toLocaleTimeString('pt-BR');
  line.innerHTML = `<span class="t">${time}</span><span class="m"></span>`;
  line.querySelector('.m').textContent = message;
  logEl.appendChild(line);
  logEl.scrollTop = logEl.scrollHeight;
}

// ----- Conexão -----
btnConnect.addEventListener('click', () => {
  socket.emit('wa:connect');
  btnConnect.disabled = true;
  btnConnect.textContent = 'Conectando...';
});

btnDisconnect.addEventListener('click', async () => {
  const ok = await showConfirm({
    title: 'Desconectar WhatsApp',
    message: 'Isso desvincula este aparelho e apaga a sessão salva. Para usar de novo, será preciso escanear o QR Code. Deseja continuar?',
    confirmText: 'Desconectar',
  });
  if (!ok) return;
  btnDisconnect.hidden = true;
  socket.emit('wa:disconnect');
});

socket.on('wa:status', ({ status, me }) => {
  connPill.className = 'conn-pill';
  if (status === 'connected') {
    connected = true;
    connPill.classList.add('is-connected');
    connText.textContent = 'Conectado';
    qrImg.hidden = true;
    qrPlaceholder.hidden = true;
    connectedBadge.hidden = false;
    meInfo.textContent = me && me.id ? me.id.split(':')[0].replace(/^55/, '') : '';
    btnConnect.hidden = true;
    btnDisconnect.hidden = false;
    if (getAction() === 'existente') requestGroups();
  } else if (status === 'qr') {
    connected = false;
    connPill.classList.add('is-qr');
    connText.textContent = 'Escaneie o QR';
    btnConnect.disabled = true;
    btnConnect.textContent = 'Aguardando leitura...';
    btnDisconnect.hidden = false;
  } else if (status === 'connecting') {
    connPill.classList.add('is-connecting');
    connText.textContent = 'Conectando...';
  } else {
    connected = false;
    connText.textContent = 'Desconectado';
    btnConnect.disabled = false;
    btnConnect.hidden = false;
    btnConnect.textContent = 'Conectar';
    connectedBadge.hidden = true;
    qrImg.hidden = true;
    qrPlaceholder.hidden = false;
    btnDisconnect.hidden = true;
  }
  updateStartEnabled();
});

socket.on('wa:qr', ({ qr }) => {
  qrPlaceholder.hidden = true;
  connectedBadge.hidden = true;
  qrImg.hidden = false;
  qrImg.src = qr;
});

// ----- Upload -----
dropzone.addEventListener('click', () => fileInput.click());
['dragover', 'dragenter'].forEach((ev) =>
  dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('drag'); })
);
['dragleave', 'drop'].forEach((ev) =>
  dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('drag'); })
);
dropzone.addEventListener('drop', (e) => {
  if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', () => {
  if (fileInput.files.length) handleFile(fileInput.files[0]);
});

async function handleFile(file) {
  const fd = new FormData();
  fd.append('planilha', file);
  uploadSummary.hidden = false;
  uploadSummary.innerHTML = '<div class="summary-stat"><span>Lendo planilha...</span></div>';
  try {
    const res = await fetch('/upload', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Falha no upload');
    hasData = data.total > 0;
    renderUploadSummary(data, file.name);
    updateStartEnabled();
    if (hasData) doPreview();
  } catch (err) {
    hasData = false;
    uploadSummary.innerHTML = `<div class="summary-stat error"><span>Erro</span><span class="v">${err.message}</span></div>`;
    updateStartEnabled();
  }
}

function renderUploadSummary(data, fileName) {
  const inv = data.invalid.length;
  const dup = data.duplicates.length;
  uploadSummary.innerHTML = `
    <div class="summary-stat ok"><span><b>${fileName}</b></span><span class="v">OK</span></div>
    <div class="summary-stat"><span>Contatos válidos</span><span class="v">${data.total}</span></div>
    <div class="summary-stat ${inv ? 'warn' : ''}"><span>Números inválidos</span><span class="v">${inv}</span></div>
    <div class="summary-stat ${dup ? 'warn' : ''}"><span>Duplicados ignorados</span><span class="v">${dup}</span></div>
  `;
}

// ----- Ação (criar x adicionar a existente) -----
function applyAction() {
  const acao = getAction();
  const existente = acao === 'existente';
  grupoExistenteBox.hidden = !existente;
  grupoCriarBox.hidden = existente;
  groupDelayRow.hidden = existente; // delay entre grupos só faz sentido ao criar
  btnPreview.hidden = existente;
  previewEl.hidden = true;
  if (existente) requestGroups();
  updateStartEnabled();
  if (!existente && hasData && modeReady()) doPreview();
}
document.querySelectorAll('input[name="acao"]').forEach((r) =>
  r.addEventListener('change', applyAction)
);
existingGroupSelect.addEventListener('change', updateStartEnabled);
btnRefreshGroups.addEventListener('click', requestGroups);

function requestGroups() {
  if (!connected) {
    existingGroupSelect.innerHTML = '<option value="">Conecte o WhatsApp para listar os grupos...</option>';
    return;
  }
  existingGroupSelect.innerHTML = '<option value="">Carregando grupos...</option>';
  socket.emit('wa:groups');
}

socket.on('wa:groups', (payload) => {
  if (!payload || payload.error) {
    existingGroupSelect.innerHTML = `<option value="">${(payload && payload.error) || 'Erro ao listar grupos'}</option>`;
    updateStartEnabled();
    return;
  }
  const groups = payload.groups || [];
  if (!groups.length) {
    existingGroupSelect.innerHTML = '<option value="">Nenhum grupo encontrado</option>';
  } else {
    existingGroupSelect.innerHTML = '<option value="">Selecione um grupo...</option>' +
      groups.map((g) => `<option value="${g.id}">${g.subject} (${g.size})</option>`).join('');
  }
  updateStartEnabled();
});

// ----- Preview -----
btnPreview.addEventListener('click', doPreview);
document.querySelectorAll('input[name="mode"]').forEach((r) =>
  r.addEventListener('change', () => {
    basesPicker.hidden = getMode() !== 'bases';
    updateStartEnabled();
    if (hasData && modeReady()) doPreview();
  })
);

async function doPreview() {
  if (getAction() === 'existente') { previewEl.hidden = true; return; }
  if (!modeReady()) { previewEl.hidden = true; return; }
  try {
    const baseQs = getMode() === 'bases' ? '&bases=' + Array.from(selectedBases).join(',') : '';
    const res = await fetch('/preview?mode=' + encodeURIComponent(getMode()) + baseQs);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Falha no preview');
    let html = `<div class="preview-head">${data.totalGrupos} grupo(s) · ${data.totalContatos} contato(s)`;
    if (data.unresolved) html += ` · ${data.unresolved} sem região`;
    html += '</div>';
    for (const b of data.buckets) {
      html += `<div class="preview-item"><span>${b.groupName}</span><span class="badge">${b.qtd}</span></div>`;
    }
    previewEl.hidden = false;
    previewEl.innerHTML = html;
  } catch (err) {
    previewEl.hidden = false;
    previewEl.innerHTML = `<div class="preview-item">${err.message}</div>`;
  }
}

// ----- Delays -----
delay.addEventListener('input', () => { delayVal.textContent = delay.value; });
memberBatch.addEventListener('input', () => { memberBatchVal.textContent = memberBatch.value; });
memberDelay.addEventListener('input', () => { memberDelayVal.textContent = memberDelay.value; });

// ----- Start -----
// ----- Modal de confirmação -----
const modalOverlay = document.getElementById('modalOverlay');
const modalTitle = document.getElementById('modalTitle');
const modalMsg = document.getElementById('modalMsg');
const modalOk = document.getElementById('modalOk');
const modalCancel = document.getElementById('modalCancel');

function showConfirm({ title, message, confirmText = 'Confirmar', cancelText = 'Cancelar' }) {
  return new Promise((resolve) => {
    modalTitle.textContent = title;
    modalMsg.textContent = message;
    modalOk.textContent = confirmText;
    modalCancel.textContent = cancelText;
    modalOverlay.hidden = false;

    const close = (val) => {
      modalOverlay.hidden = true;
      modalOk.onclick = modalCancel.onclick = modalOverlay.onclick = null;
      document.removeEventListener('keydown', onKey);
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter') close(true);
    };

    modalOk.onclick = () => close(true);
    modalCancel.onclick = () => close(false);
    modalOverlay.onclick = (e) => { if (e.target === modalOverlay) close(false); };
    document.addEventListener('keydown', onKey);
    modalOk.focus();
  });
}

btnStart.addEventListener('click', async () => {
  const ok = await showConfirm({
    title: 'Iniciar criação',
    message: 'Iniciar a criação dos grupos e a adição dos condutores?',
    confirmText: 'Iniciar',
  });
  if (!ok) return;
  logEl.innerHTML = '';
  progressWrap.hidden = false;
  progressFill.style.width = '0%';
  progressText.textContent = 'Iniciando...';
  btnStart.disabled = true;
  socket.emit('start', {
    operationMode: getAction(),
    targetGroupId: existingGroupSelect.value,
    mode: getMode(),
    delaySeconds: Number(delay.value),
    memberBatchSize: Number(memberBatch.value),
    memberDelaySeconds: Number(memberDelay.value),
    bases: Array.from(selectedBases),
  });
});

socket.on('log', ({ level, message, ts }) => addLog(level, message, ts));

socket.on('progress', ({ current, total }) => {
  const pct = total ? Math.round((current / total) * 100) : 0;
  progressFill.style.width = pct + '%';
  progressText.textContent = `${current} de ${total} grupo(s) · ${pct}%`;
});

socket.on('done', ({ totalGrupos }) => {
  progressText.textContent = `Concluído · ${totalGrupos} grupo(s) processado(s).`;
  updateStartEnabled();
});

// ----- Inicialização -----
loadBases();
