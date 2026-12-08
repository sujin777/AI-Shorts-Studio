const fs = require('fs');
const path = require('path');

const USER_AGENT = 'AIShortsStudio/1.0 (https://github.com/sujin777/script-to-motion)';

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function fetchJsonWithTimeout(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchOpenverse(query) {
  const q = encodeURIComponent(String(query || '').trim());
  if (!q) return [];
  const url = `https://api.openverse.org/v1/images/?q=${q}&page_size=10&category=photograph&mature=false`;
  const data = await fetchJsonWithTimeout(url, 9000);
  if (!data || !Array.isArray(data.results)) return [];
  return data.results
    .filter((item) => item && item.url && (item.width || 800) >= 600)
    .map((item) => ({
      url: item.url,
      fallbackUrl: item.thumbnail || null,
      title: item.title || '',
      width: item.width || 0,
      height: item.height || 0,
    }));
}

async function searchWikimedia(query) {
  const q = encodeURIComponent(`${String(query || '').trim()} filetype:bitmap`);
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
    `&gsrsearch=${q}&gsrlimit=8&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1080&format=json`;
  const data = await fetchJsonWithTimeout(url, 9000);
  const pages = Object.values(data?.query?.pages || {});
  const results = [];
  for (const p of pages) {
    const info = p?.imageinfo?.[0];
    if (!info) continue;
    const mime = String(info.mime || '');
    if (!mime.startsWith('image/') || mime.includes('svg') || mime.includes('gif')) continue;
    if ((info.width || 0) < 500) continue;
    results.push({
      url: info.thumburl || info.url,
      fallbackUrl: info.url || null,
      title: p.title || '',
      width: info.width || 0,
      height: info.height || 0,
    });
  }
  return results;
}

async function downloadImageToFile(url, destPath, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) return false;
    const contentType = String(res.headers.get('content-type') || '');
    if (!contentType.startsWith('image/')) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 8000) return false; // skip tiny broken placeholders
    ensureDir(path.dirname(destPath));
    fs.writeFileSync(destPath, buf);
    return true;
  } catch (_) {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function findAndDownloadImage(query, destPath, usedUrls, skipCount = 0) {
  const cleanQuery = String(query || '').trim() || 'cinematic abstract light';
  let candidates = await searchOpenverse(cleanQuery);
  if (candidates.length < 2) {
    const wiki = await searchWikimedia(cleanQuery);
    candidates = [...candidates, ...wiki];
  }
  // If still empty, try first 2 words only
  if (candidates.length === 0) {
    const shorter = cleanQuery.split(/\s+/).slice(0, 2).join(' ');
    if (shorter && shorter !== cleanQuery) {
      candidates = await searchOpenverse(shorter);
      if (!candidates.length) candidates = await searchWikimedia(shorter);
    }
  }
  // Prefer portrait or high-res images first, skipping already-used URLs
  const filtered = candidates.filter((c) => !usedUrls.has(c.url));
  const ordered = [
    ...filtered.filter((c) => c.height >= c.width * 0.85),
    ...filtered.filter((c) => c.height < c.width * 0.85),
  ];

  const startIdx = skipCount % Math.max(1, ordered.length);
  for (let i = 0; i < Math.min(ordered.length, 6); i++) {
    const item = ordered[(startIdx + i) % ordered.length];
    const ok = await downloadImageToFile(item.url, destPath);
    if (ok) {
      usedUrls.add(item.url);
      return true;
    }
    if (item.fallbackUrl) {
      const ok2 = await downloadImageToFile(item.fallbackUrl, destPath);
      if (ok2) {
        usedUrls.add(item.url);
        return true;
      }
    }
  }
  return false;
}

async function fetchImagesForStoryboard(storyboard, onProgress) {
  if (!storyboard || !Array.isArray(storyboard.scenes)) return storyboard;

  const projectDir =
    storyboard.folderPath || path.join(__dirname, '..', 'projects', storyboard.folderName || storyboard.id);
  const imagesDir = path.join(projectDir, 'images');
  ensureDir(imagesDir);

  const usedUrls = new Set();
  const total = storyboard.scenes.length;
  const updatedScenes = [...storyboard.scenes];

  for (let i = 0; i < total; i++) {
    const sc = updatedScenes[i];
    const pct = Math.round(((i + 0.2) / total) * 100);
    const query = sc.imageQuery || storyboard.topic || 'cinematic photography';

    if (onProgress) {
      onProgress({
        percent: pct,
        message: `장면 ${i + 1}/${total} 고화질 배경 이미지 수집 중: "${query}"`,
      });
    }

    const destPath = path.join(imagesDir, `${sc.id}_${Date.now()}.jpg`);
    const ok = await findAndDownloadImage(query, destPath, usedUrls, 0);
    if (ok) {
      updatedScenes[i] = { ...sc, imagePath: destPath };
    }
  }

  if (onProgress) {
    onProgress({ percent: 100, message: `총 ${total}개 장면 이미지 적용 완료!` });
  }

  return { ...storyboard, scenes: updatedScenes };
}

async function refetchSingleSceneImage(storyboard, sceneIndex, customQuery) {
  const sc = storyboard?.scenes?.[sceneIndex];
  if (!sc) throw new Error('장면을 찾을 수 없습니다.');

  const projectDir =
    storyboard.folderPath || path.join(__dirname, '..', 'projects', storyboard.folderName || storyboard.id);
  const imagesDir = path.join(projectDir, 'images');
  ensureDir(imagesDir);

  const query = (customQuery || sc.imageQuery || storyboard.topic || 'cinematic photography').trim();
  const destPath = path.join(imagesDir, `${sc.id}_${Date.now()}.jpg`);
  const skip = Math.floor(Math.random() * 5) + 1;
  const ok = await findAndDownloadImage(query, destPath, new Set(), skip);
  if (!ok) {
    throw new Error(`"${query}"에 맞는 이미지를 찾지 못했습니다. 다른 영문 키워드로 시도해 주세요.`);
  }

  const updatedScenes = storyboard.scenes.map((s, idx) =>
    idx === sceneIndex ? { ...s, imageQuery: query, imagePath: destPath } : s
  );
  return { ...storyboard, scenes: updatedScenes };
}

function replaceSceneImageFromLocal(storyboard, sceneIndex, sourceFilePath) {
  const sc = storyboard?.scenes?.[sceneIndex];
  if (!sc) throw new Error('장면을 찾을 수 없습니다.');
  if (!sourceFilePath || !fs.existsSync(sourceFilePath)) {
    throw new Error('선택한 이미지 파일을 찾을 수 없습니다.');
  }

  const projectDir =
    storyboard.folderPath || path.join(__dirname, '..', 'projects', storyboard.folderName || storyboard.id);
  const imagesDir = path.join(projectDir, 'images');
  ensureDir(imagesDir);

  const ext = path.extname(sourceFilePath) || '.jpg';
  const destPath = path.join(imagesDir, `${sc.id}_custom_${Date.now()}${ext}`);
  fs.copyFileSync(sourceFilePath, destPath);

  const updatedScenes = storyboard.scenes.map((s, idx) =>
    idx === sceneIndex ? { ...s, imagePath: destPath } : s
  );
  return { ...storyboard, scenes: updatedScenes };
}

module.exports = {
  fetchImagesForStoryboard,
  refetchSingleSceneImage,
  replaceSceneImageFromLocal,
};
