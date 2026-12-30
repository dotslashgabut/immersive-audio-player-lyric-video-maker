import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectMultilingualContext,
  estimateTokenPhoneticWeight,
  tokenizeLineForAlignment,
  extractAcousticFeaturesFromPCM,
  predictLyricsFromFeatures,
} from '../lyricTimestampPredictor';
import type { LyricLine } from '../../types';

test('Tokenization preserves exact text on join across all major scripts', () => {
  const samples = [
    'Hello, world!',
    'Saya sayang kamu selamanya',
    'Người yêu ơi, đừng buồn nhé!',
    'きょうのラーメンはきっと美味しい！',
    'I love あなた forever!',
    '사랑해 너를 영원히',
    'ฉันรักเธอมากที่สุดในโลก',
    'يا حبيبي، أنا أحبك؟',
    'नमस्ते दुनिया। प्यार और दिल',
    'Привет, моя любовь!',
    'Αγάπη και καρδιά',
    'İstanbul güzel şehir, żółć',
  ];

  for (const sample of samples) {
    const tokens = tokenizeLineForAlignment(sample);
    assert.ok(tokens.length >= 2, `Expected multiple tokens for "${sample}", got ${JSON.stringify(tokens)}`);
    assert.equal(tokens.join(''), sample, `Round-trip mismatch for "${sample}"`);
  }
});

test('Japanese tokenization keeps small kana (yōon/sokuon) and prolonged mark attached', () => {
  assert.deepEqual(tokenizeLineForAlignment('きょう'), ['きょ', 'う']);
  assert.deepEqual(tokenizeLineForAlignment('ラーメン'), ['ラー', 'メ', 'ン']);
  assert.deepEqual(tokenizeLineForAlignment('きっと'), ['きっ', 'と']);
  assert.deepEqual(tokenizeLineForAlignment('東京へ!'), ['東', '京', 'へ!']);
  assert.deepEqual(tokenizeLineForAlignment('日々'), ['日', '々']);
});

test('No-space Southeast Asian scripts (Thai/Lao/Khmer/Myanmar) segment into multiple tokens', () => {
  const thaiTokens = tokenizeLineForAlignment('ฉันรักเธอมากที่สุด');
  assert.ok(thaiTokens.length >= 4, `Expected >=4 Thai tokens, got ${JSON.stringify(thaiTokens)}`);
  assert.equal(thaiTokens.join(''), 'ฉันรักเธอมากที่สุด');

  const mixedThaiLatin = tokenizeLineForAlignment('Baby ฉันรักเธอ!');
  assert.ok(mixedThaiLatin.length >= 4, `Expected >=4 mixed Thai+Latin tokens, got ${JSON.stringify(mixedThaiLatin)}`);
  assert.equal(mixedThaiLatin.join(''), 'Baby ฉันรักเธอ!');
});

test('Extended Latin (Vietnamese, Turkish, Polish) stays in Latin bucket without double-counting', () => {
  const viWord = estimateTokenPhoneticWeight('người');
  const enWord = estimateTokenPhoneticWeight('night');
  // Single-syllable Vietnamese word should not get double-counted (~1.0-1.3, not >1.55)
  assert.ok(viWord.speechWeight < 1.4, `Expected Vietnamese "người" < 1.4, got ${viWord.speechWeight}`);
  assert.ok(Math.abs(viWord.speechWeight - enWord.speechWeight) < 0.45);

  const trWord = estimateTokenPhoneticWeight('ışık'); // 2 syllables: ı-şık
  assert.ok(trWord.speechWeight >= 1.8 && trWord.speechWeight <= 2.4, `Expected Turkish "ışık" ~2.0, got ${trWord.speechWeight}`);

  const plWord = estimateTokenPhoneticWeight('żółć'); // 1 syllable
  assert.ok(plWord.speechWeight < 1.4, `Expected Polish "żółć" < 1.4, got ${plWord.speechWeight}`);
});

test('Latin intervocalic "y" splits syllables and silent "-e" only applies to English context', () => {
  // Indonesian / Spanish / Romaji intervocalic 'y'
  const saya = estimateTokenPhoneticWeight('saya');
  const sayang = estimateTokenPhoneticWeight('sayang');
  const sayonara = estimateTokenPhoneticWeight('sayonara');
  assert.ok(saya.speechWeight >= 1.9, `Expected "saya" >= 1.9 syl, got ${saya.speechWeight}`);
  assert.ok(sayang.speechWeight >= 1.9, `Expected "sayang" >= 1.9 syl, got ${sayang.speechWeight}`);
  assert.ok(sayonara.speechWeight >= 3.8, `Expected "sayonara" >= 3.8 syl, got ${sayonara.speechWeight}`);

  // Silent trailing '-e': reduced in English context, preserved in Indonesian/Spanish/Italian/Romaji
  const enCtx = detectMultilingualContext([
    { time: 0, text: 'I love you in the night' },
    { time: 0, text: 'And time will tell what you have' },
  ]);
  const idCtx = detectMultilingualContext([
    { time: 0, text: 'Aku cinta kamu di sore ini' },
    { time: 0, text: 'Dengan hati yang selalu rame' },
  ]);
  assert.equal(enCtx.isLikelyEnglish, true);
  assert.equal(idCtx.isLikelyEnglish, false);

  const loveEn = estimateTokenPhoneticWeight('love', enCtx);
  const soreId = estimateTokenPhoneticWeight('sore', idCtx);
  assert.ok(soreId.speechWeight > loveEn.speechWeight + 0.35, `Expected Indonesian "sore" (${soreId.speechWeight}) > English "love" (${loveEn.speechWeight})`);
});

test('Japanese Kanji vs Chinese Hanzi context weighting and small-kana weighting', () => {
  const jpCtx = detectMultilingualContext([{ time: 0, text: '桜の花びら' }]);
  const zhCtx = detectMultilingualContext([{ time: 0, text: '樱花落下来' }]);
  assert.equal(jpCtx.hasJapaneseKana, true);
  assert.equal(zhCtx.hasJapaneseKana, false);

  const kanjiJp = estimateTokenPhoneticWeight('桜', jpCtx);
  const hanziZh = estimateTokenPhoneticWeight('樱', zhCtx);
  assert.ok(kanjiJp.speechWeight > hanziZh.speechWeight + 0.4, `Expected JP Kanji (${kanjiJp.speechWeight}) > ZH Hanzi (${hanziZh.speechWeight})`);

  // "きょ" (1 mora) should weigh ~1.0, much less than 2 full kana ("きよ" ~1.8)
  const kyo = estimateTokenPhoneticWeight('きょ', jpCtx);
  const kiyo = estimateTokenPhoneticWeight('き', jpCtx).speechWeight + estimateTokenPhoneticWeight('よ', jpCtx).speechWeight;
  assert.ok(kyo.speechWeight < kiyo * 0.7, `Expected "きょ" (${kyo.speechWeight}) < 70% of "き"+"よ" (${kiyo})`);
});

test('Cyrillic, Greek, Arabic, and Devanagari phonetic weighting & punctuation pauses', () => {
  // Russian "моя" (2 syl) > "мир" (1 syl)
  const moya = estimateTokenPhoneticWeight('моя');
  const mir = estimateTokenPhoneticWeight('мир');
  assert.ok(moya.speechWeight > mir.speechWeight + 0.6, `Expected "моя" (${moya.speechWeight}) > "мир" (${mir.speechWeight})`);

  // Greek "αγάπη" (3 syl) > "ναι" (1 syl)
  const agapi = estimateTokenPhoneticWeight('αγάπη');
  const nai = estimateTokenPhoneticWeight('ναι');
  assert.ok(agapi.speechWeight > nai.speechWeight + 1.2);

  // Arabic punctuation & tatweel elongation
  const arComma = estimateTokenPhoneticWeight('حبيبي،');
  const arQuestion = estimateTokenPhoneticWeight('أحبك؟');
  const arPlain = estimateTokenPhoneticWeight('حبيبي');
  const arElong = estimateTokenPhoneticWeight('حبييييـــبي');
  assert.equal(arComma.trailingPauseWeight, 0.45);
  assert.equal(arQuestion.trailingPauseWeight, 0.85);
  assert.ok(arElong.speechWeight > arPlain.speechWeight + 0.5);

  // Devanagari preserves trailing matra & danda pause
  const hiWord = estimateTokenPhoneticWeight('नमस्ते।');
  assert.equal(hiWord.trailingPauseWeight, 0.85);
  assert.ok(hiWord.speechWeight >= 2.0, `Expected "नमस्ते" >= 2.0, got ${hiWord.speechWeight}`);
});

test('End-to-end multilingual forced alignment produces monotonic word timestamps', async () => {
  // Synthesize 8s mono 16kHz vocal-like signal (440Hz + harmonics) in 3 phrases
  const sr = 16000;
  const duration = 8;
  const pcm = new Float32Array(sr * duration);
  const phrases: [number, number][] = [
    [0.5, 2.5],
    [3.0, 5.0],
    [5.5, 7.5],
  ];
  for (const [s, e] of phrases) {
    const i0 = Math.floor(s * sr);
    const i1 = Math.floor(e * sr);
    for (let i = i0; i < i1; i++) {
      const t = i / sr;
      const env = 0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t);
      pcm[i] = env * (0.4 * Math.sin(2 * Math.PI * 330 * t) + 0.3 * Math.sin(2 * Math.PI * 660 * t) + 0.2 * Math.sin(2 * Math.PI * 1320 * t));
    }
  }

  const features = await extractAcousticFeaturesFromPCM(pcm, null, sr, duration);
  const lyrics: LyricLine[] = [
    { time: 0, text: 'ฉันรักเธอมากที่สุด' },
    { time: 0, text: 'きょうのラーメンは美味しい' },
    { time: 0, text: 'يا حبيبي، أنا أحبك؟' },
  ];

  const result = predictLyricsFromFeatures(lyrics, features, {
    scope: 'force-all',
    granularity: 'word',
    leadOffset: 0,
  });

  assert.equal(result.meta.status, 'ready');
  assert.equal(result.lyrics.length, 3);
  for (let i = 0; i < result.lyrics.length; i++) {
    const line = result.lyrics[i];
    assert.ok(line.words && line.words.length >= 3, `Expected >=3 words on line ${i}`);
    if (i > 0) {
      assert.ok(line.time >= result.lyrics[i - 1].time, 'Line timestamps must be monotonic');
    }
    for (let w = 1; w < line.words.length; w++) {
      assert.ok(line.words[w].startTime >= line.words[w - 1].startTime, 'Word timestamps must be monotonic');
    }
  }
});
