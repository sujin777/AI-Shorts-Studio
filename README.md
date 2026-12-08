# AI Shorts Studio (`script-to-motion` × Antigravity IDE × Supertonic 3)

주제만 입력하면 **Antigravity IDE 기존 로그인 계정**으로 쇼츠 스토리보드를 기획하고, 장면별 **고화질 실사 이미지(Ken Burns 카메라 무빙)**와 **Supertonic 3 자연스러운 한글 음성(10종 스타일)**, **고대비 모션 타이포그래피·자막**을 결합해 9:16 유튜브 쇼츠 영상과 MP4 파일을 만들어 주는 Electron 데스크톱 스튜디오입니다.

## 주요 기능

- **Antigravity IDE 계정 자동 연동**: 별도 API 키 없이 PC에 로그인된 `agy` CLI 계정과 모델 목록·할당량을 그대로 활용합니다.
- **이미지 중심 9:16 모션그래픽 엔진**: `script-to-motion`의 결정론적 타임라인 철학(GSAP 마스터 타임라인)에 장면별 고화질 사진 자동 수집, Ken Burns 카메라 무빙, 방송 자막급 고대비 아웃라인 텍스트를 결합했습니다.
- **Supertonic 3 한글 음성 TTS (10종 스타일)**: `onnxruntime-node` 기반 로컬 44.1kHz 한글 음성 합성(`F1`~`F5`, `M1`~`M5`), 스타일 미리듣기, 실제 음성 길이에 맞춘 장면·자막 자동 싱크를 지원합니다.
- **유튜브 쇼츠 인터랙티브 플레이어**:
  - 화면 클릭 시 일시정지 / 재클릭 시 재생 (중앙 애니메이션 피드백, `Space` / `R` / `←`·`→` 단축키 지원)
  - 하단 마우스 오버 시 타임라인·진행 시간·장면 구분선·미리보기 툴팁 표시 및 마우스 드래그 실시간 탐색
- **원클릭 MP4 내보내기**: Electron 오프스크린 렌더러 + 로컬 `ffmpeg` 파이핑으로 오디오가 포함된 9:16 MP4 영상을 저장합니다.

## 설치 및 실행

```bash
npm install
npm start
```

Windows에서는 `Run.bat`을 더블클릭해 바로 실행할 수 있습니다. (실행 전 기존 앱 프로세스를 자동 정리한 뒤 새 창을 엽니다.)

## 단일 Portable EXE 빌드

```bash
npm run build:exe
```

빌드 완료 후 `dist/AI-Shorts-Studio-1.0.0-Portable.exe` 단일 실행 파일이 생성됩니다.
