export function createDetectionWorker(): Worker {
  return new Worker(new URL('../workers/detectionWorker.ts', import.meta.url), {
    type: 'module',
  });
}
