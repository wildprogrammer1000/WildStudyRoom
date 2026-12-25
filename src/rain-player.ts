import { loopPosition, prepareLoop, sounds, type Sound } from "./rain-loop";

const playbackKey = "wild-studyroom:rain-playback";
const volumeKey = "wild-studyroom:rain-volume";
type Status = "paused" | "loading" | "waiting" | "playing" | "error";
export type PlayerState = { selected?: Sound; status: Status; volume: number };

function readPlayback() {
  try {
    const data = JSON.parse(localStorage.getItem(playbackKey) ?? "null");
    const sound = sounds.find((item) => item.id === data?.id);
    const position: unknown = data?.position;
    if (sound && typeof position === "number" && Number.isFinite(position) && position >= 0) {
      return { sound, position, playing: data.playing === true };
    }
  } catch {
    // An invalid or inaccessible record must never start playback.
  }
}

function readVolume() {
  try {
    const value = localStorage.getItem(volumeKey);
    if (value && Number(value) >= 0 && Number(value) <= 100) return Number(value);
  } catch {
    // Storage is optional.
  }
  return 60;
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // In-memory playback still works when storage is unavailable.
  }
}

export function createRainPlayer(report: (state: PlayerState) => void) {
  const saved = readPlayback();
  let volume = readVolume();
  let selected = saved?.sound;
  let position = saved?.position ?? 0;
  let status: Status = "paused";
  let output: { context: AudioContext; level: GainNode } | undefined;
  let source: AudioBufferSourceNode | undefined;
  let startedAt = 0;
  let session: AbortController | undefined;

  function update(next: Status) {
    status = next;
    report({ selected, status, volume });
  }

  function save(playing: boolean) {
    if (!selected) return;
    // Context time stops when suspended and does not include network/decoding time.
    if (source) position = loopPosition(Math.max(0, source.context.currentTime - startedAt), source);
    write(playbackKey, JSON.stringify({ id: selected.id, position, playing }));
  }

  function checkpoint() {
    if (status === "playing") save(true);
  }

  function pause(remember: boolean) {
    if (remember) save(false);
    session?.abort();
    session = undefined;
    void output?.context.suspend().catch(() => {});
    update("paused");
  }

  async function play(sound: Sound, signal: AbortSignal) {
    try {
      if (!output) {
        const context = new AudioContext();
        const level = context.createGain();
        level.gain.value = volume / 100;
        level.connect(context.destination);
        output = { context, level };
      }
      const { context, level } = output;
      // Autoplay restrictions can leave resume() pending rather than rejecting.
      // Decode in parallel, but only show "playing" once the audio clock runs.
      const unlock = () => {
        if (context.state !== "running") void context.resume().catch(() => {});
      };
      const sync = () => {
        if (signal.aborted || !source) return;
        update(context.state === "running" ? "playing" : "waiting");
        save(true);
      };
      context.addEventListener("statechange", sync, { signal });
      for (const event of ["pointerup", "keydown", "click"]) {
        window.addEventListener(event, unlock, { signal, capture: true });
      }
      unlock();
      if (!source) {
        update("loading");
        const response = await fetch(`/sounds/rain-${sound.id}.mp3`, { signal });
        if (!response.ok) throw new Error("Rain unavailable");
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        if (signal.aborted) return;
        const node = context.createBufferSource();
        const loop = prepareLoop(buffer, sound);
        node.buffer = buffer;
        node.loop = true;
        node.loopStart = loop.loopStart;
        node.loopEnd = loop.loopEnd;
        node.connect(level);
        const offset = loopPosition(position, loop);
        startedAt = context.currentTime - offset;
        node.start(0, offset);
        source = node;
      }
      sync();
    } catch {
      if (signal.aborted) return;
      pause(true);
      update("error");
    }
  }

  function start(sound: Sound, automatic = false) {
    session?.abort();
    if (selected !== sound) {
      source?.stop();
      source = undefined;
      selected = sound;
      position = 0;
    }
    if (!automatic) save(true);
    session = new AbortController();
    const { signal } = session;
    // Only one tab should auto-play. An explicit play takes over from the old tab.
    if (navigator.locks) {
      let acquired = false;
      const options = automatic ? { ifAvailable: true } : { steal: true };
      void navigator.locks
        .request(playbackKey, options, (lock) => {
          if (signal.aborted) return;
          if (!lock) return pause(false);
          acquired = true;
          return new Promise<void>((resolve) => {
            signal.addEventListener("abort", () => resolve(), { once: true });
            if (automatic) void play(sound, signal);
          });
        })
        .catch(() => {
          if (signal.aborted) return;
          // Losing the lock stops this tab. If locking itself is unavailable, play locally.
          if (acquired) pause(false);
          else if (automatic) void play(sound, signal);
        });
      if (automatic) return;
    }
    // Manual starts must create/resume the context in the user's click handler.
    void play(sound, signal);
  }

  update("paused");
  // Wait for the mount to settle: a discarded Strict Mode effect must not claim the tab lock.
  let disposed = false;
  if (saved?.playing) {
    queueMicrotask(() => {
      if (!disposed && !session) start(saved.sound, true);
    });
  }
  // pagehide handles normal exits; periodic checkpoints cover interrupted mobile sessions.
  const interval = window.setInterval(checkpoint, 3000);
  window.addEventListener("pagehide", checkpoint);
  document.addEventListener("visibilitychange", checkpoint);
  return {
    toggle(sound: Sound) {
      if (selected === sound && session) pause(true);
      else start(sound);
    },
    adjust(value: number) {
      volume = value;
      if (output) output.level.gain.value = value / 100;
      write(volumeKey, String(value));
      update(status);
    },
    destroy() {
      disposed = true;
      checkpoint();
      window.clearInterval(interval);
      window.removeEventListener("pagehide", checkpoint);
      document.removeEventListener("visibilitychange", checkpoint);
      session?.abort();
      source?.stop();
      void output?.context.close();
    },
  };
}
