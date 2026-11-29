const $ = (selector) => document.querySelector(selector);
const seedProjects = [
  {
    id: "seed-espdi", source: "seed", title: "ESPDI — Analytical Powered-Descent Initiation",
    category: "Research", status: "Research completed", summary: "An analytical guidance framework for variable-mass rocket powered descent.",
    description: "ESPDI investigates whether the ignition decision for a variable-mass powered-descent landing can be obtained analytically for a defined class of trajectories. The research implementation focuses on ESPDI-T, with ESPDI-A developed as an analytical extension.\n\nModel scope: 3D point mass, constant gravity, no aerodynamic drag, variable mass, constant specific impulse and bounded thrust.\n\nUpload the paper, simulation source, results, plots and supporting notes to make the work inspectable here.",
    tags: ["Aerospace", "Guidance", "Python", "Research"], files: []
  },
  {
    id: "seed-tvc", source: "seed", title: "ESPDI-A — Thrust Vector Control Demonstrator",
    category: "Prototype", status: "Prototype development", summary: "A compact servo-actuated gimbal demonstrator for two-axis nozzle articulation.",
    description: "A physical demonstrator exploring a two-axis thrust-vector-control mechanism inspired by the ESPDI-A attitude-control extension. The current mechanical direction uses nested halo rings, perpendicular servo axes, shaft-driven articulation and removable MG90S servo pockets.\n\nCAD exports, part files, assembly drawings, fit checks and print revisions can be attached to this project.",
    tags: ["CAD", "TVC", "MG90S", "3D printing"], files: []
  },
  {
    id: "seed-drone", source: "seed", title: "Programmable Soft-Landing Drone",
    category: "Simulation", status: "Concept / development", summary: "An ESPDI-inspired closed-loop landing experiment for a low-cost programmable drone.",
    description: "An extension of the powered-descent ideas toward a small multirotor platform. The proposed workflow moves from a one-dimensional mathematical model to simulation and then to sensor-based flight-control experiments.\n\nPotential work products include a control simulation, sensor-fusion code, telemetry logs, frame CAD and hardware documentation.",
    tags: ["Control systems", "ESP32", "Simulation", "UAV"], files: []
  },
  {
    id: "seed-audio", source: "seed", title: "Directional Audio Field Experiment",
    category: "Experiment", status: "Experimental", summary: "A two-speaker phase and frequency experiment exploring spatially concentrated sound.",
    description: "An experimental software-and-hardware project using two speaker channels to study how phase, frequency, wavelength and relative position affect the listening region.\n\nAttach the signal-generation code, test recordings, room measurements, plots and hardware configuration notes.",
    tags: ["Acoustics", "Python", "Signal processing", "Experiment"], files: []
  }
];

const imageExtensions = new Set(["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "avif"]);
const videoExtensions = new Set(["mp4", "webm", "ogv", "mov"]);
const audioExtensions = new Set(["mp3", "wav", "ogg", "m4a"]);
const allowedExtensions = new Set([
  "py", "js", "mjs", "html", "css", "json", "md", "txt", "ipynb", "csv", "tsv", "pdf",
  "stl", "obj", "ply", "3mf", "glb", "gltf", "step", "stp", "mtl", "bin",
  ...imageExtensions, ...videoExtensions, ...audioExtensions, "zip"
]);
const codeExtensions = new Set(["py", "js", "mjs", "html", "ipynb"]);
const textExtensions = new Set(["css", "json", "md", "txt", "ipynb", "csv", "tsv", "mtl"]);
const cadExtensions = new Set(["stl", "obj", "ply", "3mf", "glb", "gltf", "step", "stp"]);
const MAX_FILE_SIZE = 30 * 1024 * 1024;

let dbPromise;
let cloudClient = null;
let cloudEnabled = false;
let currentUser = null;
let pendingPasswordSetup = isSupabasePasswordCallback();
let authCallbackType = null;
let currentProject = null;
let currentFile = null;
let currentProjects = [];
let cadViewer = null;
let cadViewerClassPromise = null;
let activePreviewObjectUrl = null;
let cloudInitError = "";
let toastTimer = null;
let pythonWorker = null;
let pythonRequestSequence = 0;
const pythonPendingRuns = new Map();

function extOf(name = "") { return name.includes(".") ? name.split(".").pop().toLowerCase() : ""; }
function mimeTypeForFile(file) {
  if (file.type) return file.type;
  const ext = extOf(file.name);
  const types = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
    svg: "image/svg+xml", bmp: "image/bmp", avif: "image/avif", mp4: "video/mp4", webm: "video/webm",
    ogv: "video/ogg", mov: "video/quicktime", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg",
    m4a: "audio/mp4", pdf: "application/pdf", html: "text/html", js: "text/javascript", mjs: "text/javascript",
    py: "text/x-python", css: "text/css", json: "application/json", stl: "model/stl", step: "model/step", stp: "model/step", glb: "model/gltf-binary",
    gltf: "model/gltf+json", obj: "text/plain", ply: "application/octet-stream", "3mf": "model/3mf"
  };
  return types[ext] || "application/octet-stream";
}
function kindOf(name = "") {
  const ext = extOf(name);
  if (cadExtensions.has(ext)) return "cad";
  if (codeExtensions.has(ext)) return "code";
  if (imageExtensions.has(ext)) return "image";
  if (videoExtensions.has(ext)) return "video";
  if (audioExtensions.has(ext)) return "audio";
  if (ext === "pdf") return "pdf";
  return "document";
}
function safeSlug(value) {
  return String(value).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "project";
}
function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3400);
}
function setFormError(message = "") { $("#formError").textContent = message; }
function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Read callback values from either the query string or URL fragment. Supabase
// may return token_hash, a PKCE code, or an implicit access/refresh-token pair.
function getAuthCallbackParams() {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const merged = new URLSearchParams(query);
  for (const [key, value] of hash.entries()) if (!merged.has(key)) merged.set(key, value);
  return merged;
}

function isSupabasePasswordCallback() {
  try {
    const params = getAuthCallbackParams();
    const type = params.get("type");
    return Boolean(
      params.get("token_hash") || params.get("code") ||
      (params.get("access_token") && params.get("refresh_token")) ||
      ["invite", "recovery"].includes(type)
    );
  } catch { return false; }
}

function cleanAuthCallbackFromUrl() {
  try {
    const url = new URL(window.location.href);
    url.hash = "";
    ["code", "type", "token_hash", "token", "access_token", "refresh_token", "expires_at", "expires_in", "token_type", "error", "error_code", "error_description"].forEach((key) => url.searchParams.delete(key));
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}`);
  } catch (error) { console.warn("Could not clean auth callback URL", error); }
}

function showAuthCallbackMessage(message, isError = true) {
  const banner = $("#authCallbackBanner");
  if (!banner) { showToast(message); return; }
  banner.textContent = message;
  banner.classList.remove("hidden", "is-error", "is-success");
  banner.classList.add(isError ? "is-error" : "is-success");
}

async function processAuthCallback() {
  const params = getAuthCallbackParams();
  const type = params.get("type");
  authCallbackType = type || null;
  const tokenHash = params.get("token_hash");
  const code = params.get("code");
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  const callbackError = params.get("error_description") || params.get("error");

  if (callbackError) {
    pendingPasswordSetup = false;
    showAuthCallbackMessage(`Authentication link could not be accepted: ${callbackError}. Request a fresh invitation or password-reset email.`);
    cleanAuthCallbackFromUrl();
    return null;
  }

  if (tokenHash && ["invite", "recovery"].includes(type)) {
    pendingPasswordSetup = true;
    const { data, error } = await cloudClient.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) throw new Error(`Supabase could not verify this ${type} link: ${error.message}. It may have expired or already been used. Request a fresh email.`);
    cleanAuthCallbackFromUrl();
    return data?.session || null;
  }

  if (code) {
    pendingPasswordSetup = true;
    const { data, error } = await cloudClient.auth.exchangeCodeForSession(code);
    if (error) throw new Error(`Supabase could not exchange the invitation code: ${error.message}. Open the email link in the same browser that initiated the flow, or use the token-hash email template provided in the setup guide.`);
    cleanAuthCallbackFromUrl();
    return data?.session || null;
  }

  if (accessToken && refreshToken) {
    pendingPasswordSetup = ["invite", "recovery"].includes(type);
    const { data, error } = await cloudClient.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    if (error) throw new Error(`Supabase returned a session but it could not be stored: ${error.message}. Request a fresh invitation.`);
    cleanAuthCallbackFromUrl();
    return data?.session || null;
  }

  return null;
}

function maybeOpenPasswordSetup(session) {
  if (!pendingPasswordSetup || !session?.user) return;
  const configuredOwnerId = String(window.PORTFOLIO_CONFIG?.ownerUserId || "").trim();
  if (!configuredOwnerId || session.user.id !== configuredOwnerId) {
    pendingPasswordSetup = false;
    setTimeout(() => showAuthCallbackMessage("The invitation was accepted for a different Supabase user. Check that config.js ownerUserId exactly matches the UID shown for the invited account in Supabase → Authentication → Users."), 0);
    return;
  }
  pendingPasswordSetup = false;
  setTimeout(() => {
    const dialog = $("#passwordSetupDialog");
    if (dialog && !dialog.open) {
      const callbackType = authCallbackType;
      $("#passwordSetupIntro").textContent = callbackType === "recovery"
        ? "Your password reset link has been accepted. Create a new password for your owner account."
        : "Your account verification has been completed. Create a password for your owner account. You will use it to sign in and manage this portfolio.";
      $("#passwordSetupError").textContent = "";
      dialog.showModal();
    }
  }, 0);
}

function openPasswordSetupDialog() {
  if (!isAdmin()) { showToast("Sign in with the configured owner account before setting a password."); return; }
  $("#passwordSetupTitle").innerHTML = 'Set or change password<span class="heading-dot">.</span>';
  $("#passwordSetupIntro").textContent = "Create a new password for your owner account. This changes the password used by the Owner sign in form.";
  $("#passwordSetupError").textContent = "";
  if (!$("#passwordSetupDialog").open) $("#passwordSetupDialog").showModal();
}

// IndexedDB is used only for the standalone local-preview mode.
function openDatabase() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open("engineering-project-archive", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open local project storage."));
  });
  return dbPromise;
}
async function localGetAll() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction("projects", "readonly").objectStore("projects").getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}
async function localSave(project) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("projects", "readwrite");
    tx.objectStore("projects").put(project);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function localDelete(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("projects", "readwrite");
    tx.objectStore("projects").delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function normalizeCloudProject(row) {
  return {
    ...row,
    source: "cloud",
    tags: Array.isArray(row.tags) ? row.tags : [],
    files: Array.isArray(row.files) ? row.files : []
  };
}
async function loadProjects() {
  const localProjects = cloudEnabled ? [] : await localGetAll().catch(() => []);
  let cloudProjects = [];
  if (cloudEnabled) {
    const { data, error } = await cloudClient.from("projects").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    cloudProjects = (data || []).map(normalizeCloudProject);
  }
  currentProjects = [...seedProjects, ...cloudProjects, ...localProjects];
  renderProjects();
}
function renderProjects() {
  const term = $("#searchInput").value.trim().toLowerCase();
  const category = $("#categoryFilter").value;
  const filtered = currentProjects.filter((project) => {
    const content = `${project.title} ${project.summary} ${project.description || ""} ${(project.tags || []).join(" ")}`.toLowerCase();
    return (!term || content.includes(term)) && (category === "all" || project.category === category);
  });
  $("#projectGrid").replaceChildren();
  filtered.forEach((project, index) => {
    const card = document.createElement("article");
    card.className = "project-card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `Open ${project.title}`);
    const top = document.createElement("div"); top.className = "card-top";
    const categoryLabel = document.createElement("span"); categoryLabel.className = "card-category"; categoryLabel.textContent = `${String(index + 1).padStart(2, "0")} / ${project.category || "PROJECT"}`;
    const arrow = document.createElement("span"); arrow.className = "card-arrow"; arrow.textContent = "↗";
    top.append(categoryLabel, arrow);
    const title = document.createElement("h3"); title.textContent = project.title;
    const summary = document.createElement("p"); summary.textContent = project.summary;
    const bottom = document.createElement("div"); bottom.className = "card-bottom";
    const tags = document.createElement("div"); tags.className = "card-tags";
    (project.tags || []).slice(0, 3).forEach((tag) => { const el = document.createElement("span"); el.className = "tag"; el.textContent = tag; tags.append(el); });
    const status = document.createElement("span"); status.className = "card-status"; status.textContent = project.status || "PROJECT";
    bottom.append(tags, status);
    card.append(top, title, summary, bottom);
    card.addEventListener("click", () => openProject(project));
    card.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openProject(project); } });
    $("#projectGrid").append(card);
  });
  $("#emptyState").classList.toggle("hidden", filtered.length > 0);
  $("#projectCount").textContent = `${String(currentProjects.length).padStart(2, "0")} PROJECTS`;
}

function setModeUi() {
  const mode = $("#storageMode");
  if (cloudEnabled) {
    mode.textContent = "PUBLIC PROJECT ARCHIVE";
    $("#uploadModeNote").textContent = "Only the owner account can publish. Uploaded projects are public.";
    $("#detailStorageNote").textContent = "PUBLIC PROJECT FILES";
  } else {
    mode.textContent = "SETUP REQUIRED";
    $("#uploadModeNote").textContent = "Owner uploads are locked until Supabase is configured. Follow README.md to connect it.";
    $("#detailStorageNote").textContent = "PUBLIC ARCHIVE";
  }
  updateAuthUi();
}
function isAdmin() {
  const ownerUserId = (window.PORTFOLIO_CONFIG?.ownerUserId || "").trim();
  return Boolean(cloudEnabled && currentUser?.id && ownerUserId && currentUser.id === ownerUserId);
}
function updateAuthUi() {
  const button = $("#authButton");
  const addButton = $("#addProjectButton");
  const passwordButton = $("#setPasswordButton");
  const manageUsersButton = $("#manageUsersButton");
  passwordButton.classList.toggle("hidden", !isAdmin());
  passwordButton.disabled = !isAdmin();
  manageUsersButton.classList.toggle("hidden", !isAdmin());
  manageUsersButton.disabled = !isAdmin();
  // Keep the control clickable in every state. If Supabase is unavailable,
  // clicking it opens the sign-in dialog with a precise setup error instead
  // of silently disabling the only route to diagnostics.
  button.disabled = false;
  if (!cloudEnabled) {
    button.textContent = "Account sign in";
    button.title = "Open account sign-in and configuration status";
  } else if (currentUser) {
    button.textContent = "Sign out";
    button.title = isAdmin() ? "Signed in as the owner" : "Sign out";
  } else {
    button.textContent = "Account sign in";
    button.title = "Sign in to your account";
  }
  addButton.classList.toggle("hidden", !isAdmin());
  addButton.disabled = !isAdmin();
  addButton.title = isAdmin() ? "Add a public project" : "Only the owner account can add projects";
}

async function loadAdminUsers() {
  $("#usersError").textContent = "";
  $("#usersList").textContent = "Loading accounts…";
  if (!isAdmin()) throw new Error("Owner access is required.");
  const { data, error } = await cloudClient.functions.invoke("admin-users", { body: { action: "list" } });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  const users = Array.isArray(data?.users) ? data.users : [];
  const list = $("#usersList");
  list.replaceChildren();
  if (!users.length) {
    list.textContent = "No accounts found.";
    return;
  }
  for (const user of users) {
    const row = document.createElement("div");
    row.className = "user-row";
    const details = document.createElement("div");
    details.className = "user-details";
    const email = document.createElement("strong");
    email.textContent = user.email || "No email";
    const meta = document.createElement("small");
    const state = user.banned_until && new Date(user.banned_until) > new Date() ? "SUSPENDED" : "ACTIVE";
    meta.textContent = `${state} · created ${user.created_at ? new Date(user.created_at).toLocaleDateString() : "unknown"}`;
    details.append(email, meta);
    row.append(details);
    if (user.id !== String(window.PORTFOLIO_CONFIG?.ownerUserId || "").trim()) {
      const action = document.createElement("button");
      action.className = "text-button";
      action.type = "button";
      action.textContent = state === "SUSPENDED" ? "Restore" : "Suspend";
      action.addEventListener("click", () => manageUserAccount(state === "SUSPENDED" ? "unban" : "ban", user));
      const remove = document.createElement("button");
      remove.className = "text-button danger-text";
      remove.type = "button";
      remove.textContent = "Delete";
      remove.addEventListener("click", () => manageUserAccount("delete", user));
      row.append(action, remove);
    } else {
      const owner = document.createElement("span");
      owner.className = "owner-label";
      owner.textContent = "OWNER";
      row.append(owner);
    }
    list.append(row);
  }
}
async function manageUserAccount(action, user) {
  const verb = action === "delete" ? "permanently delete" : action === "ban" ? "suspend" : "restore";
  if (!confirm(`Are you sure you want to ${verb} ${user.email || "this account"}?`)) return;
  $("#usersError").textContent = "";
  try {
    const { data, error } = await cloudClient.functions.invoke("admin-users", {
      body: { action, userId: user.id }
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    await loadAdminUsers();
    showToast(action === "delete" ? "Account deleted." : action === "ban" ? "Account suspended." : "Account restored.");
  } catch (error) {
    $("#usersError").textContent = error.message || "Account update failed.";
  }
}
async function inviteAdminUser() {
  $("#usersError").textContent = "";
  const email = String($("#inviteUserEmail").value || "").trim();
  if (!email) {
    $("#usersError").textContent = "Enter the email address to invite.";
    return;
  }
  const button = $("#inviteUserButton");
  button.disabled = true;
  try {
    const { data, error } = await cloudClient.functions.invoke("admin-users", {
      body: { action: "invite", email }
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    $("#inviteUserEmail").value = "";
    showToast("Invitation sent.");
    await loadAdminUsers();
  } catch (error) {
    $("#usersError").textContent = error.message || "Could not send the invitation.";
  } finally {
    button.disabled = false;
  }
}

function openProject(project) {
  currentProject = project;
  currentFile = null;
  $("#detailCategory").textContent = `${project.category || "PROJECT"} / ${project.status || "ARCHIVE"}`;
  $("#detailTitle").textContent = project.title;
  $("#detailSummary").textContent = project.summary || "";
  $("#detailStatus").textContent = project.status || "PROJECT";
  $("#overviewTitle").textContent = project.title;
  $("#overviewDescription").textContent = project.description || project.summary || "";
  $("#detailTags").replaceChildren();
  (project.tags || []).forEach((tag) => { const el = document.createElement("span"); el.className = "tag"; el.textContent = tag; $("#detailTags").append(el); });
  $("#deleteProjectButton").hidden = !(project.source === "local" || (project.source === "cloud" && isAdmin()));
  renderFileList(project.files || []);
  showWorkspacePanel("overviewPanel");
  $("#activeFileLabel").textContent = "PROJECT OVERVIEW";
  $("#workspaceActions").replaceChildren();
  $("#projectDialog").showModal();
  setTimeout(() => cadViewer?.resize(), 60);
}
function renderFileList(files) {
  $("#fileList").replaceChildren();
  $("#fileCount").textContent = String(files.length).padStart(2, "0");
  if (!files.length) {
    const note = document.createElement("div"); note.className = "file-sidebar-note"; note.textContent = "No files attached yet. Add an HTML simulation, source code, documentation or exported CAD models.";
    $("#fileList").append(note);
    return;
  }
  files.forEach((file, index) => {
    const button = document.createElement("button"); button.className = "file-item"; button.type = "button";
    button.dataset.fileName = file.name;
    button.dataset.fileId = file.id || "";
    const icon = document.createElement("span"); icon.className = "file-icon";
    const kind = kindOf(file.name);
    icon.textContent = kind === "cad" ? "3D" : kind === "code" ? "<>" : kind === "image" ? "IMG" : kind === "video" ? "VID" : kind === "audio" ? "AUD" : kind === "pdf" ? "PDF" : "DOC";
    const name = document.createElement("span"); name.className = "file-name"; name.textContent = file.name;
    button.append(icon, name);
    button.addEventListener("click", () => selectFile(file, button));
    $("#fileList").append(button);
    if (index === 0 && !currentFile) setTimeout(() => button.click(), 0);
  });
}
function showWorkspacePanel(panelId) {
  ["overviewPanel", "codePanel", "cadPanel", "imagePanel", "mediaPanel", "pdfPanel", "documentPanel"].forEach((id) => $("#" + id).classList.toggle("hidden", id !== panelId));
}
function clearPreviewObjectUrl() {
  if (activePreviewObjectUrl) {
    URL.revokeObjectURL(activePreviewObjectUrl);
    activePreviewObjectUrl = null;
  }
}
function resetPreviewElements() {
  const image = $("#imagePreview");
  if (image) image.removeAttribute("src");
  const video = $("#mediaVideo");
  const audio = $("#mediaAudio");
  if (video) { video.pause(); video.removeAttribute("src"); video.load(); }
  if (audio) { audio.pause(); audio.removeAttribute("src"); audio.load(); }
  const pdf = $("#pdfPreview");
  if (pdf) pdf.removeAttribute("src");
  const html = $("#htmlPreview");
  if (html) html.srcdoc = "";
}
async function getPreviewUrl(file) {
  // Use Supabase's public URL directly for cloud files. Local preview files
  // use an object URL which is revoked when another file is selected.
  if (file.publicUrl || file.url) return file.publicUrl || file.url;
  const blob = await getFileBlob(file);
  activePreviewObjectUrl = URL.createObjectURL(blob);
  return activePreviewObjectUrl;
}
function makeWorkspaceAction(label, handler) {
  const button = document.createElement("button"); button.type = "button"; button.className = "text-button"; button.textContent = label; button.addEventListener("click", handler); $("#workspaceActions").append(button);
}
async function getFileBlob(file) {
  if (file.blob instanceof Blob) return file.blob;
  if (file.publicUrl || file.url) {
    const response = await fetch(file.publicUrl || file.url);
    if (!response.ok) throw new Error(`Could not download ${file.name} (${response.status}).`);
    return response.blob();
  }
  throw new Error("This file has no stored content.");
}
async function selectFile(file, button) {
  stopExecution();
  resetPreviewElements();
  clearPreviewObjectUrl();
  currentFile = file;
  document.querySelectorAll(".file-item").forEach((item) => item.classList.toggle("active", item === button));
  $("#activeFileLabel").textContent = file.name.toUpperCase();
  $("#workspaceActions").replaceChildren();
  makeWorkspaceAction("Download file", () => downloadFile(file).catch((error) => showToast(error.message)));
  const ext = extOf(file.name);
  const kind = kindOf(file.name);

  if (kind === "cad") {
    $("#codePanel").classList.remove("is-simulation");
    showWorkspacePanel("cadPanel");
    $("#cadPlaceholder").style.display = "flex";
    $("#cadPlaceholder").querySelector("span").textContent = "Loading model…";
    $("#cadFileInfo").textContent = `${file.name.toUpperCase()} · ORBIT / PAN / ZOOM`;
    try {
      const blob = await getFileBlob(file);
      const modelFile = new File([blob], file.name, { type: file.mime || blob.type || "application/octet-stream" });
      if (!cadViewer) {
        if (!cadViewerClassPromise) cadViewerClassPromise = import("./cad-viewer.js").then((module) => module.CadViewer);
        const CadViewerClass = await cadViewerClassPromise;
        cadViewer = new CadViewerClass($("#cadStage"));
      }
      await cadViewer.load(modelFile);
      $("#cadPlaceholder").style.display = "none";
      setTimeout(() => cadViewer?.resize(), 60);
    } catch (error) {
      $("#cadPlaceholder").style.display = "flex";
      $("#cadPlaceholder").querySelector("strong").textContent = "MODEL COULD NOT BE DISPLAYED";
      $("#cadPlaceholder").querySelector("span").textContent = error.message;
    }
    return;
  }

  if (kind === "code") {
    showWorkspacePanel("codePanel");
    const isHtml = ext === "html";
    const isPython = ext === "py";
    const isNotebook = ext === "ipynb";
    $("#codePanel").classList.toggle("is-simulation", isHtml);
    $("#editorFilename").textContent = file.name;
    $("#editorLanguage").textContent = isHtml ? "BROWSER SIMULATION · HTML" : isPython ? "PYTHON · WEBASSEMBLY" : ext.toUpperCase();
    $("#codeEditor").value = "Loading file…";
    $("#codeEditor").readOnly = true;
    $("#plotOutput").replaceChildren();
    $("#htmlPreview").classList.add("hidden");
    $("#runnerControls").classList.toggle("hidden", !(isHtml || isPython));
    $("#runCodeButton").textContent = isPython ? "▶ Run Python" : "▶ Run simulation";
    $("#runCodeButton").disabled = false;
    $("#stopCodeButton").disabled = true;
    $("#runnerNote").textContent = isPython
      ? "Python runs in your browser; the first run downloads the runtime."
      : "Runs locally in the visitor's browser.";

    if (isHtml) {
      showOutput("This is a browser-native simulation. Press Run simulation to launch it in an isolated preview. Upload any companion JavaScript/CSS/assets with this project and reference them by filename.");
    } else if (isPython) {
      showOutput("Python is executable in the browser using Pyodide/WebAssembly. Press Run Python. Supporting .py, .csv, .tsv, .json, .txt and .md files in this project are made available to the script.");
    } else if (isNotebook) {
      showOutput("Jupyter notebook file. Download it and open it in Google Colab or Jupyter. The portfolio does not execute notebooks itself.");
      const colab = document.createElement("a");
      colab.className = "text-button";
      colab.href = "https://colab.research.google.com/";
      colab.target = "_blank";
      colab.rel = "noopener noreferrer";
      colab.textContent = "Open Google Colab";
      $("#workspaceActions").append(colab);
    } else {
      const entryFile = (currentProject?.files || []).find((item) => extOf(item.name) === "html");
      showOutput(entryFile
        ? "Supporting JavaScript source. Select the project's HTML entry file to launch the interactive simulation."
        : "JavaScript source preview. To make this project runnable for visitors, add an HTML entry file that loads this script.");
      if (entryFile) {
        makeWorkspaceAction("Launch simulation", () => {
          const entryButton = Array.from(document.querySelectorAll(".file-item")).find((item) => item.dataset.fileName === entryFile.name);
          selectFile(entryFile, entryButton || null);
        });
      }
    }

    try {
      const blob = await getFileBlob(file);
      const content = await blob.text();
      if (currentFile === file) $("#codeEditor").value = content;
    } catch (error) {
      $("#codeEditor").value = `// Could not load file\n// ${error.message}`;
    }
    return;
  }

  if (kind === "image") {
    $("#codePanel").classList.remove("is-simulation");
    showWorkspacePanel("imagePanel");
    const image = $("#imagePreview");
    const info = $("#imagePreviewInfo");
    image.removeAttribute("src");
    image.alt = file.name;
    info.textContent = `Loading ${file.name}…`;
    try {
      const previewUrl = await getPreviewUrl(file);
      if (currentFile !== file) return;
      image.onload = () => {
        if (currentFile !== file) return;
        const dimensions = image.naturalWidth && image.naturalHeight ? ` · ${image.naturalWidth} × ${image.naturalHeight} px` : "";
        info.textContent = `${file.name}${dimensions} · ${formatBytes(file.size || 0)}`;
      };
      image.onerror = () => { info.textContent = `Could not display ${file.name}. Try PNG, JPG, GIF, WebP or SVG.`; };
      image.src = previewUrl;
    } catch (error) {
      info.textContent = error.message || "Image preview could not be loaded.";
    }
    return;
  }

  if (kind === "video" || kind === "audio") {
    $("#codePanel").classList.remove("is-simulation");
    showWorkspacePanel("mediaPanel");
    const video = $("#mediaVideo");
    const audio = $("#mediaAudio");
    video.pause(); audio.pause();
    video.removeAttribute("src"); audio.removeAttribute("src");
    video.classList.toggle("hidden", kind !== "video");
    audio.classList.toggle("hidden", kind !== "audio");
    $("#mediaPreviewInfo").textContent = `Loading ${file.name}…`;
    try {
      const previewUrl = await getPreviewUrl(file);
      if (currentFile !== file) return;
      const element = kind === "video" ? video : audio;
      element.src = previewUrl;
      element.load();
      element.onerror = () => { $("#mediaPreviewInfo").textContent = `This browser could not decode ${file.name}. Try MP4 (H.264) or WebM video.`; };
      element.onloadedmetadata = () => {
        if (currentFile !== file) return;
        const duration = Number.isFinite(element.duration) ? ` · ${element.duration.toFixed(1)} s` : "";
        const dimensions = kind === "video" && element.videoWidth ? ` · ${element.videoWidth} × ${element.videoHeight} px` : "";
        $("#mediaPreviewInfo").textContent = `${file.name}${dimensions}${duration} · ${formatBytes(file.size || 0)}`;
      };
    } catch (error) {
      $("#mediaPreviewInfo").textContent = error.message || "Media preview could not be loaded.";
    }
    return;
  }

  if (kind === "pdf") {
    $("#codePanel").classList.remove("is-simulation");
    showWorkspacePanel("pdfPanel");
    $("#pdfPreviewInfo").textContent = `Loading ${file.name}…`;
    try {
      const previewUrl = await getPreviewUrl(file);
      if (currentFile !== file) return;
      $("#pdfPreview").src = previewUrl;
      $("#pdfDownloadFallback").href = previewUrl;
      $("#pdfDownloadFallback").download = file.name;
      $("#pdfPreviewInfo").textContent = `${file.name} · ${formatBytes(file.size || 0)}`;
    } catch (error) {
      $("#pdfPreviewInfo").textContent = error.message || "PDF preview could not be loaded.";
    }
    return;
  }

  $("#codePanel").classList.remove("is-simulation");
  showWorkspacePanel("documentPanel");
  $("#documentContent").textContent = "Loading file…";
  try {
    const blob = await getFileBlob(file);
    const text = await blob.text();
    $("#documentContent").textContent = text.slice(0, 500000) + (text.length > 500000 ? "\n\n[Preview truncated at 500 KB]" : "");
  } catch (error) {
    $("#documentContent").textContent = error.message;
  }
}
async function downloadFile(file) {
  const blob = await getFileBlob(file);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a"); link.href = url; link.download = file.name; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function showOutput(text, isError = false) {
  $("#codeOutput").textContent = text || (isError ? "Preview failed." : "Ready.");
  $("#codeOutput").style.color = isError ? "#ffaaa1" : "#a9c1b8";
}
function stopExecution() {
  if (pythonWorker && pythonPendingRuns.size) {
    const worker = pythonWorker;
    pythonWorker = null;
    worker.terminate();
    for (const pending of pythonPendingRuns.values()) {
      pending.reject(new Error("Python execution stopped by the user."));
    }
    pythonPendingRuns.clear();
  }
  const preview = $("#htmlPreview");
  if (preview) {
    preview.srcdoc = "";
    preview.classList.add("hidden");
  }
  const stopButton = $("#stopCodeButton");
  if (stopButton) stopButton.disabled = true;
  const runButton = $("#runCodeButton");
  if (runButton) runButton.disabled = false;
  const note = $("#runnerNote");
  if (note) note.textContent = "Execution stopped. Run it again when ready.";
}
function injectSimulationBootstrap(html, baseUrl) {
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri https: blob:; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https: blob:; style-src 'unsafe-inline' https:; img-src data: blob: https:; media-src data: blob: https:; connect-src https: wss:; font-src data: https:; worker-src blob: https:; frame-src https:; form-action 'none'; object-src 'none';">`;
  const base = baseUrl ? `<base href="${String(baseUrl).replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">` : "";
  const injected = `${csp}${base}`;
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (match) => `${match}${injected}`);
  if (/<html\b[^>]*>/i.test(html)) return html.replace(/<html\b[^>]*>/i, (match) => `${match}<head>${injected}</head>`);
  return `<!doctype html><html><head><meta charset="utf-8">${injected}</head><body>${html}</body></html>`;
}
function ensurePythonWorker() {
  if (pythonWorker) return pythonWorker;
  const worker = new Worker("./python-worker.js");
  worker.addEventListener("message", (event) => {
    const data = event.data || {};
    const pending = pythonPendingRuns.get(data.requestId);
    if (!pending) return;
    if (data.type === "status") {
      if (currentFile === pending.file) $("#runnerNote").textContent = data.message || "Running Python…";
      return;
    }
    pythonPendingRuns.delete(data.requestId);
    if (data.ok) pending.resolve(data.payload || {});
    else pending.reject(new Error(data.error || "Python execution failed."));
  });
  worker.addEventListener("error", (event) => {
    const error = new Error(event.message || "The Python worker failed to load.");
    for (const pending of pythonPendingRuns.values()) pending.reject(error);
    pythonPendingRuns.clear();
    worker.terminate();
    if (pythonWorker === worker) pythonWorker = null;
  });
  pythonWorker = worker;
  return worker;
}

async function runPythonSelected() {
  const file = currentFile;
  if (!file || extOf(file.name) !== "py") return;
  const runButton = $("#runCodeButton");
  const stopButton = $("#stopCodeButton");
  runButton.disabled = true;
  stopButton.disabled = false;
  $("#plotOutput").replaceChildren();
  showOutput("Preparing the Python environment…");
  $("#runnerNote").textContent = "Loading the browser-based Python runtime.";

  try {
    const code = $("#codeEditor").value;
    if (!code.trim()) throw new Error("The selected Python file is empty.");

    // Include sibling source/data files so multi-file projects can import
    // modules such as constants.py and dynamics.py or read CSV/JSON data.
    const companionExtensions = new Set(["py", "csv", "tsv", "json", "txt", "md"]);
    const companionFiles = [];
    let companionBytes = 0;
    for (const candidate of currentProject?.files || []) {
      if (candidate === file || (candidate.id && candidate.id === file.id) || candidate.name === file.name) continue;
      if (!companionExtensions.has(extOf(candidate.name))) continue;
      const blob = await getFileBlob(candidate);
      companionBytes += blob.size || 0;
      if (companionBytes > 15 * 1024 * 1024) {
        throw new Error("Supporting text/data files exceed the 15 MB combined browser-runner limit. Remove some files or split the dataset.");
      }
      companionFiles.push({ name: candidate.name, content: await blob.text() });
    }
    if (currentFile !== file) return;

    const requestId = "python-" + (++pythonRequestSequence);
    const worker = ensurePythonWorker();
    const payload = await new Promise((resolve, reject) => {
      pythonPendingRuns.set(requestId, { resolve, reject, file });
      worker.postMessage({ requestId, code, entryFileName: file.name, files: companionFiles });
    });

    if (currentFile !== file) return;
    showOutput(payload.stdout || "Execution completed. The script did not print text output.");
    for (const [index, plot] of (payload.plots || []).entries()) {
      const image = document.createElement("img");
      image.alt = "Python plot " + (index + 1);
      image.src = "data:image/png;base64," + plot;
      $("#plotOutput").append(image);
    }
    $("#runnerNote").textContent = "Python finished in this browser. No server-side Python execution was used.";
  } catch (error) {
    if (currentFile !== file) return;
    if ((error.message || "").includes("stopped by the user")) {
      showOutput("Python execution stopped.");
      $("#runnerNote").textContent = "Execution stopped.";
    } else {
      showOutput(error.message || String(error), true);
      $("#runnerNote").textContent = "Python execution failed.";
    }
  } finally {
    if (currentFile === file) {
      runButton.disabled = false;
      stopButton.disabled = true;
    }
  }
}

async function runSelectedCode() {
  if (!currentFile) return;
  const ext = extOf(currentFile.name);
  if (ext === "py") {
    await runPythonSelected();
    return;
  }
  if (ext !== "html") {
    showOutput("Select an HTML simulation or Python source file to run it in the browser.", true);
    return;
  }
  const code = $("#codeEditor").value;
  const preview = $("#htmlPreview");
  preview.srcdoc = "";
  preview.srcdoc = injectSimulationBootstrap(code, currentFile.publicUrl || currentFile.url || "");
  preview.classList.remove("hidden");
  $("#runCodeButton").disabled = false;
  $("#stopCodeButton").disabled = false;
  $("#runnerNote").textContent = "Running in this visitor's browser. The site does not execute code on a server.";
  showOutput("Simulation launched in an isolated browser frame. Select Stop to end it.");
}
function showAddDialog() {
  setFormError("");
  if (!cloudEnabled || !isAdmin()) {
    showToast("Only the authenticated owner account can publish projects.");
    return;
  }
  $("#addDialog").showModal();
}
async function saveNewProject(form) {
  const formData = new FormData(form);
  const title = String(formData.get("title") || "").trim();
  const summary = String(formData.get("summary") || "").trim();
  const files = Array.from($("#projectFilesInput").files || []);
  if (!title || !summary) throw new Error("Project title and one-line summary are required.");
  if (files.some((file) => file.size > MAX_FILE_SIZE)) throw new Error("Each file must be 30 MB or smaller.");
  for (const file of files) {
    const ext = extOf(file.name);
    if (!allowedExtensions.has(ext)) throw new Error(`Unsupported file extension: .${ext || "(none)"}`);
  }
  if (!cloudEnabled || !isAdmin()) {
    throw new Error("Owner access is required. Connect Supabase and sign in with the configured owner account.");
  }
  const projectId = crypto.randomUUID();
  const cloudFiles = [];
  const uploadedPaths = [];
  try {
    for (const file of files) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "").slice(-120);
      if (!safeName) throw new Error(`Invalid file name: ${file.name}`);
      const path = `${projectId}/${safeName}`;
      if (uploadedPaths.includes(path)) throw new Error(`Two uploaded files have the same stored name (${safeName}). Rename one of them and try again.`);
      const contentType = mimeTypeForFile(file);
      const { error: uploadError } = await cloudClient.storage.from("project-files").upload(path, file, { upsert: false, contentType });
      if (uploadError) throw uploadError;
      uploadedPaths.push(path);
      const { data: publicData } = cloudClient.storage.from("project-files").getPublicUrl(path);
      cloudFiles.push({ id: crypto.randomUUID(), name: file.name, size: file.size, mime: contentType, kind: kindOf(file.name), path, publicUrl: publicData.publicUrl });

      // If a secured converter has been deployed, create a browser-viewable STL
      // alongside the original STEP file. The original remains downloadable.
      if (["step", "stp"].includes(extOf(file.name))) {
        const converterUrl = String(window.PORTFOLIO_CONFIG?.cadConverterUrl || "").trim().replace(/\/+$/, "");
        if (converterUrl) {
          const { data: sessionData, error: sessionError } = await cloudClient.auth.getSession();
          if (sessionError) throw sessionError;
          const accessToken = sessionData?.session?.access_token;
          if (!accessToken) throw new Error("Your owner session expired. Sign in again before converting STEP files.");

          const conversionForm = new FormData();
          conversionForm.append("file", file, file.name);
          const conversionResponse = await fetch(`${converterUrl}/convert/step-to-stl`, {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}` },
            body: conversionForm
          });
          if (!conversionResponse.ok) {
            let detail = `CAD conversion failed (${conversionResponse.status}).`;
            try {
              const body = await conversionResponse.json();
              if (body?.detail) detail = String(body.detail);
            } catch (_) {}
            throw new Error(detail);
          }
          const meshBlob = await conversionResponse.blob();
          if (!meshBlob.size) throw new Error(`The converter returned an empty mesh for ${file.name}.`);
          const previewName = `${safeName.replace(/\\.(step|stp)$/i, "")}.preview.stl`;
          const previewPath = `${projectId}/${previewName}`;
          if (uploadedPaths.includes(previewPath)) throw new Error(`Generated CAD preview filename conflicts with an uploaded file: ${previewName}`);
          const previewFile = new File([meshBlob], previewName, { type: "model/stl" });
          const { error: previewUploadError } = await cloudClient.storage.from("project-files").upload(previewPath, previewFile, {
            upsert: false,
            contentType: "model/stl"
          });
          if (previewUploadError) throw previewUploadError;
          uploadedPaths.push(previewPath);
          const { data: previewPublicData } = cloudClient.storage.from("project-files").getPublicUrl(previewPath);
          cloudFiles.push({
            id: crypto.randomUUID(),
            name: previewName,
            size: previewFile.size,
            mime: "model/stl",
            kind: "cad",
            path: previewPath,
            publicUrl: previewPublicData.publicUrl
          });
        }
      }
    }
    const row = {
      id: projectId,
      slug: `${safeSlug(title)}-${projectId.slice(0, 8)}`,
      title,
      category: String(formData.get("category") || "Research"),
      status: String(formData.get("status") || "In progress"),
      summary,
      description: String(formData.get("description") || "").trim(),
      tags: String(formData.get("tags") || "").split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 12),
      files: cloudFiles
    };
    const { error } = await cloudClient.from("projects").insert(row);
    if (error) throw error;
  } catch (error) {
    // Avoid leaving orphaned Storage objects if a multi-file upload or row insert fails.
    if (uploadedPaths.length) {
      await cloudClient.storage.from("project-files").remove(uploadedPaths).catch(() => {});
    }
    throw error;
  }
  await loadProjects();
}

async function deleteCurrentProject() {
  if (!currentProject || !["local", "cloud"].includes(currentProject.source)) return;
  if (!confirm(`Delete "${currentProject.title}" and its uploaded files?`)) return;
  try {
    if (currentProject.source === "local") {
      await localDelete(currentProject.id);
    } else {
      if (!isAdmin()) throw new Error("Owner access is required to delete a public project.");
      const paths = (currentProject.files || []).map((file) => file.path).filter(Boolean);
      if (paths.length) {
        const { error: storageError } = await cloudClient.storage.from("project-files").remove(paths);
        if (storageError) throw storageError;
      }
      const { error } = await cloudClient.from("projects").delete().eq("id", currentProject.id);
      if (error) throw error;
    }
    $("#projectDialog").close();
    await loadProjects();
    showToast("Project deleted.");
  } catch (error) { showToast(error.message || "Could not delete project."); }
}

async function signInOrOut() {
  if (cloudEnabled && currentUser) {
    const { error } = await cloudClient.auth.signOut();
    if (error) showToast(error.message); else showToast("Signed out.");
    return;
  }
  $("#authError").textContent = cloudEnabled
    ? ""
    : (cloudInitError || "Supabase is not connected. Check config.js and reload this page.");
  $("#authDialog").showModal();
}
async function initCloud() {
  const config = window.PORTFOLIO_CONFIG || {};
  const ownerUserId = String(config.ownerUserId || "").trim();
  const validUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ownerUserId);
  if (!config.supabaseUrl || !config.supabasePublishableKey || !ownerUserId) {
    cloudInitError = "Supabase is not configured yet. Fill in supabaseUrl, supabasePublishableKey and ownerUserId in config.js, then reload.";
    return false;
  }
  if (!validUuid) {
    cloudInitError = "The ownerUserId in config.js is not a valid Supabase user ID (UUID). Copy the User UID from Authentication → Users.";
    return false;
  }
  if (!window.supabase?.createClient) {
    cloudInitError = "The Supabase JavaScript library did not load. Check your internet connection or try reloading the page.";
    return false;
  }
  try {
    // We process callback URLs explicitly below. This supports Supabase's
    // token_hash email-template route as well as legacy implicit and PKCE links.
    // Use PKCE and handle the returned code/token explicitly below.
    cloudClient = window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: "pkce" }
    });
    cloudEnabled = true;
    cloudClient.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") { pendingPasswordSetup = true; authCallbackType = "recovery"; }
      currentUser = session?.user || null;
      updateAuthUi();
      maybeOpenPasswordSetup(session);
      // Avoid making Supabase data requests while the Auth event lock is held.
      if (cloudEnabled && event !== "TOKEN_REFRESHED") {
        setTimeout(() => loadProjects().catch((error) => showToast(`Could not refresh projects: ${error.message}`)), 0);
      }
    });

    let callbackSession = null;
    try {
      callbackSession = await processAuthCallback();
    } catch (callbackError) {
      pendingPasswordSetup = false;
      showAuthCallbackMessage(callbackError.message || "The authentication link could not be processed.");
      cleanAuthCallbackFromUrl();
    }

    const { data, error } = await cloudClient.auth.getSession();
    if (error) throw error;
    const activeSession = callbackSession || data?.session || null;
    currentUser = activeSession?.user || null;
    if (pendingPasswordSetup && currentUser) maybeOpenPasswordSetup(activeSession);
    updateAuthUi();
    return true;
  } catch (error) {
    console.error("Supabase initialization error", error);
    cloudInitError = `Supabase could not initialize: ${error.message || String(error)}`;
    cloudClient = null; cloudEnabled = false;
    return false;
  }
}

function wireEvents() {
  $("#searchInput").addEventListener("input", renderProjects);
  $("#categoryFilter").addEventListener("change", renderProjects);
  $("#addProjectButton").addEventListener("click", showAddDialog);
  $("#authButton").addEventListener("click", signInOrOut);
  $("#setPasswordButton").addEventListener("click", openPasswordSetupDialog);
  $("#closePasswordSetupDialog").addEventListener("click", () => $("#passwordSetupDialog").close());
  $("#passwordSetupForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector('button[type="submit"]');
    $("#passwordSetupError").textContent = "";
    if (!isAdmin()) { $("#passwordSetupError").textContent = "Only the configured owner account can set this password."; return; }
    const data = new FormData(form);
    const password = String(data.get("password") || "");
    const confirmation = String(data.get("confirmPassword") || "");
    if (password.length < 10) { $("#passwordSetupError").textContent = "Use a password with at least 10 characters."; return; }
    if (password !== confirmation) { $("#passwordSetupError").textContent = "The passwords do not match."; return; }
    submitButton.disabled = true;
    submitButton.textContent = "Saving…";
    try {
      const { error } = await cloudClient.auth.updateUser({ password });
      if (error) throw error;
      form.reset();
      $("#passwordSetupDialog").close();
      cleanAuthCallbackFromUrl();
      pendingPasswordSetup = false;
      authCallbackType = null;
      showToast("Owner password saved. Use it for future sign-ins.");
      updateAuthUi();
    } catch (error) {
      $("#passwordSetupError").textContent = error.message || "Could not save the password.";
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = "Save password";
    }
  });
  $("#closeProjectDialog").addEventListener("click", () => $("#projectDialog").close());
  $("#closeAddDialog").addEventListener("click", () => $("#addDialog").close());
  $("#closeAuthDialog").addEventListener("click", () => $("#authDialog").close());
  $("#manageUsersButton").addEventListener("click", async () => {
    if (!isAdmin()) return;
    $("#usersDialog").showModal();
    try { await loadAdminUsers(); } catch (error) { $("#usersList").textContent = ""; $("#usersError").textContent = error.message || "Could not load accounts."; }
  });
  $("#closeUsersDialog").addEventListener("click", () => $("#usersDialog").close());
  $("#refreshUsersButton").addEventListener("click", async () => {
    try { await loadAdminUsers(); } catch (error) { $("#usersError").textContent = error.message || "Could not refresh accounts."; }
  });
  $("#inviteUserButton").addEventListener("click", inviteAdminUser);
  $("#runCodeButton").addEventListener("click", runSelectedCode);
  $("#stopCodeButton").addEventListener("click", stopExecution);
  $("#clearOutputButton").addEventListener("click", () => { showOutput("Output cleared."); $("#plotOutput").replaceChildren(); });
  $("#resetCameraButton").addEventListener("click", () => cadViewer?.reset());
  $("#fitModelButton").addEventListener("click", () => cadViewer?.fit());
  $("#deleteProjectButton").addEventListener("click", deleteCurrentProject);
  $("#addProjectForm").addEventListener("submit", async (event) => {
    event.preventDefault(); setFormError(""); $("#saveProjectButton").disabled = true; $("#saveProjectButton").textContent = "Saving…";
    try {
      await saveNewProject(event.currentTarget);
      $("#addDialog").close(); event.currentTarget.reset();
      showToast(cloudEnabled ? "Project published to the public archive." : "Project saved in this browser.");
    } catch (error) { setFormError(error.message || String(error)); }
    finally { $("#saveProjectButton").disabled = false; $("#saveProjectButton").textContent = "Save project"; }
  });
  $("#authForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    $("#authError").textContent = "";
    const submitButton = event.currentTarget.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    submitButton.textContent = "Signing in…";
    try {
      if (!cloudEnabled || !cloudClient) throw new Error(cloudInitError || "Supabase is not connected. Check config.js and reload the page.");
      const data = new FormData(event.currentTarget);
      const { data: authData, error } = await cloudClient.auth.signInWithPassword({
        email: String(data.get("email")).trim(),
        password: String(data.get("password"))
      });
      if (error) throw error;
      if (!authData?.user?.id) throw new Error("Supabase did not return a valid user session.");
      $("#authDialog").close();
      event.currentTarget.reset();
      showToast(authData.user.id === String(window.PORTFOLIO_CONFIG?.ownerUserId || "").trim()
        ? "Owner sign-in successful. Publishing controls are available."
        : "Account sign-in successful. Public archive access is available.");
      updateAuthUi();
    } catch (error) {
      $("#authError").textContent = error.message || "Sign-in failed.";
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = "Sign in";
    }
  });
  $("#createAccountButton").addEventListener("click", async () => {
    $("#authError").textContent = "";
    if (!cloudEnabled || !cloudClient) {
      $("#authError").textContent = cloudInitError || "Supabase is not connected. Check config.js and reload.";
      return;
    }
    const email = String($("#authForm").elements.email.value || "").trim();
    const password = String($("#authForm").elements.password.value || "");
    if (!email) {
      $("#authError").textContent = "Enter your email address first.";
      return;
    }
    if (password.length < 10) {
      $("#authError").textContent = "Choose a password with at least 10 characters.";
      return;
    }
    const button = $("#createAccountButton");
    button.disabled = true;
    button.textContent = "Creating account…";
    try {
      const { data, error } = await cloudClient.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: window.location.href }
      });
      if (error) throw error;
      if (data?.session && data?.user) {
        currentUser = data.user;
        updateAuthUi();
        $("#authDialog").close();
        showToast("Account created and signed in. Project publishing remains owner-only.");
      } else {
        $("#authMessage").textContent = "Account request received. Check your email to confirm the address, then sign in.";
        showToast("Check your email to confirm your new account.");
      }
    } catch (error) {
      $("#authError").textContent = error.message || "Could not create the account.";
    } finally {
      button.disabled = false;
      button.textContent = "Create account";
    }
  });
  $("#forgotPasswordButton").addEventListener("click", async () => {
    $("#authError").textContent = "";
    const email = String($("#authForm").elements.email.value || "").trim();
    if (!email) { $("#authError").textContent = "Enter your owner email address first."; return; }
    const button = $("#forgotPasswordButton");
    button.disabled = true;
    button.textContent = "Sending…";
    try {
      if (!cloudEnabled || !cloudClient) throw new Error(cloudInitError || "Supabase is not connected. Check config.js and reload the page.");
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const { error } = await cloudClient.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw error;
      $("#authDialog").close();
      showToast("Password reset email sent. Open its link in this browser to set a new password.");
    } catch (error) {
      $("#authError").textContent = error.message || "Could not send a password reset email.";
    } finally {
      button.disabled = false;
      button.textContent = "Forgot password?";
    }
  });
  $("#projectDialog").addEventListener("close", () => {
    stopExecution();
    resetPreviewElements();
    clearPreviewObjectUrl();
  });
  $("#projectFilesInput").addEventListener("change", (event) => {
    const files = Array.from(event.target.files || []);
    const count = files.length;
    $("#uploadModeNote").textContent = `${count} file${count === 1 ? "" : "s"} selected · maximum 30 MB per file.`;
  });
}

async function init() {
  $("#year").textContent = new Date().getFullYear();
  wireEvents();
  const configured = await initCloud();
  setModeUi();
  if (configured && pendingPasswordSetup && !currentUser) {
    setTimeout(() => {
      if (pendingPasswordSetup && !currentUser) {
        pendingPasswordSetup = false;
        showAuthCallbackMessage("The password-reset link did not create a sign-in session. Request a fresh password-reset email, then open the newest link in this browser. No custom email template is required for the direct owner-account setup described in README.md.");
      }
    }, 1200);
  }
  if (!configured) {
    if (pendingPasswordSetup) {
      showAuthCallbackMessage("This page received an authentication link, but Supabase is not connected. Check config.js (project URL, publishable key and owner UID), then reload the page.");
    }
    cloudEnabled = false;
    $("#addProjectButton").classList.add("hidden");
    $("#addProjectButton").disabled = true;
    $("#uploadModeNote").textContent = "Owner uploads are disabled until Supabase is configured. See README.md for the secure setup.";
  }
  try { await loadProjects(); }
  catch (error) {
    console.error(error);
    currentProjects = seedProjects;
    renderProjects();
    showToast(`Project list could not be loaded: ${error.message}`);
  }
}

init().catch((error) => {
  console.error(error);
  showToast(`Startup error: ${error.message || error}`);
});
