// Background trainer: keeps the page responsive while the model learns the building's pattern (a few seconds).
import { trainPipeline } from './forecast.js';
self.onmessage = (e) => {
  const { id, y, startMs, off } = e.data;
  try {
    const model = trainPipeline(y, startMs, { off }, (p, label) => self.postMessage({ id, type: 'progress', p, label }));
    self.postMessage({ id, type: 'done', model });
  } catch (err) { self.postMessage({ id, type: 'error', message: String((err && err.message) || err) }); }
};
