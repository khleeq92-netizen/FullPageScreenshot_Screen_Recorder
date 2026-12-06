// Export worker: runs the screenshot exporters off the UI thread.
import { exportJpeg, exportPng, exportPdf, exportPreview } from './exporters.js';

self.onmessage = async (e) => {
  const job = e.data;
  const progress = (p) => self.postMessage({ type: 'progress', id: job.id, progress: p });
  try {
    let res;
    if (job.cmd === 'jpeg') res = await exportJpeg(job, progress);
    else if (job.cmd === 'png') res = await exportPng(job, progress);
    else if (job.cmd === 'pdf') res = await exportPdf(job, progress);
    else if (job.cmd === 'preview') res = await exportPreview(job);
    else throw new Error(`Unknown command ${job.cmd}`);
    self.postMessage({ type: 'done', id: job.id, ...res });
  } catch (err) {
    self.postMessage({ type: 'error', id: job.id, message: String(err?.message || err) });
  }
};
