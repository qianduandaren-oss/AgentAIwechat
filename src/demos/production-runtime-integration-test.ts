import type { LLMProvider, LLMRequest, MockRawLLMResponse } from "../llm/types.js";
import type { RuntimeConfig } from "../config/runtime-config.js";
import { ProductionAgentRuntime } from "../runtime/production-runtime.js";
import { ToolRegistry } from "../tools/registry.js";
import type { ToolPermissionRule } from "../security/tool-permission.js";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Integration check failed: ${message}`);
}

function config(overrides: Partial<RuntimeConfig["agent"]> = {}, timeoutMs = 100): RuntimeConfig {
  return {
    environment: "test",
    llm: {
      provider: "mock",
      model: "mock-model",
      timeoutMs,
      maxRetries: 1
    },
    agent: {
      maxSteps: 4,
      maxModelCalls: 6,
      maxTokens: 50_000,
      maxCostUsd: 1,
      ...overrides
    }
  };
}

class SequenceProvider implements LLMProvider {
  private index = 0;
  readonly requests: LLMRequest[] = [];

  constructor(private readonly responses: MockRawLLMResponse[]) {}

  async generate(request: LLMRequest): Promise<unknown> {
    this.requests.push(request);
    const response = this.responses[Math.min(this.index, this.responses.length - 1)];
    this.index += 1;
    return response;
  }
}

class SlowProvider implements LLMProvider {
  async generate(_request: LLMRequest): Promise<unknown> {
    await new Promise(resolve => setTimeout(resolve, 200));
    return { output: [{ type: "text", text: "too late" }] } satisfies MockRawLLMResponse;
  }
}

const ECHO_PERMISSION_RULES: ToolPermissionRule[] = [
  {
    toolName: "echo",
    riskLevel: "low",
    sideEffect: "none",
    requiresApproval: false
  }
];

function createRegistry(onEcho?: () => void): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(
    {
      name: "echo",
      description: "Echo a value for runtime integration checks",
      inputSchema: {
        type: "object",
        properties: { value: { type: "string" } },
        required: ["value"]
      }
    },
    async args => {
      onEcho?.();
      return { value: args.value };
    }
  );
  return registry;
}

async function checkCompletedRun() {
  const provider = new SequenceProvider([
    { output: [{ type: "text", text: "runtime ok" }] }
  ]);
  const runtime = new ProductionAgentRuntime(provider, createRegistry(), {
    runtimeConfig: config(),
    permissionRules: ECHO_PERMISSION_RULES
  });

  const result = await runtime.runStructured("say hello");
  assert(result.status === "completed", "successful runtime should complete");
  assert(result.stopReason === "completed", "successful runtime should use completed stop reason");
  assert(result.result.text === "runtime ok", "successful runtime should preserve final text");
}

async function checkBudgetStop() {
  const provider = new SequenceProvider([
    {
      output: [
        { type: "tool_call", id: "call-1", name: "echo", arguments: { value: "first" } }
      ]
    },
    { output: [{ type: "text", text: "second model call" }] }
  ]);
  const runtime = new ProductionAgentRuntime(provider, createRegistry(), {
    runtimeConfig: config({ maxSteps: 1, maxModelCalls: 1 }),
    permissionRules: ECHO_PERMISSION_RULES
  });

  const result = await runtime.runStructured("use echo then answer");
  assert(result.status !== "completed", "model-call budget should stop the run");
  assert(result.stopReason === "budget_exceeded", `expected budget_exceeded, got ${result.stopReason}`);
}

async function checkTimeoutStop() {
  const runtime = new ProductionAgentRuntime(new SlowProvider(), createRegistry(), {
    runtimeConfig: config({}, 100),
    permissionRules: ECHO_PERMISSION_RULES
  });

  const result = await runtime.runStructured("wait too long");
  assert(result.status !== "completed", "timeout should stop the run");
  assert(result.stopReason === "deadline_exceeded", `expected deadline_exceeded, got ${result.stopReason}`);
}

async function checkClosingMode() {
  let echoCalls = 0;
  const provider = new SequenceProvider([
    {
      output: [
        { type: "tool_call", id: "call-1", name: "echo", arguments: { value: "known observation" } }
      ]
    },
    {
      output: [
        { type: "tool_call", id: "call-2", name: "echo", arguments: { value: "should not run" } }
      ]
    },
    { output: [{ type: "text", text: "final answer from existing observation" }] }
  ]);
  const runtime = new ProductionAgentRuntime(provider, createRegistry(() => { echoCalls += 1; }), {
    runtimeConfig: config({ maxSteps: 3, maxModelCalls: 3 }),
    permissionRules: ECHO_PERMISSION_RULES,
    budgetWarningThreshold: 0.6
  });

  const result = await runtime.runStructured("use existing observations when budget gets tight");
  assert(result.status === "completed", "closing mode should return a completed result");
  assert(result.result.text === "final answer from existing observation", "closing mode should preserve final text");
  assert(echoCalls === 1, `closing mode must not execute new tool calls; got ${echoCalls}`);
  assert(provider.requests.length === 3, "closing mode should make exactly one final model call");
  const closingRequest = provider.requests[2];
  assert(closingRequest.task === "agent_finalize", "final call should use agent_finalize task");
  assert((closingRequest.tools?.length ?? -1) === 0, "final call must disable tools");
  assert(
    closingRequest.messages.some(message => message.role === "tool" && message.content.includes("known observation")),
    "final call should keep earlier tool observations"
  );
}

await checkCompletedRun();
await checkBudgetStop();
await checkTimeoutStop();
await checkClosingMode();

// Keep the historical runtime checks, then execute the Day 115 evidence regressions.
await import("./day115-e2e-test.js");

// Native Node IPC harness lives in scripts; keep the TypeScript project free of new ambient Node declarations.
const crashHarnessPath: string = "../../scripts/day117-process-crash-test.mjs";
const { runCrashMatrix } = await import(crashHarnessPath) as { runCrashMatrix: () => Promise<void> };
await runCrashMatrix();

console.log("Production runtime integration checks passed");
