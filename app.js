(function () {
  'use strict';

  const STORAGE_ITEMS_KEY = 'media_collection_demo_items_v1';
  const STORAGE_SHARE_KEY = 'media_collection_demo_share_v1';

  const TYPE_LABELS = {
    movie: 'Фильм',
    series: 'Сериал',
    cartoon: 'Мультфильм'
  };

  const STATUS_LABELS = {
    watched: 'Просмотрено',
    watching: 'Смотрю',
    planned: 'В планах',
    dropped: 'Брошено'
  };

  const AI_PROMPT_TEMPLATE = `Сформируй JSON-массив для моей личной коллекции фильмов, сериалов и мультфильмов.
Верни ТОЛЬКО валидный JSON (без пояснений и лишнего текста) по следующей схеме для каждого элемента:

{
  "title": "Название на русском",
  "original_title": "Английское или оригинальное название (например: Squid Game, Death Note)",
  "type": "movie | series | cartoon",
  "year": 2024,
  "country": "Страна производства (например: Южная Корея, Китай, Япония, США)",
  "genres": ["Жанр 1", "Жанр 2"],
  "status": "watched | watching | planned | dropped",
  "rating": 8,
  "poster_url": "",
  "summary": "Краткое интересное описание сюжета без спойлеров (2-4 предложения)",
  "comment": ""
}

Правила:
- "original_title": английское или международное название — нужно, чтобы сайт сам автоматически нашёл обложку.
- "type": строго "movie" (фильм), "series" (сериал) или "cartoon" (мультфильм/аниме).
- "status": "watched" (просмотрено), "watching" (смотрю), "planned" (в планах) или "dropped" (брошено). По умолчанию "watched".
- "rating": целое число от 1 до 10 или null, если ещё не оценено.
- "poster_url": оставь пустую строку "" — обложка подтянется автоматически (если знаешь 100% рабочую прямую ссылку, можно указать).

Вот список того, что нужно добавить:
[НАПИШИТЕ СЮДА НАЗВАНИЯ]`;

  const state = {
    isDemo: false,
    isGuest: false,
    guestToken: null,
    demoGuestPreview: false,
    supabase: null,
    user: null,
    items: [],
    shareSettings: null,
    filters: {
      type: 'all',
      status: 'all',
      genre: 'all',
      country: 'all',
      search: '',
      sort: 'title'
    },
    selectedId: null,
    showcaseScrollY: 0,
    pendingCoverFile: null
  };

  const els = {};

  function cacheElements() {
    const ids = [
      'auth-view', 'auth-form', 'auth-email', 'auth-password', 'auth-error', 'auth-submit',
      'guest-error-view', 'app-shell', 'brand-link', 'mode-badge', 'demo-banner',
      'search-input', 'btn-demo-guest', 'btn-open-import', 'btn-open-share', 'btn-logout',
      'showcase-view', 'type-filters', 'status-filters', 'genre-select', 'country-select', 'sort-select', 'items-count',
      'poster-grid', 'empty-state', 'empty-title', 'empty-text', 'btn-empty-import', 'btn-reset-filters',
      'detail-view', 'btn-back', 'btn-edit-details', 'btn-delete-item',
      'detail-poster-frame', 'btn-change-cover', 'detail-type', 'detail-year', 'detail-country', 'detail-genres',
      'detail-title', 'detail-status-pills', 'detail-rating-value', 'detail-rating-buttons',
      'detail-summary', 'comment-saved-state', 'comment-owner-box', 'detail-comment-input',
      'btn-save-comment', 'comment-guest-box', 'detail-comment-readonly',
      'modal-import', 'btn-copy-prompt', 'import-json-input', 'import-preview-info',
      'import-error', 'btn-submit-import',
      'modal-share', 'share-enabled-toggle', 'share-url-input', 'btn-copy-share',
      'btn-rotate-share', 'btn-preview-share',
      'modal-cover', 'cover-url-input', 'btn-auto-cover', 'cover-file-input', 'cover-file-hint',
      'btn-clear-cover', 'btn-save-cover',
      'modal-edit', 'edit-item-form', 'edit-title', 'edit-type', 'edit-year', 'edit-country',
      'edit-genres', 'edit-summary',
      'toast-container'
    ];
    for (const id of ids) {
      els[id] = document.getElementById(id);
    }
  }

  /* ---------- Helpers ---------- */
  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
  }

  function generateToken() {
    const bytes = new Uint8Array(12);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  }

  function showToast(message, isError) {
    const toast = document.createElement('div');
    toast.className = 'toast' + (isError ? ' toast-error' : '');
    toast.textContent = message;
    els['toast-container'].appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3000);
  }

  function pluralizeItems(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return `${count} тайтл`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} тайтла`;
    return `${count} тайтлов`;
  }

  function getShareUrl(token) {
    const url = new URL(window.location.href);
    url.hash = '';
    url.search = '?share=' + encodeURIComponent(token);
    return url.toString();
  }

  function isOwner() {
    return !state.isGuest && !state.demoGuestPreview;
  }

  function createPosterElement(item) {
    const fallback = document.createElement('div');
    fallback.className = 'poster-fallback';

    const typeSpan = document.createElement('span');
    typeSpan.className = 'poster-fallback-type';
    typeSpan.textContent = TYPE_LABELS[item.type] || 'Тайтл';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'poster-fallback-title';
    titleSpan.textContent = item.title;

    fallback.appendChild(typeSpan);
    fallback.appendChild(titleSpan);

    if (!item.poster_url) {
      return fallback;
    }

    const img = document.createElement('img');
    img.className = 'poster-img';
    img.src = item.poster_url;
    img.alt = item.title;
    img.loading = 'lazy';
    img.addEventListener('error', () => {
      if (img.parentNode) {
        img.replaceWith(fallback);
      }
    });
    return img;
  }

  /* ---------- Demo Persistence ---------- */
  function loadDemoData() {
    try {
      const raw = localStorage.getItem(STORAGE_ITEMS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {
      // ignore storage errors
    }
    const seed = Array.isArray(window.DEMO_ITEMS) ? JSON.parse(JSON.stringify(window.DEMO_ITEMS)) : [];
    saveDemoData(seed);
    return seed;
  }

  function saveDemoData(items) {
    try {
      localStorage.setItem(STORAGE_ITEMS_KEY, JSON.stringify(items));
    } catch (_) {
      showToast('Не удалось сохранить в localStorage (возможно, закончилось место)', true);
    }
  }

  function loadDemoShareSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_SHARE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.token) return parsed;
      }
    } catch (_) {
      // ignore
    }
    const initial = { token: generateToken(), enabled: true };
    saveDemoShareSettings(initial);
    return initial;
  }

  function saveDemoShareSettings(settings) {
    try {
      localStorage.setItem(STORAGE_SHARE_KEY, JSON.stringify(settings));
    } catch (_) {
      // ignore
    }
  }

  /* ---------- Supabase API ---------- */
  function hasSupabaseConfig() {
    const cfg = window.APP_CONFIG || {};
    return Boolean(
      cfg.SUPABASE_URL &&
      cfg.SUPABASE_ANON_KEY &&
      cfg.SUPABASE_URL.trim() !== '' &&
      cfg.SUPABASE_ANON_KEY.trim() !== ''
    );
  }

  async function fetchOwnerItems() {
    const { data, error } = await state.supabase
      .from('media_items')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    state.items = data || [];
  }

  async function ensureShareSettings() {
    const { data, error } = await state.supabase
      .from('share_settings')
      .select('*')
      .eq('user_id', state.user.id)
      .maybeSingle();
    if (error) throw error;

    if (data) {
      state.shareSettings = data;
      return;
    }

    const newRow = {
      user_id: state.user.id,
      token: generateToken(),
      enabled: true
    };
    const { data: inserted, error: insertErr } = await state.supabase
      .from('share_settings')
      .insert(newRow)
      .select()
      .single();
    if (insertErr) throw insertErr;
    state.shareSettings = inserted;
  }

  async function fetchGuestItems(token) {
    const { data, error } = await state.supabase.rpc('get_shared_collection', {
      p_token: token
    });
    if (error) throw error;
    if (!data || data.enabled === false) {
      return null;
    }
    return Array.isArray(data.items) ? data.items : [];
  }

  async function persistItemUpdate(id, patch) {
    const nowIso = new Date().toISOString();
    const updatedPatch = Object.assign({}, patch, { updated_at: nowIso });

    if (state.isDemo) {
      const idx = state.items.findIndex((i) => i.id === id);
      if (idx === -1) return null;
      state.items[idx] = Object.assign({}, state.items[idx], updatedPatch);
      saveDemoData(state.items);
      return state.items[idx];
    }

    const { data, error } = await state.supabase
      .from('media_items')
      .update(updatedPatch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;

    const idx = state.items.findIndex((i) => i.id === id);
    if (idx !== -1) state.items[idx] = data;
    return data;
  }

  async function persistItemsInsert(newItems) {
    if (state.isDemo) {
      const now = Date.now();
      const created = newItems.map((item, idx) => ({
        id: generateId(),
        title: item.title,
        type: item.type,
        year: item.year,
        country: item.country || '',
        genres: item.genres,
        status: item.status,
        rating: item.rating,
        poster_url: item.poster_url,
        summary: item.summary,
        comment: item.comment,
        created_at: new Date(now + (newItems.length - idx) * 10).toISOString(),
        updated_at: new Date(now).toISOString()
      }));
      state.items = created.concat(state.items);
      saveDemoData(state.items);
      return created;
    }

    const rows = newItems.map((item) => ({
      user_id: state.user.id,
      title: item.title,
      type: item.type,
      year: item.year,
      country: item.country || '',
      genres: item.genres,
      status: item.status,
      rating: item.rating,
      poster_url: item.poster_url,
      summary: item.summary,
      comment: item.comment
    }));

    const { data, error } = await state.supabase
      .from('media_items')
      .insert(rows)
      .select();
    if (error) throw error;
    state.items = (data || []).concat(state.items);
    return data;
  }

  async function persistItemDelete(id) {
    if (state.isDemo) {
      state.items = state.items.filter((i) => i.id !== id);
      saveDemoData(state.items);
      return;
    }
    const { error } = await state.supabase
      .from('media_items')
      .delete()
      .eq('id', id);
    if (error) throw error;
    state.items = state.items.filter((i) => i.id !== id);
  }

  /* ---------- Image Compression / Upload ---------- */
  function compressImageToDataUrl(file, maxWidth) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Файл не является изображением'));
        img.onload = () => {
          const scale = Math.min(1, maxWidth / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.84));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function uploadCoverFile(itemId, file) {
    if (state.isDemo) {
      return compressImageToDataUrl(file, 600);
    }
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = `${state.user.id}/${itemId}-${Date.now()}.${ext}`;
    const { error } = await state.supabase.storage
      .from('covers')
      .upload(path, file, { upsert: true });
    if (error) throw error;

    const { data } = state.supabase.storage.from('covers').getPublicUrl(path);
    return data.publicUrl;
  }

  /* ---------- Automatic Poster Lookup ---------- */
  async function findPosterAuto(item) {
    try {
      if (!state.isDemo && state.supabase) {
        const { data, error } = await state.supabase.functions.invoke('find-poster', {
          body: {
            title: item.title || '',
            original_title: item.original_title || '',
            year: item.year || null,
            type: item.type || 'series',
            country: item.country || ''
          }
        });
        if (!error && data && data.poster_url) {
          return String(data.poster_url).trim();
        }
        return '';
      }

      const query = String(item.original_title || item.title || '').trim();
      if (!query) return '';
      const resp = await fetch(
        'https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(query)
      );
      if (!resp.ok) return '';
      const results = await resp.json();
      if (Array.isArray(results)) {
        for (const entry of results) {
          const img = entry && entry.show && entry.show.image;
          if (img && (img.original || img.medium)) {
            return String(img.original || img.medium).trim();
          }
        }
      }
    } catch (_) {
      // Ignore lookup errors so import/save never fails
    }
    return '';
  }

  async function fillMissingPosters(items, onProgress) {
    const missingIndices = [];
    for (let i = 0; i < items.length; i++) {
      if (!items[i].poster_url) missingIndices.push(i);
    }
    if (missingIndices.length === 0) {
      return { total: 0, found: 0 };
    }

    let cursor = 0;
    let done = 0;
    let found = 0;
    const total = missingIndices.length;
    const concurrency = Math.min(3, total);

    const worker = async () => {
      while (cursor < total) {
        const idx = missingIndices[cursor++];
        const url = await findPosterAuto(items[idx]);
        if (url) {
          items[idx].poster_url = url;
          found++;
        }
        done++;
        if (typeof onProgress === 'function') {
          onProgress(done, total);
        }
      }
    };

    const workers = [];
    for (let w = 0; w < concurrency; w++) {
      workers.push(worker());
    }
    await Promise.all(workers);

    return { total, found };
  }

  /* ---------- JSON Import Normalization ---------- */
  function normalizeType(raw) {
    const val = String(raw || '').trim().toLowerCase();
    if (['movie', 'film', 'фильм', 'кино'].includes(val)) return 'movie';
    if (['series', 'tv', 'show', 'сериал'].includes(val)) return 'series';
    if (['cartoon', 'animation', 'anime', 'мультфильм', 'мультик', 'анимация', 'аниме'].includes(val)) {
      return 'cartoon';
    }
    return 'movie';
  }

  function normalizeStatus(raw) {
    const val = String(raw || '').trim().toLowerCase();
    if (['watching', 'смотрю', 'в процессе'].includes(val)) return 'watching';
    if (['planned', 'plan', 'в планах', 'запланировано'].includes(val)) return 'planned';
    if (['dropped', 'abandoned', 'брошено', 'брошенное', 'брошеное', 'не досмотрено'].includes(val)) {
      return 'dropped';
    }
    return 'watched';
  }

  function parseImportJson(rawText) {
    let cleaned = String(rawText || '').trim();
    if (!cleaned) {
      throw new Error('Вставьте JSON от нейронки');
    }
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      throw new Error('Некорректный JSON: проверьте скобки и кавычки');
    }

    const list = Array.isArray(parsed) ? parsed : [parsed];
    if (list.length === 0) {
      throw new Error('Список пуст — добавьте хотя бы один фильм или сериал');
    }

    return list.map((raw, index) => {
      if (!raw || typeof raw !== 'object') {
        throw new Error(`Элемент №${index + 1} должен быть объектом JSON`);
      }
      const title = String(raw.title || raw.name || '').trim();
      if (!title) {
        throw new Error(`У элемента №${index + 1} не указано поле "title" (название)`);
      }

      let year = null;
      if (raw.year !== undefined && raw.year !== null && raw.year !== '') {
        const y = parseInt(raw.year, 10);
        if (!Number.isNaN(y) && y >= 1880 && y <= 2100) year = y;
      }

      let genres = [];
      if (Array.isArray(raw.genres)) {
        genres = raw.genres.map((g) => String(g).trim()).filter(Boolean);
      } else if (typeof raw.genres === 'string') {
        genres = raw.genres.split(',').map((g) => g.trim()).filter(Boolean);
      }

      let rating = null;
      if (raw.rating !== undefined && raw.rating !== null && raw.rating !== '') {
        const r = Math.round(Number(raw.rating));
        if (!Number.isNaN(r) && r >= 1 && r <= 10) rating = r;
      }

      return {
        title,
        original_title: String(raw.original_title || raw.english_title || raw.en_title || '').trim(),
        type: normalizeType(raw.type || raw.category),
        year,
        country: String(raw.country || '').trim(),
        genres,
        status: normalizeStatus(raw.status),
        rating,
        poster_url: String(raw.poster_url || raw.poster || raw.cover || '').trim(),
        summary: String(raw.summary || raw.description || '').trim(),
        comment: String(raw.comment || '').trim()
      };
    });
  }

  /* ---------- Filtering & Sorting ---------- */
  function cmpTitle(a, b) {
    return (a.title || '').localeCompare(b.title || '', 'ru', {
      sensitivity: 'base',
      numeric: true
    });
  }

  function renderGenreOptions() {
    const counts = new Map();
    for (const item of state.items) {
      if (!Array.isArray(item.genres)) continue;
      for (const g of item.genres) {
        const name = String(g || '').trim();
        if (!name) continue;
        counts.set(name, (counts.get(name) || 0) + 1);
      }
    }

    const sortedGenres = Array.from(counts.keys()).sort((a, b) =>
      a.localeCompare(b, 'ru', { sensitivity: 'base' })
    );

    const select = els['genre-select'];
    if (!select) return;

    const current = state.filters.genre;
    select.innerHTML = '';

    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'Все жанры';
    select.appendChild(allOpt);

    for (const g of sortedGenres) {
      const opt = document.createElement('option');
      opt.value = g;
      opt.textContent = `${g} (${counts.get(g)})`;
      select.appendChild(opt);
    }

    if (current !== 'all' && counts.has(current)) {
      select.value = current;
    } else {
      state.filters.genre = 'all';
      select.value = 'all';
    }
  }

  function renderCountryOptions() {
    const counts = new Map();
    for (const item of state.items) {
      const name = String(item.country || '').trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) || 0) + 1);
    }

    const sortedCountries = Array.from(counts.keys()).sort((a, b) =>
      a.localeCompare(b, 'ru', { sensitivity: 'base' })
    );

    const select = els['country-select'];
    if (!select) return;

    const current = state.filters.country;
    select.innerHTML = '';

    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'Все страны';
    select.appendChild(allOpt);

    for (const c of sortedCountries) {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = `${c} (${counts.get(c)})`;
      select.appendChild(opt);
    }

    if (current !== 'all' && counts.has(current)) {
      select.value = current;
    } else {
      state.filters.country = 'all';
      select.value = 'all';
    }
  }

  function getFilteredItems() {
    const query = state.filters.search.trim().toLowerCase();
    const list = state.items.filter((item) => {
      if (state.filters.type !== 'all' && item.type !== state.filters.type) return false;
      if (state.filters.status !== 'all' && item.status !== state.filters.status) return false;
      if (state.filters.genre !== 'all') {
        const hasGenre = Array.isArray(item.genres) && item.genres.includes(state.filters.genre);
        if (!hasGenre) return false;
      }
      if (state.filters.country !== 'all') {
        if (String(item.country || '').trim() !== state.filters.country) return false;
      }
      if (query) {
        const titleMatch = (item.title || '').toLowerCase().includes(query);
        const countryMatch = (item.country || '').toLowerCase().includes(query);
        const genresMatch = Array.isArray(item.genres)
          ? item.genres.some((g) => g.toLowerCase().includes(query))
          : false;
        if (!titleMatch && !countryMatch && !genresMatch) return false;
      }
      return true;
    });

    const sortBy = state.filters.sort;
    list.sort((a, b) => {
      if (sortBy === 'genre') {
        const ga = (Array.isArray(a.genres) && a.genres[0]) || 'яяя';
        const gb = (Array.isArray(b.genres) && b.genres[0]) || 'яяя';
        const gCmp = ga.localeCompare(gb, 'ru', { sensitivity: 'base' });
        return gCmp !== 0 ? gCmp : cmpTitle(a, b);
      }
      if (sortBy === 'rating') {
        const diff = (b.rating || 0) - (a.rating || 0);
        return diff !== 0 ? diff : cmpTitle(a, b);
      }
      if (sortBy === 'year') {
        const diff = (b.year || 0) - (a.year || 0);
        return diff !== 0 ? diff : cmpTitle(a, b);
      }
      if (sortBy === 'newest') {
        const diff = new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        return diff !== 0 ? diff : cmpTitle(a, b);
      }
      return cmpTitle(a, b);
    });

    return list;
  }

  /* ---------- Rendering ---------- */
  function updateModeUI() {
    const owner = isOwner();
    document.querySelectorAll('.owner-only').forEach((el) => {
      el.classList.toggle('hidden', !owner);
    });

    els['btn-logout'].classList.toggle('hidden', state.isDemo || state.isGuest);
    els['btn-demo-guest'].classList.toggle('hidden', !state.isDemo);

    const badge = els['mode-badge'];
    const banner = els['demo-banner'];

    if (state.isGuest) {
      badge.textContent = 'Гостевой просмотр';
      badge.classList.remove('hidden');
      banner.innerHTML = '<span>Вы смотрите коллекцию по гостевой ссылке (режим только для чтения).</span>';
      banner.classList.remove('hidden');
    } else if (state.demoGuestPreview) {
      badge.textContent = 'Просмотр как гость';
      badge.classList.remove('hidden');
      els['btn-demo-guest'].textContent = 'Выйти из режима гостя';
      banner.innerHTML = '<span>Предпросмотр гостевого режима: кнопки редактирования скрыты.</span>';
      banner.classList.remove('hidden');
    } else if (state.isDemo) {
      badge.textContent = 'Демо-режим';
      badge.classList.remove('hidden');
      els['btn-demo-guest'].textContent = 'Как гость';
      banner.innerHTML =
        '<span>Локальный демо-режим: данные сохраняются в этом браузере. Для синхронизации между телефоном и компьютером подключите бесплатный Supabase (см. README).</span>';
      banner.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
      banner.classList.add('hidden');
    }
  }

  function renderShowcase() {
    renderGenreOptions();
    renderCountryOptions();
    const items = getFilteredItems();
    const grid = els['poster-grid'];
    grid.innerHTML = '';

    els['items-count'].textContent = pluralizeItems(items.length);

    const hasFilters =
      state.filters.type !== 'all' ||
      state.filters.status !== 'all' ||
      state.filters.genre !== 'all' ||
      state.filters.country !== 'all' ||
      state.filters.search.trim() !== '';

    if (items.length === 0) {
      els['empty-state'].classList.remove('hidden');
      if (state.items.length === 0) {
        els['empty-title'].textContent = 'Коллекция пока пуста';
        els['empty-text'].textContent = isOwner()
          ? 'Нажмите «Импорт», скопируйте промпт для нейронки и добавьте первые фильмы или сериалы.'
          : 'Владелец ещё не добавил сюда тайтлы.';
        els['btn-empty-import'].classList.toggle('hidden', !isOwner());
        els['btn-reset-filters'].classList.add('hidden');
      } else {
        els['empty-title'].textContent = 'Ничего не найдено';
        els['empty-text'].textContent = 'По выбранным фильтрам или запросу совпадений нет.';
        els['btn-empty-import'].classList.add('hidden');
        els['btn-reset-filters'].classList.toggle('hidden', !hasFilters);
      }
      return;
    }

    els['empty-state'].classList.add('hidden');

    const frag = document.createDocumentFragment();
    for (const item of items) {
      const card = document.createElement('article');
      card.className = 'media-card';
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', item.title);

      const openHandler = () => openDetail(item.id);
      card.addEventListener('click', openHandler);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openHandler();
        }
      });

      const posterWrap = document.createElement('div');
      posterWrap.className = 'poster-wrap';
      posterWrap.appendChild(createPosterElement(item));

      if (item.rating) {
        const ratingPill = document.createElement('span');
        ratingPill.className = 'rating-pill';
        ratingPill.innerHTML = `<span class="rating-star">★</span>${item.rating}`;
        posterWrap.appendChild(ratingPill);
      }

      if (item.status && item.status !== 'watched') {
        const statusBadge = document.createElement('span');
        statusBadge.className = 'status-dot-badge';
        statusBadge.textContent = STATUS_LABELS[item.status] || '';
        posterWrap.appendChild(statusBadge);
      }

      const info = document.createElement('div');
      info.className = 'card-info';

      const titleEl = document.createElement('h3');
      titleEl.className = 'card-title';
      titleEl.textContent = item.title;

      const metaParts = [];
      if (item.year) metaParts.push(item.year);
      if (item.country) metaParts.push(item.country);
      if (Array.isArray(item.genres) && item.genres.length > 0) {
        metaParts.push(item.genres.slice(0, 2).join(', '));
      } else {
        metaParts.push(TYPE_LABELS[item.type] || '');
      }

      const subEl = document.createElement('p');
      subEl.className = 'card-sub';
      subEl.textContent = metaParts.filter(Boolean).join(' • ');

      info.appendChild(titleEl);
      info.appendChild(subEl);

      card.appendChild(posterWrap);
      card.appendChild(info);
      frag.appendChild(card);
    }

    grid.appendChild(frag);
  }

  function renderDetail(item) {
    if (!item) {
      closeDetail();
      return;
    }

    const owner = isOwner();

    els['detail-poster-frame'].innerHTML = '';
    els['detail-poster-frame'].appendChild(createPosterElement(item));

    els['detail-type'].textContent = TYPE_LABELS[item.type] || 'Тайтл';
    if (item.year) {
      els['detail-year'].textContent = item.year;
      els['detail-year'].classList.remove('hidden');
    } else {
      els['detail-year'].classList.add('hidden');
    }

    if (item.country) {
      els['detail-country'].textContent = item.country;
      els['detail-country'].classList.remove('hidden');
    } else {
      els['detail-country'].classList.add('hidden');
    }

    els['detail-genres'].textContent = Array.isArray(item.genres) ? item.genres.join(' · ') : '';
    els['detail-title'].textContent = item.title;
    els['detail-summary'].textContent = item.summary || 'Краткое содержание пока не добавлено.';

    // Status pills
    const statusBox = els['detail-status-pills'];
    statusBox.innerHTML = '';
    Object.entries(STATUS_LABELS).forEach(([key, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill pill-subtle' + (item.status === key ? ' active' : '');
      btn.textContent = label;
      btn.disabled = !owner;
      if (owner) {
        btn.addEventListener('click', async () => {
          try {
            const updated = await persistItemUpdate(item.id, { status: key });
            renderDetail(updated);
            renderShowcase();
            showToast('Статус обновлён');
          } catch (err) {
            showToast(err.message || 'Ошибка сохранения', true);
          }
        });
      }
      statusBox.appendChild(btn);
    });

    // Rating buttons 1..10
    els['detail-rating-value'].textContent = item.rating ? `${item.rating} / 10` : 'не оценено';
    const ratingBox = els['detail-rating-buttons'];
    ratingBox.innerHTML = '';
    for (let i = 1; i <= 10; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rate-btn' + (item.rating === i ? ' active' : '');
      btn.textContent = String(i);
      btn.disabled = !owner;
      if (owner) {
        btn.addEventListener('click', async () => {
          const nextRating = item.rating === i ? null : i;
          try {
            const updated = await persistItemUpdate(item.id, { rating: nextRating });
            renderDetail(updated);
            renderShowcase();
            showToast(nextRating ? `Оценка: ${nextRating}/10` : 'Оценка снята');
          } catch (err) {
            showToast(err.message || 'Ошибка сохранения', true);
          }
        });
      }
      ratingBox.appendChild(btn);
    }

    // Comment
    els['comment-saved-state'].classList.add('hidden');
    if (owner) {
      els['comment-owner-box'].classList.remove('hidden');
      els['comment-guest-box'].classList.add('hidden');
      els['detail-comment-input'].value = item.comment || '';
    } else {
      els['comment-owner-box'].classList.add('hidden');
      els['comment-guest-box'].classList.remove('hidden');
      els['detail-comment-readonly'].textContent = item.comment
        ? item.comment
        : 'Комментарий пока не оставлен.';
    }
  }

  /* ---------- Navigation ---------- */
  function openDetail(id, skipHash) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    if (state.selectedId === null) {
      state.showcaseScrollY = window.scrollY || document.documentElement.scrollTop || 0;
    }
    state.selectedId = id;
    els['showcase-view'].classList.add('hidden');
    els['detail-view'].classList.remove('hidden');
    renderDetail(item);
    if (!skipHash) {
      window.location.hash = 'item=' + encodeURIComponent(id);
    }
    window.scrollTo(0, 0);
  }

  function closeDetail(skipHash, options) {
    const wasOpen = state.selectedId !== null;
    const shouldRestore = !options || options.restoreScroll !== false;
    state.selectedId = null;
    els['detail-view'].classList.add('hidden');
    els['showcase-view'].classList.remove('hidden');
    if (!skipHash && window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    if (wasOpen) {
      if (shouldRestore) {
        const targetY = state.showcaseScrollY || 0;
        requestAnimationFrame(() => {
          window.scrollTo(0, targetY);
          setTimeout(() => {
            if (state.selectedId === null && Math.abs((window.scrollY || 0) - targetY) > 4) {
              window.scrollTo(0, targetY);
            }
          }, 60);
        });
      } else {
        window.scrollTo(0, 0);
      }
    }
  }

  function syncRouteFromHash() {
    const hash = window.location.hash || '';
    if (hash.startsWith('#item=')) {
      const id = decodeURIComponent(hash.slice('#item='.length));
      const exists = state.items.some((i) => i.id === id);
      if (exists) {
        openDetail(id, true);
        return;
      }
    }
    closeDetail(true);
  }

  /* ---------- Modals ---------- */
  function openModal(id) {
    els[id].classList.remove('hidden');
  }

  function closeModal(id) {
    els[id].classList.add('hidden');
  }

  /* ---------- Event Wiring ---------- */
  function bindEvents() {
    // Auth form
    els['auth-form'].addEventListener('submit', async (e) => {
      e.preventDefault();
      els['auth-error'].classList.add('hidden');
      els['auth-submit'].disabled = true;
      els['auth-submit'].textContent = 'Вход...';
      try {
        const { data, error } = await state.supabase.auth.signInWithPassword({
          email: els['auth-email'].value.trim(),
          password: els['auth-password'].value
        });
        if (error) throw error;
        state.user = data.user;
        await enterOwnerSupabaseApp();
      } catch (err) {
        els['auth-error'].textContent = err.message || 'Неверный email или пароль';
        els['auth-error'].classList.remove('hidden');
      } finally {
        els['auth-submit'].disabled = false;
        els['auth-submit'].textContent = 'Войти';
      }
    });

    // Logout
    els['btn-logout'].addEventListener('click', async () => {
      if (state.supabase) {
        await state.supabase.auth.signOut();
      }
      window.location.reload();
    });

    // Demo guest preview toggle
    els['btn-demo-guest'].addEventListener('click', () => {
      state.demoGuestPreview = !state.demoGuestPreview;
      updateModeUI();
      renderShowcase();
      if (state.selectedId) {
        const item = state.items.find((i) => i.id === state.selectedId);
        renderDetail(item);
      }
    });

    // Brand link -> back to showcase
    els['brand-link'].addEventListener('click', (e) => {
      e.preventDefault();
      closeDetail(false, { restoreScroll: false });
    });

    // Search
    els['search-input'].addEventListener('input', (e) => {
      state.filters.search = e.target.value;
      if (state.selectedId) closeDetail(false, { restoreScroll: false });
      renderShowcase();
    });

    // Type filter pills
    els['type-filters'].addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-type]');
      if (!btn) return;
      state.filters.type = btn.dataset.type;
      els['type-filters'].querySelectorAll('.pill').forEach((p) => {
        p.classList.toggle('active', p === btn);
      });
      renderShowcase();
    });

    // Status filter pills
    els['status-filters'].addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-status]');
      if (!btn) return;
      state.filters.status = btn.dataset.status;
      els['status-filters'].querySelectorAll('.pill').forEach((p) => {
        p.classList.toggle('active', p === btn);
      });
      renderShowcase();
    });

    // Genre filter
    els['genre-select'].addEventListener('change', (e) => {
      state.filters.genre = e.target.value;
      renderShowcase();
    });

    // Country filter
    els['country-select'].addEventListener('change', (e) => {
      state.filters.country = e.target.value;
      renderShowcase();
    });

    // Sort
    els['sort-select'].addEventListener('change', (e) => {
      state.filters.sort = e.target.value;
      renderShowcase();
    });

    // Reset filters
    els['btn-reset-filters'].addEventListener('click', () => {
      state.filters.type = 'all';
      state.filters.status = 'all';
      state.filters.genre = 'all';
      state.filters.country = 'all';
      state.filters.search = '';
      els['search-input'].value = '';
      els['genre-select'].value = 'all';
      els['country-select'].value = 'all';
      els['type-filters'].querySelectorAll('.pill').forEach((p) => {
        p.classList.toggle('active', p.dataset.type === 'all');
      });
      els['status-filters'].querySelectorAll('.pill').forEach((p) => {
        p.classList.toggle('active', p.dataset.status === 'all');
      });
      renderShowcase();
    });

    // Detail navigation
    els['btn-back'].addEventListener('click', () => closeDetail());

    // Save comment
    els['btn-save-comment'].addEventListener('click', async () => {
      const item = state.items.find((i) => i.id === state.selectedId);
      if (!item) return;
      const comment = els['detail-comment-input'].value.trim();
      els['btn-save-comment'].disabled = true;
      try {
        await persistItemUpdate(item.id, { comment });
        els['comment-saved-state'].classList.remove('hidden');
        showToast('Комментарий сохранён');
      } catch (err) {
        showToast(err.message || 'Ошибка сохранения комментария', true);
      } finally {
        els['btn-save-comment'].disabled = false;
      }
    });

    // Delete item
    els['btn-delete-item'].addEventListener('click', async () => {
      const item = state.items.find((i) => i.id === state.selectedId);
      if (!item) return;
      if (!window.confirm(`Удалить «${item.title}» из коллекции?`)) return;
      try {
        await persistItemDelete(item.id);
        closeDetail();
        renderShowcase();
        showToast('Удалено из коллекции');
      } catch (err) {
        showToast(err.message || 'Не удалось удалить', true);
      }
    });

    // Close modals by backdrop or button
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });

    // AI Import Modal
    const openImportModal = () => {
      els['import-error'].classList.add('hidden');
      els['import-preview-info'].classList.add('hidden');
      openModal('modal-import');
    };
    els['btn-open-import'].addEventListener('click', openImportModal);
    els['btn-empty-import'].addEventListener('click', openImportModal);

    els['btn-copy-prompt'].addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(AI_PROMPT_TEMPLATE);
        showToast('Промпт скопирован! Вставьте его в любую нейронку');
      } catch (_) {
        showToast('Не удалось скопировать автоматически', true);
      }
    });

    els['import-json-input'].addEventListener('input', () => {
      const text = els['import-json-input'].value.trim();
      els['import-error'].classList.add('hidden');
      if (!text) {
        els['import-preview-info'].classList.add('hidden');
        return;
      }
      try {
        const parsed = parseImportJson(text);
        els['import-preview-info'].textContent = `Готово к добавлению: ${pluralizeItems(parsed.length)}`;
        els['import-preview-info'].classList.remove('hidden');
      } catch (err) {
        els['import-preview-info'].classList.add('hidden');
      }
    });

    els['btn-submit-import'].addEventListener('click', async () => {
      els['import-error'].classList.add('hidden');
      let parsedItems;
      try {
        parsedItems = parseImportJson(els['import-json-input'].value);
      } catch (err) {
        els['import-error'].textContent = err.message;
        els['import-error'].classList.remove('hidden');
        return;
      }

      els['btn-submit-import'].disabled = true;
      els['btn-submit-import'].textContent = 'Добавление...';
      try {
        let coverStats = { total: 0, found: 0 };
        if (parsedItems.some((item) => !item.poster_url)) {
          els['btn-submit-import'].textContent =
            parsedItems.length > 1 ? 'Поиск обложек...' : 'Поиск обложки...';
          coverStats = await fillMissingPosters(parsedItems, (done, total) => {
            els['btn-submit-import'].textContent =
              total > 1 ? `Поиск обложек (${done}/${total})...` : 'Поиск обложки...';
          });
        }

        els['btn-submit-import'].textContent = 'Добавление...';
        await persistItemsInsert(parsedItems);
        els['import-json-input'].value = '';
        els['import-preview-info'].classList.add('hidden');
        closeModal('modal-import');
        closeDetail(false, { restoreScroll: false });
        renderShowcase();
        const coverNote =
          coverStats.total > 0 ? ` (обложек найдено: ${coverStats.found}/${coverStats.total})` : '';
        showToast(`Добавлено: ${pluralizeItems(parsedItems.length)}${coverNote}`);
      } catch (err) {
        els['import-error'].textContent = err.message || 'Ошибка при добавлении';
        els['import-error'].classList.remove('hidden');
      } finally {
        els['btn-submit-import'].disabled = false;
        els['btn-submit-import'].textContent = 'Добавить в коллекцию';
      }
    });

    // Guest Share Modal
    els['btn-open-share'].addEventListener('click', () => {
      renderShareModal();
      openModal('modal-share');
    });

    els['share-enabled-toggle'].addEventListener('change', async (e) => {
      const enabled = e.target.checked;
      try {
        if (state.isDemo) {
          state.shareSettings.enabled = enabled;
          saveDemoShareSettings(state.shareSettings);
        } else {
          const { data, error } = await state.supabase
            .from('share_settings')
            .update({ enabled })
            .eq('user_id', state.user.id)
            .select()
            .single();
          if (error) throw error;
          state.shareSettings = data;
        }
        showToast(enabled ? 'Гостевая ссылка включена' : 'Гостевая ссылка отключена');
      } catch (err) {
        e.target.checked = !enabled;
        showToast(err.message || 'Не удалось обновить настройку', true);
      }
    });

    els['btn-copy-share'].addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(els['share-url-input'].value);
        showToast('Гостевая ссылка скопирована');
      } catch (_) {
        els['share-url-input'].select();
        showToast('Выделите и скопируйте ссылку вручную');
      }
    });

    els['btn-rotate-share'].addEventListener('click', async () => {
      if (!window.confirm('Создать новую гостевую ссылку? Старая перестанет работать.')) return;
      const newToken = generateToken();
      try {
        if (state.isDemo) {
          state.shareSettings.token = newToken;
          saveDemoShareSettings(state.shareSettings);
        } else {
          const { data, error } = await state.supabase
            .from('share_settings')
            .update({ token: newToken })
            .eq('user_id', state.user.id)
            .select()
            .single();
          if (error) throw error;
          state.shareSettings = data;
        }
        renderShareModal();
        showToast('Создана новая гостевая ссылка');
      } catch (err) {
        showToast(err.message || 'Ошибка обновления ссылки', true);
      }
    });

    // Cover Edit Modal
    els['btn-change-cover'].addEventListener('click', () => {
      const item = state.items.find((i) => i.id === state.selectedId);
      if (!item) return;
      state.pendingCoverFile = null;
      els['cover-url-input'].value =
        item.poster_url && !item.poster_url.startsWith('data:image/svg+xml')
          ? item.poster_url
          : '';
      els['cover-file-input'].value = '';
      els['cover-file-hint'].textContent = '';
      openModal('modal-cover');
    });

    els['cover-file-input'].addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      state.pendingCoverFile = file || null;
      els['cover-file-hint'].textContent = file ? `Выбран файл: ${file.name}` : '';
    });

    els['btn-auto-cover'].addEventListener('click', async () => {
      const item = state.items.find((i) => i.id === state.selectedId);
      if (!item) return;
      els['btn-auto-cover'].disabled = true;
      els['btn-auto-cover'].textContent = 'Поиск обложки...';
      try {
        const foundUrl = await findPosterAuto(item);
        if (!foundUrl) {
          showToast('Обложка не нашлась автоматически — вставьте ссылку или загрузите файл', true);
          return;
        }
        const updated = await persistItemUpdate(item.id, { poster_url: foundUrl });
        els['cover-url-input'].value = foundUrl;
        state.pendingCoverFile = null;
        renderDetail(updated);
        renderShowcase();
        closeModal('modal-cover');
        showToast('Обложка найдена и сохранена');
      } catch (err) {
        showToast(err.message || 'Не удалось найти обложку', true);
      } finally {
        els['btn-auto-cover'].disabled = false;
        els['btn-auto-cover'].textContent = 'Найти обложку автоматически';
      }
    });

    els['btn-clear-cover'].addEventListener('click', async () => {
      const item = state.items.find((i) => i.id === state.selectedId);
      if (!item) return;
      try {
        const updated = await persistItemUpdate(item.id, { poster_url: '' });
        renderDetail(updated);
        renderShowcase();
        closeModal('modal-cover');
        showToast('Обложка очищена');
      } catch (err) {
        showToast(err.message || 'Ошибка сохранения', true);
      }
    });

    els['btn-save-cover'].addEventListener('click', async () => {
      const item = state.items.find((i) => i.id === state.selectedId);
      if (!item) return;
      els['btn-save-cover'].disabled = true;
      els['btn-save-cover'].textContent = 'Сохранение...';
      try {
        let nextUrl = els['cover-url-input'].value.trim();
        if (state.pendingCoverFile) {
          nextUrl = await uploadCoverFile(item.id, state.pendingCoverFile);
        }
        const updated = await persistItemUpdate(item.id, { poster_url: nextUrl });
        renderDetail(updated);
        renderShowcase();
        closeModal('modal-cover');
        showToast('Обложка обновлена');
      } catch (err) {
        showToast(err.message || 'Не удалось обновить обложку', true);
      } finally {
        els['btn-save-cover'].disabled = false;
        els['btn-save-cover'].textContent = 'Сохранить';
      }
    });

    // Edit Details Modal
    els['btn-edit-details'].addEventListener('click', () => {
      const item = state.items.find((i) => i.id === state.selectedId);
      if (!item) return;
      els['edit-title'].value = item.title || '';
      els['edit-type'].value = item.type || 'movie';
      els['edit-year'].value = item.year || '';
      els['edit-country'].value = item.country || '';
      els['edit-genres'].value = Array.isArray(item.genres) ? item.genres.join(', ') : '';
      els['edit-summary'].value = item.summary || '';
      openModal('modal-edit');
    });

    els['edit-item-form'].addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = state.items.find((i) => i.id === state.selectedId);
      if (!item) return;
      const title = els['edit-title'].value.trim();
      if (!title) return;

      const rawYear = parseInt(els['edit-year'].value, 10);
      const year = !Number.isNaN(rawYear) ? rawYear : null;
      const country = els['edit-country'].value.trim();
      const genres = els['edit-genres'].value
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);

      try {
        const updated = await persistItemUpdate(item.id, {
          title,
          type: els['edit-type'].value,
          year,
          country,
          genres,
          summary: els['edit-summary'].value.trim()
        });
        renderDetail(updated);
        renderShowcase();
        closeModal('modal-edit');
        showToast('Изменения сохранены');
      } catch (err) {
        showToast(err.message || 'Ошибка сохранения', true);
      }
    });

    window.addEventListener('hashchange', syncRouteFromHash);
  }

  function renderShareModal() {
    if (!state.shareSettings) return;
    const shareUrl = getShareUrl(state.shareSettings.token);
    els['share-enabled-toggle'].checked = Boolean(state.shareSettings.enabled);
    els['share-url-input'].value = shareUrl;
    els['btn-preview-share'].href = shareUrl;
  }

  /* ---------- App Boot ---------- */
  async function enterOwnerSupabaseApp() {
    state.isGuest = false;
    els['auth-view'].classList.add('hidden');
    els['guest-error-view'].classList.add('hidden');
    els['app-shell'].classList.remove('hidden');

    await Promise.all([fetchOwnerItems(), ensureShareSettings()]);
    updateModeUI();
    renderShowcase();
    syncRouteFromHash();
  }

  async function init() {
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }
    cacheElements();
    bindEvents();

    const params = new URLSearchParams(window.location.search);
    const shareToken = params.get('share');

    if (!hasSupabaseConfig()) {
      state.isDemo = true;
      state.items = loadDemoData();
      state.shareSettings = loadDemoShareSettings();

      if (shareToken) {
        if (!state.shareSettings.enabled || shareToken !== state.shareSettings.token) {
          els['guest-error-view'].classList.remove('hidden');
          return;
        }
        state.isGuest = true;
      }

      els['app-shell'].classList.remove('hidden');
      updateModeUI();
      renderShowcase();
      syncRouteFromHash();
      return;
    }

    // Supabase mode
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      showToast('Не удалось загрузить библиотеку Supabase', true);
      return;
    }

    const cfg = window.APP_CONFIG;
    state.supabase = window.supabase.createClient(cfg.SUPABASE_URL.trim(), cfg.SUPABASE_ANON_KEY.trim());

    if (shareToken) {
      state.isGuest = true;
      state.guestToken = shareToken;
      try {
        const guestItems = await fetchGuestItems(shareToken);
        if (guestItems === null) {
          els['guest-error-view'].classList.remove('hidden');
          return;
        }
        state.items = guestItems;
        els['app-shell'].classList.remove('hidden');
        updateModeUI();
        renderShowcase();
        syncRouteFromHash();
      } catch (err) {
        els['guest-error-view'].classList.remove('hidden');
      }
      return;
    }

    const { data } = await state.supabase.auth.getSession();
    if (data && data.session && data.session.user) {
      state.user = data.session.user;
      try {
        await enterOwnerSupabaseApp();
      } catch (err) {
        showToast(err.message || 'Ошибка загрузки коллекции', true);
      }
    } else {
      els['auth-view'].classList.remove('hidden');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
