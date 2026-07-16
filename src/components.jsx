export function HeroSection({ onFileChange }) {
  return (
    <section className="hero-panel">
      <div>
        <p className="eyebrow">Waveform Fitter & Resampler</p>
        <h1>引擎声浪波形拟合与动态重采样工具</h1>
        <p className="intro">导入真实引擎录音，选择时间切片，拟合谐波基础波形，并按线性 RPM / Speed 映射实时重采样。</p>
      </div>
      <label className="file-picker">
        <span>导入音频</span>
        <input type="file" accept="audio/wav,audio/mpeg,audio/mp3,.wav,.mp3" onChange={onFileChange} />
      </label>
    </section>
  );
}

export function TargetAudioPanel({ canvasRef, fileName, duration, selection, selectedDuration, onPointerDown, onPointerMove, onPointerUp }) {
  return (
    <div className="visualizer-card">
      <div className="card-header">
        <div>
          <p className="eyebrow">Target Audio</p>
          <h2>原始录音与切片选择</h2>
        </div>
        <span className="pill">{fileName || '未导入'}</span>
      </div>
      <canvas
        ref={canvasRef}
        className="wave-canvas"
        width="1200"
        height="260"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
      />
      <div className="timeline-meta">
        <span>总时长：{duration.toFixed(2)}s</span>
        <span>切片：{selection.start.toFixed(3)}s → {selection.end.toFixed(3)}s</span>
        <span>切片长度：{selectedDuration.toFixed(3)}s</span>
      </div>
    </div>
  );
}

export function ControlsPanel({ audioBuffer, processedSamples, rpmStart, rpmEnd, harmonics, fitGain, fitMode, fitModes, appliedHarmonics, appliedFitGain, appliedFitMode, microWindowMs, onRpmStartChange, onRpmEndChange, onHarmonicsChange, onFitGainChange, onFitModeChange, onMicroWindowChange, onApplyFitSettings, onResetFitSettings, onPlayOriginal, onPlayProcessed, onExportWav, onExportMapping }) {
  return (
    <aside className="control-card">
      <div className="card-header compact">
        <div>
          <p className="eyebrow">Mapping</p>
          <h2>时间 - 转速参数</h2>
        </div>
      </div>

      <label>
        Start RPM / Speed
        <input type="number" min="1" value={rpmStart} onChange={(event) => onRpmStartChange(Number(event.target.value))} />
      </label>
      <label>
        End RPM / Speed
        <input type="number" min="1" value={rpmEnd} onChange={(event) => onRpmEndChange(Number(event.target.value))} />
      </label>
      <label>
        Fit Mode
        <select value={fitMode} onChange={(event) => onFitModeChange(event.target.value)}>
          {Object.entries(fitModes).map(([key, mode]) => (
            <option key={key} value={key}>{mode.label}</option>
          ))}
        </select>
        <span className="range-value">已应用：{fitModes[appliedFitMode].label}</span>
      </label>
      <label>
        Harmonics
        <input type="range" min="4" max="64" value={harmonics} onChange={(event) => onHarmonicsChange(Number(event.target.value))} />
        <span className="range-value">{harmonics}（已应用 {appliedHarmonics}）</span>
      </label>
      <label>
        Fit Gain
        <input type="range" min="0.2" max="2.4" step="0.05" value={fitGain} onChange={(event) => onFitGainChange(Number(event.target.value))} />
        <span className="range-value">{fitGain.toFixed(2)}×（已应用 {appliedFitGain.toFixed(2)}×）</span>
      </label>
      <label>
        Micro Zoom Window
        <input type="range" min="1" max="30" step="1" value={microWindowMs} onChange={(event) => onMicroWindowChange(Number(event.target.value))} />
        <span className="range-value">{microWindowMs} ms</span>
      </label>

      <div className="fit-action-grid">
        <button type="button" onClick={onApplyFitSettings} disabled={!audioBuffer}>应用拟合</button>
        <button type="button" className="secondary-button" onClick={onResetFitSettings}>重置拟合</button>
      </div>

      <div className="button-grid">
        <button onClick={onPlayOriginal} disabled={!audioBuffer}>播放原始切片</button>
        <button onClick={onPlayProcessed} disabled={!processedSamples}>播放重采样</button>
        <button onClick={onExportWav} disabled={!processedSamples}>导出 WAV</button>
        <button onClick={onExportMapping} disabled={!audioBuffer}>导出 JSON</button>
      </div>
    </aside>
  );
}

export function LiveAnalysisPanel({ zoomCanvasRef, microCanvasRef, fftCanvasRef, fittedMicroCanvasRef, fittedFftCanvasRef, selection, selectedDuration, progressTime, zoomRatio, microZoomRatio, microWindowMs, onProgressChange, onProgressPointerDown, onProgressPointerMove, onProgressPointerUp, disabled }) {
  return (
    <section className="visualizer-card analysis-card">
      <div className="card-header">
        <div>
          <p className="eyebrow">Live Detail</p>
          <h2>切片放大、微观波形与实时 FFT</h2>
        </div>
        <span className="pill">{selectedDuration > 0 ? `${zoomRatio.toFixed(1)}× / ${microZoomRatio.toFixed(0)}×` : '等待切片'}</span>
      </div>
      <canvas
        ref={zoomCanvasRef}
        className="wave-canvas zoom-canvas"
        width="1200"
        height="220"
        onPointerDown={onProgressPointerDown}
        onPointerMove={onProgressPointerMove}
        onPointerUp={onProgressPointerUp}
        onPointerLeave={onProgressPointerUp}
      />
      <label className="progress-control">
        <span>播放 / 拖动进度：{progressTime.toFixed(6)}s</span>
        <input type="range" min={selection.start} max={selection.end} step="0.000001" value={progressTime} onChange={onProgressChange} disabled={disabled} />
      </label>
      <div className="analysis-compare-grid">
        <AnalysisColumn title="原始微观波形" detail={`${microWindowMs}ms / 局部归一化`} canvasRef={microCanvasRef} />
        <AnalysisColumn title="原始 Live FFT" detail="0–6kHz" canvasRef={fftCanvasRef} />
        <AnalysisColumn title="拟合微观波形" detail="同进度 / 局部归一化" canvasRef={fittedMicroCanvasRef} />
        <AnalysisColumn title="拟合 Live FFT" detail="同进度对齐" canvasRef={fittedFftCanvasRef} />
      </div>
    </section>
  );
}

function AnalysisColumn({ title, detail, canvasRef }) {
  return (
    <div>
      <div className="sub-card-header">
        <span>{title}</span>
        <span>{detail}</span>
      </div>
      <canvas ref={canvasRef} className="wave-canvas detail-canvas" width="720" height="220" />
    </div>
  );
}

export function FittedOutputPanel({ canvasRef, fit, processedSamples, sampleRate, rpmStart, rpmEnd }) {
  return (
    <div className="visualizer-card">
      <div className="card-header">
        <div>
          <p className="eyebrow">Fitted Output</p>
          <h2>拟合基础波形 + RPM 重采样结果</h2>
        </div>
        <span className="pill">{fit ? `${fit.fundamentalFrequency.toFixed(1)} Hz 基频` : '等待分析'}</span>
      </div>
      <canvas ref={canvasRef} className="wave-canvas" width="1200" height="260" />
      <div className="timeline-meta">
        <span>重采样后长度：{processedSamples ? (processedSamples.length / sampleRate).toFixed(3) : '0.000'}s</span>
        <span>RPM 比例：{rpmStart} → {rpmEnd}</span>
      </div>
    </div>
  );
}

export function MetricsPanel({ mappedPoints }) {
  return (
    <div className="metrics-card">
      <p className="eyebrow">Slice Data</p>
      <h2>线性插值采样点</h2>
      <div className="data-table" role="table" aria-label="time rpm mapping table">
        <div className="table-row header" role="row">
          <span>Time</span>
          <span>RPM</span>
        </div>
        {mappedPoints.slice(0, 12).map((point) => (
          <div className="table-row" role="row" key={`${point.time}-${point.rpm}`}>
            <span>{point.time.toFixed(4)}s</span>
            <span>{point.rpm.toFixed(1)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
