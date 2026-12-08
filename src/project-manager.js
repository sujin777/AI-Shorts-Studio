const fs = require('fs');
const path = require('path');

function getProjectsRoot() {
  const base = process.env.AI_SHORTS_DATA_DIR || path.join(__dirname, '..');
  return path.join(base, 'projects');
}
const TEMPLATE_ROOT = path.join(__dirname, '..', 'ref-script-to-motion', 'assets', 'template');
const GSAP_DIST = path.join(__dirname, '..', 'node_modules', 'gsap', 'dist');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function slugify(str) {
  const cleaned = String(str || 'shorts')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 32);
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  return `${stamp}_${cleaned || 'shorts'}`;
}

function listProjects() {
  const root = getProjectsRoot();
  ensureDir(root);
  const entries = fs.readdirSync(root, { withFileTypes: true });
  const list = [];
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const jsonPath = path.join(root, ent.name, 'project.json');
    if (!fs.existsSync(jsonPath)) continue;
    try {
      const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      list.push({
        folderName: ent.name,
        folderPath: path.join(root, ent.name),
        id: data.id || ent.name,
        title: data.title || ent.name,
        topic: data.topic || '',
        theme: data.theme || 'cyber-neon',
        totalDuration: data.totalDuration || 0,
        sceneCount: Array.isArray(data.scenes) ? data.scenes.length : 0,
        createdAt: data.createdAt || '',
      });
    } catch (_) {}
  }
  return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

function loadProject(folderName) {
  const safe = path.basename(folderName);
  const jsonPath = path.join(getProjectsRoot(), safe, 'project.json');
  if (!fs.existsSync(jsonPath)) {
    throw new Error('프로젝트 파일을 찾을 수 없습니다.');
  }
  return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
}

function deleteProject(folderName) {
  const safe = path.basename(folderName);
  const dir = path.join(getProjectsRoot(), safe);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return true;
}

function copyIfExists(src, dst) {
  if (!fs.existsSync(src)) return;
  ensureDir(path.dirname(dst));
  fs.copyFileSync(src, dst);
}

function buildScriptToMotionCuesJs(storyboard) {
  const cues = storyboard.scenes.map((s) => ({
    id: s.id,
    start: s.start,
    end: s.end,
    duration: s.duration,
    text: s.narration || s.headline,
  }));
  const payload = {
    lang: 'ko',
    title: storyboard.title,
    audio: null,
    audioDuration: storyboard.totalDuration,
    duration: storyboard.totalDuration,
    cues,
    storyboard,
  };
  return `window.VIDEO_DATA = ${JSON.stringify(payload, null, 2)};\n`;
}

function saveProject(storyboard, existingFolderName = null) {
  const root = getProjectsRoot();
  ensureDir(root);
  const folderName = existingFolderName ? path.basename(existingFolderName) : slugify(storyboard.title || storyboard.topic);
  const dir = path.join(root, folderName);
  ensureDir(dir);
  ensureDir(path.join(dir, 'js'));
  ensureDir(path.join(dir, 'css'));
  ensureDir(path.join(dir, 'vendor', 'gsap'));

  const enriched = {
    ...storyboard,
    folderName,
    folderPath: dir,
    updatedAt: new Date().toISOString(),
  };

  // 1. Save canonical project.json
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(enriched, null, 2), 'utf8');

  // 2. Save script-to-motion compatible js/cues.js
  fs.writeFileSync(path.join(dir, 'js', 'cues.js'), buildScriptToMotionCuesJs(enriched), 'utf8');

  // 3. Copy script-to-motion runtime files & GSAP so the exported folder is self-contained
  if (fs.existsSync(TEMPLATE_ROOT)) {
    for (const cssFile of ['player.css', 'fxkit.css', 'typefx.css', 'look.css']) {
      copyIfExists(path.join(TEMPLATE_ROOT, 'css', cssFile), path.join(dir, 'css', cssFile));
    }
    for (const jsFile of ['player.js', 'fxkit.js', 'typefx.js', 'sync.js']) {
      copyIfExists(path.join(TEMPLATE_ROOT, 'js', jsFile), path.join(dir, 'js', jsFile));
    }
  }
  copyIfExists(path.join(GSAP_DIST, 'gsap.min.js'), path.join(dir, 'vendor', 'gsap', 'gsap.min.js'));

  // 4. Write standalone playable index.html referencing our motion engine
  const standaloneHtml = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(enriched.title)} — AI Shorts</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #07090f; display: grid; place-items: center; overflow: hidden; font-family: 'Pretendard', 'Noto Sans KR', 'Malgun Gothic', sans-serif; color: #fff; }
    #wrap { position: relative; aspect-ratio: 9 / 16; height: min(94vh, 100%); max-width: 100vw; border-radius: 20px; overflow: hidden; box-shadow: 0 24px 80px rgba(0,0,0,0.65); }
    #stage-host { width: 100%; height: 100%; }
  </style>
</head>
<body>
  <div id="wrap"><div id="stage-host"></div></div>
  <script src="vendor/gsap/gsap.min.js"></script>
  <script src="js/cues.js"></script>
  <script>
    document.getElementById('stage-host').innerHTML = '<div style="display:grid;place-items:center;height:100%;padding:32px;text-align:center;"><div><h2>' + (window.VIDEO_DATA?.title || 'AI Shorts') + '</h2><p style="opacity:.7">Electron AI Shorts Studio에서 전체 모션그래픽과 MP4 내보내기를 실행할 수 있습니다.</p></div></div>';
  </script>
</body>
</html>`;
  fs.writeFileSync(path.join(dir, 'index.html'), standaloneHtml, 'utf8');

  return enriched;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

module.exports = {
  getProjectsRoot,
  listProjects,
  loadProject,
  saveProject,
  deleteProject,
};
