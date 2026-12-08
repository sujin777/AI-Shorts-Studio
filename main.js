const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');
const {
  getAntigravityStatus,
  generateShortsWithAntigravity,
  cancelActiveGeneration,
  createInstantDemoStoryboard,
  startChromeGoogleLogin,
} = require('./src/antigravity-bridge');
const {
  listProjects,
  loadProject,
  saveProject,
  deleteProject,
} = require('./src/project-manager');
const {
  fetchImagesForStoryboard,
  refetchSingleSceneImage,
  replaceSceneImageFromLocal,
} = require('./src/image-fetcher');

let ttsModulePromise = null;
function getTtsModule() {
  if (!ttsModulePromise) {
    ttsModulePromise = import(pathToFileURL(path.join(__dirname, 'src', 'supertonic-tts.mjs')).href);
  }
  return ttsModulePromise;
}

function attachMediaUrls(sb) {
  if (!sb) return sb;
  const copy = { ...sb };
  if (copy.audioPath && fs.existsSync(copy.audioPath)) {
    copy.audioUrl = pathToFileURL(copy.audioPath).href;
  }
  if (Array.isArray(copy.scenes)) {
    copy.scenes = copy.scenes.map((sc) => {
      if (sc.imagePath && fs.existsSync(sc.imagePath)) {
        return { ...sc, imageUrl: pathToFileURL(sc.imagePath).href };
      }
      return sc;
    });
  }
  return copy;
}

// Use writable appData path when packaged as single-file EXE, or project folder in dev mode
const DATA_ROOT = app.isPackaged
  ? path.join(app.getPath('appData'), 'AI-Shorts-Studio')
  : __dirname;
process.env.AI_SHORTS_DATA_DIR = DATA_ROOT;
app.setPath(
  'userData',
  app.isPackaged ? path.join(DATA_ROOT, 'user-data') : path.join(__dirname, '.electron-data')
);
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

// Single-instance optimization for Electron desktop app
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.exit(0);
  process.exit(0);
}

let mainWindow = null;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 740,
    backgroundColor: '#090b12',
    frame: false,
    titleBarStyle: 'hidden',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  cancelActiveGeneration();
  if (process.platform !== 'darwin') app.quit();
});

// ==================== Window Controls ====================
ipcMain.handle('window:control', (_, action) => {
  if (!mainWindow) return;
  if (action === 'minimize') mainWindow.minimize();
  else if (action === 'maximize') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  } else if (action === 'close') mainWindow.close();
  return { maximized: mainWindow ? mainWindow.isMaximized() : false };
});

// ==================== Antigravity IDE/CLI Bridge ====================
ipcMain.handle('antigravity:status', async () => {
  return await getAntigravityStatus();
});

ipcMain.handle('antigravity:loginChrome', async () => {
  return await startChromeGoogleLogin((url) => shell.openExternal(url));
});

ipcMain.handle('antigravity:generate', async (_, options) => {
  const storyboard = await generateShortsWithAntigravity(options, (progress) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('antigravity:progress', progress);
    }
  });
  let saved = saveProject(storyboard);

  // Automatically fetch high-res scene images for every scene
  try {
    const withImages = await fetchImagesForStoryboard(saved, (p) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('antigravity:progress', {
          stage: 'images',
          percent: Math.min(98, 70 + Math.round((p.percent || 0) * 0.25)),
          message: p.message,
        });
      }
    });
    saved = saveProject(withImages, saved.folderName);
  } catch (_) {}

  // Automatically synthesize natural Supertonic Korean TTS if enabled
  if (options && options.autoVoice) {
    try {
      const tts = await getTtsModule();
      const voiced = await tts.synthesizeStoryboardAudio(
        {
          storyboard: saved,
          voiceId: options.voiceId || 'F2',
          speed: options.voiceSpeed || 1.08,
          modelVersion: options.ttsModelVersion || 'v2',
        },
        (p) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('tts:progress', p);
          }
        }
      );
      saved = saveProject(voiced, saved.folderName);
    } catch (ttsErr) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tts:progress', {
          percent: 0,
          message: `음성 합성 경고(영상은 생성됨): ${ttsErr.message}`,
        });
      }
    }
  }

  return attachMediaUrls(saved);
});

ipcMain.handle('antigravity:cancel', () => {
  return { cancelled: cancelActiveGeneration() };
});

ipcMain.handle('antigravity:demo', async (_, options) => {
  const storyboard = createInstantDemoStoryboard(options?.topic, options?.theme);
  let saved = saveProject(storyboard);
  try {
    const withImages = await fetchImagesForStoryboard(saved, (p) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('antigravity:progress', {
          stage: 'images',
          percent: p.percent,
          message: p.message,
        });
      }
    });
    saved = saveProject(withImages, saved.folderName);
  } catch (_) {}
  return attachMediaUrls(saved);
});

// ==================== Scene Image Fetch & Replacement ====================
ipcMain.handle('images:fetchAll', async (_, storyboard) => {
  const withImages = await fetchImagesForStoryboard(storyboard, (p) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('antigravity:progress', {
        stage: 'images',
        percent: p.percent,
        message: p.message,
      });
    }
  });
  const saved = saveProject(withImages, withImages.folderName);
  return attachMediaUrls(saved);
});

ipcMain.handle('images:refetchScene', async (_, { storyboard, sceneIndex, query }) => {
  const updated = await refetchSingleSceneImage(storyboard, sceneIndex, query);
  const saved = saveProject(updated, updated.folderName);
  return attachMediaUrls(saved);
});

ipcMain.handle('images:pickLocal', async (_, { storyboard, sceneIndex }) => {
  if (!mainWindow) return { canceled: true };
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: '장면 배경 이미지 선택',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
  });
  if (canceled || !filePaths || !filePaths[0]) return { canceled: true };
  const updated = replaceSceneImageFromLocal(storyboard, sceneIndex, filePaths[0]);
  const saved = saveProject(updated, updated.folderName);
  return { canceled: false, storyboard: attachMediaUrls(saved) };
});

// ==================== Supertonic Korean TTS ====================
ipcMain.handle('tts:status', async (_, modelVersion = 'v2') => {
  const tts = await getTtsModule();
  return tts.getSupertonicStatus(modelVersion);
});

ipcMain.handle('tts:download', async (_, modelVersion = 'v2') => {
  const tts = await getTtsModule();
  return await tts.ensureSupertonicModels(modelVersion, (p) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('tts:progress', p);
    }
  });
});

ipcMain.handle('tts:preview', async (_, options) => {
  const tts = await getTtsModule();
  const res = await tts.previewVoiceStyle(options || {}, (p) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('tts:progress', p);
    }
  });
  return { ...res, audioUrl: pathToFileURL(res.filePath).href };
});

ipcMain.handle('tts:synthesize', async (_, { storyboard, voiceId, speed, modelVersion }) => {
  const tts = await getTtsModule();
  const voiced = await tts.synthesizeStoryboardAudio(
    { storyboard, voiceId, speed, modelVersion },
    (p) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tts:progress', p);
      }
    }
  );
  const saved = saveProject(voiced, voiced.folderName);
  return attachMediaUrls(saved);
});

// ==================== Project Management ====================
ipcMain.handle('projects:list', () => listProjects());
ipcMain.handle('projects:load', (_, folderName) => attachMediaUrls(loadProject(folderName)));
ipcMain.handle('projects:save', (_, { storyboard, folderName }) => attachMediaUrls(saveProject(storyboard, folderName)));
ipcMain.handle('projects:delete', (_, folderName) => deleteProject(folderName));
ipcMain.handle('projects:reveal', (_, folderPath) => {
  if (folderPath) shell.showItemInFolder(folderPath);
  return true;
});

// ==================== Native Electron + FFmpeg MP4 Export ====================
ipcMain.handle('export:mp4', async (_, { storyboard, quality = '720p' }) => {
  if (!mainWindow || !storyboard) throw new Error('내보낼 스토리보드가 없습니다.');

  const safeTitle = String(storyboard.title || 'ai-shorts')
    .replace(/[\\/:*?"<>|]/g, '')
    .trim() || 'ai-shorts';

  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: '쇼츠 MP4 영상 저장',
    defaultPath: `${safeTitle}.mp4`,
    filters: [{ name: 'MP4 Video', extensions: ['mp4'] }],
  });
  if (canceled || !filePath) {
    return { canceled: true };
  }

  const fps = 30;
  const dims = quality === '1080p' ? { w: 1080, h: 1920 } : { w: 720, h: 1280 };
  const totalDuration = Math.max(2, Number(storyboard.totalDuration) || 15);
  const totalFrames = Math.ceil(totalDuration * fps);

  const sendProgress = (percent, message) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('export:progress', { percent, message });
    }
  };

  sendProgress(2, `오프스크린 렌더러 준비 중 (${dims.w}×${dims.h}, ${fps}fps)...`);

  const renderWin = new BrowserWindow({
    width: dims.w,
    height: dims.h,
    useContentSize: true,
    show: false,
    frame: false,
    backgroundColor: '#07090f',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: false,
    },
  });

  try {
    const renderSb = attachMediaUrls(storyboard);
    await renderWin.loadFile(path.join(__dirname, 'src', 'renderer', 'render.html'));
    await renderWin.webContents.executeJavaScript(
      `window.__initRender(${JSON.stringify(renderSb)}, ${dims.w}, ${dims.h});`
    );

    const hasAudio = !!(storyboard.audioPath && fs.existsSync(storyboard.audioPath));
    const ffmpegArgs = [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(fps),
      '-i', '-',
    ];
    if (hasAudio) {
      ffmpegArgs.push('-i', storyboard.audioPath);
    }
    ffmpegArgs.push(
      '-c:v', 'libx264',
      '-preset', 'fast',
      '-crf', '20',
      '-pix_fmt', 'yuv420p'
    );
    if (hasAudio) {
      ffmpegArgs.push('-c:a', 'aac', '-b:a', '192k', '-shortest');
    }
    ffmpegArgs.push('-movflags', '+faststart', filePath);

    const ffmpeg = spawn('ffmpeg', ffmpegArgs, { windowsHide: true });

    let ffmpegErr = '';
    ffmpeg.stderr.on('data', (d) => {
      ffmpegErr += d.toString();
    });

    const ffmpegDone = new Promise((resolve, reject) => {
      ffmpeg.on('error', (err) => reject(new Error(`FFmpeg 실행 오류: ${err.message}`)));
      ffmpeg.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg 종료 코드 ${code}: ${ffmpegErr.slice(-300)}`));
      });
    });

    for (let i = 0; i < totalFrames; i++) {
      const t = +(i / fps).toFixed(4);
      await renderWin.webContents.executeJavaScript(`window.__renderSeek(${t});`);
      const image = await renderWin.webContents.capturePage();
      const jpegBuf = image.toJPEG(92);

      if (!ffmpeg.stdin.write(jpegBuf)) {
        await new Promise((r) => ffmpeg.stdin.once('drain', r));
      }

      if (i % 10 === 0 || i === totalFrames - 1) {
        const pct = Math.min(96, Math.round(((i + 1) / totalFrames) * 94) + 2);
        sendProgress(pct, `프레임 렌더링 중: ${i + 1} / ${totalFrames} (${pct}%)`);
      }
    }

    ffmpeg.stdin.end();
    sendProgress(98, 'MP4 인코딩 마무리 중...');
    await ffmpegDone;

    sendProgress(100, 'MP4 내보내기 완료!');
    shell.showItemInFolder(filePath);
    return { canceled: false, filePath };
  } finally {
    if (!renderWin.isDestroyed()) renderWin.destroy();
  }
});
