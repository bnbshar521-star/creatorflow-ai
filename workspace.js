(() => {
  "use strict";
  const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
  const SUPABASE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
  const pageParams = new URLSearchParams(location.search);
  const previewOnly = pageParams.get("view") === "preview";
  const requestedProjectId = pageParams.get("project_id") || "";
  if (previewOnly) document.body.classList.add("preview-only");
  const $ = (id) => document.getElementById(id);
  const client = window.supabase?.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
  });
  let session = null;
  let projects = [];
  let activeProject = null;
  let files = [];
  let selectedPath = "";
  let busy = false;

  function status(message, kind = "") {
    const el = $("buildStatus");
    el.textContent = message;
    el.className = "status" + (kind ? " " + kind : "");
  }
  function authStatus(message) { $("authStatus").textContent = message; }
  function setBusy(value) {
    busy = value;
    $("buildBtn").disabled = value;
    $("buildBtn").textContent = value ? "Building…" : "Build project";
  }
  async function accessToken(forceRefresh = false) {
    let result = forceRefresh
      ? await client.auth.refreshSession()
      : await client.auth.getSession();
    if (!forceRefresh && (!result.data?.session?.access_token ||
        (result.data.session.expires_at && result.data.session.expires_at * 1000 < Date.now() + 60000))) {
      result = await client.auth.refreshSession();
    }
    if (result.error || !result.data?.session?.access_token) {
      throw new Error("Your sign-in session expired. Please sign in again.");
    }
    return result.data.session.access_token;
  }
  async function api(path, options = {}) {
    let token = await accessToken();
    const send = () => fetch(path, {
      ...options,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...(options.headers || {}) }
    });
    let response = await send();
    if (response.status === 401) {
      token = await accessToken(true);
      response = await send();
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Workspace request failed.");
    return data;
  }
  function showSignedIn(user) {
    $("authPanel").classList.add("hidden");
    $("workspace").classList.remove("hidden");
    $("signOutBtn").classList.remove("hidden");
    if (user?.email) $("signOutBtn").title = user.email;
  }
  function showSignedOut() {
    $("authPanel").classList.remove("hidden");
    $("workspace").classList.add("hidden");
    $("signOutBtn").classList.add("hidden");
  }
  function renderProjectList() {
    const list = $("projectList");
    list.replaceChildren();
    if (!projects.length) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "No projects yet. Create your first one.";
      list.appendChild(empty);
      return;
    }
    for (const project of projects) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "project-item" + (activeProject?.id === project.id ? " active" : "");
      button.textContent = project.name;
      button.addEventListener("click", () => loadProject(project.id));
      list.appendChild(button);
    }
  }
  async function loadProjects(preferredId = "") {
    const result = await api("/api/project-files");
    projects = Array.isArray(result.projects) ? result.projects : [];
    renderProjectList();
    if (preferredId) {
      if (projects.some(p => p.id === preferredId)) return loadProject(preferredId);
      if (previewOnly) { clearWorkspace(); status("The requested project was not found in this account.", "error"); return; }
    }
    if (activeProject && projects.some(p => p.id === activeProject.id)) return loadProject(activeProject.id);
    if (projects[0]) return loadProject(projects[0].id);
    clearWorkspace();
  }
  function updateDirectPreviewLink() {
    const row = document.querySelector(".build-row");
    if (!row) return;
    let link = $("buildPreviewLink");
    if (!link) {
      link = document.createElement("a");
      link.id = "buildPreviewLink";
      link.className = "btn ghost hidden";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Open direct preview";
      link.setAttribute("aria-label", "Open the generated project preview directly");
      const buildButton = $("buildBtn");
      if (buildButton?.nextSibling) row.insertBefore(link, buildButton.nextSibling);
      else row.appendChild(link);
    }
    const hasHtml = files.some(file => /(^|\/)index\.html$/i.test(file.path) || /\.html$/i.test(file.path));
    if (!activeProject?.id || !hasHtml) {
      link.classList.add("hidden");
      link.removeAttribute("href");
      return;
    }
    link.href = new URL("/workspace.html?project_id=" + encodeURIComponent(activeProject.id) + "&view=preview", location.origin).href;
    link.classList.remove("hidden");
  }

  function clearWorkspace() {
    activeProject = null; files = []; selectedPath = "";
    updateDirectPreviewLink();
    resetPublicationUi();
    $("projectTitle").textContent = "Create a website or app";
    $("projectBadge").textContent = "No project selected";
    $("projectName").value = "";
    $("fileCount").textContent = "0 files";
    $("downloadProjectBtn").disabled = true;
    $("fileList").textContent = "Generated files will appear here.";
    $("fileEditor").value = "";
    $("fileEditor").disabled = true;
    $("saveFileBtn").disabled = true;
    $("downloadFileBtn").disabled = true;
    $("refreshPreviewBtn").disabled = true;
    $("previewFrame").classList.add("hidden");
    $("previewEmpty").classList.remove("hidden");
    renderProjectList();
  }
  async function loadProject(id) {
    status("Loading project…");
    try {
      const result = await api("/api/project-files?project_id=" + encodeURIComponent(id));
      activeProject = result.project;
      files = Array.isArray(result.files) ? result.files.map(f => ({ path:f.path, content:f.content, mime_type:f.mime_type })) : [];
      selectedPath = files[0]?.path || "";
      $("projectTitle").textContent = activeProject.name;
      document.title = activeProject.name + (previewOnly ? " · Preview" : " · CreatorFlow Workspace");
      const editLink = $("editProjectBtn");
      if (editLink) {
        editLink.href = "/workspace.html?project_id=" + encodeURIComponent(activeProject.id);
        if (previewOnly) editLink.classList.remove("hidden");
      }
      $("projectName").value = activeProject.name;
      $("projectBadge").textContent = files.length + " saved files";
      $("fileCount").textContent = files.length + " files";
      updateDirectPreviewLink();
    $("downloadProjectBtn").disabled = files.length === 0;
      renderFiles();
      renderProjectList();
      if (selectedPath) selectFile(selectedPath);
      refreshPreview();
      await refreshPublication();
      status("Project loaded.", "ok");
    } catch (error) { status(error.message, "error"); }
  }
  function renderFiles() {
    const list = $("fileList");
    list.replaceChildren();
    if (!files.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "This project has no source files yet.";
      list.appendChild(empty);
      return;
    }
    for (const file of files) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "file-chip" + (file.path === selectedPath ? " active" : "");
      button.textContent = file.path;
      button.title = file.path;
      button.addEventListener("click", () => selectFile(file.path));
      list.appendChild(button);
    }
  }
  function selectFile(path) {
    const file = files.find(f => f.path === path);
    if (!file) return;
    selectedPath = path;
    $("fileEditor").value = file.content;
    $("fileEditor").disabled = false;
    $("saveFileBtn").disabled = false;
    $("downloadFileBtn").disabled = false;
    renderFiles();
  }
  function clearPreview() {
    $("previewFrame").classList.add("hidden");
    $("previewEmpty").classList.remove("hidden");
    $("refreshPreviewBtn").disabled = true;
    $("openPreviewBtn").disabled = true;
  }
  function makePreviewDocument() {
    const htmlFile = files.find(f => f.path.toLowerCase() === "index.html") ||
      files.find(f => /(^|\/)index\.html$/i.test(f.path)) ||
      files.find(f => /\.html$/i.test(f.path));
    if (!htmlFile) return "";
    const byPath = new Map(files.map(file => [file.path.replace(/^\.\//, ""), file]));
    const resolveLocal = (from, reference) => {
      const clean = String(reference || "").split(/[?#]/, 1)[0];
      if (!clean || /^(?:[a-z]+:|\/\/|data:|blob:|#)/i.test(clean)) return "";
      const parts = (clean.startsWith("/") ? [] : from.split("/").slice(0, -1)).concat(clean.replace(/^\//, "").split("/"));
      const normalized = [];
      for (const part of parts) {
        if (!part || part === ".") continue;
        if (part === "..") { if (!normalized.length) return ""; normalized.pop(); }
        else normalized.push(part);
      }
      return normalized.join("/");
    };
    const parsed = new DOMParser().parseFromString(htmlFile.content, "text/html");
    const baseNode = parsed.querySelector("base[href]");
    let assetBase = htmlFile.path;
    if (baseNode) {
      const baseHref = baseNode.getAttribute("href") || "";
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(baseHref)) assetBase = null;
      else {
        const basePath = resolveLocal(htmlFile.path, baseHref);
        assetBase = basePath ? basePath + "/" : "/";
      }
    }
    parsed.querySelectorAll("base, meta[http-equiv]").forEach(node => {
      if (node.tagName === "BASE" || (node.getAttribute("http-equiv") || "").toLowerCase() === "content-security-policy") node.remove();
    });
    const linkedStyles = new Set();
    parsed.querySelectorAll('link[rel~="stylesheet"][href]').forEach(link => {
      const path = (assetBase ? resolveLocal(assetBase, link.getAttribute("href")) : "");
      const file = byPath.get(path);
      if (!file) return;
      linkedStyles.add(path);
      const style = parsed.createElement("style");
      style.textContent = file.content;
      link.replaceWith(style);
    });
    parsed.querySelectorAll("script[src]").forEach(script => {
      const path = (assetBase ? resolveLocal(assetBase, script.getAttribute("src")) : "");
      const file = byPath.get(path);
      if (!file || script.type === "module" || /\b(import|export)\s/m.test(file.content)) return;
      const inline = parsed.createElement("script");
      for (const attr of [...script.attributes]) if (attr.name.toLowerCase() !== "src") inline.setAttribute(attr.name, attr.value);
      inline.textContent = file.content;
      script.replaceWith(inline);
    });
    parsed.querySelectorAll("img[src],source[src]").forEach(node => {
      const path = (assetBase ? resolveLocal(assetBase, node.getAttribute("src")) : "");
      const file = byPath.get(path);
      if (file && /\.svg$/i.test(path)) node.setAttribute("src", "data:image/svg+xml;charset=utf-8," + encodeURIComponent(file.content));
    });
    for (const file of files.filter(item => /\.css$/i.test(item.path) && !linkedStyles.has(item.path))) {
      const style = parsed.createElement("style");
      style.textContent = file.content;
      parsed.head.appendChild(style);
    }
    const csp = parsed.createElement("meta");
    csp.httpEquiv = "Content-Security-Policy";
    csp.content = "default-src 'none'; img-src data: blob: https:; style-src 'unsafe-inline' https:; script-src 'unsafe-inline'; font-src data: https:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";
    parsed.head.prepend(csp);
    return "<!doctype html>\n" + parsed.documentElement.outerHTML;
  }
  function refreshPreview() {
    const doc = makePreviewDocument();
    if (!doc) {
      clearPreview();
      $("previewEmpty").textContent = "No HTML entry file found. Add an index.html file to preview this project.";
      return;
    }
    $("previewFrame").srcdoc = doc;
    $("previewFrame").classList.remove("hidden");
    $("previewEmpty").classList.add("hidden");
    $("refreshPreviewBtn").disabled = false;
    $("openPreviewBtn").disabled = false;
  }
  function openPreview() {
    const doc = makePreviewDocument();
    if (!doc) { status("No HTML entry file is available to preview.", "error"); return; }
    const url = URL.createObjectURL(new Blob([doc], { type:"text/html;charset=utf-8" }));
    const tab = window.open(url, "_blank");
    if (!tab) { URL.revokeObjectURL(url); status("Allow pop-ups to open the preview in a new tab.", "error"); return; }
    try { tab.opener = null; } catch {}
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function buildProject() {
    if (busy) return;
    const prompt = $("buildPrompt").value.trim();
    const name = $("projectName").value.trim() || prompt.slice(0, 54) || "New project";
    if (!prompt) { status("Describe the website or app first.", "error"); return; }
    setBusy(true); status("Architecting, reviewing, and generating project files…");
    try {
      const existingFiles = activeProject ? files.map(file => ({ path:file.path, content:file.content })) : [];
      const revisionPrompt = activeProject
        ? "PROJECT REVISION REQUEST. Update the existing project; do not create an unrelated starter or replace the project with a different demo. Preserve every existing working feature and file unless the requested change requires it. Return complete updated file contents for changed files and any genuinely new files. User request: " + prompt
        : prompt;
      const started = await api("/api/build-task", { method:"POST", body:JSON.stringify({
        prompt:revisionPrompt,
        projectId:activeProject?.id || "",
        projectName:activeProject?.name || name,
        projectContext:activeProject?.brief || "",
        existingFiles,
        recentHistory: []
      }) });
      if (!started.task_id) throw new Error("The Builder did not return a task ID.");
      const stageLabels = {
        queued: "Build queued…",
        architecture: "Preparing the project architecture…",
        generation: "Generating actual source files…",
        quality_review: "Reviewing generated files…",
        completed: "Build complete. Saving files…"
      };
      const deadline = Date.now() + 10 * 60 * 1000;
      let generated = null;
      let lastStage = "";
      while (Date.now() < deadline) {
        const progress = await api("/api/build-task?task_id=" + encodeURIComponent(started.task_id));
        if (progress.stage !== lastStage) {
          lastStage = progress.stage;
          status(stageLabels[lastStage] || "Building your project…");
        }
        if (progress.status === "failed") {
          throw new Error(progress.error || "The Builder task failed before producing files.");
        }
        if (progress.status === "completed" && progress.result) {
          generated = progress.result;
          break;
        }
        await new Promise(resolve => window.setTimeout(resolve, 1800));
      }
      if (!generated) throw new Error("The build is still running. Refresh the workspace and check again shortly.");
      const output = generated.code_generation;
      const generatedFiles = Array.isArray(output?.files) ? output.files : [];
      if (!generatedFiles.length) {
        throw new Error(generated.quality_review?.issues?.join(" ") || "The Builder finished without returning source files.");
      }
      // Run the deterministic file audit BEFORE persistence. Broken drafts must
      // never appear as saved projects or receive a misleading preview link.
      status("Checking every generated file before saving…");
      const preflightAudit = await api("/api/project-check", {
        method:"POST", body:JSON.stringify({files:generatedFiles})
      });
      const reviewVerdict = String(generated.quality_review?.verdict || "unavailable").toLowerCase();
      const releaseReady = generated.ready_for_review === true &&
        reviewVerdict === "pass" && preflightAudit?.passed === true;
      if (!releaseReady) {
        const findings = [
          ...(generated.structural_validation?.errors || []),
          ...(generated.structural_validation?.security_issues || []),
          ...(preflightAudit?.errors || []),
          ...(preflightAudit?.security_issues || []),
          ...(generated.quality_review?.blocking_issues || generated.quality_review?.issues || [])
        ];
        const uniqueFindings = [...new Set(findings.map(item => String(item)))].slice(0, 6);
        throw new Error("Project was NOT saved because it failed the quality gate. " +
          (uniqueFindings.join(" ") || "The independent quality review did not approve the generated files.") +
          " Please retry generation; incomplete files are not accepted.");
      }
      status("All quality checks passed. Saving " + generatedFiles.length + " files…");
      const saved = await api("/api/project-files", { method:"POST", body:JSON.stringify({
        ...(activeProject?.id ? {project_id:activeProject.id} : {name,brief:prompt}),
        name, brief:prompt, files:generatedFiles
      }) });
      $("buildPrompt").value = "";
      await loadProjects(saved.project.id);
      refreshPreview();
      let auditNote = "";
      const orchestratorAudit = generated.project_audit;
      const releaseReady = generated.ready_for_review === true &&
        reviewVerdict === "pass" && preflightAudit?.passed === true;
      if (orchestratorAudit) {
        auditNote = orchestratorAudit.passed
          ? " Builder security and file audit passed."
          : " Builder audit blocked readiness: " + [
              ...(orchestratorAudit.errors || []),
              ...(orchestratorAudit.security_issues || [])
            ].slice(0,4).join(" ");
      } else {
        auditNote = " Builder audit evidence was not returned; this project is not release-ready.";
      }
      if (reviewVerdict !== "pass") {
        auditNote += " Quality review: " + reviewVerdict + ".";
        const reviewIssues = generated.quality_review?.blocking_issues || generated.quality_review?.issues || [];
        if (reviewIssues.length) auditNote += " Review findings: " + reviewIssues.slice(0,3).join(" ");
      }
      auditNote += " Pre-save static checks passed (" + (preflightAudit.file_count || generatedFiles.length) + " files).";
      if (preflightAudit.warnings?.length) auditNote += " Warnings: " + preflightAudit.warnings.slice(0,3).join(" ");
      let repositoryNote = "";
      if (releaseReady) {
        try {
          const health = await fetch("/api/health",{cache:"no-store"}).then(r=>r.json());
          const checks = health.checks || {};
          if (checks.supabase_service_role_secret && checks.github_token_secret && checks.dedicated_projects_repository) {
            const backup = await api("/api/execution",{method:"POST",headers:{"Idempotency-Key":crypto.randomUUID()},body:JSON.stringify({
              branch:"generated/"+crypto.randomUUID(),
              message:"CreatorFlow: save generated project",
              files:generatedFiles.map(file=>({path:file.path,content:file.content}))
            })});
            repositoryNote = backup.status === "completed" ? " External repository backup saved." : " External repository backup was not confirmed.";
          } else repositoryNote = " External repository backup is waiting for encrypted setup.";
        } catch (backupError) {
          repositoryNote = " Workspace copy is saved; external backup was not completed.";
        }
      }
      status("Project saved privately. " + saved.files_saved + " files stored." +
        (releaseReady ? " Quality review and deterministic audit passed." : " NOT READY FOR RELEASE — review/audit must pass before backup or publishing.") +
        auditNote + repositoryNote + " Static checks are not a substitute for running the app.", releaseReady ? "ok" : "error");
    } catch (error) { status(error.message, "error"); }
    finally { setBusy(false); }
  }
  function resetPublicationUi() {
    const publish = $("publishProjectBtn");
    const unpublish = $("unpublishProjectBtn");
    const link = $("publicProjectLink");
    if (publish) { publish.disabled = true; publish.hidden = false; }
    if (unpublish) unpublish.hidden = true;
    if (link) { link.hidden = true; link.removeAttribute("href"); }
  }
  async function refreshPublication() {
    resetPublicationUi();
    if (!activeProject?.id) return;
    const publish = $("publishProjectBtn");
    if (publish) publish.disabled = !files.some(file => file.path.toLowerCase() === "index.html");
    try {
      const data = await api("/api/publish-project?project_id=" + encodeURIComponent(activeProject.id));
      const link = $("publicProjectLink");
      const unpublish = $("unpublishProjectBtn");
      if (data.published && data.public_url) {
        if (link) { link.href = data.public_url; link.hidden = false; link.textContent = "Open public site"; }
        if (unpublish) unpublish.hidden = false;
        if (publish) publish.hidden = true;
      } else if (publish) {
        publish.hidden = false;
      }
    } catch (error) {
      if (publish) { publish.hidden = false; publish.disabled = !files.some(file => file.path.toLowerCase() === "index.html"); }
    }
  }
  async function publishProject() {
    if (!activeProject?.id) return;
    if (!window.confirm("Publish this website so anyone with its link can view it? Only the static front end will be public.")) return;
    const button = $("publishProjectBtn");
    button.disabled = true;
    status("Checking the website and publishing a public link…");
    try {
      const data = await api("/api/publish-project", {
        method: "POST",
        body: JSON.stringify({ project_id: activeProject.id, action: "publish" })
      });
      if (!data.published || !data.public_url) {
        if (["queued", "deploying", "building"].includes(data.deployment_status)) {
          status("The deployment is still processing. Wait a little, then try publishing again.", "info");
        } else {
          throw new Error("The public link was not confirmed. Deployment status: " + (data.deployment_status || "unknown"));
        }
        button.disabled = false;
        return;
      }
      const link = $("publicProjectLink");
      link.href = data.public_url;
      link.hidden = false;
      link.textContent = "Open public site";
      $("unpublishProjectBtn").hidden = false;
      button.hidden = true;
      status("Website published. Anyone with the link can view it.", "ok");
    } catch (error) {
      status(error.message || "Could not publish the website.", "error");
      button.disabled = false;
    }
  }
  async function unpublishProject() {
    if (!activeProject?.id) return;
    if (!window.confirm("Unpublish this website? Its public link will stop working.")) return;
    const button = $("unpublishProjectBtn");
    button.disabled = true;
    try {
      await api("/api/publish-project", {
        method: "POST",
        body: JSON.stringify({ project_id: activeProject.id, action: "unpublish" })
      });
      resetPublicationUi();
      const publish = $("publishProjectBtn");
      publish.hidden = false;
      publish.disabled = !files.some(file => file.path.toLowerCase() === "index.html");
      status("Public link disabled. The project remains private in your workspace.", "ok");
    } catch (error) {
      status(error.message || "Could not unpublish the website.", "error");
      button.disabled = false;
    }
  }
  async function saveCurrentFile() {
    const content = $("fileEditor").value;
    if (!activeProject || !selectedPath) return;
    $("saveFileBtn").disabled = true; status("Saving file…");
    try {
      await api("/api/project-files", {method:"PATCH",body:JSON.stringify({project_id:activeProject.id,path:selectedPath,content})});
      const file = files.find(f=>f.path===selectedPath);
      if (file) file.content = content;
      status("File saved.", "ok");
      refreshPreview();
    } catch(error) { status(error.message,"error"); }
    finally { $("saveFileBtn").disabled = false; }
  }
  function downloadCurrentFile() {
    const file = files.find(f=>f.path===selectedPath);
    if (!file) return;
    const blob = new Blob([file.content],{type:file.mime_type || "text/plain"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href=url; a.download=file.path.split("/").pop(); a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function crc32(bytes) {
    if (!crc32.table) {
      crc32.table = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        crc32.table[n] = c >>> 0;
      }
    }
    let crc = 0xffffffff;
    for (const byte of bytes) crc = crc32.table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function downloadProjectZip() {
    if (!files.length) return;
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let localOffset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
    const dosDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const write16 = (view, offset, value) => view.setUint16(offset, value, true);
    const write32 = (view, offset, value) => view.setUint32(offset, value >>> 0, true);

    for (const file of files) {
      const name = encoder.encode(file.path);
      const data = encoder.encode(file.content);
      if (name.length > 65535 || data.length > 0xffffffff) throw new Error("A project file is too large for ZIP export.");
      const checksum = crc32(data);
      const local = new Uint8Array(30 + name.length);
      const lv = new DataView(local.buffer);
      write32(lv, 0, 0x04034b50); write16(lv, 4, 20); write16(lv, 6, 0x0800);
      write16(lv, 8, 0); write16(lv, 10, dosTime); write16(lv, 12, dosDate);
      write32(lv, 14, checksum); write32(lv, 18, data.length); write32(lv, 22, data.length);
      write16(lv, 26, name.length); write16(lv, 28, 0);
      localParts.push(local, name, data);

      const central = new Uint8Array(46 + name.length);
      const cv = new DataView(central.buffer);
      write32(cv, 0, 0x02014b50); write16(cv, 4, 20); write16(cv, 6, 20);
      write16(cv, 8, 0x0800); write16(cv, 10, 0); write16(cv, 12, dosTime); write16(cv, 14, dosDate);
      write32(cv, 16, checksum); write32(cv, 20, data.length); write32(cv, 24, data.length);
      write16(cv, 28, name.length); write16(cv, 30, 0); write16(cv, 32, 0);
      write16(cv, 34, 0); write16(cv, 36, 0); write32(cv, 38, 0); write32(cv, 42, localOffset);
      centralParts.push(central, name);
      localOffset += local.length + name.length + data.length;
    }

    const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    write32(ev, 0, 0x06054b50); write16(ev, 4, 0); write16(ev, 6, 0);
    write16(ev, 8, files.length); write16(ev, 10, files.length);
    write32(ev, 12, centralSize); write32(ev, 16, localOffset); write16(ev, 20, 0);

    const blob = new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const safeName = (activeProject?.name || "creatorflow-project").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "creatorflow-project";
    anchor.href = url; anchor.download = safeName + ".zip"; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    status("Downloaded " + files.length + " project files as a ZIP archive.", "ok");
  }

  function startNewProject() {
    activeProject = null; files = []; selectedPath = "";
    $("projectTitle").textContent = "New project";
    $("projectBadge").textContent = "New project";
    $("projectName").value = "";
    $("buildPrompt").value = "";
    $("fileCount").textContent = "0 files";
    $("fileList").textContent = "Your generated files will appear here.";
    $("fileEditor").value = ""; $("fileEditor").disabled = true;
    $("saveFileBtn").disabled = true; $("downloadFileBtn").disabled = true;
    clearPreview(); resetPublicationUi(); renderProjectList(); status("Describe your new project.");
  }
  async function init() {
    if (!client) { showSignedOut(); authStatus("Sign-in service could not load. Refresh and try again."); return; }
    $("googleBtn").addEventListener("click", async () => {
      authStatus("Opening Google sign-in…");
      const {error} = await client.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.href}});
      if (error) authStatus(error.message);
    });
    $("signOutBtn").addEventListener("click", async () => { await client.auth.signOut(); location.href="/"; });
    $("buildBtn").addEventListener("click", buildProject);
    $("newProjectBtn").addEventListener("click", startNewProject);
    $("saveFileBtn").addEventListener("click", saveCurrentFile);
    $("publishProjectBtn").addEventListener("click", publishProject);
    $("unpublishProjectBtn").addEventListener("click", unpublishProject);
    $("downloadFileBtn").addEventListener("click", downloadCurrentFile);
    $("downloadProjectBtn").addEventListener("click", downloadProjectZip);
    $("refreshPreviewBtn").addEventListener("click", refreshPreview);
    $("openPreviewBtn").addEventListener("click", openPreview);
    $("fileEditor").addEventListener("input", () => { $("saveFileBtn").textContent="Save changes"; });
    client.auth.onAuthStateChange((_event,nextSession) => {
      session = nextSession;
      if (session?.user) { showSignedIn(session.user); loadProjects(requestedProjectId).catch(e=>status(e.message,"error")); }
      else showSignedOut();
    });
    const {data,error} = await client.auth.getSession();
    if (error) { showSignedOut(); authStatus(error.message); return; }
    session = data.session;
    if (!session?.user) { showSignedOut(); return; }
    const {data:userData,error:userError} = await client.auth.getUser();
    const user = userData?.user;
    const isGoogle = user?.app_metadata?.provider==="google" || user?.identities?.some(x=>x.provider==="google");
    if (userError || !isGoogle) {
      showSignedOut();
      authStatus("Please sign in with your Google account.");
      return;
    }
    showSignedIn(user);
    await loadProjects(requestedProjectId);
  }
  init().catch(error=>{showSignedOut();authStatus(error.message);});
})();