const DB_NAME = "tesseraVault";
const STORE_NAME = "tiles";

const state = {
  items: [],
  search: "",
  editingId: null,
  lastCopied: null,
  objectUrls: new Map(),
  pastePreviewUrl: null,
};

const dom = {
  uploadForm: document.getElementById("upload-form"),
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

const dbPromise = openDb();

init().catch((error) => {
  showMessage(`初始化失败：${error.message}`);
  console.error(error);
});

async function init() {
  bindEvents();
  await refreshItems();
}

function bindEvents() {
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

function openDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("当前浏览器不支持 IndexedDB"));
      return;
    }

    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("数据库打开失败"));
  });
}

async function withStore(mode, runner) {
  const db = await dbPromise;

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const store = tx.objectStore(STORE_NAME);

    let request;
    try {
      request = runner(store);
    } catch (error) {
      reject(error);
      return;
    }

    tx.oncomplete = () => {
      if (request && "result" in request) {
        resolve(request.result);
      } else {
        resolve(undefined);
      }
    };

    tx.onerror = () => reject(tx.error || new Error("数据库事务失败"));
    tx.onabort = () => reject(tx.error || new Error("数据库事务中断"));
  });
}

async function refreshItems() {
  state.items = await withStore("readonly", (store) => store.getAll());
  render();
}

async function saveItem(item) {
  await withStore("readwrite", (store) => store.put(item));
}

async function deleteItem(id) {
  await withStore("readwrite", (store) => store.delete(id));
}

async function onUpload(event) {
  event.preventDefault();

  const file = dom.imageInput.files?.[0];
  const titleRaw = dom.titleInput.value.trim();
  const keywords = parseKeywords(dom.keywordsInput.value);

  if (!file) {
    showMessage("请先选择图片文件");
    return;
  }

  if (keywords.length === 0) {
    showMessage("请至少输入一个查找词");
    return;
  }

  const title = titleRaw || stripFileExtension(file.name);
  const now = Date.now();
  const item = {
    id: generateId(),
    title,
    keywords,
    searchText: buildSearchText(title, keywords),
    imageBlob: file,
    imageType: file.type || "image/png",
    pinned: false,
    createdAt: now,
    updatedAt: now,
    history: [],
  };

  await saveItem(item);
  dom.uploadForm.reset();
  showMessage(`已保存：${title}`);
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

  const action = button.dataset.action;
  const item = state.items.find((entry) => entry.id === id);
  if (!item) {
    return;
  }

  if (action === "copy") {
    await copyImage(item);
    return;
  }

  if (action === "pin") {
    const next = {
      ...item,
      pinned: !item.pinned,
      updatedAt: Date.now(),
    };
    await saveItem(next);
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

    await deleteItem(id);
    if (state.editingId === id) {
      state.editingId = null;
    }
    await refreshItems();
    showMessage(`已删除：${item.title}`);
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
    showMessage("图样名称不能为空");
    return;
  }

  if (keywords.length === 0) {
    showMessage("查找词不能为空");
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

  const next = {
    ...item,
    title,
    keywords,
    searchText: buildSearchText(title, keywords),
    history,
    updatedAt: Date.now(),
  };

  await saveItem(next);
  state.editingId = null;
  await refreshItems();
  showMessage(`已更新：${title}`);
}

async function undoLastEdit(item) {
  const history = Array.isArray(item.history) ? item.history : [];
  if (history.length === 0) {
    showMessage("没有可撤销的修改");
    return;
  }

  const previous = history[history.length - 1];
  const next = {
    ...item,
    title: previous.title,
    keywords: previous.keywords,
    searchText: buildSearchText(previous.title, previous.keywords),
    history: history.slice(0, -1),
    updatedAt: Date.now(),
  };

  await saveItem(next);
  await refreshItems();
  showMessage(`已撤销：${next.title}`);
}

async function copyImage(item) {
  state.lastCopied = {
    blob: item.imageBlob,
    type: item.imageType,
    title: item.title,
  };

  previewBlob(item.imageBlob, `最近复制：${item.title}`);

  try {
    if (!navigator.clipboard || !window.ClipboardItem) {
      throw new Error("当前环境不支持系统级图片剪贴板");
    }

    const safeType = item.imageType && item.imageType.startsWith("image/") ? item.imageType : "image/png";
    await navigator.clipboard.write([new ClipboardItem({ [safeType]: item.imageBlob })]);
    showMessage(`已复制到系统剪贴板：${item.title}`);
  } catch (error) {
    showMessage(`已复制到应用内剪贴板：${item.title}（系统剪贴板可能受浏览器限制）`);
    console.warn(error);
  }
}

function onPasteToBox(event) {
  const clipboardItems = event.clipboardData?.items;
  if (!clipboardItems) {
    return;
  }

  for (const item of clipboardItems) {
    if (item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) {
        previewBlob(file, "来自系统粘贴的图片");
        showMessage("已接收粘贴图片");
        event.preventDefault();
      }
      return;
    }
  }
}

function pasteLastCopied() {
  if (!state.lastCopied) {
    showMessage("还没有复制过图片");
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
  cleanupGalleryUrls();
  dom.gallery.innerHTML = "";

  const filtered = state.items.filter(matchesSearch);
  const sorted = filtered.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);

  for (const item of sorted) {
    const card = dom.cardTemplate.content.firstElementChild.cloneNode(true);
    card.dataset.id = item.id;
    if (item.pinned) {
      card.classList.add("pinned");
    }

    const image = card.querySelector(".thumb");
    const objectUrl = URL.createObjectURL(item.imageBlob);
    state.objectUrls.set(item.id, objectUrl);
    image.src = objectUrl;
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
  dom.emptyState.classList.toggle("hidden", sorted.length !== 0);
}

function cleanupGalleryUrls() {
  for (const objectUrl of state.objectUrls.values()) {
    URL.revokeObjectURL(objectUrl);
  }
  state.objectUrls.clear();
}

function matchesSearch(item) {
  if (!state.search) {
    return true;
  }

  const terms = state.search.split(/\s+/).filter(Boolean);
  return terms.every((term) => item.searchText.includes(term));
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

function formatDate(timestamp) {
  return new Date(timestamp).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function stripFileExtension(filename) {
  return filename.replace(/\.[^/.]+$/, "");
}

function generateId() {
  if (window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }

  return `id-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
}

function showMessage(message) {
  dom.uploadMessage.textContent = message;
}
