const state = {
  user: null,
  settings: {},
  subscription: { count: 0, subscribed: false, tier: null },
  stats: {},
  items: [],
  activeTab: 'all',
  activeCategory: 'Semua',
  searchQuery: '',
  sortBy: 'featured',
  currentDetailItem: null,
  playingTrackId: null,
  isPlaying: false,
  isLooping: false,
  adminOverview: null,
};

const el = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (!b) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimeAgo(iso) {
  if (!iso) return '';
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ms-MY', { day: 'numeric', month: 'short', year: 'numeric' });
}

function showToast(msg, type = 'info') {
  const stack = el('toastStack');
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  stack.appendChild(t);
  setTimeout(() => {
    t.style.opacity = '0';
    t.style.transition = 'opacity 0.25s ease';
    setTimeout(() => t.remove(), 260);
  }, 3400);
}

async function api(url, opts = {}) {
  const config = { ...opts };
  if (config.body && !(config.body instanceof FormData) && typeof config.body === 'object') {
    config.headers = { 'Content-Type': 'application/json', ...(config.headers || {}) };
    config.body = JSON.stringify(config.body);
  }
  const res = await fetch(url, config);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Ralat (${res.status})`);
  }
  return data;
}

// ---------------- BOOTSTRAP & RENDERING ----------------

async function loadBootstrap() {
  const data = await api('/api/bootstrap');
  state.user = data.user;
  state.settings = data.settings || {};
  state.subscription = data.subscription || { count: 0, subscribed: false };
  state.stats = data.stats || {};
  state.items = data.items || [];

  applySettingsUI();
  renderAuthUI();
  renderStatsUI();
  renderCategoryPills();
  renderMediaGrid();
  syncSpotlightCard();

  if (state.user?.role === 'admin' && state.activeTab === 'admin') {
    await loadAdminOverview();
  }
}

function applySettingsUI() {
  const s = state.settings;
  if (s.studio_name) {
    el('studioNameHeader').textContent = s.studio_name;
    document.title = `${s.studio_name} — Galeri, Soundtrack & Pustaka PDF`;
  }
  if (s.studio_tagline) el('studioTaglineText').textContent = s.studio_tagline;
  if (s.creator_name) el('creatorNameText').textContent = s.creator_name;
  if (s.creator_badge) el('creatorBadgeText').textContent = s.creator_badge;
  if (s.announcement) el('announcementText').textContent = s.announcement;
}

function renderAuthUI() {
  const user = state.user;
  const adminBtn = el('adminNavBtn');

  if (user) {
    el('authGuestControls').classList.add('hidden');
    el('authUserControls').classList.remove('hidden');
    el('userDisplayName').textContent = user.display_name;
    el('userRoleLabel').textContent = user.role === 'admin' ? '👑 ADMIN STUDIO' : '✨ Ahli Berdaftar';
    const av = el('userAvatar');
    av.textContent = (user.display_name || user.username || 'U').charAt(0).toUpperCase();
    av.style.background = user.avatar_color || '#f59e0b';

    if (user.role === 'admin') {
      adminBtn.classList.remove('hidden');
    } else {
      adminBtn.classList.add('hidden');
      if (state.activeTab === 'admin') switchTab('all');
    }
  } else {
    el('authGuestControls').classList.remove('hidden');
    el('authUserControls').classList.add('hidden');
    adminBtn.classList.add('hidden');
    if (state.activeTab === 'admin') switchTab('all');
  }

  renderSubscriptionUI();
}

function renderSubscriptionUI() {
  const { count, subscribed } = state.subscription;
  el('headerSubCount').textContent = count;
  el('bannerSubCount').textContent = count;
  el('statSubscribers').textContent = count;

  const hBtn = el('headerSubscribeBtn');
  const hLabel = el('headerSubLabel');
  const bBtn = el('bannerSubscribeBtn');
  const dBtn = el('detailSubBtn');
  const dText = el('detailSubText');

  if (subscribed) {
    hBtn.classList.add('subscribed');
    hLabel.textContent = 'Subscribed ✓';
    bBtn.textContent = '✓ Anda Telah Subscribe';
    bBtn.classList.remove('btn-primary');
    bBtn.classList.add('btn-glass');
    if (dText) dText.textContent = 'Subscribed ✓';
  } else {
    hBtn.classList.remove('subscribed');
    hLabel.textContent = 'Subscribe';
    bBtn.textContent = '🔔 Subscribe Sekarang';
    bBtn.classList.add('btn-primary');
    bBtn.classList.remove('btn-glass');
    if (dText) dText.textContent = 'Subscribe';
  }
}

function renderStatsUI() {
  const images = state.items.filter((i) => i.type === 'image').length;
  const audios = state.items.filter((i) => i.type === 'audio').length;
  const pdfs = state.items.filter((i) => i.type === 'pdf').length;
  const likes = state.items.reduce((acc, i) => acc + (i.like_count || 0), 0);

  el('statImages').textContent = images;
  el('statAudios').textContent = audios;
  el('statPdfs').textContent = pdfs;
  el('statLikes').textContent = likes;
  el('statSubscribers').textContent = state.subscription.count;
}

function getFilteredItems() {
  let list = [...state.items];

  if (['image', 'audio', 'pdf'].includes(state.activeTab)) {
    list = list.filter((i) => i.type === state.activeTab);
  }
  if (state.activeCategory !== 'Semua') {
    list = list.filter((i) => i.category === state.activeCategory);
  }
  if (state.searchQuery.trim()) {
    const q = state.searchQuery.trim().toLowerCase();
    list = list.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        i.creator_name.toLowerCase().includes(q)
    );
  }

  if (state.sortBy === 'likes') {
    list.sort((a, b) => (b.like_count || 0) - (a.like_count || 0));
  } else if (state.sortBy === 'views') {
    list.sort((a, b) => (b.views || 0) - (a.views || 0));
  } else if (state.sortBy === 'newest') {
    list.sort((a, b) => b.id - a.id);
  } else {
    list.sort((a, b) => (b.featured || 0) - (a.featured || 0) || b.id - a.id);
  }
  return list;
}

function renderCategoryPills() {
  const relevant = ['image', 'audio', 'pdf'].includes(state.activeTab)
    ? state.items.filter((i) => i.type === state.activeTab)
    : state.items;
  const cats = ['Semua', ...new Set(relevant.map((i) => i.category).filter(Boolean))];
  if (!cats.includes(state.activeCategory)) state.activeCategory = 'Semua';

  el('categoryPills').innerHTML = cats
    .map(
      (cat) => `
      <button type="button" class="cat-filter-btn ${state.activeCategory === cat ? 'active' : ''}" data-cat="${escapeHtml(cat)}">
        ${escapeHtml(cat)}
      </button>`
    )
    .join('');

  el('categoryPills').querySelectorAll('.cat-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeCategory = btn.dataset.cat;
      renderCategoryPills();
      renderMediaGrid();
    });
  });
}

function renderMediaGrid() {
  const grid = el('mediaGrid');
  const empty = el('emptyState');
  const list = getFilteredItems();

  if (!list.length) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  const typeLabels = {
    image: { text: '🖼️ GAMBAR', cls: 'badge-image', hover: '🔍 Lihat Karya' },
    audio: { text: '🎵 SOUNDTRACK', cls: 'badge-audio', hover: '▶ Mainkan Lagu' },
    pdf: { text: '📚 BUKU PDF', cls: 'badge-pdf', hover: '📖 Baca Buku' },
  };

  grid.innerHTML = list
    .map((item) => {
      const meta = typeLabels[item.type] || typeLabels.image;
      const isCurrentlyPlaying = item.type === 'audio' && state.playingTrackId === item.id && state.isPlaying;
      const rightStat =
        item.type === 'audio'
          ? item.duration_sec
            ? `⏱ ${formatDuration(item.duration_sec)}`
            : '🎵 Audio'
          : item.type === 'pdf'
          ? item.page_count
            ? `📄 ${item.page_count} Hal.`
            : '📄 PDF'
          : `👁 ${item.views || 0}`;

      return `
        <article class="media-card" data-id="${item.id}">
          <div class="card-thumb" data-open-id="${item.id}">
            <img src="${escapeHtml(item.cover_url || item.file_url)}" alt="${escapeHtml(item.title)}" loading="lazy" />
            <span class="card-type-badge ${meta.cls}">${meta.text}</span>
            ${item.featured ? '<span class="featured-star">★ Pilihan</span>' : ''}
            <div class="thumb-hover-action">
              <span class="hover-pill-btn">${isCurrentlyPlaying ? '⏸ Sedang Dimainkan' : meta.hover}</span>
            </div>
          </div>

          <div class="card-body">
            <div class="card-meta-row">
              <span>${escapeHtml(item.category)}</span>
              <span class="mono-info">${escapeHtml(rightStat)}</span>
            </div>

            <h3 class="card-title" data-open-id="${item.id}">${escapeHtml(item.title)}</h3>
            <p class="card-desc">${escapeHtml(item.description || 'Karya eksklusif Alisa Studio.')}</p>

            <div class="card-footer">
              <div class="card-social">
                <button type="button" class="social-chip ${item.liked ? 'liked' : ''}" data-like-id="${item.id}" title="Like karya ini">
                  <span>${item.liked ? '❤️' : '🤍'}</span>
                  <span>${item.like_count || 0}</span>
                </button>
                <button type="button" class="social-chip" data-comment-id="${item.id}" title="Lihat & tulis komen">
                  <span>💬</span>
                  <span>${item.comment_count || 0}</span>
                </button>
              </div>

              ${
                item.type === 'audio'
                  ? `<button type="button" class="btn btn-primary btn-sm" data-play-id="${item.id}">${
                      isCurrentlyPlaying ? '⏸ Jeda' : '▶ Main'
                    }</button>`
                  : `<button type="button" class="btn btn-glass btn-sm" data-open-id="${item.id}">${
                      item.type === 'pdf' ? 'Baca' : 'Lihat'
                    }</button>`
              }
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  // Bind card events
  grid.querySelectorAll('[data-open-id]').forEach((node) => {
    node.addEventListener('click', () => openDetailModal(Number(node.dataset.openId)));
  });

  grid.querySelectorAll('[data-comment-id]').forEach((node) => {
    node.addEventListener('click', () => openDetailModal(Number(node.dataset.commentId), true));
  });

  grid.querySelectorAll('[data-like-id]').forEach((node) => {
    node.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleLike(Number(node.dataset.likeId));
    });
  });

  grid.querySelectorAll('[data-play-id]').forEach((node) => {
    node.addEventListener('click', (e) => {
      e.stopPropagation();
      playAudioTrack(Number(node.dataset.playId));
    });
  });
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.nav-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });

  const isAdmin = tabName === 'admin';
  el('adminSection').classList.toggle('hidden', !isAdmin);
  el('heroSection').classList.toggle('hidden', isAdmin);
  el('exploreSection').classList.toggle('hidden', isAdmin);
  el('subscribeBanner').classList.toggle('hidden', isAdmin);

  if (isAdmin) {
    loadAdminOverview();
  } else {
    state.activeCategory = 'Semua';
    renderCategoryPills();
    renderMediaGrid();
  }
}

// ---------------- INTERACTIONS: LIKE, SUBSCRIBE, COMMENTS ----------------

async function toggleLike(itemId) {
  if (!state.user) {
    showToast('Sila daftar atau log masuk untuk memberi Like.', 'info');
    openAuthModal('login');
    return;
  }
  try {
    const res = await api(`/api/items/${itemId}/like`, { method: 'POST' });
    const item = state.items.find((i) => i.id === itemId);
    if (item) {
      item.liked = res.liked;
      item.like_count = res.likeCount;
    }
    renderStatsUI();
    renderMediaGrid();
    syncDockMeta();
    if (state.currentDetailItem?.id === itemId) {
      syncDetailLikeUI(item);
    }
    showToast(res.liked ? '❤️ Anda menyukai karya ini!' : 'Like dialih keluar.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function toggleSubscribe() {
  if (!state.user) {
    showToast('Daftar akaun percuma dahulu untuk Subscribe saluran ini!', 'info');
    openAuthModal('register');
    return;
  }
  try {
    const res = await api('/api/subscriptions/toggle', {
      method: 'POST',
      body: { tier: 'Ahli VIP' },
    });
    state.subscription = res;
    renderSubscriptionUI();
    showToast(
      res.subscribed
        ? '🔔 Terima kasih kerana Subscribe Alisa Studio!'
        : 'Langganan dinyahaktifkan.',
      res.subscribed ? 'success' : 'info'
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function openDetailModal(itemId, focusComment = false) {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return;
  state.currentDetailItem = item;

  // Increment view count asynchronously
  api(`/api/items/${item.id}/view`, { method: 'POST' })
    .then((d) => {
      item.views = d.views;
      el('detailViews').textContent = `${d.views} tontonan`;
    })
    .catch(() => {});

  const pane = el('detailMediaPane');
  if (item.type === 'image') {
    pane.innerHTML = `<img src="${escapeHtml(item.file_url)}" alt="${escapeHtml(item.title)}" class="lightbox-img" id="lightboxImg" title="Klik untuk zum masuk/keluar" />`;
    el('lightboxImg').addEventListener('click', (e) => e.target.classList.toggle('zoomed'));
  } else if (item.type === 'pdf') {
    pane.innerHTML = `<iframe class="pdf-frame" src="${escapeHtml(item.file_url)}#view=FitH" title="${escapeHtml(item.title)}"></iframe>`;
  } else if (item.type === 'audio') {
    const spinning = state.playingTrackId === item.id && state.isPlaying;
    pane.innerHTML = `
      <div class="audio-stage">
        <div class="audio-stage-disc ${spinning ? 'spinning' : ''}" id="stageDisc">
          <img src="${escapeHtml(item.cover_url || '/uploads/images/alunan-harmoni.svg')}" alt="${escapeHtml(item.title)}" />
        </div>
        <div>
          <h3>${escapeHtml(item.title)}</h3>
          <p class="detail-desc">${escapeHtml(item.category)} • ${formatDuration(item.duration_sec)}</p>
        </div>
        <button type="button" class="btn btn-primary btn-lg" id="stagePlayBtn">
          ${spinning ? '⏸ Jeda Soundtrack' : '▶ Putar Soundtrack Sekarang'}
        </button>
      </div>
    `;
    el('stagePlayBtn').addEventListener('click', () => {
      playAudioTrack(item.id);
      const nowSpin = state.playingTrackId === item.id && state.isPlaying;
      el('stageDisc')?.classList.toggle('spinning', nowSpin);
      el('stagePlayBtn').textContent = nowSpin ? '⏸ Jeda Soundtrack' : '▶ Putar Soundtrack Sekarang';
    });
  }

  const labelMap = { image: '🖼️ GALERI GAMBAR', audio: '🎵 SOUNDTRACK', pdf: '📚 BUKU PDF' };
  el('detailTypePill').textContent = labelMap[item.type] || 'KARYA';
  el('detailCategoryPill').textContent = item.category;
  el('detailTitle').textContent = item.title;
  el('detailCreator').textContent = `Oleh ${item.creator_name}`;
  el('detailDesc').textContent = item.description || '';
  el('detailViews').textContent = `${item.views || 0} tontonan`;

  const extra = [];
  if (item.duration_sec) extra.push(`Tempoh: ${formatDuration(item.duration_sec)}`);
  if (item.page_count) extra.push(`${item.page_count} Halaman`);
  if (item.file_size) extra.push(formatBytes(item.file_size));
  el('detailExtraMeta').textContent = extra.join(' • ');

  const dl = el('detailDownloadBtn');
  dl.href = item.file_url;
  dl.setAttribute('download', '');

  // Color palette swatches for images
  const paletteRow = el('detailPaletteRow');
  if (item.palette) {
    const colors = item.palette.split(',').map((c) => c.trim()).filter(Boolean);
    paletteRow.classList.remove('hidden');
    paletteRow.innerHTML =
      `<span style="font-size:0.76rem;color:var(--text-muted)">Palet:</span>` +
      colors
        .map(
          (hex) =>
            `<button type="button" class="swatch-btn" style="background:${escapeHtml(hex)}" title="Salin warna ${escapeHtml(hex)}" data-hex="${escapeHtml(hex)}"></button>`
        )
        .join('');
    paletteRow.querySelectorAll('.swatch-btn').forEach((b) => {
      b.addEventListener('click', () => {
        navigator.clipboard?.writeText(b.dataset.hex);
        showToast(`Kod warna ${b.dataset.hex} disalin!`, 'success');
      });
    });
  } else {
    paletteRow.classList.add('hidden');
  }

  syncDetailLikeUI(item);
  el('detailModal').classList.remove('hidden');
  await loadComments(item.id);
  if (focusComment) el('commentInput').focus();
}

function syncDetailLikeUI(item) {
  if (!item) return;
  const btn = el('detailLikeBtn');
  btn.classList.toggle('liked', Boolean(item.liked));
  el('detailLikeHeart').textContent = item.liked ? '❤️' : '🤍';
  el('detailLikeCount').textContent = item.like_count || 0;
}

async function loadComments(itemId) {
  const listEl = el('detailCommentsList');
  listEl.innerHTML = '<p style="color:var(--text-dim);font-size:0.84rem">Memuatkan komen...</p>';
  try {
    const data = await api(`/api/items/${itemId}/comments`);
    const comments = data.comments || [];
    el('detailCommentCount').textContent = comments.length;
    if (!comments.length) {
      listEl.innerHTML = '<p style="color:var(--text-dim);font-size:0.84rem">Belum ada komen. Jadilah yang pertama berkongsi pendapat!</p>';
      return;
    }

    listEl.innerHTML = comments
      .map((c) => {
        const canDelete = state.user && (state.user.role === 'admin' || state.user.id === c.user_id);
        return `
          <div class="comment-item">
            <div class="comment-head">
              <div class="comment-author">
                <span class="avatar-circle" style="width:24px;height:24px;font-size:0.7rem;background:${escapeHtml(c.avatar_color)}">${escapeHtml(
                  (c.display_name || 'U').charAt(0).toUpperCase()
                )}</span>
                <strong>${escapeHtml(c.display_name)}</strong>
                ${c.role === 'admin' ? '<span class="role-tag">ADMIN</span>' : ''}
                <small style="color:var(--text-dim)">${formatTimeAgo(c.created_at)}</small>
              </div>
              ${
                canDelete
                  ? `<button type="button" class="btn btn-ghost btn-sm" data-del-comment="${c.id}" title="Padam komen">🗑</button>`
                  : ''
              }
            </div>
            <p class="comment-body">${escapeHtml(c.content)}</p>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-del-comment]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await api(`/api/comments/${btn.dataset.delComment}`, { method: 'DELETE' });
          const targetItem = state.items.find((i) => i.id === itemId);
          if (targetItem) targetItem.comment_count = res.commentCount;
          renderMediaGrid();
          await loadComments(itemId);
          showToast('Komen dipadam.', 'info');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    listEl.innerHTML = `<p style="color:#fda4af">${escapeHtml(err.message)}</p>`;
  }
}

// ---------------- AUDIO ENGINE & VISUALIZER ----------------

const audioEl = el('globalAudio');
let audioCtx = null;
let analyser = null;
let dataArray = null;

function ensureAudioVisualizerConnected() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return;
  }
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    audioCtx = new AudioContextClass();
    const src = audioCtx.createMediaElementSource(audioEl);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 64;
    src.connect(analyser);
    analyser.connect(audioCtx.destination);
    dataArray = new Uint8Array(analyser.frequencyBinCount);
  } catch {
    // Fallback animation still runs cleanly on canvas
  }
}

function getAudioItems() {
  return state.items.filter((i) => i.type === 'audio');
}

function syncSpotlightCard() {
  const audios = getAudioItems();
  const track = audios.find((t) => t.id === state.playingTrackId) || audios[0];
  if (!track) return;
  el('spotlightCover').src = track.cover_url || '/uploads/images/senja-nusantara.svg';
  el('spotlightCategory').textContent = track.category;
  el('spotlightTitle').textContent = track.title;
  const idx = audios.findIndex((t) => t.id === track.id) + 1;
  el('spotlightTrackCounter').textContent = `TRACK ${String(idx).padStart(2, '0')}`;
  el('spotlightPlayToggle').textContent =
    state.playingTrackId === track.id && state.isPlaying ? '⏸ Jeda' : '▶ Main';
}

function syncDockMeta() {
  const track = state.items.find((i) => i.id === state.playingTrackId);
  if (!track) return;
  el('dockCover').src = track.cover_url || '/uploads/images/alunan-harmoni.svg';
  el('dockTitle').textContent = track.title;
  el('dockArtist').textContent = `${track.creator_name} • ${track.category}`;
  el('dockLikeBtn').innerHTML = `${track.liked ? '❤️' : '🤍'} <span id="dockLikeCount">${track.like_count || 0}</span>`;
  el('dockVinyl').classList.toggle('spinning', state.isPlaying);
  el('dockEq').classList.toggle('playing', state.isPlaying);
  el('playPauseBtn').textContent = state.isPlaying ? '⏸' : '▶';
  syncSpotlightCard();
}

function playAudioTrack(itemId) {
  const track = state.items.find((i) => i.id === itemId && i.type === 'audio');
  if (!track) return;

  ensureAudioVisualizerConnected();

  if (state.playingTrackId === itemId) {
    if (audioEl.paused) {
      audioEl.play().catch(() => {});
    } else {
      audioEl.pause();
    }
    return;
  }

  state.playingTrackId = itemId;
  audioEl.src = track.file_url;
  audioEl.volume = Number(el('volumeBar').value || 0.85);
  audioEl.play().catch((err) => showToast(`Tidak dapat memainkan audio: ${err.message}`, 'error'));
  el('audioDock').classList.remove('hidden');

  api(`/api/items/${track.id}/view`, { method: 'POST' })
    .then((d) => {
      track.views = d.views;
    })
    .catch(() => {});
  syncDockMeta();
}

function stepTrack(delta) {
  const audios = getAudioItems();
  if (!audios.length) return;
  const idx = audios.findIndex((t) => t.id === state.playingTrackId);
  const nextIdx = idx === -1 ? 0 : (idx + delta + audios.length) % audios.length;
  playAudioTrack(audios[nextIdx].id);
}

audioEl.addEventListener('play', () => {
  state.isPlaying = true;
  syncDockMeta();
  renderMediaGrid();
});

audioEl.addEventListener('pause', () => {
  state.isPlaying = false;
  syncDockMeta();
  renderMediaGrid();
});

audioEl.addEventListener('timeupdate', () => {
  const dur = audioEl.duration || 0;
  const cur = audioEl.currentTime || 0;
  el('currentTimeEl').textContent = formatDuration(cur);
  el('durationTimeEl').textContent = formatDuration(dur);
  el('seekBar').value = dur ? (cur / dur) * 100 : 0;
});

audioEl.addEventListener('ended', () => {
  if (state.isLooping) {
    audioEl.currentTime = 0;
    audioEl.play();
  } else {
    stepTrack(1);
  }
});

// Canvas Visualizer Loop
function drawVisualizer() {
  const canvas = el('heroVisualizer');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const bars = 32;
    const barW = (w - (bars - 1) * 4) / bars;
    const now = performance.now() * 0.004;

    if (analyser && dataArray && state.isPlaying) {
      analyser.getByteFrequencyData(dataArray);
    }

    for (let i = 0; i < bars; i++) {
      let val;
      if (analyser && dataArray && state.isPlaying) {
        val = (dataArray[i % dataArray.length] || 18) / 255;
      } else if (state.isPlaying) {
        val = 0.28 + 0.55 * Math.abs(Math.sin(now * 1.4 + i * 0.42));
      } else {
        val = 0.14 + 0.18 * Math.abs(Math.sin(now * 0.65 + i * 0.35));
      }
      const barH = Math.max(6, val * (h - 14));
      const x = i * (barW + 4);
      const y = h - barH - 4;
      const grad = ctx.createLinearGradient(0, y, 0, h);
      grad.addColorStop(0, '#f59e0b');
      grad.addColorStop(0.55, '#ec4899');
      grad.addColorStop(1, '#10b981');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, y, barW, barH, 4);
      ctx.fill();
    }
  }
  requestAnimationFrame(drawVisualizer);
}

// ---------------- AUTH MODAL ----------------

function openAuthModal(mode = 'login') {
  el('authModal').classList.remove('hidden');
  el('loginError').classList.add('hidden');
  el('registerError').classList.add('hidden');
  setAuthMode(mode);
}

function setAuthMode(mode) {
  const isLogin = mode === 'login';
  el('tabLoginBtn').classList.toggle('active', isLogin);
  el('tabRegisterBtn').classList.toggle('active', !isLogin);
  el('loginForm').classList.toggle('hidden', !isLogin);
  el('registerForm').classList.toggle('hidden', isLogin);
}

// ---------------- ADMIN STUDIO ----------------

async function loadAdminOverview() {
  if (state.user?.role !== 'admin') return;
  try {
    const data = await api('/api/admin/overview');
    state.adminOverview = data;

    el('kpiItems').textContent = state.items.length;
    el('kpiUsers').textContent = data.users.length;
    el('kpiSubs').textContent = data.users.filter((u) => u.is_subscribed).length;
    el('kpiViews').textContent = data.totalViews;
    el('kpiComments').textContent = data.recentComments.length;

    renderAdminManageTable();
    renderAdminUsersTable(data.users);
    renderAdminCommentsList(data.recentComments);

    const s = data.settings || {};
    el('setStudioName').value = s.studio_name || '';
    el('setCreatorName').value = s.creator_name || '';
    el('setCreatorBadge').value = s.creator_badge || '';
    el('setTagline').value = s.studio_tagline || '';
    el('setAnnouncement').value = s.announcement || '';
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderAdminManageTable() {
  const q = (el('adminManageSearch').value || '').trim().toLowerCase();
  const filtered = state.items.filter(
    (i) => !q || i.title.toLowerCase().includes(q) || i.category.toLowerCase().includes(q)
  );
  el('manageCount').textContent = filtered.length;

  el('adminItemsTbody').innerHTML = filtered
    .map(
      (item) => `
      <tr>
        <td>
          <div class="table-item-cell">
            <img class="table-thumb" src="${escapeHtml(item.cover_url || item.file_url)}" alt="" />
            <div>
              <strong>${escapeHtml(item.title)}</strong><br />
              <small style="color:var(--text-dim)">${escapeHtml(item.creator_name)}</small>
            </div>
          </div>
        </td>
        <td><span class="cat-pill">${escapeHtml(item.type.toUpperCase())}</span></td>
        <td>${escapeHtml(item.category)}</td>
        <td>👁 ${item.views} • ❤️ ${item.like_count} • 💬 ${item.comment_count}</td>
        <td>${item.featured ? '⭐ Ya' : '—'}</td>
        <td>
          <div style="display:flex;gap:6px">
            <button type="button" class="btn btn-glass btn-sm" data-edit-item="${item.id}">Edit</button>
            <button type="button" class="btn btn-danger btn-sm" data-del-item="${item.id}">Padam</button>
          </div>
        </td>
      </tr>
    `
    )
    .join('');

  el('adminItemsTbody').querySelectorAll('[data-edit-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.items.find((i) => i.id === Number(btn.dataset.editItem));
      if (!item) return;
      el('editItemId').value = item.id;
      el('editItemTitle').value = item.title;
      el('editItemCategory').value = item.category;
      el('editItemDesc').value = item.description || '';
      el('editItemFeatured').checked = Boolean(item.featured);
      el('editItemModal').classList.remove('hidden');
    });
  });

  el('adminItemsTbody').querySelectorAll('[data-del-item]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.delItem);
      if (!confirm('Padam karya ini secara kekal?')) return;
      try {
        await api(`/api/admin/items/${id}`, { method: 'DELETE' });
        showToast('Karya berjaya dipadam.', 'success');
        await loadBootstrap();
        await loadAdminOverview();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function renderAdminUsersTable(users) {
  el('adminUsersTbody').innerHTML = users
    .map(
      (u) => `
      <tr>
        <td>
          <strong>${escapeHtml(u.display_name)}</strong><br />
          <small style="color:var(--text-dim)">@${escapeHtml(u.username)}</small>
        </td>
        <td>${escapeHtml(u.email)}</td>
        <td>${u.role === 'admin' ? '<span class="role-tag">ADMIN</span>' : 'Ahli'}</td>
        <td>${u.is_subscribed ? '🔔 Subscribed' : '—'}</td>
        <td>❤️ ${u.total_likes} • 💬 ${u.total_comments}</td>
        <td>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn btn-glass btn-sm" data-toggle-role="${u.id}" data-next-role="${
              u.role === 'admin' ? 'user' : 'admin'
            }">
              ${u.role === 'admin' ? 'Turun ke Ahli' : 'Jadikan Admin'}
            </button>
            ${
              u.id !== state.user.id
                ? `<button type="button" class="btn btn-danger btn-sm" data-del-user="${u.id}">Buang</button>`
                : ''
            }
          </div>
        </td>
      </tr>
    `
    )
    .join('');

  el('adminUsersTbody').querySelectorAll('[data-toggle-role]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/admin/users/${btn.dataset.toggleRole}/role`, {
          method: 'PATCH',
          body: { role: btn.dataset.nextRole },
        });
        showToast('Peranan pengguna dikemaskini.', 'success');
        await loadAdminOverview();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  el('adminUsersTbody').querySelectorAll('[data-del-user]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Padam pengguna ini?')) return;
      try {
        await api(`/api/admin/users/${btn.dataset.delUser}`, { method: 'DELETE' });
        showToast('Pengguna dipadam.', 'info');
        await loadAdminOverview();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function renderAdminCommentsList(comments) {
  const container = el('adminCommentsList');
  if (!comments.length) {
    container.innerHTML = '<p style="color:var(--text-dim)">Tiada komen buat masa ini.</p>';
    return;
  }
  container.innerHTML = comments
    .map(
      (c) => `
      <div class="comment-item">
        <div class="comment-head">
          <div>
            <strong>${escapeHtml(c.display_name)}</strong>
            <span style="color:var(--text-dim)">(@${escapeHtml(c.username)})</span>
            pada <em>${escapeHtml(c.item_title)}</em>
          </div>
          <button type="button" class="btn btn-danger btn-sm" data-admin-del-comment="${c.id}">Padam</button>
        </div>
        <p class="comment-body">${escapeHtml(c.content)}</p>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-admin-del-comment]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/comments/${btn.dataset.adminDelComment}`, { method: 'DELETE' });
        showToast('Komen dipadam oleh Admin.', 'success');
        await loadBootstrap();
        await loadAdminOverview();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

// ---------------- WIRE UP DOM EVENTS ----------------

function bindEvents() {
  // Top nav pills
  document.querySelectorAll('.nav-pill').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Hero quick buttons
  el('heroPlayBtn').addEventListener('click', () => {
    const firstAudio = getAudioItems()[0];
    if (firstAudio) playAudioTrack(firstAudio.id);
  });
  el('heroExploreBtn').addEventListener('click', () => {
    switchTab('image');
    el('exploreSection').scrollIntoView({ behavior: 'smooth' });
  });
  el('heroPdfBtn').addEventListener('click', () => {
    switchTab('pdf');
    el('exploreSection').scrollIntoView({ behavior: 'smooth' });
  });
  el('spotlightPlayToggle').addEventListener('click', () => {
    const audios = getAudioItems();
    const target = audios.find((t) => t.id === state.playingTrackId) || audios[0];
    if (target) playAudioTrack(target.id);
  });

  // Search & Sort
  el('searchInput').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderMediaGrid();
  });
  el('sortSelect').addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderMediaGrid();
  });

  // Subscribe buttons
  el('headerSubscribeBtn').addEventListener('click', toggleSubscribe);
  el('bannerSubscribeBtn').addEventListener('click', toggleSubscribe);
  el('detailSubBtn').addEventListener('click', toggleSubscribe);

  // Auth triggers
  el('openLoginBtn').addEventListener('click', () => openAuthModal('login'));
  el('openRegisterBtn').addEventListener('click', () => openAuthModal('register'));
  el('closeAuthModal').addEventListener('click', () => el('authModal').classList.add('hidden'));
  el('tabLoginBtn').addEventListener('click', () => setAuthMode('login'));
  el('tabRegisterBtn').addEventListener('click', () => setAuthMode('register'));

  el('fillAdminBtn').addEventListener('click', () => {
    el('loginIdentifier').value = 'admin';
    el('loginPassword').value = 'admin123';
  });
  el('fillUserBtn').addEventListener('click', () => {
    el('loginIdentifier').value = 'aina';
    el('loginPassword').value = 'user123';
  });

  el('userChipBtn').addEventListener('click', () => {
    if (state.user?.role === 'admin') {
      switchTab('admin');
    } else {
      showToast(`Log masuk sebagai ${state.user.display_name} (@${state.user.username})`, 'info');
    }
  });

  el('logoutBtn').addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    showToast('Anda telah log keluar.', 'info');
    await loadBootstrap();
  });

  el('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = el('loginError');
    errEl.classList.add('hidden');
    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: {
          identifier: el('loginIdentifier').value,
          password: el('loginPassword').value,
        },
      });
      el('authModal').classList.add('hidden');
      showToast(`Selamat kembali, ${data.user.display_name}!`, 'success');
      await loadBootstrap();
      if (data.user.role === 'admin') {
        showToast('Mod Admin aktif — klik "⚡ Admin Studio" di atas untuk mengurus platform!', 'info');
      }
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  el('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = el('registerError');
    errEl.classList.add('hidden');
    try {
      const data = await api('/api/auth/register', {
        method: 'POST',
        body: {
          username: el('regUsername').value,
          displayName: el('regDisplayName').value,
          email: el('regEmail').value,
          password: el('regPassword').value,
          bio: el('regBio').value,
        },
      });
      el('authModal').classList.add('hidden');
      showToast(`Akaun ${data.user.display_name} berjaya didaftarkan!`, 'success');
      await loadBootstrap();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // Detail modal
  el('closeDetailModal').addEventListener('click', () => el('detailModal').classList.add('hidden'));
  el('detailLikeBtn').addEventListener('click', () => {
    if (state.currentDetailItem) toggleLike(state.currentDetailItem.id);
  });

  el('commentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.user) {
      showToast('Sila daftar atau log masuk untuk menghantar komen.', 'info');
      openAuthModal('login');
      return;
    }
    const item = state.currentDetailItem;
    if (!item) return;
    const content = el('commentInput').value.trim();
    if (!content) return;
    try {
      const res = await api(`/api/items/${item.id}/comments`, {
        method: 'POST',
        body: { content },
      });
      el('commentInput').value = '';
      item.comment_count = res.commentCount;
      renderMediaGrid();
      await loadComments(item.id);
      showToast('💬 Komen anda berjaya dihantar!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Audio Dock controls
  el('playPauseBtn').addEventListener('click', () => {
    if (!state.playingTrackId) {
      const first = getAudioItems()[0];
      if (first) playAudioTrack(first.id);
      return;
    }
    if (audioEl.paused) audioEl.play();
    else audioEl.pause();
  });
  el('prevTrackBtn').addEventListener('click', () => stepTrack(-1));
  el('nextTrackBtn').addEventListener('click', () => stepTrack(1));
  el('loopBtn').addEventListener('click', () => {
    state.isLooping = !state.isLooping;
    el('loopBtn').classList.toggle('active', state.isLooping);
  });
  el('seekBar').addEventListener('input', (e) => {
    if (audioEl.duration) {
      audioEl.currentTime = (Number(e.target.value) / 100) * audioEl.duration;
    }
  });
  el('volumeBar').addEventListener('input', (e) => {
    audioEl.volume = Number(e.target.value);
  });
  el('dockLikeBtn').addEventListener('click', () => {
    if (state.playingTrackId) toggleLike(state.playingTrackId);
  });
  el('dockCommentBtn').addEventListener('click', () => {
    if (state.playingTrackId) openDetailModal(state.playingTrackId, true);
  });

  // Admin sub-tabs & actions
  el('exitAdminBtn').addEventListener('click', () => switchTab('all'));
  document.querySelectorAll('[data-admin-pane]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-admin-pane]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const target = btn.dataset.adminPane;
      ['Upload', 'Manage', 'Users', 'Comments', 'Settings'].forEach((name) => {
        el(`adminPane${name}`).classList.toggle('hidden', name.toLowerCase() !== target);
      });
    });
  });

  el('uploadType').addEventListener('change', (e) => {
    const t = e.target.value;
    const acceptMap = {
      image: 'image/*',
      audio: 'audio/*,.mp3,.wav,.ogg,.m4a',
      pdf: '.pdf,application/pdf',
    };
    el('uploadFile').accept = acceptMap[t] || '*/*';
    el('coverUploadGroup').classList.toggle('hidden', t === 'image');
    el('durationGroup').classList.toggle('hidden', t !== 'audio');
    el('pagesGroup').classList.toggle('hidden', t !== 'pdf');
  });
  el('uploadType').dispatchEvent(new Event('change'));

  el('uploadFile').addEventListener('change', (e) => {
    const f = e.target.files[0];
    el('uploadFileLabel').textContent = f ? `✅ Dipilih: ${f.name} (${formatBytes(f.size)})` : '📁 Klik atau seret fail di sini';
  });
  el('uploadCover').addEventListener('change', (e) => {
    const f = e.target.files[0];
    el('uploadCoverLabel').textContent = f ? `✅ Kulit: ${f.name}` : '🖼️ Muat naik gambar kulit (pilihan)';
  });

  el('uploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = el('uploadSubmitBtn');
    btn.disabled = true;
    btn.textContent = '⏳ Sedang Memuat Naik...';
    try {
      const fd = new FormData(e.target);
      fd.set('featured', el('uploadFeatured').checked ? '1' : '0');
      await api('/api/admin/items', { method: 'POST', body: fd });
      e.target.reset();
      el('uploadFileLabel').textContent = '📁 Klik atau seret fail gambar/audio/PDF di sini';
      el('uploadCoverLabel').textContent = '🖼️ Muat naik gambar kulit (pilihan)';
      el('uploadType').dispatchEvent(new Event('change'));
      showToast('🚀 Karya baharu berjaya diterbitkan!', 'success');
      await loadBootstrap();
      await loadAdminOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '🚀 Terbitkan Karya Sekarang';
    }
  });

  el('adminManageSearch').addEventListener('input', renderAdminManageTable);

  el('closeEditItemModal').addEventListener('click', () => el('editItemModal').classList.add('hidden'));
  el('editItemForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = el('editItemId').value;
    try {
      await api(`/api/admin/items/${id}`, {
        method: 'PATCH',
        body: {
          title: el('editItemTitle').value,
          category: el('editItemCategory').value,
          description: el('editItemDesc').value,
          featured: el('editItemFeatured').checked,
        },
      });
      el('editItemModal').classList.add('hidden');
      showToast('Karya berjaya dikemaskini!', 'success');
      await loadBootstrap();
      await loadAdminOverview();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  el('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/admin/settings', {
        method: 'PATCH',
        body: {
          studio_name: el('setStudioName').value,
          creator_name: el('setCreatorName').value,
          creator_badge: el('setCreatorBadge').value,
          studio_tagline: el('setTagline').value,
          announcement: el('setAnnouncement').value,
        },
      });
      state.settings = res.settings;
      applySettingsUI();
      showToast('💾 Tetapan platform disimpan!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Close modals on backdrop click or Escape
  ['detailModal', 'authModal', 'editItemModal'].forEach((id) => {
    el(id).addEventListener('click', (e) => {
      if (e.target.id === id) el(id).classList.add('hidden');
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      ['detailModal', 'authModal', 'editItemModal'].forEach((id) => el(id).classList.add('hidden'));
    }
  });
}

// ---------------- SNOWFALL EFFECT ----------------

function initSnowfall() {
  const canvas = el('snowCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w = (canvas.width = window.innerWidth);
  let h = (canvas.height = window.innerHeight);

  window.addEventListener('resize', () => {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  });

  const count = Math.min(110, Math.max(45, Math.floor(w / 14)));
  const flakes = Array.from({ length: count }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: 1.2 + Math.random() * 3.2,
    vy: 0.45 + Math.random() * 1.15,
    vx: (Math.random() - 0.5) * 0.45,
    alpha: 0.35 + Math.random() * 0.6,
    phase: Math.random() * Math.PI * 2,
  }));

  function tickSnow() {
    ctx.clearRect(0, 0, w, h);
    for (const f of flakes) {
      f.phase += 0.015;
      f.y += f.vy;
      f.x += f.vx + Math.sin(f.phase) * 0.35;
      if (f.y > h + 8) {
        f.y = -8;
        f.x = Math.random() * w;
      }
      if (f.x > w + 8) f.x = -8;
      if (f.x < -8) f.x = w + 8;

      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(224, 242, 254, ${f.alpha})`;
      ctx.fill();
    }
    requestAnimationFrame(tickSnow);
  }
  tickSnow();
}

// ---------------- INTRO AUTOPLAY (/intro.mp3) ----------------

function initIntroAutoplay() {
  const intro = new Audio('/intro.mp3');
  intro.loop = true;
  intro.volume = 0.45;

  const tryPlay = () => {
    intro.play().catch(() => {
      const unlock = () => {
        if (!state.isPlaying) {
          intro.play().catch(() => {});
        }
        document.removeEventListener('pointerdown', unlock);
      };
      document.addEventListener('pointerdown', unlock, { once: true });
    });
  };

  // Pause intro music automatically if user plays a soundtrack from the dock
  audioEl.addEventListener('play', () => {
    if (!intro.paused) intro.pause();
  });

  tryPlay();
}

// ---------------- INIT ----------------

bindEvents();
drawVisualizer();
initSnowfall();
initIntroAutoplay();
loadBootstrap().catch((err) => {
  showToast(`Gagal memuatkan platform: ${err.message}`, 'error');
});
