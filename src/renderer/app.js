(function () {
  'use strict';

  const api = window.shortsAPI;

  // DOM References
  const agyPill = document.getElementById('agy-pill');
  const agyStatusText = document.getElementById('agy-status-text');
  const btnGoogleLogin = document.getElementById('btn-google-login');
  const btnGoogleLoginPanel = document.getElementById('btn-google-login-panel');
  const modelSelect = document.getElementById('model-select');
  const quotaBadge = document.getElementById('quota-badge');

  const topicInput = document.getElementById('topic-input');
  const styleSelect = document.getElementById('style-select');
  const durationSelect = document.getElementById('duration-select');
  const themeSelect = document.getElementById('theme-select');
  const ttsModelSelect = document.getElementById('tts-model-select');
  const voiceStyleSelect = document.getElementById('voice-style-select');
  const voiceSpeedSelect = document.getElementById('voice-speed-select');
  const chkAutoVoice = document.getElementById('chk-auto-voice');
  const ttsStatusBadge = document.getElementById('tts-status-badge');
  const btnPreviewVoice = document.getElementById('btn-preview-voice');
  const btnApplyVoice = document.getElementById('btn-apply-voice');
  const btnGenerate = document.getElementById('btn-generate');
  const previewAudio = new Audio();
  const btnDemo = document.getElementById('btn-demo');
  const btnCancel = document.getElementById('btn-cancel');
  const btnRefreshAgy = document.getElementById('btn-refresh-agy');

  const progressCard = document.getElementById('progress-card');
  const progressTitle = document.getElementById('progress-title');
  const progressPct = document.getElementById('progress-pct');
  const progressFill = document.getElementById('progress-fill');
  const progressMsg = document.getElementById('progress-msg');

  const projectListEl = document.getElementById('project-list');
  const projectCountEl = document.getElementById('project-count');

  const shortsViewport = document.getElementById('shorts-viewport');
  const motionHost = document.getElementById('motion-host');
  const playFeedback = document.getElementById('play-feedback');
  const shortsBottomZone = document.getElementById('shorts-bottom-zone');
  const scrubberHit = document.getElementById('scrubber-hit');
  const scrubberFill = document.getElementById('scrubber-fill');
  const scrubberThumb = document.getElementById('scrubber-thumb');
  const scrubberTicks = document.getElementById('scrubber-ticks');
  const scrubberTooltip = document.getElementById('scrubber-tooltip');
  const hairlineFill = document.getElementById('hairline-fill');
  const timeDisplay = document.getElementById('time-display');
  const sceneTag = document.getElementById('scene-tag');

  const btnReplay = document.getElementById('btn-replay');
  const btnSubtitles = document.getElementById('btn-subtitles');
  const btnVoice = document.getElementById('btn-voice');
  const btnSafezone = document.getElementById('btn-safezone');
  const btnFetchImages = document.getElementById('btn-fetch-images');
  const btnOpenFolder = document.getElementById('btn-open-folder');
  const btnExportMp4 = document.getElementById('btn-export-mp4');

  const sceneCardsEl = document.getElementById('scene-cards');
  const totalDurLabel = document.getElementById('total-dur-label');
  const sceneEditorSection = document.getElementById('scene-editor-section');
  const edImageQuery = document.getElementById('ed-image-query');
  const btnRefetchImg = document.getElementById('btn-refetch-img');
  const btnPickImg = document.getElementById('btn-pick-img');
  const edKicker = document.getElementById('ed-kicker');
  const edHeadline = document.getElementById('ed-headline');
  const edSubtext = document.getElementById('ed-subtext');
  const edNarration = document.getElementById('ed-narration');
  const edHighlight = document.getElementById('ed-highlight');
  const edDuration = document.getElementById('ed-duration');
  const btnSaveEdits = document.getElementById('btn-save-edits');
  const toastEl = document.getElementById('toast');

  // App State
  let currentStoryboard = null;
  let selectedSceneIdx = 0;
  let isGenerating = false;
  let isScrubbing = false;
  let wasPlayingBeforeScrub = false;
  let toastTimer = null;

  const engine = new window.ShortsMotionEngine(motionHost, { width: 1080, height: 1920 });

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function flashPlayIcon(isPlaying) {
    playFeedback.textContent = isPlaying ? '▶' : '⏸';
    playFeedback.classList.remove('pulse');
    void playFeedback.offsetWidth; // trigger reflow
    playFeedback.classList.add('pulse');
  }

  function setProgress(visible, title, pct, msg) {
    progressCard.classList.toggle('visible', !!visible);
    if (title) progressTitle.textContent = title;
    if (pct != null) {
      progressPct.textContent = `${Math.round(pct)}%`;
      progressFill.style.width = `${Math.min(100, Math.max(0, pct))}%`;
    }
    if (msg) progressMsg.textContent = msg;
  }

  // ==================== Window Controls ====================
  document.getElementById('btn-min').addEventListener('click', () => api.windowControl('minimize'));
  document.getElementById('btn-max').addEventListener('click', () => api.windowControl('maximize'));
  document.getElementById('btn-close').addEventListener('click', () => api.windowControl('close'));

  let agyConnected = false;
  let loginPollTimer = null;

  // ==================== Antigravity Account Integration ====================
  async function refreshAntigravityStatus() {
    agyPill.className = 'agy-pill';
    agyStatusText.textContent = 'Antigravity 계정 확인 중...';
    try {
      const status = await api.getAntigravityStatus();
      agyConnected = !!status.connected;
      if (status.connected) {
        agyPill.classList.add('connected');
        agyStatusText.textContent = 'Antigravity IDE 계정 연결됨';
        btnGoogleLogin.style.display = 'none';
        if (loginPollTimer) {
          clearInterval(loginPollTimer);
          loginPollTimer = null;
        }

        if (status.models && status.models.length) {
          modelSelect.innerHTML = status.models
            .map((m) => `<option value="${m.id}">${m.label}</option>`)
            .join('');
          modelSelect.value = status.defaultModel;
        }

        const primaryQuota =
          (status.usage || []).find((u) => u.group.includes('Gemini') && u.window.includes('Five Hour')) ||
          (status.usage || [])[0];
        quotaBadge.textContent = primaryQuota ? `잔여 ${primaryQuota.remaining}` : '연결 활성';
      } else {
        agyPill.classList.add('error');
        agyStatusText.textContent = 'Antigravity 미연결';
        quotaBadge.textContent = '로그인 필요';
        btnGoogleLogin.style.display = '';
      }
      return agyConnected;
    } catch (err) {
      agyConnected = false;
      agyPill.classList.add('error');
      agyStatusText.textContent = '연결 오류';
      quotaBadge.textContent = '로그인 필요';
      btnGoogleLogin.style.display = '';
      return false;
    }
  }

  async function triggerChromeGoogleLogin() {
    btnGoogleLogin.disabled = true;
    btnGoogleLoginPanel.disabled = true;
    showToast('Chrome에서 Google 로그인 창을 여는 중...');
    try {
      const res = await api.loginWithChrome();
      showToast(res.message || 'Chrome에서 Google 로그인 창을 열었습니다.');

      // Poll every 3s (up to 2 minutes) to auto-detect login completion
      if (loginPollTimer) clearInterval(loginPollTimer);
      let tries = 0;
      loginPollTimer = setInterval(async () => {
        tries++;
        const ok = await refreshAntigravityStatus();
        if (ok) {
          clearInterval(loginPollTimer);
          loginPollTimer = null;
          showToast('Google 계정 로그인 및 Antigravity 연동이 완료되었습니다!');
        } else if (tries >= 40) {
          clearInterval(loginPollTimer);
          loginPollTimer = null;
        }
      }, 3000);
    } catch (err) {
      showToast(`Chrome 로그인 실행 실패: ${err.message}`);
    } finally {
      btnGoogleLogin.disabled = false;
      btnGoogleLoginPanel.disabled = false;
    }
  }

  btnGoogleLogin.addEventListener('click', triggerChromeGoogleLogin);
  btnGoogleLoginPanel.addEventListener('click', triggerChromeGoogleLogin);

  btnRefreshAgy.addEventListener('click', () => {
    refreshAntigravityStatus();
    showToast('Antigravity 계정 상태를 새로고침했습니다.');
  });

  // ==================== YouTube Shorts Player Interactions ====================
  // 1. Click anywhere on video stage -> Pause / Play
  shortsViewport.addEventListener('click', (e) => {
    if (e.target.closest('#shorts-bottom-zone')) return;
    if (!currentStoryboard) return;
    const nowPlaying = engine.togglePlay();
    flashPlayIcon(nowPlaying);
  });

  // 2. Bottom hover scrubber: click or drag with mouse to seek
  function getRatioFromPointer(e) {
    const rect = scrubberHit.getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  }

  function updateTooltip(ratio) {
    if (!currentStoryboard) return;
    const targetT = ratio * engine.duration;
    const sc = engine.getSceneAt(targetT);
    scrubberTooltip.style.left = `${ratio * 100}%`;
    scrubberTooltip.textContent = `${formatTime(targetT)}${sc ? ' · ' + sc.kicker : ''}`;
    scrubberTooltip.classList.add('visible');
  }

  scrubberHit.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (!currentStoryboard) return;
    isScrubbing = true;
    wasPlayingBeforeScrub = engine.playing;
    engine.pause();
    shortsBottomZone.classList.add('scrubbing');
    scrubberHit.setPointerCapture(e.pointerId);

    const ratio = getRatioFromPointer(e);
    engine.seek(ratio * engine.duration);
    updateTooltip(ratio);
  });

  scrubberHit.addEventListener('pointermove', (e) => {
    if (!currentStoryboard) return;
    const ratio = getRatioFromPointer(e);
    updateTooltip(ratio);
    if (isScrubbing) {
      engine.seek(ratio * engine.duration);
    }
  });

  scrubberHit.addEventListener('pointerup', (e) => {
    if (!isScrubbing) return;
    isScrubbing = false;
    shortsBottomZone.classList.remove('scrubbing');
    try {
      scrubberHit.releasePointerCapture(e.pointerId);
    } catch (_) {}
    if (wasPlayingBeforeScrub) {
      engine.play();
    }
  });

  scrubberHit.addEventListener('pointerleave', () => {
    if (!isScrubbing) {
      scrubberTooltip.classList.remove('visible');
    }
  });

  // Keyboard shortcuts (Space: play/pause, R: restart, Left/Right: ±1s)
  window.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (!currentStoryboard) return;

    if (e.code === 'Space') {
      e.preventDefault();
      const nowPlaying = engine.togglePlay();
      flashPlayIcon(nowPlaying);
    } else if (e.key === 'r' || e.key === 'R') {
      engine.seek(0);
      engine.play();
      flashPlayIcon(true);
    } else if (e.key === 'ArrowLeft') {
      engine.seek(engine.t - 1);
    } else if (e.key === 'ArrowRight') {
      engine.seek(engine.t + 1);
    }
  });

  // Sync engine state -> UI progress bar & active scene highlight
  engine.onStateChange((state) => {
    shortsViewport.classList.toggle('is-paused', !state.playing);
    const pct = `${(state.progress * 100).toFixed(2)}%`;
    scrubberFill.style.width = pct;
    scrubberThumb.style.left = pct;
    hairlineFill.style.width = pct;
    timeDisplay.textContent = `${formatTime(state.t)} / ${formatTime(state.duration)}`;

    if (currentStoryboard && state.activeSceneIndex >= 0) {
      const sc = currentStoryboard.scenes[state.activeSceneIndex];
      sceneTag.textContent = `${sc.id.toUpperCase()} · ${sc.kicker}`;
      const cards = sceneCardsEl.querySelectorAll('.scene-card');
      cards.forEach((c, i) => c.classList.toggle('active', i === state.activeSceneIndex));
    }
  });

  // ==================== Load Storyboard & Storyboard Editor ====================
  function loadStoryboard(sb, autoPlay = true) {
    currentStoryboard = sb;
    selectedSceneIdx = 0;
    engine.load(sb);
    renderSceneTicks(sb);
    renderSceneCards(sb);
    populateEditor(0);
    totalDurLabel.textContent = `${sb.totalDuration.toFixed(1)}초`;
    if (autoPlay) {
      engine.play();
    }
  }

  function renderSceneTicks(sb) {
    scrubberTicks.innerHTML = '';
    if (!sb.totalDuration) return;
    sb.scenes.slice(1).forEach((sc) => {
      const tick = document.createElement('div');
      tick.className = 'scrubber-tick';
      tick.style.left = `${(sc.start / sb.totalDuration) * 100}%`;
      scrubberTicks.appendChild(tick);
    });
  }

  function renderSceneCards(sb) {
    sceneCardsEl.innerHTML = '';
    sb.scenes.forEach((sc, idx) => {
      const card = document.createElement('div');
      card.className = 'scene-card' + (idx === selectedSceneIdx ? ' active' : '');
      const thumbHtml = sc.imageUrl
        ? `<img class="scene-thumb" src="${sc.imageUrl}" alt="" />`
        : `<div class="scene-thumb" style="display:grid;place-items:center;font-size:16px;color:var(--text-muted);">🖼</div>`;
      card.innerHTML = `
        <div class="scene-card-row">
          ${thumbHtml}
          <div class="scene-card-body">
            <div class="scene-card-top">
              <span class="scene-badge">${sc.id} · ${sc.type}</span>
              <span class="scene-time">${sc.start.toFixed(1)}s – ${sc.end.toFixed(1)}s</span>
            </div>
            <div class="scene-card-title">${sc.headline.replace(/\\n|\n/g, ' ')}</div>
            <div class="scene-card-narration">${sc.narration}</div>
          </div>
        </div>
      `;
      card.addEventListener('click', () => {
        selectedSceneIdx = idx;
        engine.seek(sc.start + 0.05);
        populateEditor(idx);
      });
      sceneCardsEl.appendChild(card);
    });
  }

  function populateEditor(idx) {
    if (!currentStoryboard || !currentStoryboard.scenes[idx]) {
      sceneEditorSection.style.display = 'none';
      return;
    }
    sceneEditorSection.style.display = '';
    const sc = currentStoryboard.scenes[idx];
    edImageQuery.value = sc.imageQuery || '';
    edKicker.value = sc.kicker || '';
    edHeadline.value = sc.headline || '';
    edSubtext.value = sc.subtext || '';
    edNarration.value = sc.narration || '';
    edHighlight.value = sc.highlightWord || '';
    edDuration.value = sc.duration || 4;
  }

  function applyEditorChange() {
    if (!currentStoryboard || !currentStoryboard.scenes[selectedSceneIdx]) return;
    const sc = currentStoryboard.scenes[selectedSceneIdx];
    sc.kicker = edKicker.value;
    sc.headline = edHeadline.value;
    sc.subtext = edSubtext.value;
    sc.narration = edNarration.value;
    sc.highlightWord = edHighlight.value;
    sc.duration = Math.max(2, Math.min(10, Number(edDuration.value) || 4));

    // Recompute timeline boundaries
    let cursor = 0;
    currentStoryboard.scenes.forEach((s) => {
      s.start = +cursor.toFixed(2);
      s.end = +(cursor + s.duration).toFixed(2);
      cursor = s.end;
    });
    currentStoryboard.totalDuration = +cursor.toFixed(2);

    const keepT = sc.start + 0.5;
    engine.load(currentStoryboard);
    engine.seek(Math.min(keepT, currentStoryboard.totalDuration));
    renderSceneTicks(currentStoryboard);
    renderSceneCards(currentStoryboard);
    totalDurLabel.textContent = `${currentStoryboard.totalDuration.toFixed(1)}초`;
  }

  [edKicker, edHeadline, edSubtext, edNarration, edHighlight, edDuration].forEach((el) => {
    el.addEventListener('change', applyEditorChange);
  });

  btnSaveEdits.addEventListener('click', async () => {
    if (!currentStoryboard) return;
    applyEditorChange();
    const saved = await api.saveProject(currentStoryboard, currentStoryboard.folderName);
    currentStoryboard = saved;
    await refreshProjectList();
    showToast('수정된 스토리보드를 프로젝트에 저장했습니다.');
  });

  // ==================== Topic Generation & Demo ====================
  document.querySelectorAll('.chip[data-topic]').forEach((chip) => {
    chip.addEventListener('click', () => {
      topicInput.value = chip.dataset.topic;
      topicInput.focus();
    });
  });

  async function refreshTtsStatus() {
    try {
      const modelVersion = ttsModelSelect.value || 'v2';
      const st = await api.getTtsStatus(modelVersion);
      if (st.ready) {
        ttsStatusBadge.textContent = `${st.version.toUpperCase()} 준비됨 (${st.availableStyles.length}종)`;
        ttsStatusBadge.style.color = 'var(--success)';
      } else {
        ttsStatusBadge.textContent = `${st.version.toUpperCase()} 첫 사용 시 자동 설치`;
        ttsStatusBadge.style.color = '#f59e0b';
      }
    } catch (_) {
      ttsStatusBadge.textContent = '확인 실패';
      ttsStatusBadge.style.color = 'var(--danger)';
    }
  }

  ttsModelSelect.addEventListener('change', refreshTtsStatus);

  api.onGenerationProgress((p) => {
    if (!isGenerating) return;
    setProgress(true, 'Antigravity AI 쇼츠 생성 중', p.percent, p.message);
  });

  api.onTtsProgress((p) => {
    setProgress(true, 'Supertonic 한글 음성 합성', p.percent, p.message);
  });

  api.onExportProgress((p) => {
    setProgress(true, 'MP4 영상 렌더링 중 (Electron + FFmpeg)', p.percent, p.message);
  });

  btnPreviewVoice.addEventListener('click', async () => {
    const voiceId = voiceStyleSelect.value;
    const speed = Number(voiceSpeedSelect.value) || 1.12;
    const modelVersion = ttsModelSelect.value || 'v2';
    btnPreviewVoice.disabled = true;
    engine.pause();
    setProgress(true, 'Supertonic 음성 미리듣기', 10, `${modelVersion.toUpperCase()} · ${voiceId} 스타일 준비 중...`);
    try {
      const res = await api.previewVoice({ voiceId, speed, modelVersion });
      await refreshTtsStatus();
      previewAudio.src = res.audioUrl;
      await previewAudio.play();
      showToast(`${modelVersion.toUpperCase()} · ${voiceId} 음성 스타일 미리듣기 재생 중 (${res.duration}초)`);
      setTimeout(() => setProgress(false), 1200);
    } catch (err) {
      showToast(`음성 미리듣기 실패: ${err.message}`);
      setProgress(true, '음성 미리듣기 오류', 0, err.message);
    } finally {
      btnPreviewVoice.disabled = false;
    }
  });

  btnApplyVoice.addEventListener('click', async () => {
    if (!currentStoryboard) {
      showToast('먼저 쇼츠를 생성하거나 불러와 주세요.');
      return;
    }
    const voiceId = voiceStyleSelect.value;
    const speed = Number(voiceSpeedSelect.value) || 1.12;
    const modelVersion = ttsModelSelect.value || 'v2';
    btnApplyVoice.disabled = true;
    btnGenerate.disabled = true;
    engine.pause();
    setProgress(true, 'Supertonic 한글 음성 합성', 5, `${modelVersion.toUpperCase()} · ${voiceId} 스타일로 전체 장면 내레이션 합성 시작...`);
    try {
      const voiced = await api.synthesizeVoice({
        storyboard: currentStoryboard,
        voiceId,
        speed,
        modelVersion,
      });
      await refreshTtsStatus();
      loadStoryboard(voiced, true);
      await refreshProjectList();
      showToast(`Supertonic ${modelVersion.toUpperCase()} (${voiceId}) 한글 음성이 적용되었습니다!`);
      setTimeout(() => setProgress(false), 1400);
    } catch (err) {
      showToast(`음성 합성 실패: ${err.message}`);
      setProgress(true, '음성 합성 오류', 0, err.message);
    } finally {
      btnApplyVoice.disabled = false;
      btnGenerate.disabled = false;
    }
  });

  btnGenerate.addEventListener('click', async () => {
    if (!agyConnected) {
      showToast('로그인이 필요합니다. Chrome에서 Google 로그인 창을 엽니다...');
      triggerChromeGoogleLogin();
      return;
    }
    const topic = topicInput.value.trim();
    if (!topic) {
      showToast('쇼츠로 만들 주제를 먼저 입력해 주세요!');
      topicInput.focus();
      return;
    }

    isGenerating = true;
    btnGenerate.disabled = true;
    btnDemo.disabled = true;
    btnApplyVoice.disabled = true;
    btnCancel.style.display = '';
    setProgress(true, 'Antigravity AI 쇼츠 생성 중', 8, '로그인된 Antigravity IDE 계정으로 연결 중...');

    try {
      const saved = await api.generateShorts({
        topic,
        style: styleSelect.value,
        targetDuration: Number(durationSelect.value) || 24,
        theme: themeSelect.value,
        model: modelSelect.value,
        autoVoice: chkAutoVoice.checked,
        voiceId: voiceStyleSelect.value,
        voiceSpeed: Number(voiceSpeedSelect.value) || 1.12,
        ttsModelVersion: ttsModelSelect.value || 'v2',
      });
      await refreshTtsStatus();
      loadStoryboard(saved, true);
      await refreshProjectList();
      showToast(`"${saved.title}" 쇼츠가 생성되었습니다!`);
      setTimeout(() => setProgress(false), 1200);
    } catch (err) {
      showToast(err.message || '생성 중 오류가 발생했습니다.');
      setProgress(true, '생성 중단', 0, err.message || '오류 발생');
    } finally {
      isGenerating = false;
      btnGenerate.disabled = false;
      btnDemo.disabled = false;
      btnApplyVoice.disabled = false;
      btnCancel.style.display = 'none';
    }
  });

  btnCancel.addEventListener('click', async () => {
    await api.cancelGeneration();
  });

  btnDemo.addEventListener('click', async () => {
    const topic = topicInput.value.trim() || '아침 커피가 뇌를 깨우는 진짜 원리';
    const saved = await api.createDemoShorts({ topic, theme: themeSelect.value });
    loadStoryboard(saved, true);
    await refreshProjectList();
    showToast('즉시 데모 쇼츠를 생성해 재생합니다!');
  });

  // ==================== Quick Toolbar Actions ====================
  btnReplay.addEventListener('click', () => {
    if (!currentStoryboard) return;
    engine.seek(0);
    engine.play();
    flashPlayIcon(true);
  });

  let subtitlesOn = true;
  btnSubtitles.addEventListener('click', () => {
    subtitlesOn = !subtitlesOn;
    engine.setSubtitlesVisible(subtitlesOn);
    btnSubtitles.classList.toggle('active', subtitlesOn);
    btnSubtitles.textContent = subtitlesOn ? '자막 ON' : '자막 OFF';
  });

  let voiceOn = true;
  btnVoice.addEventListener('click', () => {
    voiceOn = !voiceOn;
    engine.setVoiceEnabled(voiceOn);
    btnVoice.classList.toggle('active', voiceOn);
    btnVoice.textContent = voiceOn ? '🔊 음성 ON' : '🔇 음소거';
  });

  let safezoneOn = false;
  btnSafezone.addEventListener('click', () => {
    safezoneOn = !safezoneOn;
    engine.setSafeZoneVisible(safezoneOn);
    btnSafezone.classList.toggle('active', safezoneOn);
  });

  btnFetchImages.addEventListener('click', async () => {
    if (!currentStoryboard) {
      showToast('먼저 쇼츠를 생성하거나 불러와 주세요.');
      return;
    }
    btnFetchImages.disabled = true;
    setProgress(true, '장면 고화질 이미지 자동 수집', 10, '전체 장면 배경 이미지를 검색·다운로드 중...');
    try {
      const updated = await api.fetchAllImages(currentStoryboard);
      loadStoryboard(updated, true);
      showToast('모든 장면에 고화질 배경 이미지를 적용했습니다!');
      setTimeout(() => setProgress(false), 1200);
    } catch (err) {
      showToast(`이미지 수집 실패: ${err.message}`);
      setProgress(false);
    } finally {
      btnFetchImages.disabled = false;
    }
  });

  btnRefetchImg.addEventListener('click', async () => {
    if (!currentStoryboard) return;
    btnRefetchImg.disabled = true;
    showToast('새 배경 이미지를 검색하고 있습니다...');
    try {
      const updated = await api.refetchSceneImage({
        storyboard: currentStoryboard,
        sceneIndex: selectedSceneIdx,
        query: edImageQuery.value.trim(),
      });
      const keepT = updated.scenes[selectedSceneIdx]?.start + 0.4 || 0;
      loadStoryboard(updated, false);
      engine.seek(keepT);
      populateEditor(selectedSceneIdx);
      showToast('장면 배경 이미지를 교체했습니다!');
    } catch (err) {
      showToast(err.message || '이미지 교체 실패');
    } finally {
      btnRefetchImg.disabled = false;
    }
  });

  btnPickImg.addEventListener('click', async () => {
    if (!currentStoryboard) return;
    const res = await api.pickLocalSceneImage({
      storyboard: currentStoryboard,
      sceneIndex: selectedSceneIdx,
    });
    if (res && !res.canceled && res.storyboard) {
      const keepT = res.storyboard.scenes[selectedSceneIdx]?.start + 0.4 || 0;
      loadStoryboard(res.storyboard, false);
      engine.seek(keepT);
      populateEditor(selectedSceneIdx);
      showToast('내 PC 이미지로 배경을 교체했습니다!');
    }
  });

  btnOpenFolder.addEventListener('click', () => {
    if (!currentStoryboard || !currentStoryboard.folderPath) {
      showToast('먼저 쇼츠를 생성하거나 불러와 주세요.');
      return;
    }
    api.revealProjectFolder(currentStoryboard.folderPath);
  });

  btnExportMp4.addEventListener('click', async () => {
    if (!currentStoryboard) {
      showToast('내보낼 쇼츠를 먼저 생성해 주세요.');
      return;
    }
    engine.pause();
    btnExportMp4.disabled = true;
    setProgress(true, 'MP4 영상 렌더링 준비', 1, '저장 경로 선택 중...');
    try {
      const res = await api.exportMp4(currentStoryboard, '720p');
      if (res && res.canceled) {
        setProgress(false);
      } else {
        showToast('MP4 영상 저장이 완료되었습니다!');
        setTimeout(() => setProgress(false), 1800);
      }
    } catch (err) {
      showToast(`MP4 내보내기 실패: ${err.message}`);
      setProgress(true, 'MP4 내보내기 오류', 0, err.message);
    } finally {
      btnExportMp4.disabled = false;
    }
  });

  // ==================== Saved Projects History ====================
  async function refreshProjectList() {
    const list = await api.listProjects();
    projectCountEl.textContent = `${list.length}개`;
    projectListEl.innerHTML = '';

    if (!list.length) {
      projectListEl.innerHTML = '<div style="font-size:12px;color:var(--text-muted);padding:8px 2px;">아직 저장된 프로젝트가 없습니다.</div>';
      return;
    }

    list.forEach((p) => {
      const item = document.createElement('div');
      item.className = 'project-item' + (currentStoryboard && currentStoryboard.folderName === p.folderName ? ' active' : '');
      item.innerHTML = `
        <div class="project-meta">
          <div class="project-name">${p.title}</div>
          <div class="project-sub">${p.sceneCount}장면 · ${Number(p.totalDuration).toFixed(1)}초 · ${p.theme}</div>
        </div>
        <button class="project-del" title="삭제">✕</button>
      `;
      item.addEventListener('click', async (e) => {
        if (e.target.closest('.project-del')) return;
        const loaded = await api.loadProject(p.folderName);
        loadStoryboard(loaded, true);
        await refreshProjectList();
      });
      item.querySelector('.project-del').addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.deleteProject(p.folderName);
        await refreshProjectList();
        showToast('프로젝트를 삭제했습니다.');
      });
      projectListEl.appendChild(item);
    });
  }

  // ==================== Initial Boot ====================
  async function init() {
    refreshAntigravityStatus();
    refreshTtsStatus();
    const projects = await api.listProjects();
    if (projects.length > 0) {
      const latest = await api.loadProject(projects[0].folderName);
      loadStoryboard(latest, true);
    } else {
      const demo = await api.createDemoShorts({
        topic: '아침 커피가 뇌를 깨우는 진짜 원리',
        theme: 'cyber-neon',
      });
      loadStoryboard(demo, true);
    }
    await refreshProjectList();
  }

  init();
})();
