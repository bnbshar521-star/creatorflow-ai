(() => {
  "use strict";
  const SUPABASE_URL = "https://rkapweycieakywvnhwsw.supabase.co";
  const SUPABASE_KEY = "sb_publishable_lsot_HRi43yZF9It4du-Dg_pA7hbzaT";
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
  async function accessToken() {
    const { data, error } = await client.auth.getSession();
    if (error || !data.session?.access_token) throw new Error("Your sign-in session expired. Please sign in again.");
    return data.session.access_token;
  }
  async function api(path, options = {}) {
    const token = await accessToken();
    const response = await fetch(path, {
      ...options,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...(options.headers || {}) }
    });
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
    if (preferredId && projects.some(p => p.id === preferredId)) return loadProject(preferredId);
    if (activeProject && projects.some(p => p.id === activeProject.id)) return loadProject(activeProject.id);
    if (projects[0]) return loadProject(projects[0].id);
    clearWorkspace();
  }
  function clearWorkspace() {
    activeProject = null; files = []; selectedPath = "";
    $("projectTitle").textContent = "Create a website or app";
    $("projectBadge").textContent = "No project selected";
    $("projectName").value = "";
    $("fileCount").textContent = "0 files";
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
      $("projectName").value = activeProject.name;
      $("projectBadge").textContent = files.length + " saved files";
      $("fileCount").textContent = files.length + " files";
      renderFiles();
      renderProjectList();
      if (selectedPath) selectFile(selectedPath); else clearPreview();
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
  }
  function makePreviewDocument() {
    const htmlFile = files.find(f => /(^|\/)index\.html$/i.test(f.path)) || files.find(f => /\.html$/i.test(f.path));
    if (!htmlFile) return "";
    let html = htmlFile.content;
    html = html.replace(/<base\b[^>]*>/gi, "").replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, "");
    const css = files.filter(f => /\.css$/i.test(f.path)).map(f => f.content).join("\n\n");
    const scripts = files.filter(f => /(^|\/)(app|main|script)\.js$/i.test(f.path) && !/\b(import|export)\s/m.test(f.content)).map(f => f.content).join("\n;\n");
    const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob: https:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; font-src data:; connect-src \'none\'; frame-src \'none\'; object-src \'none\'; form-action \'none\'; base-uri \'none\'">';
    const style = css ? "<style>" + css.replace(/<\/style/gi, "<\\/style") + "</style>" : "";
    const script = scripts ? "<script>" + scripts.replace(/<\/script/gi, "<\\/script") + "<\\/script>" : "";
    if (/<head\b[^>]*>/i.test(html)) html = html.replace(/<head\b[^>]*>/i, match => match + csp + style);
    else html = csp + style + html;
    if (script) {
      if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, script + "</body>");
      else html += script;
    }
    return html;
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
  }
  async function buildProject() {
    if (busy) return;
    const prompt = $("buildPrompt").value.trim();
    const name = $("projectName").value.trim() || prompt.slice(0, 54) || "New project";
    if (!prompt) { status("Describe the website or app first.", "error"); return; }
    setBusy(true); status("Architecting, reviewing, and generating project files…");
    try {
      const generated = await api("/api/build-plan", { method:"POST", body:JSON.stringify({
        prompt, projectContext:activeProject?.brief || "", conversationId:"workspace-" + (activeProject?.id || "new")
      }) });
      const output = generated.code_generation;
      const generatedFiles = Array.isArray(output?.files) ? output.files : [];
      if (!generatedFiles.length) {
        const issue = generated.code_generation_error || generated.quality_review?.issues?.join(" ") || "The Builder did not return usable source files.";
        throw new Error(issue);
      }
      status("Saving " + generatedFiles.length + " files to your private workspace…");
      const saved = await api("/api/project-files", { method:"POST", body:JSON.stringify({
        ...(activeProject?.id ? {project_id:activeProject.id} : {name,brief:prompt}),
        name, brief:prompt, files:generatedFiles
      }) });
      $("buildPrompt").value = "";
      await loadProjects(saved.project.id);
      refreshPreview();
      status("Project saved. " + saved.files_saved + " files are ready. " + (generated.ready_for_review ? "Independent review passed." : "Review is not marked as passed; inspect the result."), generated.ready_for_review ? "ok" : "");
    } catch (error) { status(error.message, "error"); }
    finally { setBusy(false); }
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
    clearPreview(); renderProjectList(); status("Describe your new project.");
  }
  async function init() {
    if (!client) { showSignedOut(); authStatus("Sign-in service could not load. Refresh and try again."); return; }
    $("googleBtn").addEventListener("click", async () => {
      authStatus("Opening Google sign-in…");
      const {error} = await client.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin + "/workspace.html"}});
      if (error) authStatus(error.message);
    });
    $("signOutBtn").addEventListener("click", async () => { await client.auth.signOut(); location.href="/"; });
    $("buildBtn").addEventListener("click", buildProject);
    $("newProjectBtn").addEventListener("click", startNewProject);
    $("saveFileBtn").addEventListener("click", saveCurrentFile);
    $("downloadFileBtn").addEventListener("click", downloadCurrentFile);
    $("refreshPreviewBtn").addEventListener("click", refreshPreview);
    $("fileEditor").addEventListener("input", () => { $("saveFileBtn").textContent="Save changes"; });
    client.auth.onAuthStateChange((_event,nextSession) => {
      session = nextSession;
      if (session?.user) { showSignedIn(session.user); loadProjects().catch(e=>status(e.message,"error")); }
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
    await loadProjects();
  }
  init().catch(error=>{showSignedOut();authStatus(error.message);});
})();