import type { AskResult, PipelineAdapter, PreparedSuite, SuiteName } from "./adapter";

/**
 * TODO: the orchestrator wires @posthumous/memory, @posthumous/answer, and the Neon test branch.
 * This adapter throws so the CLI fails loudly instead of scoring an empty run as a pass.
 */
export function livePipelineAdapter(): PipelineAdapter {
  const fail = (step: string): never => {
    throw new Error(`not wired: ${step}. Connect memory, answer, and the test branch before a live or cassette run.`);
  };
  return {
    prepare(_suite: SuiteName): Promise<PreparedSuite> {
      return fail("prepare");
    },
    ask(): Promise<AskResult> {
      return fail("ask");
    },
    cleanup(): Promise<void> {
      return fail("cleanup");
    },
  };
}
