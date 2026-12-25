// Skip the fade-out, louder tail or silence at the end of each recording.
// Durations are seconds, independent of the device's playback sample rate.
export const sounds = [
  { id: "yard", name: "빗소리 1", trim: 0.16, overlap: 0.45 },
  { id: "awning", name: "빗소리 2", trim: 0.4, overlap: 0.32 },
  { id: "forest", name: "빗소리 3", trim: 0.17, overlap: 0.32 },
] as const;

export type Sound = (typeof sounds)[number];

export function prepareLoop(buffer: AudioBuffer, sound: Sound) {
  const end = buffer.length - Math.round(sound.trim * buffer.sampleRate);
  const fade = Math.round(sound.overlap * buffer.sampleRate);
  if (end < fade * 2) throw new Error("Recording too short to loop");

  // Equal-power overlap keeps independent rain textures from dipping at the seam.
  // The last frame now leads directly into the frame after the intro.
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < fade; i++) {
      const angle = (i / (fade - 1)) * Math.PI / 2;
      const tail = end - fade + i;
      samples[tail] = samples[tail] * Math.cos(angle) + samples[i] * Math.sin(angle);
    }
  }
  return { loopStart: fade / buffer.sampleRate, loopEnd: end / buffer.sampleRate };
}

// The intro plays only once. Every subsequent lap starts just after the crossfade.
export function loopPosition(seconds: number, { loopStart, loopEnd }: { loopStart: number; loopEnd: number }) {
  if (seconds < loopEnd) return seconds;
  return loopStart + ((seconds - loopEnd) % (loopEnd - loopStart));
}
