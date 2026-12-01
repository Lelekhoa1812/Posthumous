/**
 * Scores one clip against reference audio of the same person.
 * The package does not ship a model. The bench, or a later adapter, supplies one.
 * `similarity` is cosine in that model's space. 1 is the same embedding.
 * `clip` and `reference` are the audio bytes the caller stored (the synthesiser mime for probes).
 */
export interface SpeakerVerifier {
  similarity(reference: readonly Uint8Array[], clip: Uint8Array): Promise<number>;
}

/**
 * SpeechBrain ECAPA-TDNN `verify_batch` default (cosine 0.25 means "same speaker" on VoxCeleb).
 * This is a mismatch floor, not a likeness mark. A clone can clear 0.25 and still sound wrong.
 * The Borman bench proposes stricter per-provider cuts. One subject is not enough to replace this floor.
 */
export const SPEAKER_SIMILARITY_FLOOR = 0.25;
