import FFT from 'fft.js';

export const HARMONIC_COUNT = 24;
export const ANALYSIS_SIZE = 4096;
export const FIT_MODES = {
  smart: { label: 'Smart', basis: 'smart', rolloff: 0.72 },
  sine: { label: 'Sine', basis: 'sine', rolloff: 0.95 },
  square: { label: 'Square', basis: 'square', rolloff: 0.9 },
  triangle: { label: 'Triangle', basis: 'triangle', rolloff: 1.1 },
  sawtooth: { label: 'Sawtooth', basis: 'sawtooth', rolloff: 0.82 },
};

export function mixToMono(buffer) {
  const channels = buffer.numberOfChannels;
  const output = new Float32Array(buffer.length);
  for (let channel = 0; channel < channels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < data.length; index += 1) {
      output[index] += data[index] / channels;
    }
  }
  return output;
}

export function fitSelection(samples, sampleRate, selection, harmonicCount, mode = FIT_MODES.smart) {
  const startSample = Math.max(0, Math.floor(selection.start * sampleRate));
  const endSample = Math.min(samples.length, Math.ceil(selection.end * sampleRate));
  const length = Math.max(1, endSample - startSample);
  const analysisLength = Math.min(ANALYSIS_SIZE, nearestPowerOfTwo(length));
  const window = new Float32Array(analysisLength);
  for (let index = 0; index < analysisLength; index += 1) {
    const sourceIndex = startSample + Math.floor((index / analysisLength) * length);
    const hann = 0.5 * (1 - Math.cos((2 * Math.PI * index) / Math.max(1, analysisLength - 1)));
    window[index] = (samples[sourceIndex] ?? 0) * hann;
  }

  const fft = new FFT(analysisLength);
  const spectrum = fft.createComplexArray();
  const input = fft.createComplexArray();
  for (let index = 0; index < analysisLength; index += 1) {
    input[index * 2] = window[index];
    input[index * 2 + 1] = 0;
  }
  fft.transform(spectrum, input);

  const magnitudes = [];
  const minBin = Math.max(1, Math.floor(35 * analysisLength / sampleRate));
  const maxBin = Math.min(Math.floor(1200 * analysisLength / sampleRate), analysisLength / 2 - 1);
  for (let bin = minBin; bin <= maxBin; bin += 1) {
    const real = spectrum[bin * 2];
    const imaginary = spectrum[bin * 2 + 1];
    magnitudes.push({ bin, magnitude: Math.hypot(real, imaginary) });
  }
  magnitudes.sort((a, b) => b.magnitude - a.magnitude);
  const fundamentalBin = magnitudes[0]?.bin ?? minBin;
  const fundamentalFrequency = (fundamentalBin * sampleRate) / analysisLength;

  const harmonics = [];
  for (let harmonic = 1; harmonic <= harmonicCount; harmonic += 1) {
    const targetBin = Math.round(fundamentalBin * harmonic);
    if (targetBin >= analysisLength / 2) break;
    const real = spectrum[targetBin * 2];
    const imaginary = spectrum[targetBin * 2 + 1];
    harmonics.push({
      index: harmonic,
      frequency: (targetBin * sampleRate) / analysisLength,
      amplitude: Math.hypot(real, imaginary) / analysisLength,
      phase: Math.atan2(imaginary, real),
    });
  }

  const peak = harmonics.reduce((max, harmonic) => Math.max(max, harmonic.amplitude), 0) || 1;
  return {
    fundamentalFrequency,
    mode,
    harmonics: harmonics.map((harmonic) => {
      const rolloff = harmonic.index ** mode.rolloff;
      return { ...harmonic, amplitude: harmonic.amplitude / peak / rolloff };
    }),
  };
}

export function synthesizeFit(fit, duration, sampleRate, gain) {
  const sampleCount = Math.max(1, Math.ceil(duration * sampleRate));
  const output = new Float32Array(sampleCount);
  for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
    const time = sampleIndex / sampleRate;
    let value = 0;
    for (const harmonic of fit.harmonics) {
      value += harmonic.amplitude * oscillatorSample(fit.mode.basis, harmonic, time);
    }
    output[sampleIndex] = clamp(value * gain * 0.65, -1, 1);
  }
  return output;
}

export function resampleByRpm(samples, rpmStart, rpmEnd, sampleRate, baseFrequency) {
  if (!samples.length) return samples;
  const output = [];
  const baseRpm = Math.max(1, rpmStart);
  let readPosition = 0;
  while (readPosition < samples.length - 1) {
    const progress = readPosition / Math.max(1, samples.length - 1);
    const rpm = rpmStart + (rpmEnd - rpmStart) * progress;
    const playbackRate = Math.max(0.1, rpm / baseRpm);
    const phaseSafeRate = baseFrequency > 0 ? playbackRate : 1;
    output.push(interpolate(samples, readPosition));
    readPosition += phaseSafeRate;
    if (output.length > sampleRate * 30) break;
  }
  return normalizeTail(new Float32Array(output));
}

export function encodeWav(samples, sampleRate) {
  const bytesPerSample = 2;
  const blockAlign = bytesPerSample;
  const buffer = new ArrayBuffer(44 + samples.length * bytesPerSample);
  const view = new DataView(buffer);
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + samples.length * bytesPerSample, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, 'data');
  view.setUint32(40, samples.length * bytesPerSample, true);
  let offset = 44;
  for (const sample of samples) {
    view.setInt16(offset, clamp(sample, -1, 1) * 0x7fff, true);
    offset += bytesPerSample;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export function normalizeSelection(selection, duration) {
  const start = clamp(Math.min(selection.start, selection.end), 0, duration);
  const end = clamp(Math.max(selection.start, selection.end), 0, duration);
  if (Math.abs(end - start) < 0.01) {
    return { start, end: Math.min(duration, start + 0.01) };
  }
  return { start, end };
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function oscillatorSample(basis, harmonic, time) {
  const phase = 2 * Math.PI * harmonic.frequency * time + harmonic.phase;
  if (basis === 'sine') return Math.sin(phase);
  if (basis === 'square') return harmonic.index % 2 === 1 ? Math.sin(phase) : 0;
  if (basis === 'triangle') return harmonic.index % 2 === 1 ? Math.sin(phase) / harmonic.index : 0;
  if (basis === 'sawtooth') return Math.sin(phase) * (harmonic.index % 2 === 0 ? -0.75 : 1);
  return smartOscillatorSample(harmonic, phase);
}

function smartOscillatorSample(harmonic, phase) {
  const sine = Math.sin(phase);
  const oddOnly = harmonic.index % 2 === 1 ? sine : 0;
  const harmonicRatio = Math.min(1, (harmonic.index - 1) / 16);
  return sine * (0.82 - harmonicRatio * 0.18) + oddOnly * (0.18 + harmonicRatio * 0.08);
}

function interpolate(samples, position) {
  const leftIndex = Math.floor(position);
  const rightIndex = Math.min(samples.length - 1, leftIndex + 1);
  const fraction = position - leftIndex;
  return samples[leftIndex] * (1 - fraction) + samples[rightIndex] * fraction;
}

function normalizeTail(samples) {
  const fadeLength = Math.min(512, Math.floor(samples.length / 8));
  if (fadeLength <= 0) return samples;
  for (let index = 0; index < fadeLength; index += 1) {
    const fadeIn = index / fadeLength;
    const fadeOut = (fadeLength - index) / fadeLength;
    samples[index] *= fadeIn;
    samples[samples.length - 1 - index] *= fadeOut;
  }
  return samples;
}

function writeString(view, offset, value) {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
}

function nearestPowerOfTwo(value) {
  return 2 ** Math.floor(Math.log2(Math.max(2, value)));
}
