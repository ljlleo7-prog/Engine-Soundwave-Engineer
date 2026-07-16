import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ControlsPanel,
  FittedOutputPanel,
  HeroSection,
  LiveAnalysisPanel,
  MetricsPanel,
  TargetAudioPanel,
} from './components.jsx';
import {
  FIT_MODES,
  HARMONIC_COUNT,
  clamp,
  encodeWav,
  fitSelection,
  mixToMono,
  normalizeSelection,
  resampleByRpm,
  synthesizeFit,
} from './audioProcessing.js';
import {
  drawLiveFft,
  drawMicroWaveform,
  drawWaveform,
  drawZoomWaveform,
  pointerSelectionTime,
  pointerTime,
} from './visuals.js';

const DEFAULT_RPM_START = 5000;
const DEFAULT_RPM_END = 10000;
const DEFAULT_MICRO_WINDOW_MS = 6;

function App() {
  const audioContextRef = useRef(null);
  const activeSourceRef = useRef(null);
  const playbackRef = useRef({ animationFrame: 0, startContextTime: 0, duration: 0, offset: 0 });
  const originalCanvasRef = useRef(null);
  const zoomCanvasRef = useRef(null);
  const microCanvasRef = useRef(null);
  const fftCanvasRef = useRef(null);
  const fittedMicroCanvasRef = useRef(null);
  const fittedFftCanvasRef = useRef(null);
  const fittedCanvasRef = useRef(null);
  const [fileName, setFileName] = useState('');
  const [audioBuffer, setAudioBuffer] = useState(null);
  const [monoSamples, setMonoSamples] = useState(null);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [rpmStart, setRpmStart] = useState(DEFAULT_RPM_START);
  const [rpmEnd, setRpmEnd] = useState(DEFAULT_RPM_END);
  const [fitGain, setFitGain] = useState(1);
  const [harmonics, setHarmonics] = useState(HARMONIC_COUNT);
  const [fitMode, setFitMode] = useState('smart');
  const [draftFitGain, setDraftFitGain] = useState(1);
  const [draftHarmonics, setDraftHarmonics] = useState(HARMONIC_COUNT);
  const [draftFitMode, setDraftFitMode] = useState('smart');
  const [fit, setFit] = useState(null);
  const [fittedSamples, setFittedSamples] = useState(null);
  const [processedSamples, setProcessedSamples] = useState(null);
  const [isDraggingSelection, setIsDraggingSelection] = useState(false);
  const [isDraggingProgress, setIsDraggingProgress] = useState(false);
  const [playback, setPlayback] = useState({ active: false, position: 0 });
  const [microWindowMs, setMicroWindowMs] = useState(DEFAULT_MICRO_WINDOW_MS);
  const [status, setStatus] = useState('导入 WAV 或 MP3 后开始分析。');

  const duration = audioBuffer?.duration ?? 0;
  const sampleRate = audioBuffer?.sampleRate ?? 44100;
  const selectedDuration = Math.max(0, selection.end - selection.start);
  const progressTime = clamp(playback.position || selection.start, selection.start, selection.end || selection.start);
  const microWindowSeconds = microWindowMs / 1000;
  const zoomRatio = duration > 0 && selectedDuration > 0 ? duration / selectedDuration : 1;
  const microZoomRatio = duration > 0 && microWindowSeconds > 0 ? duration / microWindowSeconds : 1;

  const mappedPoints = useMemo(() => {
    if (!audioBuffer || selectedDuration <= 0) return [];
    const points = [];
    const count = Math.max(2, Math.ceil(selectedDuration * sampleRate));
    const step = Math.max(1, Math.floor(count / 32));
    for (let sampleIndex = 0; sampleIndex < count; sampleIndex += step) {
      const t = count === 1 ? 0 : sampleIndex / (count - 1);
      points.push({
        time: selection.start + sampleIndex / sampleRate,
        rpm: rpmStart + (rpmEnd - rpmStart) * t,
      });
    }
    points.push({ time: selection.end, rpm: rpmEnd });
    return points;
  }, [audioBuffer, rpmEnd, rpmStart, sampleRate, selectedDuration, selection.end, selection.start]);

  useEffect(() => {
    if (!monoSamples || selectedDuration <= 0) {
      setFit(null);
      setFittedSamples(null);
      setProcessedSamples(null);
      return;
    }

    const normalized = normalizeSelection(selection, duration);
    const nextFit = fitSelection(monoSamples, sampleRate, normalized, harmonics, FIT_MODES[fitMode]);
    setFit(nextFit);
    const fitted = synthesizeFit(nextFit, selectedDuration, sampleRate, fitGain);
    setFittedSamples(fitted);
    setProcessedSamples(resampleByRpm(fitted, rpmStart, rpmEnd, sampleRate, nextFit.fundamentalFrequency));
  }, [duration, fitGain, fitMode, harmonics, monoSamples, rpmEnd, rpmStart, sampleRate, selectedDuration, selection]);

  useEffect(() => {
    if (!monoSamples || selectedDuration <= 0) {
      drawWaveform(originalCanvasRef.current, null, 44100, { start: 0, end: 0 }, 'target');
      drawWaveform(fittedCanvasRef.current, null, 44100, { start: 0, end: 0 }, 'fit');
      drawZoomWaveform(zoomCanvasRef.current, null, 44100, { start: 0, end: 0 }, 0);
      drawMicroWaveform(microCanvasRef.current, null, 44100, 0, microWindowSeconds);
      drawLiveFft(fftCanvasRef.current, null, 44100, 0);
      drawMicroWaveform(fittedMicroCanvasRef.current, null, 44100, 0, microWindowSeconds);
      drawLiveFft(fittedFftCanvasRef.current, null, 44100, 0);
      return;
    }

    const normalized = normalizeSelection(selection, duration);
    const fittedProgressTime = clamp(progressTime - normalized.start, 0, selectedDuration);
    drawWaveform(originalCanvasRef.current, monoSamples, sampleRate, normalized, 'target', progressTime);
    drawZoomWaveform(zoomCanvasRef.current, monoSamples, sampleRate, normalized, progressTime);
    drawMicroWaveform(microCanvasRef.current, monoSamples, sampleRate, progressTime, microWindowSeconds);
    drawLiveFft(fftCanvasRef.current, monoSamples, sampleRate, progressTime);
    drawMicroWaveform(fittedMicroCanvasRef.current, fittedSamples, sampleRate, fittedProgressTime, microWindowSeconds);
    drawLiveFft(fittedFftCanvasRef.current, fittedSamples, sampleRate, fittedProgressTime);
    drawWaveform(
      fittedCanvasRef.current,
      processedSamples,
      sampleRate,
      { start: 0, end: processedSamples ? processedSamples.length / sampleRate : 0 },
      'fit',
    );
  }, [duration, fittedSamples, microWindowSeconds, monoSamples, processedSamples, progressTime, sampleRate, selectedDuration, selection]);

  useEffect(() => () => stopActivePlayback(false), []);

  async function getAudioContext() {
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    if (audioContextRef.current.state === 'suspended') {
      await audioContextRef.current.resume();
    }
    return audioContextRef.current;
  }

  async function handleFileChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      stopActivePlayback();
      setStatus('正在解码音频...');
      const context = await getAudioContext();
      const arrayBuffer = await file.arrayBuffer();
      const decoded = await context.decodeAudioData(arrayBuffer);
      const mono = mixToMono(decoded);
      const initialSelection = { start: 0, end: Math.min(2, decoded.duration) };
      setFileName(file.name);
      setAudioBuffer(decoded);
      setMonoSamples(mono);
      setSelection(initialSelection);
      setPlayback({ active: false, position: initialSelection.start });
      setStatus(`已导入 ${file.name}，可拖拽波形选择切片。`);
    } catch (error) {
      setStatus(`导入失败：${error.message}`);
    }
  }

  function handleCanvasPointerDown(event) {
    if (!audioBuffer) return;
    stopActivePlayback();
    setIsDraggingSelection(true);
    const nextTime = pointerTime(event, originalCanvasRef.current, duration);
    setSelection({ start: nextTime, end: nextTime });
    setPlayback({ active: false, position: nextTime });
  }

  function handleCanvasPointerMove(event) {
    if (!audioBuffer || !isDraggingSelection) return;
    const nextTime = pointerTime(event, originalCanvasRef.current, duration);
    setSelection((current) => ({ start: current.start, end: nextTime }));
    setPlayback({ active: false, position: nextTime });
  }

  function finishSelectionDrag() {
    if (!isDraggingSelection) return;
    setIsDraggingSelection(false);
    setSelection((current) => {
      const normalized = normalizeSelection(current, duration);
      setPlayback({ active: false, position: normalized.start });
      return normalized;
    });
  }

  function handleProgressPointerDown(event) {
    if (!audioBuffer || selectedDuration <= 0) return;
    stopActivePlayback();
    setIsDraggingProgress(true);
    updateProgressFromPointer(event);
  }

  function handleProgressPointerMove(event) {
    if (!isDraggingProgress) return;
    updateProgressFromPointer(event);
  }

  function finishProgressDrag() {
    if (!isDraggingProgress) return;
    setIsDraggingProgress(false);
  }

  function handleProgressSliderChange(event) {
    stopActivePlayback();
    setPlayback({ active: false, position: Number(event.target.value) });
  }

  function updateProgressFromPointer(event) {
    const nextTime = pointerSelectionTime(event, zoomCanvasRef.current, selection);
    setPlayback({ active: false, position: clamp(nextTime, selection.start, selection.end) });
  }

  function applyFitSettings() {
    setHarmonics(draftHarmonics);
    setFitGain(draftFitGain);
    setFitMode(draftFitMode);
    setStatus(`已应用拟合模式：${FIT_MODES[draftFitMode].label}。`);
  }

  function resetFitSettings() {
    setDraftHarmonics(HARMONIC_COUNT);
    setDraftFitGain(1);
    setDraftFitMode('smart');
    setHarmonics(HARMONIC_COUNT);
    setFitGain(1);
    setFitMode('smart');
    setStatus('已重置拟合参数。');
  }

  async function playOriginal() {
    if (!audioBuffer || selectedDuration <= 0) return;
    const context = await getAudioContext();
    stopActivePlayback(false);
    const source = context.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(context.destination);
    activeSourceRef.current = source;
    playbackRef.current = {
      animationFrame: 0,
      startContextTime: context.currentTime,
      duration: selectedDuration,
      offset: selection.start,
    };
    source.onended = () => {
      activeSourceRef.current = null;
      cancelAnimationFrame(playbackRef.current.animationFrame);
      setPlayback({ active: false, position: selection.end });
    };
    source.start(0, selection.start, selectedDuration);
    setPlayback({ active: true, position: selection.start });
    tickPlayback(context);
    setStatus('正在播放原始切片，FFT 与微观波形实时跟随。');
  }

  async function playProcessed() {
    if (!processedSamples?.length) return;
    const context = await getAudioContext();
    stopActivePlayback(false);
    const buffer = context.createBuffer(1, processedSamples.length, sampleRate);
    buffer.copyToChannel(processedSamples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    activeSourceRef.current = source;
    source.onended = () => {
      activeSourceRef.current = null;
      setPlayback((current) => ({ ...current, active: false }));
    };
    source.start();
    setPlayback((current) => ({ ...current, active: true }));
    setStatus('正在播放拟合并按 RPM 重采样后的切片。');
  }

  function tickPlayback(context) {
    cancelAnimationFrame(playbackRef.current.animationFrame);
    const tick = () => {
      const elapsed = context.currentTime - playbackRef.current.startContextTime;
      const nextPosition = clamp(playbackRef.current.offset + elapsed, selection.start, selection.end);
      setPlayback({ active: elapsed < playbackRef.current.duration, position: nextPosition });
      if (elapsed < playbackRef.current.duration) {
        playbackRef.current.animationFrame = requestAnimationFrame(tick);
      }
    };
    playbackRef.current.animationFrame = requestAnimationFrame(tick);
  }

  function stopActivePlayback(markInactive = true) {
    cancelAnimationFrame(playbackRef.current.animationFrame);
    if (activeSourceRef.current) {
      activeSourceRef.current.onended = null;
      activeSourceRef.current.stop();
      activeSourceRef.current.disconnect();
      activeSourceRef.current = null;
    }
    if (markInactive) {
      setPlayback((current) => ({ ...current, active: false }));
    }
  }

  function exportWav() {
    if (!processedSamples?.length) return;
    const wavBlob = encodeWav(processedSamples, sampleRate);
    downloadBlob(wavBlob, buildBaseName(fileName, 'resampled.wav'));
    setStatus('已导出重采样 WAV。');
  }

  function exportMapping() {
    if (!audioBuffer || selectedDuration <= 0) return;
    const payload = {
      sourceFile: fileName,
      sampleRate,
      selection,
      rpm: { start: rpmStart, end: rpmEnd, interpolation: 'linear' },
      fit: fit
        ? {
            mode: fitMode,
            modeLabel: FIT_MODES[fitMode].label,
            basis: FIT_MODES[fitMode].basis,
            fundamentalFrequency: fit.fundamentalFrequency,
            harmonics: fit.harmonics.map((item) => ({
              index: item.index,
              frequency: item.frequency,
              amplitude: item.amplitude,
              phase: item.phase,
            })),
          }
        : null,
      points: mappedPoints.map((point) => ({
        time: Number(point.time.toFixed(6)),
        rpm: Number(point.rpm.toFixed(2)),
      })),
    };
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), buildBaseName(fileName, 'rpm-map.json'));
    setStatus('已导出 RPM 映射 JSON。');
  }

  return (
    <main className="app-shell">
      <HeroSection onFileChange={handleFileChange} />

      <section className="workspace">
        <TargetAudioPanel
          canvasRef={originalCanvasRef}
          fileName={fileName}
          duration={duration}
          selection={selection}
          selectedDuration={selectedDuration}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={finishSelectionDrag}
        />
        <ControlsPanel
          audioBuffer={audioBuffer}
          processedSamples={processedSamples}
          rpmStart={rpmStart}
          rpmEnd={rpmEnd}
          harmonics={draftHarmonics}
          fitGain={draftFitGain}
          fitMode={draftFitMode}
          fitModes={FIT_MODES}
          appliedHarmonics={harmonics}
          appliedFitGain={fitGain}
          appliedFitMode={fitMode}
          microWindowMs={microWindowMs}
          onRpmStartChange={setRpmStart}
          onRpmEndChange={setRpmEnd}
          onHarmonicsChange={setDraftHarmonics}
          onFitGainChange={setDraftFitGain}
          onFitModeChange={setDraftFitMode}
          onMicroWindowChange={setMicroWindowMs}
          onApplyFitSettings={applyFitSettings}
          onResetFitSettings={resetFitSettings}
          onPlayOriginal={playOriginal}
          onPlayProcessed={playProcessed}
          onExportWav={exportWav}
          onExportMapping={exportMapping}
        />
      </section>

      <LiveAnalysisPanel
        zoomCanvasRef={zoomCanvasRef}
        microCanvasRef={microCanvasRef}
        fftCanvasRef={fftCanvasRef}
        fittedMicroCanvasRef={fittedMicroCanvasRef}
        fittedFftCanvasRef={fittedFftCanvasRef}
        selection={selection}
        selectedDuration={selectedDuration}
        progressTime={progressTime}
        zoomRatio={zoomRatio}
        microZoomRatio={microZoomRatio}
        microWindowMs={microWindowMs}
        onProgressChange={handleProgressSliderChange}
        onProgressPointerDown={handleProgressPointerDown}
        onProgressPointerMove={handleProgressPointerMove}
        onProgressPointerUp={finishProgressDrag}
        disabled={!audioBuffer || selectedDuration <= 0}
      />

      <section className="workspace lower">
        <FittedOutputPanel
          canvasRef={fittedCanvasRef}
          fit={fit}
          processedSamples={processedSamples}
          sampleRate={sampleRate}
          rpmStart={rpmStart}
          rpmEnd={rpmEnd}
        />
        <MetricsPanel mappedPoints={mappedPoints} />
      </section>

      <footer className="status-bar">{status}</footer>
    </main>
  );
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function buildBaseName(fileName, suffix) {
  const base = fileName ? fileName.replace(/\.[^/.]+$/, '') : 'engine-waveform';
  return `${base}-${suffix}`;
}

export default App;
