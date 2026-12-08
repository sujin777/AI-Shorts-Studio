/*
 * motion-engine.js — script-to-motion inspired deterministic 9:16 Shorts engine.
 * Everything is a pure function of playhead `t` (seconds):
 *   - GSAP master timeline (paused, driven by `tl.time(t)`)
 *   - Seeded procedural Canvas 2D backdrop & FX (100% seekable forward/backward)
 *   - Synchronized word-highlight Korean subtitles
 */
(function (global) {
  'use strict';

  const THEMES = {
    'cyber-neon': {
      name: 'Cyber Neon',
      bg1: '#070a14',
      bg2: '#101830',
      accent: '#38f2e6',
      accent2: '#ff4fd8',
      accentRgb: '56, 242, 230',
      text: '#f5f9ff',
      muted: 'rgba(220, 235, 255, 0.72)',
      cardBg: 'rgba(18, 28, 52, 0.72)',
      cardBorder: 'rgba(56, 242, 230, 0.28)',
    },
    'editorial-warm': {
      name: 'Editorial Warm',
      bg1: '#14100c',
      bg2: '#261b12',
      accent: '#ffb84d',
      accent2: '#ff6b4a',
      accentRgb: '255, 184, 77',
      text: '#fff9f0',
      muted: 'rgba(255, 236, 210, 0.72)',
      cardBg: 'rgba(38, 28, 20, 0.74)',
      cardBorder: 'rgba(255, 184, 77, 0.30)',
    },
    'emerald-tech': {
      name: 'Emerald Tech',
      bg1: '#061210',
      bg2: '#0c241e',
      accent: '#34f5a7',
      accent2: '#38bdf8',
      accentRgb: '52, 245, 167',
      text: '#f0fff9',
      muted: 'rgba(205, 245, 230, 0.72)',
      cardBg: 'rgba(12, 34, 28, 0.72)',
      cardBorder: 'rgba(52, 245, 167, 0.28)',
    },
    'crimson-impact': {
      name: 'Crimson Impact',
      bg1: '#14070b',
      bg2: '#290d16',
      accent: '#ff4d6d',
      accent2: '#ffbe0b',
      accentRgb: '255, 77, 109',
      text: '#fff5f7',
      muted: 'rgba(255, 215, 224, 0.72)',
      cardBg: 'rgba(42, 14, 24, 0.74)',
      cardBorder: 'rgba(255, 77, 109, 0.32)',
    },
    'arctic-clean': {
      name: 'Arctic Clean',
      bg1: '#081020',
      bg2: '#132440',
      accent: '#60a5fa',
      accent2: '#c084fc',
      accentRgb: '96, 165, 250',
      text: '#f8fbff',
      muted: 'rgba(216, 230, 255, 0.74)',
      cardBg: 'rgba(20, 36, 66, 0.72)',
      cardBorder: 'rgba(96, 165, 250, 0.30)',
    },
    'sunset-vibe': {
      name: 'Sunset Vibe',
      bg1: '#150a1e',
      bg2: '#2d1238',
      accent: '#ff7b54',
      accent2: '#ff4d94',
      accentRgb: '255, 123, 84',
      text: '#fff7fb',
      muted: 'rgba(248, 220, 240, 0.74)',
      cardBg: 'rgba(44, 18, 56, 0.72)',
      cardBorder: 'rgba(255, 123, 84, 0.30)',
    },
  };

  // Deterministic hash (from script-to-motion typefx.js philosophy)
  function hash(a, b = 0, c = 0) {
    let h =
      Math.imul(a | 0, 0x9e3779b1) ^
      Math.imul((b | 0) + 0x632be5ab, 0x85ebca6b) ^
      Math.imul((c | 0) + 0x5bd1e995, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatHeadline(text, highlightWord) {
    const safe = escapeHtml(text || '').replace(/\\n|\n/g, '<br>');
    if (!highlightWord) return safe;
    const hw = escapeHtml(highlightWord);
    if (!hw || !safe.includes(hw)) return safe;
    return safe.replace(hw, `<span class="m-highlight">${hw}</span>`);
  }

  class ShortsMotionEngine {
    constructor(hostEl, options = {}) {
      this.host = hostEl;
      this.logicalW = options.width || 1080;
      this.logicalH = options.height || 1920;
      this.renderMode = !!options.renderMode;

      this.storyboard = null;
      this.theme = THEMES['cyber-neon'];
      this.tl = null;
      this.t = 0;
      this.duration = 0;
      this.playing = false;
      this.rafId = null;
      this.lastPerf = 0;
      this.subtitlesVisible = true;
      this.safeZoneVisible = false;
      this.voiceEnabled = true;
      this.audio = new Audio();
      this.audio.preload = 'auto';
      this.hasAudio = false;
      this.listeners = new Set();

      this._buildShell();
      this._resizeObserver = new ResizeObserver(() => this._fitStage());
      this._resizeObserver.observe(this.host);
      this._fitStage();
    }

    _buildShell() {
      this.host.innerHTML = '';
      this.stage = document.createElement('div');
      this.stage.className = 'motion-stage';
      this.stage.style.width = `${this.logicalW}px`;
      this.stage.style.height = `${this.logicalH}px`;

      this.canvas = document.createElement('canvas');
      this.canvas.className = 'motion-canvas';
      this.canvas.width = this.logicalW;
      this.canvas.height = this.logicalH;
      this.ctx = this.canvas.getContext('2d');

      this.chromeTop = document.createElement('div');
      this.chromeTop.className = 'motion-top-chrome';

      this.scenesLayer = document.createElement('div');
      this.scenesLayer.className = 'motion-scenes-layer';

      this.subtitleBar = document.createElement('div');
      this.subtitleBar.className = 'motion-subtitle-wrap';

      this.safeZone = document.createElement('div');
      this.safeZone.className = 'motion-safe-zone';
      this.safeZone.innerHTML = `
        <div class="sz-right"><span>YouTube<br>버튼 영역</span></div>
        <div class="sz-bottom"><span>제목 · 채널명 · 설명 영역 (안전 여백)</span></div>
      `;

      this.stage.appendChild(this.canvas);
      this.stage.appendChild(this.chromeTop);
      this.stage.appendChild(this.scenesLayer);
      this.stage.appendChild(this.subtitleBar);
      this.stage.appendChild(this.safeZone);
      this.host.appendChild(this.stage);
    }

    _fitStage() {
      const rect = this.host.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const scale = Math.min(rect.width / this.logicalW, rect.height / this.logicalH);
      this.stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
    }

    onStateChange(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    _emit() {
      const state = this.getState();
      for (const fn of this.listeners) fn(state);
    }

    getState() {
      const scene = this.getSceneAt(this.t);
      return {
        t: this.t,
        duration: this.duration,
        playing: this.playing,
        progress: this.duration > 0 ? this.t / this.duration : 0,
        activeSceneId: scene ? scene.id : null,
        activeSceneIndex: scene && this.storyboard ? this.storyboard.scenes.indexOf(scene) : -1,
      };
    }

    getSceneAt(time) {
      if (!this.storyboard || !this.storyboard.scenes.length) return null;
      const scenes = this.storyboard.scenes;
      for (let i = 0; i < scenes.length; i++) {
        if (time >= scenes[i].start && time < scenes[i].end) return scenes[i];
      }
      return scenes[scenes.length - 1];
    }

    setSubtitlesVisible(visible) {
      this.subtitlesVisible = !!visible;
      this.subtitleBar.style.display = this.subtitlesVisible ? '' : 'none';
    }

    setSafeZoneVisible(visible) {
      this.safeZoneVisible = !!visible;
      this.safeZone.classList.toggle('visible', this.safeZoneVisible);
    }

    setVoiceEnabled(enabled) {
      this.voiceEnabled = !!enabled;
      this.audio.muted = !this.voiceEnabled;
      if (this.voiceEnabled && this.playing && this.hasAudio && this.audio.paused) {
        this.audio.currentTime = Math.min(this.t, this.audio.duration || this.t);
        this.audio.play().catch(() => {});
      }
    }

    load(storyboard) {
      this.pause();
      this.storyboard = storyboard;
      this.theme = THEMES[storyboard.theme] || THEMES['cyber-neon'];
      this.duration = Math.max(1, Number(storyboard.totalDuration) || 15);

      // Load Supertonic 44.1kHz master WAV narration if available
      if (!this.renderMode && storyboard.audioUrl) {
        this.hasAudio = true;
        this.audio.src = storyboard.audioUrl;
        this.audio.muted = !this.voiceEnabled;
        this.audio.load();
      } else {
        this.hasAudio = false;
        this.audio.removeAttribute('src');
      }

      // Apply CSS variables for theme
      const s = this.stage.style;
      s.setProperty('--m-bg1', this.theme.bg1);
      s.setProperty('--m-bg2', this.theme.bg2);
      s.setProperty('--m-accent', this.theme.accent);
      s.setProperty('--m-accent2', this.theme.accent2);
      s.setProperty('--m-accent-rgb', this.theme.accentRgb);
      s.setProperty('--m-text', this.theme.text);
      s.setProperty('--m-muted', this.theme.muted);
      s.setProperty('--m-card-bg', this.theme.cardBg);
      s.setProperty('--m-card-border', this.theme.cardBorder);

      // Top chrome badge + scene pill
      this.chromeTop.innerHTML = `
        <div class="m-top-badge">
          <span class="m-badge-dot"></span>
          <span>${escapeHtml(storyboard.hookTag || 'AI SHORTS')}</span>
        </div>
        <div class="m-scene-counter" id="m-scene-counter">01 / ${String(storyboard.scenes.length).padStart(2, '0')}</div>
      `;

      // Build scene DOM nodes & GSAP master timeline
      this.scenesLayer.innerHTML = '';
      if (this.tl) this.tl.kill();
      const gsap = global.gsap;
      this.tl = gsap.timeline({ paused: true });

      storyboard.scenes.forEach((sc, idx) => {
        const el = this._createSceneElement(sc, idx);
        this.scenesLayer.appendChild(el);
        this._animateSceneOnTimeline(el, sc, idx);
      });

      this.seek(0);
    }

    _createSceneElement(sc, idx) {
      const sec = document.createElement('section');
      sec.className = `m-scene m-type-${sc.type}`;
      sec.dataset.sceneId = sc.id;

      let bodyHtml = '';
      if (sc.type === 'stat') {
        bodyHtml = `
          <div class="m-stat-box">
            <div class="m-stat-ring"></div>
            <div class="m-stat-number-row">
              <span class="m-stat-num" data-target="${Number(sc.statValue) || 100}">0</span>
              <span class="m-stat-unit">${escapeHtml(sc.statUnit || '%')}</span>
            </div>
            <div class="m-stat-label">${escapeHtml(sc.statLabel || '')}</div>
            <div class="m-stat-bar-track"><div class="m-stat-bar-fill"></div></div>
          </div>
        `;
      } else if (sc.type === 'compare') {
        const L = sc.compareLeft || { label: 'BEFORE', value: '기존', desc: '' };
        const R = sc.compareRight || { label: 'AFTER', value: '변화', desc: '' };
        bodyHtml = `
          <div class="m-compare-grid">
            <div class="m-compare-card m-compare-left">
              <div class="m-compare-tag">${escapeHtml(L.label)}</div>
              <div class="m-compare-val">${escapeHtml(L.value)}</div>
              <div class="m-compare-desc">${escapeHtml(L.desc)}</div>
            </div>
            <div class="m-compare-vs">VS</div>
            <div class="m-compare-card m-compare-right">
              <div class="m-compare-tag">${escapeHtml(R.label)}</div>
              <div class="m-compare-val">${escapeHtml(R.value)}</div>
              <div class="m-compare-desc">${escapeHtml(R.desc)}</div>
            </div>
          </div>
        `;
      } else if (sc.type === 'steps') {
        const items = Array.isArray(sc.items) ? sc.items : [];
        bodyHtml = `
          <div class="m-steps-list">
            ${items
              .map(
                (item, i) => `
              <div class="m-step-item">
                <div class="m-step-num">${i + 1}</div>
                <div class="m-step-text">${escapeHtml(item)}</div>
              </div>
            `
              )
              .join('')}
          </div>
        `;
      } else if (sc.type === 'outro') {
        bodyHtml = `
          <div class="m-outro-cta">
            <div class="m-cta-pill">저장 · 공유 · 구독으로 계속 보기</div>
          </div>
        `;
      }

      const hasImg = !!(sc.imageUrl);
      const photoHtml = hasImg
        ? `<div class="m-photo-wrap"><img class="m-photo-img" src="${escapeHtml(sc.imageUrl)}" alt="" /><div class="m-photo-scrim"></div></div>`
        : '';

      sec.className = `m-scene m-type-${sc.type}${hasImg ? ' has-photo' : ''}`;
      sec.dataset.sceneId = sc.id;
      sec.innerHTML = `
        ${photoHtml}
        <div class="m-scene-inner">
          <div class="m-top-text-block">
            <div class="m-kicker">${escapeHtml(sc.kicker || `SCENE ${idx + 1}`)}</div>
            <h1 class="m-headline">${formatHeadline(sc.headline, sc.highlightWord)}</h1>
            ${sc.subtext ? `<p class="m-subtext">${escapeHtml(sc.subtext)}</p>` : ''}
          </div>
          ${bodyHtml ? `<div class="m-lower-widget">${bodyHtml}</div>` : ''}
        </div>
      `;
      return sec;
    }

    _animateSceneOnTimeline(el, sc) {
      const gsap = global.gsap;
      const tl = this.tl;
      const start = sc.start;
      const end = sc.end;
      const dur = sc.duration;

      // Exact visibility window (script-to-motion rule: visibility only for clean reverse seeking)
      gsap.set(el, { visibility: 'hidden', opacity: 0 });
      tl.set(el, { visibility: 'visible' }, start);
      tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.36, ease: 'power2.out' }, start);

      // Deterministic Ken Burns cinematic camera motion on the full-bleed photo
      const photoImg = el.querySelector('.m-photo-img');
      if (photoImg) {
        const move = sc.cameraMove || 'zoom-in';
        if (move === 'zoom-in') {
          tl.fromTo(photoImg, { scale: 1.02, xPercent: 0, yPercent: 0 }, { scale: 1.15, xPercent: 0, yPercent: -1.5, duration: dur, ease: 'none' }, start);
        } else if (move === 'zoom-out') {
          tl.fromTo(photoImg, { scale: 1.16, xPercent: 0, yPercent: -1.5 }, { scale: 1.03, xPercent: 0, yPercent: 0, duration: dur, ease: 'none' }, start);
        } else if (move === 'pan-left') {
          tl.fromTo(photoImg, { scale: 1.14, xPercent: 3.5, yPercent: 0 }, { scale: 1.14, xPercent: -3.5, yPercent: 0, duration: dur, ease: 'none' }, start);
        } else {
          tl.fromTo(photoImg, { scale: 1.14, xPercent: -3.5, yPercent: 0 }, { scale: 1.14, xPercent: 3.5, yPercent: 0, duration: dur, ease: 'none' }, start);
        }
      }

      const kicker = el.querySelector('.m-kicker');
      const headline = el.querySelector('.m-headline');
      const subtext = el.querySelector('.m-subtext');

      if (kicker) {
        tl.fromTo(kicker, { y: -28, opacity: 0 }, { y: 0, opacity: 1, duration: 0.48, ease: 'expo.out' }, start + 0.06);
      }
      if (headline) {
        tl.fromTo(
          headline,
          { y: 64, opacity: 0, scale: sc.type === 'hook' ? 1.12 : 0.96 },
          { y: 0, opacity: 1, scale: 1, duration: 0.65, ease: 'expo.out' },
          start + 0.14
        );
      }
      if (subtext) {
        tl.fromTo(subtext, { y: 30, opacity: 0 }, { y: 0, opacity: 1, duration: 0.52, ease: 'power3.out' }, start + 0.36);
      }

      // Archetype-specific kinetic animations
      if (sc.type === 'stat') {
        const box = el.querySelector('.m-stat-box');
        const numEl = el.querySelector('.m-stat-num');
        const barFill = el.querySelector('.m-stat-bar-fill');
        const target = Number(sc.statValue) || 100;
        const counter = { val: 0 };

        if (box) tl.fromTo(box, { y: 50, opacity: 0, scale: 0.9 }, { y: 0, opacity: 1, scale: 1, duration: 0.6, ease: 'back.out(1.4)' }, start + 0.35);
        if (numEl) {
          tl.to(
            counter,
            {
              val: target,
              duration: Math.min(1.6, dur * 0.45),
              ease: 'power2.out',
              onUpdate: () => {
                numEl.textContent = Number.isInteger(target) ? Math.round(counter.val).toLocaleString() : counter.val.toFixed(1);
              },
            },
            start + 0.45
          );
        }
        if (barFill) {
          tl.fromTo(barFill, { scaleX: 0 }, { scaleX: 1, duration: Math.min(1.6, dur * 0.45), ease: 'expo.out' }, start + 0.45);
        }
      } else if (sc.type === 'compare') {
        const left = el.querySelector('.m-compare-left');
        const right = el.querySelector('.m-compare-right');
        const vs = el.querySelector('.m-compare-vs');
        if (left) tl.fromTo(left, { x: -70, opacity: 0 }, { x: 0, opacity: 1, duration: 0.55, ease: 'expo.out' }, start + 0.35);
        if (vs) tl.fromTo(vs, { scale: 0, rotation: -45, opacity: 0 }, { scale: 1, rotation: 0, opacity: 1, duration: 0.45, ease: 'back.out(2)' }, start + 0.52);
        if (right) tl.fromTo(right, { x: 70, opacity: 0 }, { x: 0, opacity: 1, duration: 0.55, ease: 'expo.out' }, start + 0.62);
      } else if (sc.type === 'steps') {
        const items = el.querySelectorAll('.m-step-item');
        if (items.length) {
          tl.fromTo(
            items,
            { x: -48, opacity: 0 },
            { x: 0, opacity: 1, duration: 0.5, stagger: Math.min(0.45, (dur * 0.45) / items.length), ease: 'expo.out' },
            start + 0.4
          );
        }
      } else if (sc.type === 'outro') {
        const cta = el.querySelector('.m-outro-cta');
        if (cta) {
          tl.fromTo(cta, { y: 40, scale: 0.88, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.6, ease: 'back.out(1.6)' }, start + 0.5);
        }
      }

      // Smooth exit transition before next scene
      const exitStart = Math.max(start + 0.6, end - 0.35);
      tl.to(el, { opacity: 0, y: -24, duration: 0.33, ease: 'power2.in' }, exitStart);
      tl.set(el, { visibility: 'hidden', y: 0 }, end);
    }

    _drawCanvas(t) {
      const ctx = this.ctx;
      const W = this.logicalW;
      const H = this.logicalH;
      const th = this.theme;
      const sc = this.getSceneAt(t);
      const localT = sc ? Math.max(0, t - sc.start) : t;
      const motif = sc ? sc.visualMotif : 'particles';

      // 1. If the active scene has a full-bleed photograph, keep the canvas transparent with subtle ambient sparkles
      if (sc && sc.imageUrl) {
        ctx.clearRect(0, 0, W, H);
        ctx.save();
        for (let i = 0; i < 18; i++) {
          const px = hash(i, 1) * W;
          const speed = 22 + hash(i, 2) * 44;
          const py = ((hash(i, 3) * H - t * speed) % H + H) % H;
          const rad = 2 + hash(i, 4) * 3.8;
          const alpha = 0.16 + hash(i, 5) * 0.28;
          ctx.beginPath();
          ctx.arc(px + Math.sin(t + i) * 14, py, rad, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${th.accentRgb}, ${alpha.toFixed(3)})`;
          ctx.fill();
        }
        ctx.restore();
        return;
      }

      // Fallback rich radial + linear backdrop when scene has no photo
      const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
      bg.addColorStop(0, th.bg1);
      bg.addColorStop(0.55, th.bg2);
      bg.addColorStop(1, th.bg1);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Moving ambient aura blobs (pure function of t)
      const glowX1 = W * (0.3 + 0.25 * Math.sin(t * 0.42));
      const glowY1 = H * (0.28 + 0.14 * Math.cos(t * 0.35));
      const g1 = ctx.createRadialGradient(glowX1, glowY1, 20, glowX1, glowY1, 560);
      g1.addColorStop(0, `rgba(${th.accentRgb}, 0.22)`);
      g1.addColorStop(1, `rgba(${th.accentRgb}, 0)`);
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, W, H);

      // Subtle architectural grid
      ctx.save();
      ctx.strokeStyle = `rgba(${th.accentRgb}, 0.055)`;
      ctx.lineWidth = 1.5;
      const gridStep = 90;
      const yShift = (t * 24) % gridStep;
      for (let x = 0; x <= W; x += gridStep) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = -gridStep; y <= H + gridStep; y += gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, y + yShift);
        ctx.lineTo(W, y + yShift);
        ctx.stroke();
      }
      ctx.restore();

      // 2. Motif-specific deterministic motion graphics
      ctx.save();
      if (motif === 'pulse-rings' || motif === 'spark-burst') {
        const cx = W / 2;
        const cy = H * 0.46;
        for (let i = 0; i < 4; i++) {
          const phase = ((localT * 0.55 + i * 0.25) % 1);
          const r = 80 + phase * 620;
          const alpha = (1 - phase) * 0.36;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${th.accentRgb}, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 3 * (1 - phase * 0.6);
          ctx.stroke();
        }
      } else if (motif === 'data-bars') {
        const count = 18;
        const barW = 28;
        const gap = 22;
        const startX = (W - (count * (barW + gap) - gap)) / 2;
        for (let i = 0; i < count; i++) {
          const base = 60 + hash(i, 7) * 260;
          const wave = Math.sin(t * 2.4 + i * 0.45) * 0.35 + 0.75;
          const h = base * wave * Math.min(1, localT * 2.2);
          ctx.fillStyle = `rgba(${th.accentRgb}, ${(0.08 + hash(i, 19) * 0.14).toFixed(3)})`;
          ctx.fillRect(startX + i * (barW + gap), H - 300 - h, barW, h);
        }
      } else if (motif === 'orbital') {
        const cx = W / 2;
        const cy = H * 0.45;
        for (let i = 0; i < 3; i++) {
          const rx = 280 + i * 110;
          const ry = 130 + i * 55;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(t * (0.12 + i * 0.05) * (i % 2 ? -1 : 1));
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${th.accentRgb}, 0.18)`;
          ctx.lineWidth = 2;
          ctx.stroke();
          const ang = t * (1.1 + i * 0.3) + i * 2.1;
          ctx.beginPath();
          ctx.arc(Math.cos(ang) * rx, Math.sin(ang) * ry, 7, 0, Math.PI * 2);
          ctx.fillStyle = th.accent;
          ctx.fill();
          ctx.restore();
        }
      } else if (motif === 'grid-wave') {
        ctx.strokeStyle = `rgba(${th.accentRgb}, 0.18)`;
        ctx.lineWidth = 2.5;
        for (let row = 0; row < 5; row++) {
          ctx.beginPath();
          const baseY = H * 0.25 + row * 240;
          for (let x = 0; x <= W; x += 24) {
            const y = baseY + Math.sin(x * 0.008 + t * 2.2 + row) * 34;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }

      // Floating deterministic bokeh particles across all motifs
      for (let i = 0; i < 32; i++) {
        const px = hash(i, 1) * W;
        const speed = 28 + hash(i, 2) * 58;
        const py = ((hash(i, 3) * H - t * speed) % H + H) % H;
        const rad = 2.2 + hash(i, 4) * 5.2;
        const alpha = 0.12 + hash(i, 5) * 0.32;
        ctx.beginPath();
        ctx.arc(px + Math.sin(t + i) * 18, py, rad, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${th.accentRgb}, ${alpha.toFixed(3)})`;
        ctx.fill();
      }
      ctx.restore();
    }

    _updateSubtitlesAndChrome(t) {
      const sc = this.getSceneAt(t);
      if (!sc || !this.storyboard) return;

      const idx = this.storyboard.scenes.indexOf(sc);
      const counterEl = this.chromeTop.querySelector('#m-scene-counter');
      if (counterEl) {
        counterEl.textContent = `${String(idx + 1).padStart(2, '0')} / ${String(this.storyboard.scenes.length).padStart(2, '0')}`;
      }

      // Synchronized karaoke-style word highlight subtitle
      const words = String(sc.narration || '').trim().split(/\s+/).filter(Boolean);
      if (!words.length) {
        this.subtitleBar.innerHTML = '';
        return;
      }
      const progress = Math.max(0, Math.min(1, (t - sc.start) / Math.max(0.1, sc.duration)));
      const activeIdx = Math.min(words.length - 1, Math.floor(progress * words.length));

      this.subtitleBar.innerHTML = `
        <div class="m-subtitle-box">
          ${words
            .map((w, i) => {
              const cls = i === activeIdx ? 'm-sub-word active' : i < activeIdx ? 'm-sub-word spoken' : 'm-sub-word';
              return `<span class="${cls}">${escapeHtml(w)}</span>`;
            })
            .join(' ')}
        </div>
      `;
    }

    seek(timeSec, syncAudio = true) {
      if (!this.storyboard) return;
      this.t = Math.max(0, Math.min(this.duration, Number(timeSec) || 0));
      if (syncAudio && this.hasAudio && !this.renderMode) {
        if (Math.abs((this.audio.currentTime || 0) - this.t) > 0.08) {
          try {
            this.audio.currentTime = this.t;
          } catch (_) {}
        }
      }
      if (this.tl) {
        this.tl.time(this.t, false);
      }
      this._drawCanvas(this.t);
      this._updateSubtitlesAndChrome(this.t);
      this._emit();
    }

    play() {
      if (!this.storyboard || this.playing) return;
      if (this.t >= this.duration - 0.05) {
        this.t = 0;
      }
      this.playing = true;
      this.lastPerf = performance.now();

      if (this.hasAudio && !this.renderMode) {
        this.audio.muted = !this.voiceEnabled;
        try {
          this.audio.currentTime = this.t;
        } catch (_) {}
        this.audio.play().catch(() => {});
      }

      this._emit();
      const tick = (now) => {
        if (!this.playing) return;
        let nextT;
        if (this.hasAudio && !this.renderMode && !this.audio.paused && !this.audio.ended) {
          // Audio element is the master clock (script-to-motion sync model)
          nextT = this.audio.currentTime;
        } else {
          const dt = Math.min(0.1, (now - this.lastPerf) / 1000);
          nextT = this.t + dt;
        }
        this.lastPerf = now;

        if (nextT >= this.duration || (this.hasAudio && this.audio.ended)) {
          // Loop cleanly like YouTube Shorts
          nextT = 0;
          if (this.hasAudio && !this.renderMode) {
            try {
              this.audio.currentTime = 0;
              this.audio.play().catch(() => {});
            } catch (_) {}
          }
          this.seek(nextT, false);
        } else {
          this.seek(nextT, false);
        }
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }

    pause() {
      if (!this.playing) return;
      this.playing = false;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.hasAudio && !this.renderMode) {
        this.audio.pause();
      }
      this._emit();
    }

    togglePlay() {
      if (this.playing) this.pause();
      else this.play();
      return this.playing;
    }

    destroy() {
      this.pause();
      if (this._resizeObserver) this._resizeObserver.disconnect();
      if (this.tl) this.tl.kill();
    }
  }

  global.ShortsMotionEngine = ShortsMotionEngine;
  global.SHORTS_THEMES = THEMES;
})(window);
