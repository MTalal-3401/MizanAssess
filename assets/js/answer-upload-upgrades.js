/* MizanAssess handwriting-safe browser image optimization. No network calls. */
(function () {
  'use strict';
  const MIB = 1024 * 1024;
  const attemptLimit = 100 * MIB;
  const perFileLimit = 10 * MIB;
  const sourceLimit = 50 * MIB;
  const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const types = new Set([...imageTypes, 'application/pdf']);
  const formatMiB = bytes => (bytes / MIB).toFixed(1);

  function validFile(file) {
    if (!file || !types.has(file.type)) throw new Error('Upload a PDF, JPEG, PNG or WebP answer page.');
    if (!file.size) throw new Error('The selected answer page is empty.');
    if (file.size > sourceLimit) throw new Error('The source image exceeds 50 MB. Please take a new photograph.');
  }
  function existingBytes(payload) {
    return (payload?.files || []).reduce((total, file) => {
      return file.deletedAt ? total : total + Math.max(0, Number(file.sizeBytes) || 0);
    }, 0);
  }
  function checkAllowance(existing, size) {
    const total = Number(existing) + Number(size);
    if (!Number.isSafeInteger(total) || total < 0) throw new Error('Unable to check the upload allowance.');
    if (total > attemptLimit) {
      throw new Error('The uploaded pages would exceed the 100 MB assessment allowance. Remove unused pages or compress the photographs.');
    }
  }
  function loadBitmap(file) {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(file, { imageOrientation: 'from-image' })
        .then(bitmap => ({ image: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close?.() }))
        .catch(() => loadImage(file));
    }
    return loadImage(file);
  }
  async function loadImage(file) {
    const url = URL.createObjectURL(file);
    const image = new Image();
    try {
      image.src = url;
      if (typeof image.decode === 'function') await image.decode();
      else await new Promise((ok, fail) => { image.onload = ok; image.onerror = () => fail(new Error('Could not read this photograph.')); });
      return { image, width: image.naturalWidth, height: image.naturalHeight, release(){} };
    } finally { URL.revokeObjectURL(url); }
  }
  async function jpg(bitmap, maxSide, quality) {
    const factor = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * factor));
    const height = Math.max(1, Math.round(bitmap.height * factor));
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    try {
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Image optimization is not available in this browser.');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap.image, 0, 0, width, height);
      const blob = await new Promise((ok, fail) => canvas.toBlob(
        value => value ? ok(value) : fail(new Error('Could not optimize this photograph.')),
        'image/jpeg', quality
      ));
      return { blob, width, height };
    } finally { canvas.width = 0; canvas.height = 0; }
  }
  async function optimizeAnswerPage(original) {
    validFile(original);
    const unchanged = () => ({
      file: original, originalBytes: original.size, uploadedBytes: original.size,
      compressed: false, savedBytes: 0
    });
    if (original.type === 'application/pdf' || original.size <= 900000) {
      if (original.size > perFileLimit) throw new Error('Each PDF must be 10 MB or smaller. PDF compression is not automatic.');
      return unchanged();
    }
    let decoded;
    try {
      decoded = await loadBitmap(original);
      if (!decoded.width || !decoded.height || decoded.width * decoded.height > 65000000) {
        throw new Error('This image is too large for safe processing. Please use a smaller photograph.');
      }
      let best = null;
      for (const [side, quality] of [[3200, 0.90], [3200, 0.86], [2800, 0.85], [2600, 0.83]]) {
        const result = await jpg(decoded, side, quality);
        if (!best || result.blob.size < best.blob.size) best = result;
        if (result.blob.size <= 1.8 * MIB) { best = result; break; }
      }
      const improvement = best ? (original.size - best.blob.size) / original.size : 0;
      if (!best || (original.size <= perFileLimit && improvement < 0.05)) return unchanged();
      if (best.blob.size > perFileLimit) throw new Error('This photograph could not be reduced below 10 MB while preserving handwriting. Please use a smaller image.');
      const title = (original.name || 'answer-page').replace(/\.[^.]+$/, '').slice(0,180);
      const file = new File([best.blob], title + '-optimized.jpg', { type: 'image/jpeg', lastModified: original.lastModified || Date.now() });
      return { file, originalBytes: original.size, uploadedBytes: file.size, compressed: true, savedBytes: Math.max(0, original.size - file.size) };
    } catch (error) {
      if (original.size <= perFileLimit) return unchanged();
      throw error;
    } finally { decoded?.release(); }
  }
  function renderUsage(payload) {
    const used = existingBytes(payload);
    const remaining = Math.max(0, attemptLimit - used);
    const percent = Math.min(100, (used / attemptLimit) * 100);
    return '<div class="attempt-upload-usage" role="group" aria-label="Assessment upload allowance">' +
      '<div class="attempt-upload-usage-label"><span>Assessment upload allowance</span><strong>' +
      formatMiB(used) + ' / 100 MB</strong></div>' +
      '<progress aria-label="Assessment upload usage" value="' + Math.round(percent * 10) + '" max="1000"></progress>' +
      '<small>' + formatMiB(remaining) + ' MB remaining · Images are optimized on your device before upload.</small>' +
      '</div>';
  }
  window.MAM_UPLOADS = Object.freeze({
    optimizeAnswerPage, checkAllowance, existingBytes, renderUsage,
    attemptLimitBytes: attemptLimit, perFileLimitBytes: perFileLimit
  });
})();