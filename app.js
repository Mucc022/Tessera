const SUPABASE_URL_KEY = "tessera.supabase.url";
const SUPABASE_ANON_KEY = "tessera.supabase.anon_key";
const TABLE_NAME = "tiles";
const BUCKET_NAME = "tile-images";
const SIGN_URL_TTL_SECONDS = 604800;
const PLACEHOLDER_IMAGE =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 720 480'%3E%3Crect width='720' height='480' fill='%23101113'/%3E%3Ctext x='50%25' y='50%25' fill='%236b7075' font-size='28' font-family='Arial,sans-serif' dominant-baseline='middle' text-anchor='middle'%3EImage unavailable%3C/text%3E%3C/svg%3E";

const state = {
  supabase: null,
  authSubscription: null,
  session: null,
  user: null,
  items: [],
  signedUrls: new Map(),
  search: "",
  editingId: null,
  lastCopied: null,
  pastePreviewUrl: null,
};

const dom = {
  configForm: document.getElementById("config-form"),
  supabaseUrlInput: document.getElementById("supabase-url-input"),
  supabaseKeyInput: document.getElementById("supabase-key-input"),
  clearConfigBtn: document.getElementById("clear-config-btn"),
  syncMessage: document.getElementById("sync-message"),

  authForm: document.getElementById("auth-form"),
  emailInput: document.getElementById("email-input"),
  signOutBtn: document.getElementById("sign-out-btn"),
  authStatus: document.getElementById("auth-status"),

  uploadForm: document.getElementById("upload-form"),
  uploadBtn: document.getElementById("upload-btn"),
  imageInput: document.getElementById("image-input"),
  titleInput: document.getElementById("title-input"),
  keywordsInput: document.getElementById("keywords-input"),
  uploadMessage: document.getElementById("upload-message"),

  searchInput: document.getElementById("search-input"),
  stats: document.getElementById("stats"),
  gallery: document.getElementById("gallery"),
  emptyState: document.getElementById("empty-state"),
  cardTemplate: document.getElementById("card-template"),

  clipboardBox: document.getElementById("clipboard-box"),
  pastePreview: document.getElementById("paste-preview"),
  pasteLastBtn: document.getElementById("paste-last-btn"),
  clearPasteBtn: document.getElementById("clear-paste-btn"),
};

init().catch((error) => {
  showSyncMessage(`初始化失败：${error.message}`);
  console.error(error);
});

async function init() {
  bindEvents();
  restoreConfigInputs();
  setWriteEnabled(false);
  refreshAuthUi();
  await connectFromLocalStorage();
}

function bindEvents() {
  dom.configForm.addEventListener("submit", onConfigSubmit);
  dom.clearConfigBtn.addEventListener("click", clearConfig);

  dom.authForm.addEventListener("submit", onSendMagicLink);
  dom.signOutBtn.addEventListener("click", onSignOut);

  dom.uploadForm.addEventListener("submit", onUpload);
  dom.searchInput.addEventListener("input", (event) => {
    state.search = event.target.value.trim().toLowerCase();
    render();
  });

  dom.gallery.addEventListener("click", onGalleryClick);
  dom.gallery.addEventListener("submit", onEditSubmit);

  dom.clipboardBox.addEventListener("paste", onPasteToBox);
  dom.pasteLastBtn.addEventListener("click", pasteLastCopied);
  dom.clearPasteBtn.addEventListener("click", clearPastePreview);
}

function restoreConfigInputs() {
  dom.supabaseUrlInput.value = localStorage.getItem(SUPABASE_URL_KEY) || "";
  dom.supabaseKeyInput.value = localStorage.getItem(SUPABASE_ANON_KEY) || "";
}

async function connectFromLocalStorage() {
  const url = localStorage.getItem(SUPABASE_URL_KEY) || "";
  const key = localStorage.getItem(SUPABASE_ANON_KEY) || "";

  if (!url || !key) {
    showSyncMessage("请先填写 Supabase URL 和 Anon Key，再点击“保存并连接”。");
    render();
    return;
  }

  await connectSupabase(url, key);
}

async function onConfigSubmit(event) {
  event.preventDefault();

  const url = dom.supabaseUrlInput.value.trim();
  const key = dom.supabaseKeyInput.value.trim();

  if (!url || !key) {
    showSyncMessage("Supabase URL 和 Anon Key 都不能为空。");
    return;
  }

  localStorage.setItem(SUPABASE_URL_KEY, url);
  localStorage.setItem(SUPABASE_ANON_KEY, key);

  await connectSupabase(url, key);
}

function clearConfig() {
  localStorage.removeItem(SUPABASE_URL_KEY);
  localStorage.removeItem(SUPABASE_ANON_KEY);

  dom.supabaseUrlInput.value = "";
  dom.supabaseKeyInput.value = "";

  state.supabase = null;
  state.session = null;
  state.user = null;
  state.items = [];
  state.signedUrls.clear();
  state.editingId = null;

  if (state.authSubscription) {
    state.authSubscription.unsubscribe();
    state.authSubscription = null;
  }

  setWriteEnabled(false);
  refreshAuthUi();
  render();
  showSyncMessage("已清空配置。请重新连接 Supabase。");
}

async function connectSupabase(url, key) {
  try {
    const supabaseGlobal = window.supabase;
    if (!supabaseGlobal || typeof supabaseGlobal.createClient !== "function") {
      throw new Error("Supabase SDK 加载失败，请刷新页面后重试");
    }

    state.supabase = supabaseGlobal.createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });

    if (state.authSubscription) {
      state.authSubscription.unsubscribe();
      state.authSubscription = null;
    }

    const { data: authListener } = state.supabase.auth.onAuthStateChange((_event, session) => {
      state.session = session;
      state.user = session?.user || null;
      refreshAuthUi();

      if (state.user) {
        refreshItems().catch((error) => {
          showSyncMessage(`同步失败：${error.message}`);
          console.error(error);
        });
      } else {
        state.items = [];
        state.signedUrls.clear();
        render();
      }
    });
    state.authSubscription = authListener.subscription;

    const { data, error } = await state.supabase.auth.getSession();
    if (error) {
      throw error;
    }

    state.session = data.session;
    state.user = data.session?.user || null;
    refreshAuthUi();

    if (state.user) {
      await refreshItems();
      showSyncMessage("已连接 Supabase，并完成同步。");
    } else {
      state.items = [];
      state.signedUrls.clear();
      render();
      showSyncMessage("已连接 Supabase。请先用邮箱登录。提示：登录后请回到当前页面。");
    }
  } catch (error) {
    state.supabase = null;
    state.session = null;
    state.user = null;
    state.items = [];
    state.signedUrls.clear();
    setWriteEnabled(false);
    refreshAuthUi();
    render();
    showSyncMessage(`连接失败：${error.message}`);
    console.error(error);
  }
}

async function onSendMagicLink(event) {
  event.preventDefault();

  if (!state.supabase) {
    showSyncMessage("请先连接 Supabase。");
    return;
  }

  const email = dom.emailInput.value.trim();
  if (!email) {
    showSyncMessage("请输入邮箱地址。");
    return;
  }

  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await state.supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: redirectTo,
    },
  });

  if (error) {
    showSyncMessage(`发送失败：${error.message}`);
    return;
  }

  showSyncMessage(`登录链接已发送到 ${email}，请在邮箱中点击后返回本页。`);
}

async function onSignOut() {
  if (!state.supabase) {
    showSyncMessage("当前未连接 Supabase。");
    return;
  }

  const { error } = await state.supabase.auth.signOut();
  if (error) {
    showSyncMessage(`退出失败：${error.message}`);
    return;
  }

  state.items = [];
  state.signedUrls.clear();
  state.editingId = null;
  setWriteEnabled(false);
  refreshAuthUi();
  render();
  showSyncMessage("已退出登录。");
}

function refreshAuthUi() {
  if (!state.supabase) {
    dom.authStatus.textContent = "未连接 Supabase";
    dom.signOutBtn.disabled = true;
    setWriteEnabled(false);
    return;
  }

  if (!state.user) {
    dom.authStatus.textContent = "已连接，但未登录";
    dom.signOutBtn.disabled = true;
    setWriteEnabled(false);
    return;
  }

  dom.authStatus.textContent = `已登录：${state.user.email || state.user.id}`;
  dom.signOutBtn.disabled = false;
  setWriteEnabled(true);
}

function setWriteEnabled(enabled) {
  const controls = dom.uploadForm.querySelectorAll("input, button");
  for (const control of controls) {
    control.disabled = !enabled;
  }
  dom.uploadForm.classList.toggle("readonly-block", !enabled);
}

async function refreshItems() {
  if (!state.supabase || !state.user) {
    state.items = [];
    state.signedUrls.clear();
    render();
    return;
  }

  const { data, error } = await state.supabase
    .from(TABLE_NAME)
    .select("id,title,keywords,pinned,image_path,image_type,history,created_at,updated_at")
    .order("pinned", { ascending: false })
    .order("updated_at", { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  state.items = (data || []).map(normalizeItem);
  await refreshSignedUrls();
  render();
}

function normalizeItem(row) {
  return {
    id: row.id,
    title: row.title || "",
    keywords: Array.isArray(row.keywords) ? row.keywords : [],
    pinned: Boolean(row.pinned),
    imagePath: row.image_path,
    imageType: row.image_type || "image/png",
    history: Array.isArray(row.history) ? row.history : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function refreshSignedUrls() {
  state.signedUrls.clear();

  const paths = state.items.map((item) => item.imagePath).filter(Boolean);
  if (paths.length === 0) {
    return;
  }

  const { data, error } = await state.supabase.storage
    .from(BUCKET_NAME)
    .createSignedUrls(paths, SIGN_URL_TTL_SECONDS);

  if (error) {
    console.warn("签名 URL 生成失败", error);
    return;
  }

  for (const entry of data || []) {
    if (!entry?.path || !entry?.signedUrl) {
      continue;
    }
    state.signedUrls.set(entry.path, entry.signedUrl);
  }
}

async function onUpload(event) {
  event.preventDefault();

  if (!ensureWriteReady()) {
    return;
  }

  const file = dom.imageInput.files?.[0];
  const titleRaw = dom.titleInput.value.trim();
  const keywords = parseKeywords(dom.keywordsInput.value);

  if (!file) {
    showUploadMessage("请先选择图片文件");
    return;
  }

  if (keywords.length === 0) {
    showUploadMessage("请至少输入一个查找词");
    return;
  }

  const title = titleRaw || stripFileExtension(file.name);
  const safeName = sanitizeFilename(file.name);
  const path = `${state.user.id}/${Date.now()}-${Math.floor(Math.random() * 100000)}-${safeName}`;

  const { error: uploadError } = await state.supabase.storage.from(BUCKET_NAME).upload(path, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: file.type || "image/png",
  });

  if (uploadError) {
    showUploadMessage(`上传图片失败：${uploadError.message}`);
    return;
  }

  const { error: insertError } = await state.supabase.from(TABLE_NAME).insert({
    title,
    keywords,
    pinned: false,
    image_path: path,
    image_type: file.type || "image/png",
    history: [],
  });

  if (insertError) {
    await state.supabase.storage.from(BUCKET_NAME).remove([path]);
    showUploadMessage(`保存记录失败：${insertError.message}`);
    return;
  }

  dom.uploadForm.reset();
  showUploadMessage(`已保存：${title}`);
  await refreshItems();
}

async function onGalleryClick(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) {
    return;
  }

  const card = button.closest(".card");
  const id = card?.dataset.id;
  if (!id) {
    return;
  }

  const item = state.items.find((entry) => entry.id === id);
  if (!item) {
    return;
  }

  const action = button.dataset.action;

  if (action === "copy") {
    await copyImage(item);
    return;
  }

  if (!ensureWriteReady()) {
    return;
  }

  if (action === "pin") {
    const { error } = await state.supabase
      .from(TABLE_NAME)
      .update({ pinned: !item.pinned, updated_at: new Date().toISOString() })
      .eq("id", id);

    if (error) {
      showUploadMessage(`置顶更新失败：${error.message}`);
      return;
    }

    await refreshItems();
    return;
  }

  if (action === "edit") {
    state.editingId = state.editingId === id ? null : id;
    render();
    return;
  }

  if (action === "delete") {
    const ok = window.confirm(`确定删除“${item.title}”吗？`);
    if (!ok) {
      return;
    }

    const { error: deleteError } = await state.supabase.from(TABLE_NAME).delete().eq("id", id);
    if (deleteError) {
      showUploadMessage(`删除失败：${deleteError.message}`);
      return;
    }

    const { error: storageError } = await state.supabase.storage.from(BUCKET_NAME).remove([item.imagePath]);
    if (storageError) {
      showUploadMessage(`记录已删，但图片删除失败：${storageError.message}`);
    } else {
      showUploadMessage(`已删除：${item.title}`);
    }

    if (state.editingId === id) {
      state.editingId = null;
    }

    state.signedUrls.delete(item.imagePath);
    await refreshItems();
    return;
  }

  if (action === "cancel") {
    state.editingId = null;
    render();
    return;
  }

  if (action === "undo") {
    await undoLastEdit(item);
  }
}

async function onEditSubmit(event) {
  const form = event.target.closest(".edit-form");
  if (!form) {
    return;
  }

  event.preventDefault();

  if (!ensureWriteReady()) {
    return;
  }

  const card = form.closest(".card");
  const id = card?.dataset.id;
  if (!id) {
    return;
  }

  const item = state.items.find((entry) => entry.id === id);
  if (!item) {
    return;
  }

  const title = form.elements.title.value.trim();
  const keywords = parseKeywords(form.elements.keywords.value);

  if (!title) {
    showUploadMessage("图样名称不能为空");
    return;
  }

  if (keywords.length === 0) {
    showUploadMessage("查找词不能为空");
    return;
  }

  const hasChanged = title !== item.title || keywords.join("|") !== item.keywords.join("|");
  if (!hasChanged) {
    state.editingId = null;
    render();
    return;
  }

  const history = Array.isArray(item.history) ? [...item.history] : [];
  history.push({
    title: item.title,
    keywords: item.keywords,
    updatedAt: item.updatedAt,
  });

  const { error } = await state.supabase
    .from(TABLE_NAME)
    .update({ title, keywords, history, updated_at: new Date().toISOString() })
    .eq("id", id);

  if (error) {
    showUploadMessage(`更新失败：${error.message}`);
    return;
  }

  state.editingId = null;
  await refreshItems();
  showUploadMessage(`已更新：${title}`);
}

async function undoLastEdit(item) {
  if (!ensureWriteReady()) {
    return;
  }

  const history = Array.isArray(item.history) ? item.history : [];
  if (history.length === 0) {
    showUploadMessage("没有可撤销的修改");
    return;
  }

  const previous = history[history.length - 1];
  const { error } = await state.supabase
    .from(TABLE_NAME)
    .update({
      title: previous.title,
      keywords: Array.isArray(previous.keywords) ? previous.keywords : [],
      history: history.slice(0, -1),
      updated_at: new Date().toISOString(),
    })
    .eq("id", item.id);

  if (error) {
    showUploadMessage(`撤销失败：${error.message}`);
    return;
  }

  await refreshItems();
  showUploadMessage(`已撤销：${previous.title}`);
}

async function copyImage(item) {
  try {
    const imageBlob = await fetchImageBlob(item);

    state.lastCopied = {
      blob: imageBlob,
      type: imageBlob.type || item.imageType,
      title: item.title,
    };

    previewBlob(imageBlob, `最近复制：${item.title}`);

    if (!navigator.clipboard || !window.ClipboardItem) {
      throw new Error("当前环境不支持系统级图片剪贴板");
    }

    const safeType = (imageBlob.type || item.imageType || "image/png").startsWith("image/")
      ? imageBlob.type || item.imageType || "image/png"
      : "image/png";

    await navigator.clipboard.write([new ClipboardItem({ [safeType]: imageBlob })]);
    showUploadMessage(`已复制到系统剪贴板：${item.title}`);
  } catch (error) {
    showUploadMessage(`复制失败：${error.message}`);
    console.error(error);
  }
}

async function fetchImageBlob(item) {
  if (!state.supabase) {
    throw new Error("尚未连接 Supabase");
  }

  let url = state.signedUrls.get(item.imagePath);
  if (!url) {
    const { data, error } = await state.supabase.storage
      .from(BUCKET_NAME)
      .createSignedUrl(item.imagePath, SIGN_URL_TTL_SECONDS);

    if (error || !data?.signedUrl) {
      throw new Error(error?.message || "无法获取图片链接");
    }

    url = data.signedUrl;
    state.signedUrls.set(item.imagePath, url);
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`图片读取失败（${response.status}）`);
  }

  return response.blob();
}

function onPasteToBox(event) {
  const clipboardItems = event.clipboardData?.items;
  if (!clipboardItems) {
    return;
  }

  for (const item of clipboardItems) {
    if (!item.type.startsWith("image/")) {
      continue;
    }

    const file = item.getAsFile();
    if (!file) {
      continue;
    }

    previewBlob(file, "来自系统粘贴的图片");
    showUploadMessage("已接收粘贴图片");
    event.preventDefault();
    return;
  }
}

function pasteLastCopied() {
  if (!state.lastCopied) {
    showUploadMessage("还没有复制过图片");
    return;
  }

  previewBlob(state.lastCopied.blob, `来自应用内剪贴板：${state.lastCopied.title}`);
}

function clearPastePreview() {
  if (state.pastePreviewUrl) {
    URL.revokeObjectURL(state.pastePreviewUrl);
    state.pastePreviewUrl = null;
  }

  dom.pastePreview.textContent = "暂无粘贴内容";
}

function previewBlob(blob, label) {
  if (state.pastePreviewUrl) {
    URL.revokeObjectURL(state.pastePreviewUrl);
  }

  state.pastePreviewUrl = URL.createObjectURL(blob);

  const image = document.createElement("img");
  image.src = state.pastePreviewUrl;
  image.alt = label;

  const title = document.createElement("p");
  title.className = "hint";
  title.textContent = label;

  dom.pastePreview.replaceChildren(image, title);
}

function render() {
  dom.gallery.innerHTML = "";

  const filtered = state.items.filter(matchesSearch);
  const sorted = filtered.sort((a, b) => Number(b.pinned) - Number(a.pinned) || toTime(b.updatedAt) - toTime(a.updatedAt));

  for (const item of sorted) {
    const card = dom.cardTemplate.content.firstElementChild.cloneNode(true);
    card.dataset.id = item.id;

    if (item.pinned) {
      card.classList.add("pinned");
    }

    const image = card.querySelector(".thumb");
    image.src = state.signedUrls.get(item.imagePath) || PLACEHOLDER_IMAGE;
    image.alt = item.title;

    card.querySelector(".card-title").textContent = item.title;
    card.querySelector(".keywords").textContent = `关键词：${item.keywords.join(" / ")}`;
    card.querySelector(".meta").textContent = `更新于 ${formatDate(item.updatedAt)}${item.pinned ? " · 已置顶" : ""}`;

    const pinButton = card.querySelector('[data-action="pin"]');
    pinButton.textContent = item.pinned ? "取消置顶" : "置顶";

    const editForm = card.querySelector(".edit-form");
    const isEditing = state.editingId === item.id;
    editForm.classList.toggle("hidden", !isEditing);
    editForm.elements.title.value = item.title;
    editForm.elements.keywords.value = item.keywords.join(", ");

    const undoButton = card.querySelector('[data-action="undo"]');
    const historyCount = Array.isArray(item.history) ? item.history.length : 0;
    undoButton.disabled = historyCount === 0;

    dom.gallery.appendChild(card);
  }

  const pinnedCount = state.items.filter((item) => item.pinned).length;
  dom.stats.textContent = `${state.items.length} 个图样 · ${pinnedCount} 置顶`;

  if (!state.supabase) {
    dom.emptyState.textContent = "未连接 Supabase。请先填写配置并连接。";
  } else if (!state.user) {
    dom.emptyState.textContent = "已连接 Supabase，请先登录。";
  } else if (sorted.length === 0) {
    dom.emptyState.textContent = "暂无图样，上传第一张开始。";
  }

  dom.emptyState.classList.toggle("hidden", sorted.length > 0);
}

function matchesSearch(item) {
  if (!state.search) {
    return true;
  }

  const searchText = buildSearchText(item.title, item.keywords);
  const terms = state.search.split(/\s+/).filter(Boolean);
  return terms.every((term) => searchText.includes(term));
}

function ensureWriteReady() {
  if (!state.supabase) {
    showUploadMessage("请先连接 Supabase");
    return false;
  }

  if (!state.user) {
    showUploadMessage("请先登录后再操作");
    return false;
  }

  return true;
}

function parseKeywords(value) {
  const entries = value
    .split(/[\s,，、]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);

  return [...new Set(entries)];
}

function buildSearchText(title, keywords) {
  return [title, ...keywords].join(" ").toLowerCase();
}

function stripFileExtension(filename) {
  return filename.replace(/\.[^/.]+$/, "");
}

function sanitizeFilename(filename) {
  return filename
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

function formatDate(isoDate) {
  return new Date(isoDate || Date.now()).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toTime(value) {
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function showUploadMessage(message) {
  dom.uploadMessage.textContent = message;
}

function showSyncMessage(message) {
  dom.syncMessage.textContent = message;
}



