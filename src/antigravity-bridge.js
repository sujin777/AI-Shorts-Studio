const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const BUNDLED_SCHEMA_PATH = path.join(__dirname, 'storyboard-schema.json');

function getRuntimeSchemaPath() {
  // External agy.exe cannot read files inside Electron's app.asar, so copy to a real writable path
  if (!BUNDLED_SCHEMA_PATH.includes('app.asar')) return BUNDLED_SCHEMA_PATH;
  const dir = process.env.AI_SHORTS_DATA_DIR || os.tmpdir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, 'storyboard-schema.json');
  fs.writeFileSync(target, fs.readFileSync(BUNDLED_SCHEMA_PATH, 'utf8'), 'utf8');
  return target;
}

let activeGenerationProc = null;

function findAgyExecutable() {
  const candidates = [
    path.join(os.homedir(), 'AppData', 'Local', 'agy', 'bin', 'agy.exe'),
    path.join(os.homedir(), '.local', 'bin', 'agy'),
    'agy',
  ];
  for (const c of candidates) {
    if (c === 'agy') return c;
    if (fs.existsSync(c)) return c;
  }
  return 'agy';
}

function runCommandAsync(exe, args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(
      exe,
      args,
      {
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, NO_COLOR: '1' },
      },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          code: err ? err.code : 0,
          stdout: (stdout || '').toString(),
          stderr: (stderr || '').toString(),
          error: err ? err.message : null,
        });
      }
    );
  });
}

function parseModels(output) {
  const lines = output.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const models = [];
  for (const line of lines) {
    if (line.startsWith('Fetching') || line.startsWith('Error')) continue;
    const parts = line.split(/\t+/);
    if (parts.length >= 2) {
      models.push({ id: parts[0].trim(), label: parts[1].trim() });
    } else if (/^[a-z0-9._-]+$/i.test(line)) {
      models.push({ id: line, label: line });
    }
  }
  return models;
}

function parseUsage(output) {
  const lines = output.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const items = [];
  for (const line of lines) {
    const parts = line.split(/\t+/);
    if (parts.length >= 3) {
      items.push({
        group: parts[0].trim(),
        window: parts[1].trim(),
        remaining: parts[2].trim(),
        resetAt: parts[3] ? parts[3].trim() : '',
      });
    }
  }
  return items;
}

async function getAntigravityStatus() {
  const agyExe = findAgyExecutable();
  const [modelsRes, usageRes] = await Promise.all([
    runCommandAsync(agyExe, ['models'], 15000),
    runCommandAsync(agyExe, ['usage'], 15000),
  ]);

  const models = parseModels(modelsRes.stdout);
  const usage = parseUsage(usageRes.stdout);
  const connected = models.length > 0 || usage.length > 0;

  return {
    connected,
    agyExe,
    models,
    usage,
    defaultModel:
      (models.find((m) => m.id === 'gemini-4-neon-medium') ||
        models.find((m) => m.id.includes('neon')) ||
        models[0] || { id: 'gemini-4-neon-medium' }).id,
    error: connected ? null : (modelsRes.stderr || modelsRes.error || 'Antigravity CLI (agy) 계정을 확인할 수 없습니다.'),
  };
}

function buildDirectorPrompt({ topic, style, targetDuration, theme }) {
  const sceneCount = targetDuration <= 18 ? 4 : targetDuration <= 28 ? 5 : 6;
  const avgSec = +(targetDuration / sceneCount).toFixed(1);
  const themeRule =
    theme && theme !== 'auto'
      ? `Set "theme" strictly to "${theme}".`
      : 'Choose the best matching "theme" from the enum for this topic.';

  return [
    'You are an elite Korean YouTube Shorts motion-graphics director following the script-to-motion philosophy.',
    'Design a crisp, high-retention 9:16 vertical Shorts storyboard for the given topic.',
    '',
    `Topic: ${topic}`,
    `Tone/Style: ${style || '흥미로운 지식 & 임팩트 훅'}`,
    `Target Total Duration: ~${targetDuration} seconds across ${sceneCount} scenes (~${avgSec}s per scene).`,
    themeRule,
    '',
    'Strict Creative Rules:',
    '1. Visual-First Shorts: Every scene MUST include a concrete 2-4 word English "imageQuery" for vivid real-world photography (e.g. "black hole cosmos", "coffee latte art", "sleeping night bedroom") and a varied "cameraMove".',
    '2. Scene 1 MUST be type "hook" — grab attention in the first 2 seconds with a bold short headline.',
    '3. Include at least ONE "stat" scene OR "compare" scene OR "steps" scene, keeping text minimal so the full-bleed image remains the visual hero.',
    '4. Final scene MUST be type "outro" — memorable takeaway + subtle Shorts CTA.',
    '5. Keep "headline" ultra-short & punchy Korean (max 16 chars, 1-2 short lines using \\n) and "subtext" under 24 chars so text NEVER crowds the image.',
    '6. Every narration MUST be natural spoken Korean matching the scene duration (approx 4-5 Korean syllables per second).',
    '7. Set id sequentially: "s01", "s02", "s03", ...',
    '8. Output ONLY valid JSON matching the provided JSON Schema. Do not wrap in markdown fences or extra prose.',
  ].join('\n');
}

function extractJsonFromOutput(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) throw new Error('Antigravity 응답이 비어 있습니다.');

  // Case 1: agy --output-format json wrapper
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && (parsed.status === 'ERROR' || parsed.error)) {
      throw new Error(`Antigravity 오류: ${parsed.error || '알 수 없는 오류'}`);
    }
    if (parsed && parsed.scenes && Array.isArray(parsed.scenes)) {
      return parsed;
    }
    // Check common wrapper fields from CLI JSON output
    const candidates = [parsed.result, parsed.response, parsed.output, parsed.text, parsed.content];
    for (const c of candidates) {
      if (typeof c === 'string') {
        const inner = extractJsonBlock(c);
        if (inner && inner.scenes) return inner;
      } else if (c && typeof c === 'object' && Array.isArray(c.scenes)) {
        return c;
      }
    }
  } catch (_) {
    // Fall through to block extraction
  }

  const block = extractJsonBlock(trimmed);
  if (block && Array.isArray(block.scenes)) return block;
  throw new Error('Antigravity 응답에서 유효한 스토리보드 JSON을 추출하지 못했습니다.');
}

function extractJsonBlock(text) {
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : text;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    } catch (_) {
      return null;
    }
  }
  return null;
}

function normalizeStoryboard(raw, { topic, theme }) {
  const validThemes = ['cyber-neon', 'editorial-warm', 'emerald-tech', 'crimson-impact', 'arctic-clean', 'sunset-vibe'];
  const validTypes = ['hook', 'stat', 'compare', 'steps', 'quote', 'outro'];
  const validMotifs = ['particles', 'pulse-rings', 'data-bars', 'orbital', 'grid-wave', 'spark-burst'];
  const validMoves = ['zoom-in', 'zoom-out', 'pan-left', 'pan-right'];

  const chosenTheme =
    theme && theme !== 'auto' && validThemes.includes(theme)
      ? theme
      : validThemes.includes(raw.theme)
        ? raw.theme
        : 'cyber-neon';

  const scenes = (raw.scenes || []).map((s, idx) => {
    const dur = Number(s.duration);
    return {
      id: s.id || `s${String(idx + 1).padStart(2, '0')}`,
      type: validTypes.includes(s.type) ? s.type : idx === 0 ? 'hook' : 'quote',
      duration: Number.isFinite(dur) ? Math.min(9, Math.max(2.5, +dur.toFixed(1))) : 4.5,
      imageQuery: String(s.imageQuery || 'cinematic photography').slice(0, 60),
      cameraMove: validMoves.includes(s.cameraMove) ? s.cameraMove : validMoves[idx % validMoves.length],
      imagePath: s.imagePath || null,
      kicker: String(s.kicker || `SCENE ${idx + 1}`).slice(0, 28),
      headline: String(s.headline || topic).slice(0, 60),
      subtext: String(s.subtext || '').slice(0, 80),
      narration: String(s.narration || s.headline || '').slice(0, 180),
      highlightWord: String(s.highlightWord || '').slice(0, 24),
      visualMotif: validMotifs.includes(s.visualMotif) ? s.visualMotif : validMotifs[idx % validMotifs.length],
      statValue: Number.isFinite(Number(s.statValue)) ? Number(s.statValue) : 100,
      statUnit: String(s.statUnit || '%').slice(0, 10),
      statLabel: String(s.statLabel || '').slice(0, 32),
      compareLeft: s.compareLeft || { label: 'BEFORE', value: '기존 방식', desc: '시간과 비용 소모' },
      compareRight: s.compareRight || { label: 'AFTER', value: '새로운 변화', desc: '압도적 효율 향상' },
      items: Array.isArray(s.items) && s.items.length > 0 ? s.items.slice(0, 4).map(String) : ['핵심 포인트 1', '핵심 포인트 2', '핵심 포인트 3'],
    };
  });

  // Compute start/end timeline cues (script-to-motion compatible)
  let cursor = 0;
  const timedScenes = scenes.map((s) => {
    const start = +cursor.toFixed(2);
    const end = +(cursor + s.duration).toFixed(2);
    cursor = end;
    return { ...s, start, end };
  });

  return {
    id: `proj_${Date.now()}`,
    createdAt: new Date().toISOString(),
    title: String(raw.title || topic).slice(0, 40),
    topic: String(raw.topic || topic),
    theme: chosenTheme,
    hookTag: String(raw.hookTag || 'AI SHORTS').slice(0, 18),
    bgmMood: raw.bgmMood || 'energetic',
    totalDuration: +cursor.toFixed(2),
    scenes: timedScenes,
  };
}

function cancelActiveGeneration() {
  if (activeGenerationProc) {
    try {
      activeGenerationProc.kill('SIGTERM');
    } catch (_) {}
    activeGenerationProc = null;
    return true;
  }
  return false;
}

function generateShortsWithAntigravity(options, onProgress) {
  return new Promise((resolve, reject) => {
    cancelActiveGeneration();

    const agyExe = findAgyExecutable();
    const prompt = buildDirectorPrompt(options);
    const args = [
      '--output-format',
      'json',
      '--disable-slash-commands',
      '--json-schema',
      getRuntimeSchemaPath(),
    ];
    if (options.model) {
      args.push('--model', options.model);
    }
    args.push('--print', prompt);

    const startTime = Date.now();
    if (onProgress) {
      onProgress({
        stage: 'connecting',
        percent: 12,
        message: `Antigravity IDE 계정(${options.model || '기본 모델'})으로 기획 요청 전송 중...`,
      });
    }

    const proc = spawn(agyExe, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    });
    activeGenerationProc = proc;

    let stdout = '';
    let stderr = '';

    // Periodic heartbeat progress so UI never feels frozen
    const heartbeat = setInterval(() => {
      const sec = Math.floor((Date.now() - startTime) / 1000);
      const pct = Math.min(88, 15 + sec * 3);
      if (onProgress) {
        const phaseMsg =
          sec < 6
            ? `Antigravity AI가 "${options.topic}" 핵심 훅과 대본을 구성 중... (${sec}초)`
            : sec < 14
              ? `script-to-motion 장면 타이밍·타이포그래피 연출 설계 중... (${sec}초)`
              : `스토리보드 JSON 스키마 검증 및 마무리 중... (${sec}초)`;
        onProgress({ stage: 'generating', percent: pct, message: phaseMsg });
      }
    }, 1000);

    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });

    proc.stderr.on('data', (chunk) => {
      const txt = chunk.toString('utf8').trim();
      stderr += txt + '\n';
      if (txt && onProgress) {
        const lastLine = txt.split(/\r?\n/).pop();
        if (lastLine) {
          onProgress({ stage: 'log', percent: null, message: lastLine.slice(0, 120) });
        }
      }
    });

    proc.on('error', (err) => {
      clearInterval(heartbeat);
      activeGenerationProc = null;
      reject(new Error(`Antigravity CLI 실행 실패: ${err.message}`));
    });

    proc.on('close', (code, signal) => {
      clearInterval(heartbeat);
      activeGenerationProc = null;

      if (signal === 'SIGTERM') {
        return reject(new Error('사용자가 생성을 취소했습니다.'));
      }
      if (code !== 0 && !stdout.trim()) {
        return reject(new Error(`Antigravity CLI 오류 (코드 ${code}): ${stderr.trim() || '알 수 없는 오류'}`));
      }

      try {
        if (onProgress) {
          onProgress({ stage: 'parsing', percent: 94, message: '모션그래픽 타임라인 및 자막 싱크 구성 중...' });
        }
        const raw = extractJsonFromOutput(stdout);
        const storyboard = normalizeStoryboard(raw, options);
        if (onProgress) {
          onProgress({ stage: 'done', percent: 100, message: `총 ${storyboard.scenes.length}개 장면 (${storyboard.totalDuration}초) 쇼츠 완성!` });
        }
        resolve(storyboard);
      } catch (parseErr) {
        reject(new Error(`${parseErr.message}\n[원본 출력 일부]: ${stdout.slice(0, 300)}`));
      }
    });
  });
}

function createInstantDemoStoryboard(topicInput, themeInput) {
  const topic = (topicInput || '').trim() || '아침 커피가 뇌를 깨우는 진짜 원리';
  const theme = themeInput && themeInput !== 'auto' ? themeInput : 'cyber-neon';
  const raw = {
    title: topic.slice(0, 28),
    topic,
    theme,
    hookTag: '30초 지식 쇼츠',
    bgmMood: 'energetic',
    scenes: [
      {
        id: 's01',
        type: 'hook',
        duration: 4.0,
        imageQuery: 'espresso coffee cup steam',
        cameraMove: 'zoom-in',
        kicker: 'STOP & THINK',
        headline: `${topic.slice(0, 12)}\n진짜 원리는?`,
        subtext: '20초 핵심 정리',
        narration: `${topic}, 우리가 매일 지나치는 이 현상에는 놀라운 원리가 숨어 있습니다.`,
        highlightWord: '진짜 원리',
        visualMotif: 'pulse-rings',
      },
      {
        id: 's02',
        type: 'stat',
        duration: 4.5,
        imageQuery: 'morning sunlight coffee cafe',
        cameraMove: 'pan-right',
        kicker: 'KEY METRIC',
        headline: '집중력 변화',
        subtext: '수치가 증명하는 차이',
        narration: '연구에 따르면 적절한 타이밍에 적용했을 때 효율이 최대 37퍼센트까지 올라갑니다.',
        highlightWord: '집중력',
        visualMotif: 'data-bars',
        statValue: 37,
        statUnit: '%',
        statLabel: '평균 효율 상승률',
      },
      {
        id: 's03',
        type: 'compare',
        duration: 5.0,
        imageQuery: 'modern desk laptop coffee',
        cameraMove: 'zoom-out',
        kicker: 'BEFORE vs AFTER',
        headline: '타이밍의 차이',
        subtext: '습관 하나가 바꾸는 하루',
        narration: '무작정 시작할 때보다 리듬에 맞춰 실행하면 피로도는 줄고 몰입도는 두 배 높아집니다.',
        highlightWord: '타이밍',
        visualMotif: 'grid-wave',
        compareLeft: { label: '기상 직후', value: '오후 피로', desc: '에너지 급락' },
        compareRight: { label: '90분 후', value: '지속 몰입', desc: '안정적 집중' },
      },
      {
        id: 's04',
        type: 'steps',
        duration: 5.0,
        imageQuery: 'barista pour over coffee',
        cameraMove: 'pan-left',
        kicker: 'ACTION PLAN',
        headline: '3가지 핵심 공식',
        subtext: '내일 바로 적용해 보세요',
        narration: '첫째 시작 전 10분 준비, 둘째 핵심 구간 집중, 셋째 짧은 회복 루틴을 기억하세요.',
        highlightWord: '핵심 공식',
        visualMotif: 'orbital',
        items: ['01. 기상 후 물 한 잔으로 예열', '02. 90분 뒤 첫 커피로 몰입', '03. 오후 2시 이후 카페인 컷'],
      },
      {
        id: 's05',
        type: 'outro',
        duration: 3.5,
        imageQuery: 'sunrise window coffee warm',
        cameraMove: 'zoom-in',
        kicker: 'SHORTS SUMMARY',
        headline: '작은 습관이\n하루를 바꿉니다',
        subtext: '저장하고 내일 바로 시작해 보세요',
        narration: '오늘 내용이 유용했다면 저장해 두고, 다음 주제도 바로 입력해 보세요!',
        highlightWord: '하루를 바꿉니다',
        visualMotif: 'spark-burst',
      },
    ],
  };
  return normalizeStoryboard(raw, { topic, theme });
}

function findChromeExecutable() {
  const candidates = [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(os.homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function openUrlInChrome(url) {
  const chromeExe = findChromeExecutable();
  if (chromeExe) {
    const child = spawn(chromeExe, [url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    return { openedWith: 'chrome', chromeExe, url };
  }
  return { openedWith: 'fallback', chromeExe: null, url };
}

/**
 * Launch official Antigravity Google OAuth login via Chrome.
 * - If agy CLI is installed: launches `agy` with BROWSER=chrome.exe so official OAuth opens in Chrome,
 *   and also captures any OAuth URL emitted to stdout/stderr to open directly in Chrome.
 * - If agy CLI is not installed: opens Google / Antigravity sign-in page in Chrome.
 */
async function startChromeGoogleLogin(openExternalFallback) {
  const agyExe = findAgyExecutable();
  const agyExists =
    agyExe !== 'agy'
      ? fs.existsSync(agyExe)
      : (await runCommandAsync('where', ['agy'], 5000)).ok;

  const chromeExe = findChromeExecutable();

  if (!agyExists) {
    const url = 'https://accounts.google.com/ServiceLogin?continue=https://antigravity.google/';
    const res = openUrlInChrome(url);
    if (res.openedWith === 'fallback' && openExternalFallback) {
      openExternalFallback(url);
    }
    return {
      ok: true,
      mode: 'web-only',
      browser: res.openedWith,
      message: 'Chrome에서 Google / Antigravity 로그인 페이지를 열었습니다. Antigravity IDE/CLI 설치 및 로그인 후 새로고침해 주세요.',
    };
  }

  return new Promise((resolve) => {
    let resolved = false;
    let openedOAuthUrl = false;
    const finish = (payload) => {
      if (resolved) return;
      resolved = true;
      resolve(payload);
    };

    // Launch official `agy` in a dedicated PowerShell/console session with BROWSER pointing to Chrome
    // so the official interactive OAuth prompt opens Google Chrome directly.
    const env = { ...process.env, NO_COLOR: '1' };
    if (chromeExe) {
      env.BROWSER = chromeExe;
    }

    const proc = spawn(agyExe, [], {
      windowsHide: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
    });

    const inspectChunk = (chunk) => {
      const txt = chunk.toString('utf8');
      const urlMatch = txt.match(/https:\/\/(?:accounts\.google\.com|antigravity\.google)[^\s"'<>]+/i);
      if (urlMatch && !openedOAuthUrl) {
        openedOAuthUrl = true;
        const res = openUrlInChrome(urlMatch[0]);
        if (res.openedWith === 'fallback' && openExternalFallback) {
          openExternalFallback(urlMatch[0]);
        }
        finish({
          ok: true,
          mode: 'agy-oauth',
          browser: res.openedWith,
          url: urlMatch[0],
          message: 'Chrome에서 Google 로그인 창을 열었습니다. 로그인을 완료하면 자동으로 계정이 연결됩니다.',
        });
      }
    };

    proc.stdout.on('data', inspectChunk);
    proc.stderr.on('data', inspectChunk);

    proc.on('error', () => {
      const url = 'https://accounts.google.com/ServiceLogin?continue=https://antigravity.google/';
      const res = openUrlInChrome(url);
      if (res.openedWith === 'fallback' && openExternalFallback) {
        openExternalFallback(url);
      }
      finish({
        ok: true,
        mode: 'fallback-url',
        browser: res.openedWith,
        message: 'Chrome에서 Google 로그인 페이지를 열었습니다.',
      });
    });

    // If agy didn't emit a URL within 3.5s (e.g. already signed in or TUI mode),
    // open Google/Antigravity login in Chrome and clean up the helper process.
    setTimeout(() => {
      if (!resolved) {
        try {
          proc.kill('SIGTERM');
        } catch (_) {}
        const url = 'https://accounts.google.com/ServiceLogin?continue=https://antigravity.google/';
        const res = openUrlInChrome(url);
        if (res.openedWith === 'fallback' && openExternalFallback) {
          openExternalFallback(url);
        }
        finish({
          ok: true,
          mode: 'chrome-direct',
          browser: res.openedWith,
          message: 'Chrome에서 Google 로그인 페이지를 열었습니다. 로그인 완료 후 자동으로 연결 상태를 확인합니다.',
        });
      }
    }, 3500);
  });
}

module.exports = {
  getAntigravityStatus,
  generateShortsWithAntigravity,
  cancelActiveGeneration,
  createInstantDemoStoryboard,
  normalizeStoryboard,
  startChromeGoogleLogin,
};
