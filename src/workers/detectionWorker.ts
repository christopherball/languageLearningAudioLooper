import { detectSuggestedSegments } from '../lib/detection';
import type {
  AnalysisSource,
  DetectionWorkerRequest,
  DetectionWorkerResponse,
} from '../types';

let activeSource: AnalysisSource | null = null;

self.onmessage = (event: MessageEvent<DetectionWorkerRequest>) => {
  const message = event.data;

  try {
    if (message.type === 'load-source') {
      activeSource = {
        fileKey: message.fileKey,
        samples: message.samples,
        sampleRate: message.sampleRate,
        duration: message.duration,
      };

      postResult(
        message.requestId,
        message.fileKey,
        detectSuggestedSegments(
          activeSource.samples,
          activeSource.sampleRate,
          activeSource.duration,
          message.settings,
        ),
      );
      return;
    }

    if (!activeSource || activeSource.fileKey !== message.fileKey) {
      throw new Error('No decoded waveform is available for analysis yet.');
    }

    postResult(
      message.requestId,
      message.fileKey,
      detectSuggestedSegments(
        activeSource.samples,
        activeSource.sampleRate,
        activeSource.duration,
        message.settings,
      ),
    );
  } catch (error) {
    postError(message.requestId, message.fileKey, error);
  }
};

function postResult(
  requestId: number,
  fileKey: string,
  suggestions: ReturnType<typeof detectSuggestedSegments>,
): void {
  const response: DetectionWorkerResponse = {
    type: 'analysis-complete',
    requestId,
    fileKey,
    suggestions,
  };
  self.postMessage(response);
}

function postError(requestId: number, fileKey: string, error: unknown): void {
  const response: DetectionWorkerResponse = {
    type: 'analysis-error',
    requestId,
    fileKey,
    message: error instanceof Error ? error.message : 'Unknown analysis failure',
  };
  self.postMessage(response);
}

export {};
