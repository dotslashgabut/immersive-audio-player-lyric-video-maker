import React from 'react';
import { Layout } from '../components/Icons';
import { SPECIAL_VIDEO_BUCKETS, createFallbackPeaks } from './audioAnalysis';
import {
  adaptLyricsForSpecialPreset,
  bgFilter,
  clamp,
  drawCoverFit,
  drawEllipsisText,
  drawFadedCover,
  drawMirroredBlurBackdrop,
  easeOutCubic,
  easeSine,
  fgRgba,
  formatClipTime,
  getClassicPlaceholder,
  getCommonConfig,
  getLyricLayer,
  hexToRgba,
  isRtlText,
  layoutVisualSpecialRow,
  resolveSpecialFonts,
  resolveThemeAndAccent,
  roundRectPath,
  setCanvasDirection,
  wrapLyricWords,
  type ResolvedSpecialTheme,
} from './shared';
import { SpecialSharedSettings, SpecialToggleRow } from './SpecialSharedSettings';
import {
  createDefaultSpecialPresetsConfig,
  DEFAULT_CLASSIC_CARD_CONFIG,
  type ClassicCardSpecialConfig,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

function getClassicConfig(rcConfig?: SpecialPresetRenderContext['renderConfig']): ClassicCardSpecialConfig {
  const raw = rcConfig?.specialPresets?.classicCard;
  if (!raw) return DEFAULT_CLASSIC_CARD_CONFIG;
  return {
    ...DEFAULT_CLASSIC_CARD_CONFIG,
    ...raw,
  };
}

export function isClassicCardAspectLyricsFriendly(W: number, H: number): boolean {
  if (H <= 0) return true;
  const r = W / H;
  return r < 0.78 || r > 1.2;
}

function drawClassicLyricsBlock(
  outCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  opts: {
    W: number;
    H: number;
    left: number;
    right: number;
    top: number;
    bottom: number;
    landscape: boolean;
    align: 'left' | 'center' | 'right';
    trackTime: number;
    theme: ResolvedSpecialTheme;
    accent: string;
    displayFont: string;
    textScale: number;
    wordHl: boolean;
    lines: ReturnType<typeof adaptLyricsForSpecialPreset>;
  }
) {
  const {
    W,
    H,
    left,
    right,
    top,
    bottom,
    landscape,
    align,
    trackTime,
    theme,
    accent,
    displayFont,
    textScale,
    wordHl,
  } = opts;
  const lines = opts.lines.filter(l => !l.isBg && l.words.length > 0);
  const areaH = bottom - top;
  const areaW = right - left;
  if (!lines.length || areaH < H * 0.05 || areaW < 40) return;

  const size = Math.max(
    14,
    Math.round(
      Math.min(
        landscape ? H * 0.05 * textScale : Math.min(W, H) * 0.046 * textScale,
        areaH * 0.3
      )
    )
  );
  const focalY = top + areaH * 0.5;
  const nLines = lines.length;
  const LEAD = 0.4;
  const SCROLL_DUR = 0.8;
  const INTERLUDE_GAP = 2.6;
  const rowX = (rw: number) =>
    align === 'left' ? left : align === 'right' ? right - rw : left + (areaW - rw) / 2;

  let activeIdx = 0;
  for (let i = 0; i < nLines; i++) {
    if (trackTime >= lines[i].start) activeIdx = i;
    else break;
  }

  let scrollAnchor = 0;
  let maxPrevEndForScroll = lines[0].end;
  for (let j = 1; j < nLines; j++) {
    const gapBefore = lines[j].start - maxPrevEndForScroll;
    const glideStart =
      gapBefore > INTERLUDE_GAP ? maxPrevEndForScroll + 0.4 : lines[j].start - LEAD;
    maxPrevEndForScroll = Math.max(maxPrevEndForScroll, lines[j].end);
    const x = (trackTime - glideStart) / SCROLL_DUR;
    if (x <= 0) break;
    scrollAnchor += easeSine(x);
  }

  let interludeAmt = 0;
  let interludeProgress = 0;
  let isIntro = false;
  if (trackTime < lines[0].start) {
    if (lines[0].start > 2.2) {
      isIntro = true;
      interludeAmt =
        easeSine(trackTime / 0.45) * easeSine((lines[0].start - LEAD - trackTime) / 0.45);
      interludeProgress = clamp(trackTime / Math.max(0.5, lines[0].start - LEAD), 0, 1);
    }
  } else {
    let maxEndUpToActive = lines[0].end;
    for (let k = 1; k <= activeIdx; k++) {
      if (lines[k].end > maxEndUpToActive) maxEndUpToActive = lines[k].end;
    }
    const next = lines[activeIdx + 1];
    if (next) {
      const gapDur = next.start - maxEndUpToActive;
      if (gapDur > INTERLUDE_GAP) {
        interludeAmt =
          easeSine((trackTime - (maxEndUpToActive + 0.4)) / 0.5) *
          easeSine((next.start - LEAD - trackTime) / 0.45);
        interludeProgress = clamp((trackTime - maxEndUpToActive) / gapDur, 0, 1);
      }
    }
  }
  const isInterlude = interludeAmt > 0.01;
  const nextIdx = isIntro ? 0 : activeIdx + 1;

  const layer = getLyricLayer(W, Math.ceil(areaH));
  const ctx = layer.x;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, layer.c.height);
  ctx.save();
  ctx.translate(0, -top);
  ctx.beginPath();
  ctx.rect(0, top, W, areaH);
  ctx.clip();

  const lineGap = size * 0.6;
  const startWin = Math.max(0, activeIdx - 3);
  const endWin = Math.min(nLines - 1, activeIdx + 4);
  const measured: Array<{
    idx: number;
    line: (typeof lines)[number];
    rows: ReturnType<typeof wrapLyricWords>;
    fSize: number;
    wScale: number;
    wrapFont: string;
    act: number;
    isCurrent: boolean;
    blockH: number;
  }> = [];

  for (let i = startWin; i <= endWin; i++) {
    const lineObj = lines[i];
    const isCurrent = trackTime >= lineObj.start && trackTime < lineObj.end;
    let act: number;
    if (trackTime < lineObj.start) act = easeSine((trackTime - (lineObj.start - 0.3)) / 0.3);
    else if (trackTime < lineObj.end) act = 1;
    else act = 1 - easeSine((trackTime - lineObj.end) / 0.3);
    const fSize = size * (0.9 + 0.1 * act);
    const wScale = fSize / size;
    const wrapFont = `700 ${size}px ${displayFont}`;
    const rows = wrapLyricWords(ctx, lineObj.words, areaW / wScale, wrapFont);
    measured.push({
      idx: i,
      line: lineObj,
      rows,
      fSize,
      wScale,
      wrapFont,
      act,
      isCurrent,
      blockH: rows.length * fSize * 1.24,
    });
  }

  if (measured.length) {
    const aFloor = Math.floor(scrollAnchor);
    const anchorPos = clamp(aFloor - startWin, 0, measured.length - 1);
    const frac =
      anchorPos + 1 < measured.length
        ? clamp(scrollAnchor - measured[anchorPos].idx, 0, 1)
        : 0;
    const yC = new Array<number>(measured.length);
    yC[anchorPos] = focalY;
    for (let k = anchorPos - 1; k >= 0; k--) {
      yC[k] = yC[k + 1] - (measured[k + 1].blockH / 2 + lineGap + measured[k].blockH / 2);
    }
    for (let k = anchorPos + 1; k < measured.length; k++) {
      yC[k] = yC[k - 1] + (measured[k - 1].blockH / 2 + lineGap + measured[k].blockH / 2);
    }
    if (frac > 0 && anchorPos + 1 < measured.length) {
      const shift = (yC[anchorPos + 1] - yC[anchorPos]) * frac;
      for (let k = 0; k < yC.length; k++) yC[k] -= shift;
    }

    if (isInterlude) {
      const dotR = Math.max(3, size * 0.14);
      const dotSp = dotR * 3.4;
      let nk = -1;
      for (let k = 0; k < measured.length; k++) {
        if (measured[k].idx >= nextIdx) {
          nk = k;
          break;
        }
      }
      const makeRoom = (dotR * 2 + lineGap * 0.3) * interludeAmt;
      for (let k = 0; k < measured.length; k++) {
        if (measured[k].idx < nextIdx) yC[k] -= makeRoom;
      }
      if (nk >= 0) {
        const dotY = yC[nk] - measured[nk].blockH / 2 - lineGap * 0.5 - dotR;
        const dcx =
          align === 'left'
            ? left + dotR + dotSp
            : align === 'right'
            ? right - dotR - dotSp
            : (left + right) / 2;
        for (let d = 0; d < 3; d++) {
          const pulse = 0.5 + 0.5 * Math.sin(trackTime * 3.2 - d * 0.65);
          const filled = interludeProgress >= d / 3;
          ctx.save();
          ctx.globalAlpha = interludeAmt;
          ctx.beginPath();
          ctx.arc(dcx + (d - 1) * dotSp, dotY, dotR * (0.85 + 0.25 * pulse), 0, Math.PI * 2);
          ctx.fillStyle = filled ? accent : fgRgba(theme, 0.28);
          if (filled) {
            ctx.shadowColor = hexToRgba(accent, 0.45);
            ctx.shadowBlur = dotR * 1.6;
          }
          ctx.fill();
          ctx.restore();
        }
      }
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (let k = 0; k < measured.length; k++) {
      const item = measured[k];
      const cy = yC[k];
      if (cy + item.blockH / 2 < top - 10 || cy - item.blockH / 2 > bottom + 10) continue;
      const distFrac = clamp(Math.abs(cy - focalY) / (areaH * 0.62), 0, 1);
      const edgeAlpha = 1 - Math.pow(distFrac, 1.8) * 0.85;
      if (edgeAlpha <= 0.01) continue;

      const rowStep = item.fSize * 1.24;
      let rowY = cy - item.blockH / 2 + rowStep / 2;
      const lineIsRtl = isRtlText(item.line.text);
      ctx.font = `700 ${item.fSize}px ${displayFont}`;
      const isPast = trackTime >= item.line.start;

      for (const row of item.rows) {
        const visualLayout = layoutVisualSpecialRow(
          ctx,
          row.words,
          lineIsRtl,
          item.wrapFont,
          item.wScale
        );
        ctx.font = `700 ${item.fSize}px ${displayFont}`;
        let curX = rowX(visualLayout.totalWidth);
        for (const vw of visualLayout.items) {
          const w = vw.word;
          const trimmedText = vw.trimmedText;
          const trimmedW = vw.trimmedW;

          if (!item.isCurrent) {
            ctx.save();
            setCanvasDirection(ctx, vw.isRtl);
            ctx.globalAlpha = edgeAlpha * (isPast ? 0.38 + 0.58 * item.act : 0.32);
            ctx.fillStyle = theme.titleColor;
            ctx.fillText(trimmedText, curX, rowY);
            ctx.restore();
          } else if (!wordHl) {
            ctx.save();
            setCanvasDirection(ctx, vw.isRtl);
            ctx.globalAlpha = edgeAlpha;
            ctx.fillStyle = theme.titleColor;
            ctx.fillText(trimmedText, curX, rowY);
            ctx.restore();
          } else {
            const wDur = Math.max(0.04, w.end - w.start);
            const wProg = clamp((trackTime - w.start) / wDur, 0, 1);
            const isSinging = trackTime >= w.start && trackTime <= w.end;
            const isSung = trackTime > w.end;
            let liftY = 0;
            let popScale = 1;
            if (isSinging) {
              const env = Math.sin(wProg * Math.PI);
              liftY = -item.fSize * 0.075 * env;
              popScale = 1 + 0.05 * env;
            } else if (isSung) {
              popScale = 1 + 0.012 * (1 - clamp((trackTime - w.end) / 0.18, 0, 1));
            }
            ctx.save();
            setCanvasDirection(ctx, vw.isRtl);
            const wcx = curX + trimmedW / 2;
            ctx.translate(wcx, rowY + liftY);
            ctx.scale(popScale, popScale);
            ctx.translate(-wcx, -(rowY + liftY));
            ctx.globalAlpha = edgeAlpha * (isSung ? 0.96 : 0.34);
            ctx.fillStyle = theme.titleColor;
            ctx.fillText(trimmedText, curX, rowY + liftY);

            if (isSung || isSinging) {
              ctx.save();
              if (isSinging) {
                const glowPad = Math.max(14, item.fSize * 0.55);
                ctx.beginPath();
                if (vw.isRtl) {
                  const sweepLeft = curX + trimmedW * (1 - easeOutCubic(wProg)) - glowPad * 0.45;
                  ctx.rect(
                    sweepLeft,
                    rowY + liftY - item.fSize * 1.3,
                    (curX + trimmedW + glowPad) - sweepLeft,
                    item.fSize * 2.6
                  );
                } else {
                  const sweepRight = curX + trimmedW * easeOutCubic(wProg) + glowPad * 0.45;
                  ctx.rect(
                    curX - glowPad,
                    rowY + liftY - item.fSize * 1.3,
                    sweepRight - (curX - glowPad),
                    item.fSize * 2.6
                  );
                }
                ctx.clip();
              }
              ctx.globalAlpha = edgeAlpha;
              ctx.fillStyle = isSinging ? accent : theme.titleColor;
              if (isSinging) {
                ctx.shadowColor = hexToRgba(accent, 0.36);
                ctx.shadowBlur = item.fSize * 0.18;
              }
              ctx.fillText(trimmedText, curX, rowY + liftY);
              ctx.restore();
            }
            ctx.restore();
          }
          curX += vw.advanceW;
        }
        rowY += rowStep;
      }
    }
  }
  ctx.restore();

  const fz = Math.min(areaH * 0.22, H * 0.06);
  const fr = clamp(fz / Math.max(1, layer.c.height), 0, 0.48);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createLinearGradient(0, 0, 0, layer.c.height);
  mask.addColorStop(0, 'rgba(0,0,0,0)');
  mask.addColorStop(fr, 'rgba(0,0,0,1)');
  mask.addColorStop(1 - fr, 'rgba(0,0,0,1)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, W, layer.c.height);
  ctx.restore();

  outCtx.drawImage(layer.c, 0, top);
}

function renderClassicCardFrame(rc: SpecialPresetRenderContext) {
  const {
    ctx,
    width: W,
    height: H,
    time,
    duration,
    lyrics,
    metadata,
    renderConfig,
    customFontName,
    coverImg,
    coverImgWidth,
    coverImgHeight,
    coverCacheKey,
    coverVideo,
    staticPeaks,
    liveBars,
    audioInfoLine,
    hasCustomBackdropDrawn,
  } = rc;

  const common = getCommonConfig(renderConfig);
  const classic = getClassicConfig(renderConfig);
  const { theme, accent } = resolveThemeAndAccent(common, coverImg, coverCacheKey);
  const { displayFont, bodyFont, monoFont } = resolveSpecialFonts(common, renderConfig, customFontName);
  const textScale = clamp(renderConfig.fontSizeScale || 1.0, 0.5, 2.2);
  const align = renderConfig.textAlign || 'center';

  const adaptedLyrics = adaptLyricsForSpecialPreset(lyrics, duration, renderConfig.textCase);
  const hasMainLyrics = adaptedLyrics.some(l => !l.isBg && l.words.length > 0);
  const showLyricsBlock =
    Boolean(renderConfig.showLyrics ?? true) &&
    classic.showLyrics &&
    hasMainLyrics &&
    isClassicCardAspectLyricsFriendly(W, H);

  const landscape = W / H > 1.2;
  const fullCover = classic.coverStyle === 'full';
  const activeVideoCover = common.videoCover ? coverVideo : null;

  const effCoverW =
    activeVideoCover && activeVideoCover.videoWidth
      ? activeVideoCover.videoWidth
      : coverImgWidth || 1;
  const effCoverH =
    activeVideoCover && activeVideoCover.videoHeight
      ? activeVideoCover.videoHeight
      : coverImgHeight || 1;
  const coverIr = effCoverH > 0 ? effCoverW / effCoverH : 1;

  let coverSize: number;
  let coverX: number;
  let coverY: number;
  let coverW: number;
  let coverH: number;
  let colCx: number;
  let colW: number;
  let base: number;
  let colX0Override: number | null = null;

  if (landscape) {
    if (fullCover) {
      coverH = H;
      coverW = Math.min(H * coverIr, W * 0.62);
      coverX = 0;
      coverY = 0;
      coverSize = coverW;
      colX0Override = W * 0.06 + H * 0.7 + W * 0.05;
    } else {
      coverSize = H * 0.7;
      coverX = W * 0.06;
      coverY = (H - coverSize) / 2;
      coverW = coverSize;
      coverH = coverSize;
    }
    const colX0 = colX0Override !== null ? colX0Override : coverX + coverW + W * 0.05;
    const colX1 = W * 0.94;
    colW = colX1 - colX0;
    colCx = (colX0 + colX1) / 2;
    base = H * 0.95;
  } else {
    if (fullCover) {
      coverW = W;
      coverH = Math.min(W / coverIr, H);
      coverX = 0;
      coverY = 0;
      coverSize = W;
    } else {
      coverSize = W * 0.62;
      coverX = (W - coverSize) / 2;
      coverY = H * 0.085;
      coverW = coverSize;
      coverH = coverSize;
    }
    colW = W * 0.86;
    colCx = W / 2;
    base = W;
  }

  const coverCx = coverX + coverW / 2;
  const colLeft = colCx - colW / 2;
  const colRight = colCx + colW / 2;
  const tsc = Math.max(0.92, textScale);
  const titleY0 = landscape
    ? showLyricsBlock
      ? H * 0.2
      : H * 0.27
    : fullCover
    ? H * 0.085 + W * 0.62 + H * 0.075
    : coverY + coverSize + H * 0.075;
  const artistY0 = titleY0 + (landscape ? H * 0.085 : H * 0.048) * tsc;
  const infoY0 = artistY0 + (landscape ? H * 0.07 : H * 0.042) * tsc;
  const textAnchorX = align === 'left' ? colLeft : align === 'right' ? colRight : colCx;

  ctx.save();

  // 1. Backdrop
  if (!hasCustomBackdropDrawn) {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, theme.bgTop);
    bg.addColorStop(1, theme.bgBottom);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const backdropSource = activeVideoCover && activeVideoCover.videoWidth ? activeVideoCover : coverImg;
    if (fullCover && !backdropSource) {
      const ph = getClassicPlaceholder(theme, accent, false);
      drawMirroredBlurBackdrop(ctx, W, H, ph, ph.width, ph.height, coverW, coverH, common.bgBlur, 0.82, 1.3, 1);
    }
    if (backdropSource) {
      if (fullCover) {
        drawMirroredBlurBackdrop(
          ctx,
          W,
          H,
          backdropSource,
          effCoverW,
          effCoverH,
          coverW,
          coverH,
          common.bgBlur,
          0.82,
          1.3,
          1
        );
      } else {
        ctx.save();
        const glowScale = 1.9;
        const gw = coverSize * glowScale;
        const gh = coverSize * glowScale;
        ctx.filter = bgFilter(W, H, common.bgBlur, 0.55, 1.3);
        ctx.globalAlpha = 0.9;
        ctx.drawImage(
          backdropSource,
          coverX - (gw - coverSize) / 2,
          coverY - ((gh - coverSize) / 2) * 0.6,
          gw,
          gh
        );
        ctx.filter = 'none';
        ctx.globalAlpha = 1;
        ctx.restore();
      }

      const rg = ctx.createRadialGradient(
        coverCx,
        coverY + coverSize * 0.4,
        coverSize * 0.1,
        coverCx,
        coverY + coverSize * 0.4,
        coverSize * 1.1
      );
      rg.addColorStop(0, hexToRgba(accent, theme.glowWithCover));
      rg.addColorStop(1, hexToRgba(accent, 0));
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
    } else {
      const rg = ctx.createRadialGradient(
        coverCx,
        coverY + coverSize * 0.4,
        coverSize * 0.1,
        coverCx,
        coverY + coverSize * 0.4,
        coverSize * 1.1
      );
      rg.addColorStop(0, hexToRgba(accent, theme.glowNoCover));
      rg.addColorStop(1, hexToRgba(accent, 0));
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // 2. Cover Art / Video Cover
  if (renderConfig.showCover ?? true) {
    const coverSrc: CanvasImageSource | null =
      activeVideoCover && activeVideoCover.videoWidth ? activeVideoCover : coverImg;
    if (fullCover) {
      const fcSrc = coverSrc || getClassicPlaceholder(theme, accent, true);
      const fcW = coverSrc ? effCoverW : 512;
      const fcH = coverSrc ? effCoverH : 512;
      drawFadedCover(ctx, fcSrc, fcW, fcH, coverX, coverY, coverW, coverH, !landscape, landscape ? 0.6 : 0.34);

      ctx.save();
      const sc = theme.scrimRGB || '0,0,0';
      if (landscape && colX0Override !== null) {
        const sx0 = Math.max(0, colX0Override - W * 0.06);
        const sg = ctx.createLinearGradient(sx0, 0, sx0 + W * 0.12, 0);
        sg.addColorStop(0, `rgba(${sc},0)`);
        sg.addColorStop(1, `rgba(${sc},0.30)`);
        ctx.fillStyle = sg;
        ctx.fillRect(sx0, 0, W - sx0, H);
      } else {
        const sy0 = H * 0.085 + W * 0.62 - H * 0.02;
        const sg = ctx.createLinearGradient(0, sy0, 0, Math.min(H, sy0 + H * 0.28));
        sg.addColorStop(0, `rgba(${sc},0)`);
        sg.addColorStop(1, `rgba(${sc},0.5)`);
        ctx.fillStyle = sg;
        ctx.fillRect(0, sy0, W, H - sy0);
      }
      ctx.restore();
    } else {
      ctx.save();
      const r = coverSize * 0.055;
      roundRectPath(ctx, coverX, coverY, coverW, coverH, r);
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = W * 0.03;
      ctx.shadowOffsetY = H * 0.012;
      ctx.fillStyle = theme.cardBg;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.clip();

      if (coverSrc && effCoverW > 0 && effCoverH > 0) {
        drawCoverFit(ctx, coverSrc, effCoverW, effCoverH, coverX, coverY, coverW, coverH);
      } else {
        const g = ctx.createLinearGradient(coverX, coverY, coverX + coverW, coverY + coverH);
        g.addColorStop(0, hexToRgba(accent, 0.9));
        g.addColorStop(1, theme.coverFallbackTo);
        ctx.fillStyle = g;
        ctx.fillRect(coverX, coverY, coverW, coverH);
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.font = `${Math.min(coverW, coverH) * 0.32}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('♪', coverX + coverW / 2, coverY + coverH / 2 + Math.min(coverW, coverH) * 0.02);
      }
      ctx.restore();
    }
  }

  // 3. Title, Artist & Audio Info Line
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';

  if (renderConfig.showTitle ?? true) {
    ctx.fillStyle = theme.titleColor;
    ctx.font = `700 ${base * 0.052 * textScale}px ${displayFont}`;
    drawEllipsisText(ctx, metadata.title || 'Untitled', textAnchorX, titleY0, colW);
  }

  if (renderConfig.showArtist ?? true) {
    ctx.fillStyle = theme.artistColor;
    ctx.font = `500 ${base * 0.032 * textScale}px ${bodyFont}`;
    drawEllipsisText(ctx, metadata.artist || '', textAnchorX, artistY0, colW);
  }

  if (classic.showInfoLine && audioInfoLine) {
    ctx.fillStyle = theme.infoColor;
    ctx.font = `400 ${base * 0.024 * textScale}px ${monoFont}`;
    drawEllipsisText(ctx, audioInfoLine, textAnchorX, infoY0, landscape ? colW : W * 0.9);
  }

  // 4. Optional Classic Lyrics + Waveform
  const waveW = colW;
  const waveX = colCx - waveW / 2;
  const square = !landscape && Math.abs(W / H - 1) < 0.06;
  let waveH = landscape ? H * 0.18 : H * 0.11;
  let waveY = landscape ? H * 0.5 : H * 0.79;

  if (square) {
    const sTitleY = fullCover
      ? H * 0.085 + W * 0.62 + H * 0.075
      : coverY + coverSize + H * 0.075;
    const sInfoY = sTitleY + H * 0.048 * tsc + H * 0.042 * tsc;
    waveY = sInfoY + H * 0.028;
    waveH = Math.max(H * 0.03, Math.min(H * 0.07, H * 0.975 - waveY));
  }

  if (showLyricsBlock) {
    if (landscape) {
      waveY = H * 0.7;
      waveH = H * 0.12;
    } else {
      waveY = H * 0.815;
      waveH = H * 0.09;
    }
    drawClassicLyricsBlock(ctx, {
      W,
      H,
      left: colLeft,
      right: colRight,
      top: infoY0 + (landscape ? H * 0.035 : H * 0.025),
      bottom: waveY - (landscape ? H * 0.03 : H * 0.022),
      landscape,
      align,
      trackTime: time,
      theme,
      accent,
      displayFont,
      textScale,
      wordHl: classic.wordHighlight,
      lines: adaptedLyrics,
    });
  }

  const peaks = staticPeaks && staticPeaks.length > 0 ? staticPeaks : createFallbackPeaks(SPECIAL_VIDEO_BUCKETS);
  const n = peaks.length;
  const gap = waveW * 0.012;
  const barW = Math.max(1, (waveW - gap * (n - 1)) / n);
  const centerY = waveY + waveH / 2;
  const rr = Math.min(barW / 2, 3);
  const heights = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    let normalized: number;
    if (liveBars && liveBars.length > i) {
      normalized = Math.max(liveBars[i], peaks[i] * 0.14);
    } else {
      const shimmer = 0.88 + 0.12 * Math.sin(time * 3.2 + i * 0.45);
      normalized = peaks[i] * shimmer;
    }
    heights[i] = Math.max(waveH * 0.06, normalized * waveH);
  }

  const progress = duration > 0 ? clamp(time / duration, 0, 1) : 0;

  const addBar = (x: number, y: number, w: number, h: number, r: number) => {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  };

  ctx.shadowColor = 'transparent';
  ctx.fillStyle = theme.barIdleColor;
  ctx.beginPath();
  let anyIdle = false;
  for (let i = 0; i < n; i++) {
    if (i / Math.max(1, n - 1) <= progress) continue;
    addBar(waveX + i * (barW + gap), centerY - heights[i] / 2, barW, heights[i], rr);
    anyIdle = true;
  }
  if (anyIdle) ctx.fill();

  ctx.fillStyle = accent;
  ctx.shadowColor = hexToRgba(accent, 0.55);
  ctx.shadowBlur = W * 0.006;
  ctx.beginPath();
  let anyPlayed = false;
  for (let i = 0; i < n; i++) {
    if (i / Math.max(1, n - 1) > progress) break;
    addBar(waveX + i * (barW + gap), centerY - heights[i] / 2, barW, heights[i], rr);
    anyPlayed = true;
  }
  if (anyPlayed) ctx.fill();
  ctx.shadowColor = 'transparent';

  if (classic.showTimeLabel && !square && duration > 0) {
    const timeLabel = `${formatClipTime(clamp(time, 0, duration))} / ${formatClipTime(duration)}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `400 ${base * 0.022}px ${monoFont}`;
    ctx.fillStyle = theme.timeColor;
    ctx.fillText(timeLabel, colCx, waveY + waveH + (landscape ? H * 0.07 : H * 0.038));
  }

  ctx.restore();
}

const ClassicCardSettingsPanel: React.FC<SpecialPresetSettingsProps> = ({
  config,
  setConfig,
  aspectRatio,
  customFontName,
  onFontUpload,
  onClearCustomFont,
  hasVideoTrack,
}) => {
  const sp = config.specialPresets || createDefaultSpecialPresetsConfig();
  const classic: ClassicCardSpecialConfig = {
    ...DEFAULT_CLASSIC_CARD_CONFIG,
    ...(sp.classicCard || {}),
  };

  const updateClassic = (patch: Partial<ClassicCardSpecialConfig>) => {
    setConfig({
      ...config,
      specialPresets: {
        ...sp,
        classicCard: {
          ...classic,
          ...patch,
        },
      },
    });
  };

  const [rw, rh] = aspectRatio.split(':').map(Number);
  const aspectFriendly = isClassicCardAspectLyricsFriendly(rw || 16, rh || 9);

  return (
    <div className="space-y-4 rounded-xl border border-white/10 bg-zinc-800/30 p-3 animate-in fade-in slide-in-from-top-2 duration-200">
      <div className="flex items-center gap-2">
        <Layout size={14} className="text-purple-400 shrink-0" />
        <div>
          <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
            Classic Card Settings
          </h4>
          <p className="text-[10px] text-zinc-500">
            Album card + reactive waveform + optional compact lyrics
          </p>
        </div>
      </div>

      {/* Cover Style */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Classic Card Cover</span>
        <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
          <button
            type="button"
            onClick={() => updateClassic({ coverStyle: 'card' })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              classic.coverStyle === 'card'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Boxed Card
          </button>
          <button
            type="button"
            onClick={() => updateClassic({ coverStyle: 'full' })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              classic.coverStyle === 'full'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Full Width / Height
          </button>
        </div>
      </div>

      {/* Classic Card Lyrics */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Classic Card Lyrics</span>
        <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
          <button
            type="button"
            onClick={() => updateClassic({ showLyrics: false })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              !classic.showLyrics
                ? 'bg-zinc-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Off
          </button>
          <button
            type="button"
            onClick={() => updateClassic({ showLyrics: true })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              classic.showLyrics
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            On
          </button>
        </div>
        {!aspectFriendly && (
          <p className="text-[10px] text-purple-300/80 leading-relaxed px-1">
            Note: Compact lyrics appear in landscape/tall frames (16:9, 9:16, 3:2, 2:3, 3:4). In {aspectRatio}, space is reserved for the cover &amp; waveform.
          </p>
        )}
      </div>

      {/* Word Highlight (only when Classic Lyrics is On) */}
      {classic.showLyrics && (
        <div className="space-y-1.5 animate-in fade-in slide-in-from-top-1 duration-150">
          <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
            Lyrics Word Highlight
          </span>
          <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
            <button
              type="button"
              onClick={() => updateClassic({ wordHighlight: false })}
              className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
                !classic.wordHighlight
                  ? 'bg-zinc-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
              }`}
            >
              Off (Whole Line)
            </button>
            <button
              type="button"
              onClick={() => updateClassic({ wordHighlight: true })}
              className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
                classic.wordHighlight
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
              }`}
            >
              On (Word Sweep)
            </button>
          </div>
        </div>
      )}

      {/* Extra Classic Info Toggles */}
      <div className="space-y-2">
        <SpecialToggleRow
          label="Audio Spec Info"
          description="Show sample rate, channels & format"
          checked={classic.showInfoLine}
          onChange={(val) => updateClassic({ showInfoLine: val })}
        />
        <SpecialToggleRow
          label="Timestamp"
          description="Show current / total time counter"
          checked={classic.showTimeLabel}
          onChange={(val) => updateClassic({ showTimeLabel: val })}
        />
      </div>

      <SpecialSharedSettings
        config={config}
        setConfig={setConfig}
        customFontName={customFontName}
        onFontUpload={onFontUpload}
        onClearCustomFont={onClearCustomFont}
        hasVideoTrack={hasVideoTrack}
        showAlignment={true}
      />
    </div>
  );
};

export const classicCardPreset: SpecialPresetDefinition = {
  id: 'special_classic_card',
  label: 'Classic Card ✨',
  shortLabel: 'Classic Card',
  description: 'Cover art card with audio spec, reactive waveform, and optional compact lyrics.',
  renderFrame: renderClassicCardFrame,
  SettingsPanel: ClassicCardSettingsPanel,
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src = rawSpecialPresets?.classicCard && typeof rawSpecialPresets.classicCard === 'object'
      ? rawSpecialPresets.classicCard
      : {};
    const coverStyle = src.coverStyle === 'full' ? 'full' : 'card';
    return {
      classicCard: {
        coverStyle,
        showLyrics: src.showLyrics !== undefined ? Boolean(src.showLyrics) : DEFAULT_CLASSIC_CARD_CONFIG.showLyrics,
        wordHighlight: src.wordHighlight !== undefined ? Boolean(src.wordHighlight) : DEFAULT_CLASSIC_CARD_CONFIG.wordHighlight,
        showInfoLine: src.showInfoLine !== undefined ? Boolean(src.showInfoLine) : DEFAULT_CLASSIC_CARD_CONFIG.showInfoLine,
        showTimeLabel: src.showTimeLabel !== undefined ? Boolean(src.showTimeLabel) : DEFAULT_CLASSIC_CARD_CONFIG.showTimeLabel,
      } satisfies ClassicCardSpecialConfig,
    };
  },
};
