// Cache key of one solved question: any input that changes the answer must be part of it.

function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function cacheKey(formId, question, model, customPrompt, backend, fast = false) {
  const { qid, title, description, kind, options, rows, columns, images } = question;
  return `ans:${formId}:${qid}:${hash(JSON.stringify({ title, description, kind, options, rows, columns, images, model, customPrompt, backend, ...(fast ? { fast } : {}) }))}`;
}
