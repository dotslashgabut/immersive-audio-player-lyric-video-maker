import React from 'react';
import { FileText } from '../components/Icons';
import { SPECIAL_VIDEO_BUCKETS, createFallbackPeaks } from './audioAnalysis';
import {
  adaptLyricsForSpecialPreset,
  clamp,
  drawCoverThumbBox,
  drawEllipsisText,
  easeInOutQuad,
  easeOutCubic,
  easeSine,
  fgRgba,
  formatClipTime,
  getAlignedRowX,
  getCommonConfig,
  getLyricBackdrop,
  getLyricLayer,
  getLyricScratch,
  hasArabicChars,
  hexToRgba,
  isRtlText,
  layoutVisualSpecialRow,
  resolveSpecialFonts,
  resolveThemeAndAccent,
  roundRectPath,
  setCanvasDirection,
  wrapLyricWords,
} from './shared';
import { SpecialSharedSettings, SpecialToggleRow } from './SpecialSharedSettings';
import {
  createDefaultSpecialPresetsConfig,
  DEFAULT_FULL_LYRICS_CONFIG,
  type FullLyricsSpecialConfig,
  type SpecialPresetDefinition,
  type SpecialPresetRenderContext,
  type SpecialPresetSettingsProps,
} from './types';

function getFullLyricsConfig(rcConfig?: SpecialPresetRenderContext['renderConfig']): FullLyricsSpecialConfig {
  const raw = rcConfig?.specialPresets?.fullLyrics;
  if (!raw) return DEFAULT_FULL_LYRICS_CONFIG;
  return {
    ...DEFAULT_FULL_LYRICS_CONFIG,
    ...raw,
  };
}

function renderFullLyricsFrame(rc: SpecialPresetRenderContext) {
  const {
    ctx: outCtx,
    width: W,
    height: H,
    time: trackTime,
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
    hasCustomBackdropDrawn,
  } = rc;

  const common = getCommonConfig(renderConfig);
  const fullCfg = getFullLyricsConfig(renderConfig);
  const { theme, accent } = resolveThemeAndAccent(common, coverImg, coverCacheKey);
  const { displayFont, bodyFont, monoFont } = resolveSpecialFonts(common, renderConfig, customFontName);
  const textScale = clamp(renderConfig.fontSizeScale || 1.0, 0.5, 2.2);
  const align = renderConfig.textAlign || 'center';
  const activeVideoCover = common.videoCover ? coverVideo : null;

  outCtx.save();

  // 1. Rich Full-Bleed Backdrop
  if (!hasCustomBackdropDrawn) {
    const backdropCanvas = getLyricBackdrop(
      W,
      H,
      theme,
      accent,
      common.bgBlur,
      coverImg,
      coverImgWidth,
      coverImgHeight,
      coverCacheKey
    );
    outCtx.drawImage(backdropCanvas, 0, 0);
  }

  const landscape = W / H > 1.2;
  const padX = W * (landscape ? 0.065 : 0.075);
  const topY = H * (landscape ? 0.065 : 0.052);
  const thumbSize = Math.round(Math.min(W, H) * (landscape ? 0.095 : 0.078));

  // 2. Compact Top Track HUD
  if (fullCfg.showTopHud) {
    if (renderConfig.showCover ?? true) {
      drawCoverThumbBox(
        outCtx,
        padX,
        topY,
        thumbSize,
        thumbSize * 0.18,
        theme,
        accent,
        coverImg,
        coverImgWidth,
        coverImgHeight,
        activeVideoCover
      );
    }

    const hasThumb = renderConfig.showCover ?? true;
    const metaX = hasThumb ? padX + thumbSize + thumbSize * 0.28 : padX;
    const origTimeLabel =
      duration > 0
        ? `${formatClipTime(clamp(trackTime, 0, duration))} / ${formatClipTime(duration)}`
        : '';
    const timeReserve = origTimeLabel ? Math.min(W, H) * 0.18 : 0;
    const metaMaxW = Math.max(40, W - metaX - padX - timeReserve);

    outCtx.textAlign = 'left';
    outCtx.textBaseline = 'alphabetic';
    const hudTitleSize = Math.round(Math.min(W, H) * (landscape ? 0.036 : 0.03));
    const hudArtistSize = Math.round(Math.min(W, H) * (landscape ? 0.027 : 0.023));

    if (renderConfig.showTitle ?? true) {
      outCtx.font = `700 ${hudTitleSize}px ${displayFont}`;
      outCtx.fillStyle = theme.titleColor;
      drawEllipsisText(outCtx, metadata.title || 'Untitled', metaX, topY + thumbSize * 0.44, metaMaxW);
    }

    if (renderConfig.showArtist ?? true) {
      outCtx.font = `500 ${hudArtistSize}px ${bodyFont}`;
      outCtx.fillStyle = theme.artistColor;
      drawEllipsisText(outCtx, metadata.artist || '', metaX, topY + thumbSize * 0.84, metaMaxW);
    }

    if (origTimeLabel) {
      outCtx.save();
      outCtx.textAlign = 'right';
      outCtx.textBaseline = 'middle';
      outCtx.font = `500 ${Math.round(Math.min(W, H) * 0.022)}px ${monoFont}`;
      outCtx.fillStyle = fgRgba(theme, 0.48);
      outCtx.fillText(origTimeLabel, W - padX, topY + thumbSize * 0.52);
      outCtx.restore();
    }
  }

  // 3. Synchronized Word-by-Word Lyrics Viewport
  const lyricsTop = fullCfg.showTopHud ? topY + thumbSize + H * 0.035 : H * 0.06;
  const lyricsBottom = fullCfg.showBottomWaveform
    ? H - H * (landscape ? 0.155 : 0.135)
    : H - H * 0.06;
  const lyricsAreaH = Math.max(80, lyricsBottom - lyricsTop);
  const focalY = lyricsTop + lyricsAreaH * 0.44;
  const maxLineW = W - padX * 2;
  const baseLyricSize = Math.max(
    18,
    Math.round(Math.min(W, H) * (landscape ? 0.064 : 0.054) * textScale)
  );

  const lines = adaptLyricsForSpecialPreset(lyrics, duration, renderConfig.textCase);

  if (renderConfig.showLyrics ?? true) {
    if (!lines.length) {
      outCtx.save();
      outCtx.textAlign = 'center';
      outCtx.textBaseline = 'middle';
      outCtx.font = `600 ${Math.round(baseLyricSize * 0.55)}px ${displayFont}`;
      outCtx.fillStyle = fgRgba(theme, 0.42);
      outCtx.fillText('Load a TTML, eLRC, or LRC file to display synced lyrics', W / 2, focalY);
      outCtx.restore();
    } else {
      const LEAD = 0.4;
      const SCROLL_DUR = 0.8;
      const INTERLUDE_GAP = 2.6;
      const nLines = lines.length;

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

      const lineGap = baseLyricSize * 0.72;
      const lyrLayer = getLyricLayer(W, Math.ceil(lyricsAreaH));
      const ctx = lyrLayer.x;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, lyrLayer.c.height);
      ctx.save();
      ctx.translate(0, -lyricsTop);
      ctx.beginPath();
      ctx.rect(0, lyricsTop, W, lyricsAreaH);
      ctx.clip();

      const startWin = Math.max(0, activeIdx - 6);
      const endWin = Math.min(lines.length - 1, activeIdx + 7);

      interface MeasuredBgItem {
        bgLine: (typeof lines)[number]['bgLines'][number];
        bgRows: ReturnType<typeof wrapLyricWords>;
        bgSize: number;
        bgRowStep: number;
        bgH: number;
        bgGap: number;
        vis: number;
      }

      const measured: Array<{
        idx: number;
        line: (typeof lines)[number];
        rows: ReturnType<typeof wrapLyricWords>;
        fSize: number;
        wScale: number;
        wrapFont: string;
        act: number;
        partText: string;
        partSize: number;
        partH: number;
        blockH: number;
        isCurrent: boolean;
        measuredBg: MeasuredBgItem[];
        standaloneBgVis: number;
      }> = [];

      for (let i = startWin; i <= endWin; i++) {
        const lineObj = lines[i];
        const lineStop = lineObj.end;
        const isCurrent = trackTime >= lineObj.start && trackTime < lineStop;

        let act: number;
        if (trackTime < lineObj.start) act = easeSine((trackTime - (lineObj.start - 0.3)) / 0.3);
        else if (trackTime < lineStop) act = 1;
        else act = 1 - easeSine((trackTime - lineStop) / 0.3);

        const bgVocalMode = renderConfig.bgVocalMode ?? 'auto';
        let standaloneBgVis = 1;
        if (lineObj.isBg) {
          if (bgVocalMode === 'always-hide') continue;
          if (bgVocalMode === 'auto') {
            const fadeInDur = 0.24;
            const fadeOutDur = 0.28;
            if (trackTime >= lineObj.start - fadeInDur && trackTime <= lineObj.end + fadeOutDur) {
              if (trackTime < lineObj.start) {
                standaloneBgVis = easeOutCubic((trackTime - (lineObj.start - fadeInDur)) / fadeInDur);
              } else if (trackTime > lineObj.end) {
                standaloneBgVis = 1 - easeInOutQuad((trackTime - lineObj.end) / fadeOutDur);
              } else {
                standaloneBgVis = 1;
              }
            } else {
              standaloneBgVis = 0;
            }
            if (standaloneBgVis <= 0.01) continue;
          }
        }

        const wrapSize = lineObj.isBg ? Math.max(11, Math.round(baseLyricSize * 0.5)) : baseLyricSize;
        const fSize = lineObj.isBg ? wrapSize : baseLyricSize * (0.86 + 0.14 * act);
        const wScale = fSize / wrapSize;
        const wrapFont = `${lineObj.isBg ? 600 : 700} ${wrapSize}px ${displayFont}`;
        ctx.font = wrapFont;
        const rows = wrapLyricWords(ctx, lineObj.words, maxLineW, wrapFont);
        let blockH = rows.length * (fSize * 1.24) * (lineObj.isBg ? standaloneBgVis : 1);

        const partText =
          fullCfg.songPartLabels && !lineObj.isBg && lineObj.part
            ? String(lineObj.part).toUpperCase()
            : '';
        const partSize = Math.max(11, Math.round(baseLyricSize * 0.34));
        const partH = partText ? partSize * 1.25 + partSize * 0.45 : 0;
        blockH += partH;

        const measuredBg: MeasuredBgItem[] = [];
        if (bgVocalMode !== 'always-hide' && lineObj.bgLines && lineObj.bgLines.length > 0) {
          const bgSize = Math.max(11, Math.round(baseLyricSize * 0.5));
          const bgRowStep = bgSize * 1.22;
          ctx.font = `600 ${bgSize}px ${displayFont}`;
          for (const bgLine of lineObj.bgLines) {
            const fadeInDur = 0.24;
            const fadeOutDur = 0.28;
            let vis = bgVocalMode === 'always-show' ? 1 : 0;
            if (bgVocalMode === 'auto' && trackTime >= bgLine.start - fadeInDur && trackTime <= bgLine.end + fadeOutDur) {
              if (trackTime < bgLine.start) {
                vis = easeOutCubic((trackTime - (bgLine.start - fadeInDur)) / fadeInDur);
              } else if (trackTime > bgLine.end) {
                vis = 1 - easeInOutQuad((trackTime - bgLine.end) / fadeOutDur);
              } else {
                vis = 1;
              }
            }
            if (isCurrent || vis > 0.01) {
              const bgRows = wrapLyricWords(ctx, bgLine.words, maxLineW * 0.92);
              const bgH = bgRows.length * bgRowStep;
              const bgGap = bgSize * 0.35;
              const layoutWeight = isCurrent ? 1 : vis;
              blockH += (bgH + bgGap) * layoutWeight;
              measuredBg.push({ bgLine, bgRows, bgSize, bgRowStep, bgH, bgGap, vis });
            }
          }
        }

        measured.push({
          idx: i,
          line: lineObj,
          rows,
          fSize,
          wScale,
          wrapFont,
          act,
          partText,
          partSize,
          partH,
          blockH,
          isCurrent,
          measuredBg,
          standaloneBgVis,
        });
      }

      let anchorEntryPos = -1;
      const aFloor = Math.floor(scrollAnchor);
      for (let k = 0; k < measured.length; k++) {
        if (measured[k].idx <= aFloor) anchorEntryPos = k;
        else break;
      }
      if (anchorEntryPos < 0) anchorEntryPos = 0;
      let fracAnchor = 0;
      if (anchorEntryPos + 1 < measured.length) {
        const span = Math.max(1, measured[anchorEntryPos + 1].idx - measured[anchorEntryPos].idx);
        fracAnchor = clamp((scrollAnchor - measured[anchorEntryPos].idx) / span, 0, 1);
      }

      if (measured.length > 0) {
        const yCenters = new Array<number>(measured.length);
        yCenters[anchorEntryPos] = focalY;
        for (let k = anchorEntryPos - 1; k >= 0; k--) {
          yCenters[k] =
            yCenters[k + 1] -
            (measured[k + 1].blockH / 2 + lineGap + measured[k].blockH / 2);
        }
        for (let k = anchorEntryPos + 1; k < measured.length; k++) {
          yCenters[k] =
            yCenters[k - 1] +
            (measured[k - 1].blockH / 2 + lineGap + measured[k].blockH / 2);
        }
        if (fracAnchor > 0 && anchorEntryPos + 1 < measured.length) {
          const shift = (yCenters[anchorEntryPos + 1] - yCenters[anchorEntryPos]) * fracAnchor;
          for (let k = 0; k < measured.length; k++) yCenters[k] -= shift;
        }

        if (isInterlude) {
          const dotR = Math.max(4, baseLyricSize * 0.14);
          const dotSpacing = dotR * 3.4;
          let nk = -1;
          for (let k = 0; k < measured.length; k++) {
            if (measured[k].idx >= nextIdx) {
              nk = k;
              break;
            }
          }
          const makeRoom = (dotR * 2 + lineGap * 0.3) * interludeAmt;
          for (let k = 0; k < measured.length; k++) {
            if (measured[k].idx < nextIdx) yCenters[k] -= makeRoom;
          }
          if (nk >= 0) {
            const dotY = yCenters[nk] - measured[nk].blockH / 2 - lineGap * 0.5 - dotR;
            const dotCx =
              align === 'left'
                ? padX + dotR + dotSpacing
                : align === 'right'
                ? W - padX - dotR - dotSpacing
                : W / 2;
            for (let d = 0; d < 3; d++) {
              const phase = trackTime * 3.2 - d * 0.65;
              const pulse = 0.5 + 0.5 * Math.sin(phase);
              const filled = interludeProgress >= d / 3;
              ctx.save();
              ctx.globalAlpha = interludeAmt;
              ctx.beginPath();
              ctx.arc(
                dotCx + (d - 1) * dotSpacing,
                dotY,
                dotR * (0.85 + 0.25 * pulse),
                0,
                Math.PI * 2
              );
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
          const cy = yCenters[k];
          if (cy + item.blockH / 2 < lyricsTop - 20 || cy - item.blockH / 2 > lyricsBottom + 20) {
            continue;
          }

          const distFrac = clamp(Math.abs(cy - focalY) / (lyricsAreaH * 0.52), 0, 1);
          const edgeAlpha =
            (1 - Math.pow(distFrac, 1.8) * 0.85) *
            (item.line.isBg ? item.standaloneBgVis : 1);
          if (edgeAlpha <= 0.01) continue;

          const inactiveBlurPx =
            !item.isCurrent && fullCfg.edgeBlur
              ? Math.min(7, (1.2 + Math.pow(distFrac, 1.25) * 4.8) * (baseLyricSize / 48)) *
                (1 - item.act)
              : 0;

          const rowStep = item.fSize * 1.24;
          let rowY = cy - item.blockH / 2 + item.partH + rowStep / 2;
          const lineIsRtl = isRtlText(item.line.text);

          if (item.partText) {
            ctx.save();
            setCanvasDirection(ctx, isRtlText(item.partText, lineIsRtl));
            ctx.font = `700 ${item.partSize}px ${displayFont}`;
            if ('letterSpacing' in ctx && !hasArabicChars(item.partText)) {
              (ctx as unknown as { letterSpacing: string }).letterSpacing =
                (item.partSize * 0.16).toFixed(2) + 'px';
            }
            const pw = ctx.measureText(item.partText).width;
            const px = getAlignedRowX(W, padX, pw, align);
            if (inactiveBlurPx > 0.15) ctx.filter = `blur(${inactiveBlurPx.toFixed(1)}px)`;
            ctx.globalAlpha = edgeAlpha * (0.5 + 0.45 * item.act);
            ctx.fillStyle = accent;
            ctx.fillText(item.partText, px, cy - item.blockH / 2 + item.partSize * 0.62);
            ctx.restore();
          }

          let scr: ReturnType<typeof getLyricScratch> | null = null;
          if (!item.isCurrent && inactiveBlurPx > 0.15) {
            const pad = Math.ceil(inactiveBlurPx * 3 + 4);
            const top = Math.floor(cy - item.blockH / 2 - pad);
            const sh = Math.ceil(item.blockH + pad * 2);
            scr = getLyricScratch(W, sh);
            scr.top = top;
            scr.h = sh;
            scr.x.font = `${item.line.isBg ? 600 : 700} ${item.fSize}px ${displayFont}`;
            scr.x.fillStyle = theme.titleColor;
            scr.x.textAlign = 'left';
            scr.x.textBaseline = 'middle';
          }

          for (const row of item.rows) {
            const visualLayout = layoutVisualSpecialRow(
              ctx,
              row.words,
              lineIsRtl,
              item.wrapFont,
              item.wScale
            );
            ctx.font = `${item.line.isBg ? 600 : 700} ${item.fSize}px ${displayFont}`;
            let curX = getAlignedRowX(W, padX, visualLayout.totalWidth, align);

            for (const vw of visualLayout.items) {
              const w = vw.word;
              const trimmedText = vw.trimmedText;
              const trimmedW = vw.trimmedW;

              if (!item.isCurrent) {
                if (scr) {
                  setCanvasDirection(scr.x, vw.isRtl);
                  scr.x.fillText(trimmedText, curX, rowY - scr.top);
                } else {
                  const isPastLine = trackTime >= item.line.start;
                  ctx.save();
                  setCanvasDirection(ctx, vw.isRtl);
                  ctx.globalAlpha =
                    edgeAlpha *
                    (isPastLine ? 0.38 + 0.58 * item.act : 0.32) *
                    (item.line.isBg ? 0.85 : 1);
                  ctx.fillStyle = theme.titleColor;
                  ctx.fillText(trimmedText, curX, rowY);
                  ctx.restore();
                }
              } else if (!fullCfg.wordHighlight) {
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
                  const envelope = Math.sin(wProg * Math.PI);
                  liftY = -item.fSize * 0.075 * envelope;
                  popScale = 1 + 0.05 * envelope;
                } else if (isSung) {
                  const settle = clamp((trackTime - w.end) / 0.18, 0, 1);
                  popScale = 1 + 0.012 * (1 - settle);
                }

                ctx.save();
                setCanvasDirection(ctx, vw.isRtl);
                const wordCenterX = curX + trimmedW / 2;
                ctx.translate(wordCenterX, rowY + liftY);
                ctx.scale(popScale, popScale);
                ctx.translate(-wordCenterX, -(rowY + liftY));

                ctx.globalAlpha = edgeAlpha * (isSung ? 0.96 : 0.34);
                ctx.fillStyle = theme.titleColor;
                ctx.fillText(trimmedText, curX, rowY + liftY);

                if (isSung || isSinging) {
                  ctx.save();
                  if (isSinging) {
                    const glowPad = Math.max(18, item.fSize * 0.55);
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
                      ctx.beginPath();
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

          if (scr) {
            const isPastLine = trackTime >= item.line.start;
            ctx.save();
            ctx.filter = `blur(${inactiveBlurPx.toFixed(1)}px)`;
            ctx.globalAlpha =
              edgeAlpha *
              (isPastLine ? 0.38 + 0.58 * item.act : 0.32) *
              (item.line.isBg ? 0.85 : 1);
            ctx.drawImage(scr.c, 0, 0, W, scr.h, 0, scr.top, W, scr.h);
            ctx.restore();
          }

          if (item.measuredBg && item.measuredBg.length > 0) {
            let bgY = rowY - rowStep / 2;
            for (const bgItem of item.measuredBg) {
              const layoutWeight = item.isCurrent ? 1 : bgItem.vis;
              bgY += bgItem.bgGap * layoutWeight + (bgItem.bgRowStep * layoutWeight) / 2;
              if (bgItem.vis <= 0.01) {
                bgY += bgItem.bgH * layoutWeight - (bgItem.bgRowStep * layoutWeight) / 2;
                continue;
              }
              const bgAlphaBase = edgeAlpha * bgItem.vis;
              const slideOffset = (1 - bgItem.vis) * (bgItem.bgSize * 0.32);
              const bgFontStr = `600 ${bgItem.bgSize}px ${displayFont}`;
              const bgIsRtl = isRtlText(bgItem.bgLine.text, lineIsRtl);
              ctx.font = bgFontStr;

              for (const bgRow of bgItem.bgRows) {
                const bgVisual = layoutVisualSpecialRow(ctx, bgRow.words, bgIsRtl);
                let bx = getAlignedRowX(W, padX, bgVisual.totalWidth, align);
                const by = bgY + slideOffset;

                for (const bvw of bgVisual.items) {
                  const bw = bvw.word;
                  const bTrimmed = bvw.trimmedText;
                  const bTrimmedW = bvw.trimmedW;
                  if (!fullCfg.wordHighlight) {
                    ctx.save();
                    setCanvasDirection(ctx, bvw.isRtl);
                    ctx.globalAlpha = bgAlphaBase * 0.85;
                    ctx.fillStyle = theme.titleColor;
                    ctx.fillText(bTrimmed, bx, by);
                    ctx.restore();
                    bx += bvw.advanceW;
                    continue;
                  }
                  const bwDur = Math.max(0.04, bw.end - bw.start);
                  const bwProg = clamp((trackTime - bw.start) / bwDur, 0, 1);
                  const bSinging = trackTime >= bw.start && trackTime <= bw.end;
                  const bSung = trackTime > bw.end;

                  let bLift = 0;
                  let bScale = 1;
                  if (bSinging) {
                    const env = Math.sin(bwProg * Math.PI);
                    bLift = -bgItem.bgSize * 0.06 * env;
                    bScale = 1 + 0.04 * env;
                  }

                  ctx.save();
                  setCanvasDirection(ctx, bvw.isRtl);
                  const bCenterX = bx + bTrimmedW / 2;
                  ctx.translate(bCenterX, by + bLift);
                  ctx.scale(bScale, bScale);
                  ctx.translate(-bCenterX, -(by + bLift));

                  ctx.globalAlpha = bgAlphaBase * (bSung ? 0.85 : 0.34);
                  ctx.fillStyle = theme.artistColor;
                  ctx.fillText(bTrimmed, bx, by + bLift);

                  if (bSung || bSinging) {
                    ctx.save();
                    if (bSinging) {
                      const bGlowPad = Math.max(12, bgItem.bgSize * 0.55);
                      ctx.beginPath();
                      if (bvw.isRtl) {
                        const sweepLeft = bx + bTrimmedW * (1 - easeOutCubic(bwProg)) - bGlowPad * 0.45;
                        ctx.rect(
                          sweepLeft,
                          by + bLift - bgItem.bgSize * 1.3,
                          (bx + bTrimmedW + bGlowPad) - sweepLeft,
                          bgItem.bgSize * 2.6
                        );
                      } else {
                        const sweepRight = bx + bTrimmedW * easeOutCubic(bwProg) + bGlowPad * 0.45;
                        ctx.rect(
                          bx - bGlowPad,
                          by + bLift - bgItem.bgSize * 1.3,
                          sweepRight - (bx - bGlowPad),
                          bgItem.bgSize * 2.6
                        );
                      }
                      ctx.clip();
                    }
                    ctx.globalAlpha = bgAlphaBase * 0.94;
                    ctx.fillStyle = bSinging ? accent : theme.titleColor;
                    if (bSinging) {
                      ctx.shadowColor = hexToRgba(accent, 0.32);
                      ctx.shadowBlur = bgItem.bgSize * 0.16;
                    }
                    ctx.fillText(bTrimmed, bx, by + bLift);
                    ctx.restore();
                  }

                  ctx.restore();
                  bx += bvw.advanceW;
                }
                bgY += bgItem.bgRowStep;
              }
              bgY -= bgItem.bgRowStep / 2;
            }
          }
        }
      }

      ctx.restore();

      const fz = Math.min(lyricsAreaH * 0.2, H * 0.1);
      const fr = clamp(fz / Math.max(1, lyrLayer.c.height), 0, 0.48);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'destination-in';
      const mask = ctx.createLinearGradient(0, 0, 0, lyrLayer.c.height);
      mask.addColorStop(0, 'rgba(0,0,0,0)');
      mask.addColorStop(fr, 'rgba(0,0,0,1)');
      mask.addColorStop(1 - fr, 'rgba(0,0,0,1)');
      mask.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = mask;
      ctx.fillRect(0, 0, W, lyrLayer.c.height);
      ctx.restore();
      outCtx.drawImage(lyrLayer.c, 0, lyricsTop);
    }
  }

  // 4. Sleek Bottom Waveform + Progress Strip
  if (fullCfg.showBottomWaveform) {
    const footY = H - H * (landscape ? 0.088 : 0.075);
    const barTrackX = padX;
    const barTrackW = W - padX * 2;
    const miniWaveH = Math.max(12, Math.min(W, H) * 0.032);
    const peaks = staticPeaks && staticPeaks.length > 0 ? staticPeaks : createFallbackPeaks(SPECIAL_VIDEO_BUCKETS);
    const srcBars = peaks.length;
    const nBars = landscape ? Math.round(srcBars * 1.7) : srcBars;
    const gap = barTrackW * (landscape ? 0.0042 : 0.008);
    const bW = Math.max(1, (barTrackW - gap * (nBars - 1)) / nBars);
    const progress = duration > 0 ? clamp(trackTime / duration, 0, 1) : 0;

    const barAt = (arr: Float32Array, i: number) => {
      if (nBars === arr.length) return arr[i];
      const x = (i * (arr.length - 1)) / Math.max(1, nBars - 1);
      const i0 = Math.floor(x);
      const i1 = Math.min(arr.length - 1, i0 + 1);
      return arr[i0] + (arr[i1] - arr[i0]) * (x - i0);
    };

    outCtx.save();
    for (let i = 0; i < nBars; i++) {
      const sPeak = barAt(peaks, i);
      const amp = liveBars ? Math.max(barAt(liveBars, i), sPeak * 0.2) : sPeak * 0.85;
      const bh = Math.max(3, amp * miniWaveH);
      const bx = barTrackX + i * (bW + gap);
      const by = footY - bh / 2;
      const played = i / Math.max(1, nBars - 1) <= progress;
      outCtx.fillStyle = played ? accent : fgRgba(theme, 0.22);
      roundRectPath(outCtx, bx, by, bW, bh, Math.min(bW / 2, 2));
      outCtx.fill();
    }
    outCtx.restore();

    if (duration > 0) {
      const timeLabel = `${formatClipTime(clamp(trackTime, 0, duration))} / ${formatClipTime(duration)}`;
      outCtx.save();
      outCtx.textAlign = 'center';
      outCtx.textBaseline = 'top';
      outCtx.font = `500 ${Math.round(Math.min(W, H) * 0.022)}px ${monoFont}`;
      outCtx.fillStyle = fgRgba(theme, 0.52);
      outCtx.fillText(timeLabel, W / 2, footY + miniWaveH * 0.55 + Math.max(6, H * 0.01));
      outCtx.restore();
    }
  }

  outCtx.restore();
}

const FullLyricsSettingsPanel: React.FC<SpecialPresetSettingsProps> = ({
  config,
  setConfig,
  customFontName,
  onFontUpload,
  onClearCustomFont,
  hasVideoTrack,
}) => {
  const sp = config.specialPresets || createDefaultSpecialPresetsConfig();
  const fullCfg: FullLyricsSpecialConfig = {
    ...DEFAULT_FULL_LYRICS_CONFIG,
    ...(sp.fullLyrics || {}),
  };

  const updateFull = (patch: Partial<FullLyricsSpecialConfig>) => {
    setConfig({
      ...config,
      specialPresets: {
        ...sp,
        fullLyrics: {
          ...fullCfg,
          ...patch,
        },
      },
    });
  };

  return (
    <div className="space-y-4 rounded-xl border border-white/10 bg-zinc-800/30 p-3 animate-in fade-in slide-in-from-top-2 duration-200">
      <div className="flex items-center gap-2">
        <FileText size={14} className="text-purple-400 shrink-0" />
        <div>
          <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
            Full Lyrics Settings
          </h4>
          <p className="text-[10px] text-zinc-500">
            Full-bleed smooth scrolling lyrics with word sweep &amp; depth blur
          </p>
        </div>
      </div>

      {/* Lyrics Edge Blur */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Lyrics Edge Blur</span>
        <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
          <button
            type="button"
            onClick={() => updateFull({ edgeBlur: false })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              !fullCfg.edgeBlur
                ? 'bg-zinc-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Off (Crisp)
          </button>
          <button
            type="button"
            onClick={() => updateFull({ edgeBlur: true })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              fullCfg.edgeBlur
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Top &amp; Bottom
          </button>
        </div>
      </div>

      {/* Word Highlight */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">Word Highlight</span>
        <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
          <button
            type="button"
            onClick={() => updateFull({ wordHighlight: false })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              !fullCfg.wordHighlight
                ? 'bg-zinc-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Off (Whole Line)
          </button>
          <button
            type="button"
            onClick={() => updateFull({ wordHighlight: true })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              fullCfg.wordHighlight
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            On (Word Sweep)
          </button>
        </div>
      </div>

      {/* Song Part Labels */}
      <div className="space-y-1.5">
        <span className="text-[10px] text-zinc-500 font-bold uppercase ml-1">
          Song Part Labels (Verse / Chorus)
        </span>
        <div className="flex bg-zinc-800 p-1 rounded-lg border border-white/5 gap-1">
          <button
            type="button"
            onClick={() => updateFull({ songPartLabels: false })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              !fullCfg.songPartLabels
                ? 'bg-zinc-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Hide
          </button>
          <button
            type="button"
            onClick={() => updateFull({ songPartLabels: true })}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
              fullCfg.songPartLabels
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
            }`}
          >
            Show
          </button>
        </div>
      </div>

      {/* HUD & Waveform Strip Toggles */}
      <div className="space-y-2">
        <SpecialToggleRow
          label="Top Track HUD"
          description="Show cover thumbnail, title & artist header"
          checked={fullCfg.showTopHud}
          onChange={(val) => updateFull({ showTopHud: val })}
        />
        <SpecialToggleRow
          label="Bottom Mini Waveform"
          description="Show reactive waveform strip at the bottom"
          checked={fullCfg.showBottomWaveform}
          onChange={(val) => updateFull({ showBottomWaveform: val })}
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

export const fullLyricsPreset: SpecialPresetDefinition = {
  id: 'special_full_lyrics',
  label: 'Full Lyrics ✨',
  shortLabel: 'Full Lyrics',
  description: 'Full-bleed animated lyrics with word karaoke sweep, depth blur, and mini waveform.',
  renderFrame: renderFullLyricsFrame,
  SettingsPanel: FullLyricsSettingsPanel,
  sanitizeConfig: (rawSpecialPresets: Record<string, any>) => {
    const src = rawSpecialPresets?.fullLyrics && typeof rawSpecialPresets.fullLyrics === 'object'
      ? rawSpecialPresets.fullLyrics
      : {};
    return {
      fullLyrics: {
        edgeBlur: src.edgeBlur !== undefined ? Boolean(src.edgeBlur) : DEFAULT_FULL_LYRICS_CONFIG.edgeBlur,
        wordHighlight: src.wordHighlight !== undefined ? Boolean(src.wordHighlight) : DEFAULT_FULL_LYRICS_CONFIG.wordHighlight,
        songPartLabels: src.songPartLabels !== undefined ? Boolean(src.songPartLabels) : DEFAULT_FULL_LYRICS_CONFIG.songPartLabels,
        showTopHud: src.showTopHud !== undefined ? Boolean(src.showTopHud) : DEFAULT_FULL_LYRICS_CONFIG.showTopHud,
        showBottomWaveform: src.showBottomWaveform !== undefined ? Boolean(src.showBottomWaveform) : DEFAULT_FULL_LYRICS_CONFIG.showBottomWaveform,
      } satisfies FullLyricsSpecialConfig,
    };
  },
};
