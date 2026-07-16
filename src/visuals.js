import FFT from 'fft.js';
import { clamp, normalizeSelection } from './audioProcessing.js';

const MAX_DRAW_SAMPLES = 1600;
const LIVE_FFT_SIZE = 2048;
const FFT_BAR_COUNT = 96;
const MAX_FFT_FREQUENCY = 6000;

export function drawWaveform(canvas, samples, sampleRate, selection, variant, markerTime = null) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#101722';
  ctx.fillRect(0, 0, width, height);
  drawGrid(ctx, width, height);

  if (!samples?.length) {
    drawEmptyState(ctx, height, variant === 'target' ? '导入音频后显示波形' : '等待拟合结果');
    return;
  }

  const normalized = normalizeSelection(selection, samples.length / sampleRate);
  const startSample = variant === 'target' ? 0 : Math.max(0, Math.floor(normalized.start * sampleRate));
  const endSample = variant === 'target' ? samples.length : Math.min(samples.length, Math.ceil(normalized.end * sampleRate));
  const visibleDuration = variant === 'target' ? samples.length / sampleRate : Math.max(0.01, normalized.end - normalized.start);
  const visibleLength = Math.max(1, endSample - startSample);
  const stride = Math.max(1, Math.floor(visibleLength / Math.min(width, MAX_DRAW_SAMPLES)));
  const center = height / 2;
  const amplitude = height * 0.36;

  drawWaveSamples(ctx, samples, startSample, visibleLength, stride, width, center, amplitude, variant === 'target' ? '#3987e5' : '#c98500');

  if (variant === 'target') {
    const selectionStartX = (normalized.start / visibleDuration) * width;
    const selectionEndX = (normalized.end / visibleDuration) * width;
    ctx.fillStyle = 'rgba(57, 135, 229, 0.18)';
    ctx.fillRect(selectionStartX, 0, Math.max(2, selectionEndX - selectionStartX), height);
    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = 2;
    ctx.strokeRect(selectionStartX, 1, Math.max(2, selectionEndX - selectionStartX), height - 2);
  }

  if (markerTime !== null) {
    drawTimeMarker(ctx, width, height, markerTime / visibleDuration);
  }
}

export function drawZoomWaveform(canvas, samples, sampleRate, selection, markerTime) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#0c1522';
  ctx.fillRect(0, 0, width, height);
  drawGrid(ctx, width, height);

  if (!samples?.length) {
    drawEmptyState(ctx, height, '选择切片后放大显示');
    return;
  }

  const normalized = normalizeSelection(selection, samples.length / sampleRate);
  const startSample = Math.max(0, Math.floor(normalized.start * sampleRate));
  const endSample = Math.min(samples.length, Math.ceil(normalized.end * sampleRate));
  const visibleLength = Math.max(1, endSample - startSample);
  const stride = Math.max(1, Math.floor(visibleLength / Math.min(width, MAX_DRAW_SAMPLES)));
  drawWaveSamples(ctx, samples, startSample, visibleLength, stride, width, height / 2, height * 0.38, '#38bdf8');
  drawTimeMarker(ctx, width, height, (markerTime - normalized.start) / Math.max(0.001, normalized.end - normalized.start));
}

export function drawMicroWaveform(canvas, samples, sampleRate, centerTime, windowSeconds) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#07111d';
  ctx.fillRect(0, 0, width, height);
  drawGrid(ctx, width, height, 16, 6);

  if (!samples?.length) {
    drawEmptyState(ctx, height, '播放或拖动进度查看微观波形');
    return;
  }

  const duration = samples.length / sampleRate;
  const halfWindow = windowSeconds / 2;
  const startTime = clamp(centerTime - halfWindow, 0, Math.max(0, duration - windowSeconds));
  const endTime = Math.min(duration, startTime + windowSeconds);
  const startSample = Math.max(0, Math.floor(startTime * sampleRate));
  const endSample = Math.min(samples.length, Math.ceil(endTime * sampleRate));
  const visibleLength = Math.max(1, endSample - startSample);
  const center = height / 2;
  const peak = localPeak(samples, startSample, visibleLength);
  const amplitude = peak > 0 ? (height * 0.42) / peak : height * 0.4;

  ctx.strokeStyle = '#67e8f9';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x < width; x += 1) {
    const sourceIndex = startSample + Math.floor((x / Math.max(1, width - 1)) * visibleLength);
    const value = samples[sourceIndex] ?? 0;
    const y = center - value * amplitude;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(248, 250, 252, 0.9)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(width / 2, 0);
  ctx.lineTo(width / 2, height);
  ctx.stroke();
}

export function drawLiveFft(canvas, samples, sampleRate, centerTime) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#07111d';
  ctx.fillRect(0, 0, width, height);
  drawGrid(ctx, width, height, 12, 4);

  if (!samples?.length) {
    drawEmptyState(ctx, height, '播放或拖动进度查看实时 FFT');
    return;
  }

  const spectrum = computeLiveSpectrum(samples, sampleRate, centerTime);
  const maxMagnitude = spectrum.reduce((max, value) => Math.max(max, value), 0) || 1;
  const gap = 2;
  const barWidth = Math.max(2, width / spectrum.length - gap);
  for (let index = 0; index < spectrum.length; index += 1) {
    const ratio = spectrum[index] / maxMagnitude;
    const barHeight = Math.max(2, ratio * (height - 28));
    const x = index * (barWidth + gap);
    const y = height - barHeight - 14;
    ctx.fillStyle = `rgba(56, 189, 248, ${0.25 + ratio * 0.72})`;
    ctx.fillRect(x, y, barWidth, barHeight);
  }

  ctx.fillStyle = '#94a3b8';
  ctx.font = '14px Inter, system-ui, sans-serif';
  ctx.fillText(`0 Hz`, 12, height - 8);
  ctx.fillText(`${Math.round(MAX_FFT_FREQUENCY / 1000)} kHz`, width - 58, height - 8);
}

export function pointerTime(event, canvas, duration) {
  const rect = canvas.getBoundingClientRect();
  const position = clamp((event.clientX - rect.left) / rect.width, 0, 1);
  return position * duration;
}

export function pointerSelectionTime(event, canvas, selection) {
  const rect = canvas.getBoundingClientRect();
  const position = clamp((event.clientX - rect.left) / rect.width, 0, 1);
  return selection.start + (selection.end - selection.start) * position;
}

function drawWaveSamples(ctx, samples, startSample, visibleLength, stride, width, center, amplitude, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x < width; x += 1) {
    const sourceIndex = startSample + Math.floor((x / width) * visibleLength);
    let min = 1;
    let max = -1;
    for (let offset = 0; offset < stride; offset += 1) {
      const value = samples[sourceIndex + offset] ?? 0;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    ctx.moveTo(x, center + min * amplitude);
    ctx.lineTo(x, center + max * amplitude);
  }
  ctx.stroke();
}

function localPeak(samples, startSample, visibleLength) {
  let peak = 0;
  for (let offset = 0; offset < visibleLength; offset += 1) {
    peak = Math.max(peak, Math.abs(samples[startSample + offset] ?? 0));
  }
  return peak;
}

function computeLiveSpectrum(samples, sampleRate, centerTime) {
  const fftSize = Math.min(LIVE_FFT_SIZE, 2 ** Math.floor(Math.log2(Math.max(2, samples.length))));
  const fft = new FFT(fftSize);
  const input = fft.createComplexArray();
  const output = fft.createComplexArray();
  const centerSample = Math.floor(centerTime * sampleRate);
  const startSample = clamp(centerSample - Math.floor(fftSize / 2), 0, Math.max(0, samples.length - fftSize));

  for (let index = 0; index < fftSize; index += 1) {
    const hann = 0.5 * (1 - Math.cos((2 * Math.PI * index) / Math.max(1, fftSize - 1)));
    input[index * 2] = (samples[startSample + index] ?? 0) * hann;
    input[index * 2 + 1] = 0;
  }
  fft.transform(output, input);

  const maxBin = Math.min(Math.floor((MAX_FFT_FREQUENCY * fftSize) / sampleRate), fftSize / 2 - 1);
  const binsPerBar = Math.max(1, Math.floor(maxBin / FFT_BAR_COUNT));
  const bars = [];
  for (let bar = 0; bar < FFT_BAR_COUNT; bar += 1) {
    let magnitude = 0;
    const startBin = bar * binsPerBar;
    const endBin = Math.min(maxBin, startBin + binsPerBar);
    for (let bin = startBin; bin <= endBin; bin += 1) {
      magnitude += Math.hypot(output[bin * 2], output[bin * 2 + 1]);
    }
    bars.push(Math.log10(1 + magnitude / Math.max(1, endBin - startBin + 1)));
  }
  return bars;
}

function drawTimeMarker(ctx, width, height, ratio) {
  const x = clamp(ratio, 0, 1) * width;
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, height);
  ctx.stroke();
}

function drawGrid(ctx, width, height, columns = 10, rows = 4) {
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.15)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += width / columns) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += height / rows) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
}

function drawEmptyState(ctx, height, label) {
  ctx.fillStyle = '#9CA3AF';
  ctx.font = '24px Inter, system-ui, sans-serif';
  ctx.fillText(label, 32, height / 2);
}
