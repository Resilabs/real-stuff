import { send } from '../engine/bus';
import type { PageContext } from '../engine/context';

/**
 * Optional AI-voice check for playing videos (paid tier in the reference
 * product). A short audio clip is recorded from the <video> element and sent
 * to the classifier endpoint the user configured. Nothing here runs unless
 * the "voiceDetection" feature is on and an endpoint is set.
 */

export const VOICE = {
  clipMs: 7000,
  /** Verdicts below this confidence are ignored. */
  minConfidence: 0.8,
} as const;

export interface VoicePolicy {
  /** Sample the 1st, (1+every)th, (1+2*every)th ... qualifying video. */
  every: number;
  /** Seconds of playback required before sampling (YouTube). */
  minPlaybackSec?: number;
  /** Minimum video length in seconds (TikTok, Instagram). */
  minDurationSec?: number;
  /** Skip muted videos. */
  requireSound?: boolean;
  /** Wait this long after the video is considered before recording. */
  delayMs?: number;
}

type CaptureCapable = HTMLVideoElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
};

function pickMime(): string {
  for (const type of ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Record `ms` of the video's audio track. Resolves to null when capture is not possible. */
export async function captureAudio(video: HTMLVideoElement, ms: number = VOICE.clipMs): Promise<{ base64: string; mime: string } | null> {
  const source = video as CaptureCapable;
  const capture = source.captureStream ?? source.mozCaptureStream;
  if (!capture || typeof MediaRecorder === 'undefined') return null;
  let stream: MediaStream;
  try {
    stream = capture.call(source);
  } catch {
    return null; // cross-origin or protected media
  }
  const tracks = stream.getAudioTracks();
  if (tracks.length === 0) return null;
  const mime = pickMime();
  if (!mime) return null;

  return new Promise((resolve) => {
    const chunks: Blob[] = [];
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(new MediaStream(tracks), { mimeType: mime });
    } catch {
      resolve(null);
      return;
    }
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onerror = () => resolve(null);
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mime });
      if (blob.size === 0) {
        resolve(null);
        return;
      }
      void blob.arrayBuffer().then((buffer) => resolve({ base64: toBase64(buffer), mime: mime.split(';')[0] ?? mime }));
    };
    recorder.start();
    setTimeout(() => {
      if (recorder.state !== 'inactive') recorder.stop();
    }, ms);
  });
}

/**
 * Decides which videos get sampled and runs at most one check at a time.
 * `consider` is safe to call repeatedly for the same video.
 */
export class VoiceSampler {
  private counter = 1;
  private counted = new Set<string>();
  private checked = new Set<string>();
  private pending = new Set<string>();
  private busy = false;
  private timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(
    private readonly ctx: PageContext,
    private readonly policy: VoicePolicy,
  ) {
    ctx.onCleanup(() => this.timers.forEach(clearTimeout));
  }

  get enabled(): boolean {
    return this.ctx.has('voiceDetection') && this.ctx.settings.audioEndpoint !== '';
  }

  /**
   * @param key      stable id for the video (video id, URL, or src)
   * @param current  returns true while this video is still the one on screen
   * @param onAi     called when the service says the audio is AI-generated
   */
  consider(video: HTMLVideoElement, key: string, current: () => boolean, onAi: () => void): void {
    if (!this.enabled || !key || this.checked.has(key)) return;
    const { policy } = this;
    if (policy.minDurationSec !== undefined) {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      if (duration <= policy.minDurationSec) return;
    }
    if (policy.requireSound && (video.muted || video.volume === 0)) return;

    if (!this.counted.has(key)) {
      this.counted.add(key);
      const selected = this.counter % policy.every === 1 % policy.every;
      this.counter++;
      if (!selected) {
        this.checked.add(key);
        return;
      }
    }
    if (this.busy || this.pending.has(key)) return;
    this.pending.add(key);

    const run = async () => {
      // Not ready yet: drop the reservation so a later scan can try again.
      if (this.busy || this.checked.has(key) || !current() || !video.isConnected || video.paused || video.ended) {
        this.pending.delete(key);
        return;
      }
      if (policy.minPlaybackSec !== undefined && video.currentTime < policy.minPlaybackSec) {
        const wait = Math.max(1000, (policy.minPlaybackSec - video.currentTime) * 1000);
        this.later(run, Math.min(wait, 15_000));
        return;
      }
      this.busy = true;
      this.checked.add(key);
      try {
        const clip = await captureAudio(video);
        if (!clip || !current()) return;
        const verdict = await send({ t: 'classify-audio', base64: clip.base64, mime: clip.mime });
        if (verdict && verdict.ok && verdict.prediction === 'ai' && (verdict.confidence ?? 0) >= VOICE.minConfidence && current()) {
          onAi();
        }
      } finally {
        this.busy = false;
        this.pending.delete(key);
      }
    };
    this.later(run, policy.delayMs ?? 0);
  }

  private later(fn: () => void | Promise<void>, ms: number): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      void fn();
    }, ms);
    this.timers.add(timer);
  }
}
