import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadTextToSpeech, loadVoiceStyle, writeWavFile } from './supertonic-helper.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MODEL_CONFIGS = {
  v2: {
    id: 'v2',
    label: 'Supertonic 2 경량 (250MB)',
    folder: 'supertonic-2',
    hfBase: 'https://huggingface.co/supertone-oss-archive/supertonic-2/resolve/main',
    defaultSteps: 5,
  },
  v3: {
    id: 'v3',
    label: 'Supertonic 3 고품질 (380MB)',
    folder: 'supertonic-3',
    hfBase:
      'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46',
    defaultSteps: 8,
  },
};

function resolveVersion(modelVersion) {
  return modelVersion === 'v3' ? 'v3' : 'v2';
}

function getDataRoot() {
  return process.env.AI_SHORTS_DATA_DIR || path.join(__dirname, '..');
}

function getModelsDir(modelVersion = 'v2') {
  const cfg = MODEL_CONFIGS[resolveVersion(modelVersion)];
  return path.join(getDataRoot(), 'models', cfg.folder);
}

function getOnnxDir(modelVersion = 'v2') {
  return path.join(getModelsDir(modelVersion), 'onnx');
}

function getStylesDir(modelVersion = 'v2') {
  return path.join(getModelsDir(modelVersion), 'voice_styles');
}

export const VOICE_STYLES = [
  { id: 'F1', name: '여성 F1 · 또렷한 아나운서', desc: '지식·정보 쇼츠 추천', gender: 'F' },
  { id: 'F2', name: '여성 F2 · 밝고 경쾌한 에너지', desc: '트렌드·꿀팁 쇼츠 추천', gender: 'F' },
  { id: 'F3', name: '여성 F3 · 차분한 감성 스토리', desc: '스토리텔링·에세이 추천', gender: 'F' },
  { id: 'F4', name: '여성 F4 · 세련된 모던 해설', desc: '테크·제품 리뷰 추천', gender: 'F' },
  { id: 'F5', name: '여성 F5 · 부드러운 친근 대화', desc: '일상·라이프스타일 추천', gender: 'F' },
  { id: 'M1', name: '남성 M1 · 신뢰감 있는 딥보이스', desc: '다큐·경제·브리핑 추천', gender: 'M' },
  { id: 'M2', name: '남성 M2 · 깔끔한 스마트 해설', desc: '과학·상식 쇼츠 추천', gender: 'M' },
  { id: 'M3', name: '남성 M3 · 활기찬 임팩트 톤', desc: '동기부여·강렬한 훅 추천', gender: 'M' },
  { id: 'M4', name: '남성 M4 · 안정적인 중저음', desc: '역사·심층 이야기 추천', gender: 'M' },
  { id: 'M5', name: '남성 M5 · 편안한 자연 설명', desc: '가이드·튜토리얼 추천', gender: 'M' },
];

const REQUIRED_ONNX_FILES = [
  'onnx/tts.json',
  'onnx/unicode_indexer.json',
  'onnx/duration_predictor.onnx',
  'onnx/text_encoder.onnx',
  'onnx/vector_estimator.onnx',
  'onnx/vocoder.onnx',
];

const ALL_STYLE_FILES = VOICE_STYLES.map((v) => `voice_styles/${v.id}.json`);

const cachedEngines = new Map();
const cachedStyles = new Map();

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

export function getSupertonicStatus(modelVersion = 'v2') {
  const ver = resolveVersion(modelVersion);
  const cfg = MODEL_CONFIGS[ver];
  const modelsDir = getModelsDir(ver);
  const stylesDir = getStylesDir(ver);
  const missingOnnx = REQUIRED_ONNX_FILES.filter((rel) => !fs.existsSync(path.join(modelsDir, rel)));
  const availableStyles = VOICE_STYLES.filter((v) =>
    fs.existsSync(path.join(stylesDir, `${v.id}.json`))
  ).map((v) => v.id);

  return {
    version: ver,
    label: cfg.label,
    ready: missingOnnx.length === 0 && availableStyles.length > 0,
    modelsDir,
    missingCount: missingOnnx.length,
    availableStyles,
    voices: VOICE_STYLES,
  };
}

async function downloadFile(url, destPath, onChunkProgress) {
  ensureDir(path.dirname(destPath));
  const tmpPath = destPath + '.part';
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`모델 다운로드 실패 (${res.status}): ${url}`);
  }

  const totalBytes = Number(res.headers.get('content-length')) || 0;
  const writer = fs.createWriteStream(tmpPath);
  const reader = res.body.getReader();
  let downloaded = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      downloaded += value.byteLength;
      if (!writer.write(Buffer.from(value))) {
        await new Promise((r) => writer.once('drain', r));
      }
      if (onChunkProgress) onChunkProgress(downloaded, totalBytes);
    }
    await new Promise((resolve, reject) => {
      writer.end((err) => (err ? reject(err) : resolve()));
    });
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    writer.destroy();
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch (_) {}
    throw err;
  }
}

export async function ensureSupertonicModels(modelVersion = 'v2', onProgress) {
  const ver = resolveVersion(modelVersion);
  const cfg = MODEL_CONFIGS[ver];
  const modelsDir = getModelsDir(ver);
  const allFiles = [...REQUIRED_ONNX_FILES, ...ALL_STYLE_FILES];
  const toDownload = allFiles.filter((rel) => !fs.existsSync(path.join(modelsDir, rel)));

  if (toDownload.length === 0) {
    if (onProgress) onProgress({ percent: 100, message: `${cfg.label} 준비 완료` });
    return getSupertonicStatus(ver);
  }

  for (let i = 0; i < toDownload.length; i++) {
    const rel = toDownload[i];
    const url = `${cfg.hfBase}/${rel}`;
    const dest = path.join(modelsDir, rel);
    const label = path.basename(rel);
    const basePct = (i / toDownload.length) * 100;
    const slice = 100 / toDownload.length;

    if (onProgress) {
      onProgress({
        percent: Math.round(basePct),
        message: `${cfg.label} 다운로드 중 (${i + 1}/${toDownload.length}): ${label}`,
      });
    }

    let lastEmit = 0;
    await downloadFile(url, dest, (loaded, total) => {
      const now = Date.now();
      if (now - lastEmit < 180) return;
      lastEmit = now;
      const fileRatio = total > 0 ? loaded / total : 0.5;
      const pct = Math.min(99, Math.round(basePct + slice * fileRatio));
      const mb = (loaded / 1048576).toFixed(1);
      const totalMb = total > 0 ? ` / ${(total / 1048576).toFixed(1)}MB` : 'MB';
      if (onProgress) {
        onProgress({
          percent: pct,
          message: `다운로드 중 (${i + 1}/${toDownload.length}): ${label} (${mb}${totalMb})`,
        });
      }
    });
  }

  if (onProgress) {
    onProgress({ percent: 100, message: `${cfg.label} 및 10종 음성 스타일 설치 완료!` });
  }
  return getSupertonicStatus(ver);
}

async function getEngine(modelVersion = 'v2') {
  const ver = resolveVersion(modelVersion);
  if (!cachedEngines.has(ver)) {
    const tts = await loadTextToSpeech(getOnnxDir(ver), false);
    cachedEngines.set(ver, tts);
  }
  return cachedEngines.get(ver);
}

function getStyle(modelVersion = 'v2', voiceId = 'F2') {
  const ver = resolveVersion(modelVersion);
  const safeId = VOICE_STYLES.some((v) => v.id === voiceId) ? voiceId : 'F2';
  const key = `${ver}:${safeId}`;
  if (!cachedStyles.has(key)) {
    const stylePath = path.join(getStylesDir(ver), `${safeId}.json`);
    if (!fs.existsSync(stylePath)) {
      throw new Error(`음성 스타일 파일을 찾을 수 없습니다: ${safeId}.json`);
    }
    cachedStyles.set(key, loadVoiceStyle([stylePath], false));
  }
  return cachedStyles.get(key);
}

/**
 * Synthesize a short sample WAV for voice style preview.
 */
export async function previewVoiceStyle(
  { voiceId = 'F2', speed = 1.08, modelVersion = 'v2', text },
  onProgress
) {
  const ver = resolveVersion(modelVersion);
  const cfg = MODEL_CONFIGS[ver];
  await ensureSupertonicModels(ver, onProgress);
  const tts = await getEngine(ver);
  const style = getStyle(ver, voiceId);
  const sampleText =
    text ||
    '안녕하세요! 슈퍼토닉 한글 음성으로 자연스러운 쇼츠 내레이션을 만들어 드립니다.';

  if (onProgress) {
    onProgress({ percent: 60, message: `${cfg.label} · ${voiceId} 미리듣기 합성 중...` });
  }

  const { wav, duration } = await tts.call(sampleText, 'ko', style, cfg.defaultSteps, Number(speed) || 1.08);
  const wavLen = Math.min(wav.length, Math.floor(tts.sampleRate * duration[0]));
  const trimmed = wav.slice(0, wavLen);

  const previewDir = path.join(getDataRoot(), 'voice-previews');
  ensureDir(previewDir);
  const outPath = path.join(previewDir, `preview_${ver}_${voiceId}_${Date.now()}.wav`);
  writeWavFile(outPath, trimmed, tts.sampleRate);

  if (onProgress) {
    onProgress({ percent: 100, message: `${cfg.label} · ${voiceId} 미리듣기 준비 완료` });
  }

  return {
    version: ver,
    voiceId,
    filePath: outPath,
    duration: +duration[0].toFixed(2),
    sampleRate: tts.sampleRate,
  };
}

/**
 * Synthesize all scenes of a storyboard into 44.1kHz WAVs + concatenated master narration.wav,
 * and align each scene's start/end/duration to the real spoken audio length.
 */
export async function synthesizeStoryboardAudio(
  { storyboard, voiceId = 'F2', speed = 1.08, modelVersion = 'v2', totalStep },
  onProgress
) {
  if (!storyboard || !Array.isArray(storyboard.scenes) || !storyboard.scenes.length) {
    throw new Error('음성을 합성할 스토리보드가 없습니다.');
  }

  const ver = resolveVersion(modelVersion);
  const cfg = MODEL_CONFIGS[ver];
  const steps = Number(totalStep) || cfg.defaultSteps;

  await ensureSupertonicModels(ver, onProgress);
  const tts = await getEngine(ver);
  const style = getStyle(ver, voiceId);

  const projectDir =
    storyboard.folderPath || path.join(getDataRoot(), 'projects', storyboard.folderName || storyboard.id);
  const audioDir = path.join(projectDir, 'audio');
  ensureDir(audioDir);

  const sampleRate = tts.sampleRate;
  const padSamples = Math.floor(sampleRate * 0.28);
  const chunks = [];
  const updatedScenes = [];
  let cursorSec = 0;

  for (let i = 0; i < storyboard.scenes.length; i++) {
    const sc = storyboard.scenes[i];
    const pct = Math.round(((i + 0.2) / storyboard.scenes.length) * 90);
    if (onProgress) {
      onProgress({
        percent: pct,
        message: `${cfg.label} (${voiceId}) 장면 ${i + 1}/${storyboard.scenes.length} 합성 중...`,
      });
    }

    const spokenText = String(sc.narration || sc.headline || '').replace(/\\n|\n/g, ' ').trim();
    let scenePcm;
    let sceneDur;

    if (spokenText) {
      const { wav, duration } = await tts.call(spokenText, 'ko', style, steps, Number(speed) || 1.08);
      const rawLen = Math.min(wav.length, Math.floor(sampleRate * duration[0]));
      scenePcm = wav.slice(0, rawLen);

      const sceneWavPath = path.join(audioDir, `${sc.id}.wav`);
      writeWavFile(sceneWavPath, scenePcm, sampleRate);

      const tailPad = i === storyboard.scenes.length - 1 ? Math.floor(sampleRate * 0.45) : padSamples;
      const combined = new Float32Array(scenePcm.length + tailPad);
      combined.set(scenePcm, 0);
      chunks.push(combined);
      sceneDur = combined.length / sampleRate;
    } else {
      const fallbackDur = Math.max(2.5, Number(sc.duration) || 3.5);
      const silence = new Float32Array(Math.floor(sampleRate * fallbackDur));
      chunks.push(silence);
      sceneDur = fallbackDur;
    }

    const start = +cursorSec.toFixed(2);
    const duration = +sceneDur.toFixed(2);
    const end = +(cursorSec + sceneDur).toFixed(2);
    cursorSec = end;

    updatedScenes.push({
      ...sc,
      start,
      end,
      duration,
    });
  }

  if (onProgress) {
    onProgress({ percent: 95, message: '마스터 내레이션 WAV 병합 및 타임라인 싱크 적용 중...' });
  }
  const totalSamples = chunks.reduce((acc, c) => acc + c.length, 0);
  const masterPcm = new Float32Array(totalSamples);
  let offset = 0;
  for (const c of chunks) {
    masterPcm.set(c, offset);
    offset += c.length;
  }

  const masterWavPath = path.join(audioDir, `narration_${ver}_${voiceId}_${Date.now()}.wav`);
  writeWavFile(masterWavPath, masterPcm, sampleRate);

  const updatedStoryboard = {
    ...storyboard,
    ttsModelVersion: ver,
    voiceId,
    voiceSpeed: Number(speed) || 1.08,
    audioPath: masterWavPath,
    totalDuration: +cursorSec.toFixed(2),
    scenes: updatedScenes,
  };

  if (onProgress) {
    onProgress({
      percent: 100,
      message: `${cfg.label} (${voiceId}) 합성 완료! (총 ${updatedStoryboard.totalDuration}초)`,
    });
  }

  return updatedStoryboard;
}
