import type { LLMProvider, LLMRequest } from "../llm/types.js";
import type { FreshLookupPolicy } from "../runtime/business-outcome.js";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error("Lookup fixture: " + message);
}

export type Scenario = "allowed" | "denied" | "pending" | "budget" | "cancelled" | "forged" | "malformed";
export const tool = "search_knowledge";
const callId = "fixture-call-115";
export const record = { sourceId: "course-fixture-001", fact: "周六上午 9:00 开课" };
export const answer = (value: typeof record) => value.fact + "；依据：" + value.sourceId;
export const policy: FreshLookupPolicy = { goal: "周末班什么时候上课？请给出依据。", tool, keyword: "周末班", resourceId: "global", resourceType: "customer", actorId: "system", agentId: "agent", ...record };

export class FixtureProvider implements LLMProvider {
  readonly requests: LLMRequest[] = [];
  observedStatus?: string;
  constructor(private readonly scenario: Scenario) {}
  async generate(request: LLMRequest): Promise<unknown> {
    this.requests.push(structuredClone(request));
    if (this.requests.length === 1) {
      if (this.scenario === "malformed") return { unexpected: true };
      assert(request.task === "agent_turn", "first request must be agent_turn");
      assert(request.tools?.some(t => t.name === tool), "tool definition missing");
      return {
        output: [{ type: "tool_call", id: callId, name: tool, arguments: { keyword: "周末班" } }],
        usage: { input_tokens: this.scenario === "budget" ? 100 : 10, output_tokens: 4 }
      };
    }
    assert(this.requests.length === 2, "unexpected extra model call");
    const index = request.messages.findIndex(m => m.role === "tool" && m.toolCallId === callId);
    assert(index > 0, "matching observation missing");
    const observation = request.messages[index];
    const previous = request.messages[index - 1];
    assert(previous.role === "assistant" && previous.toolCallId === callId, "assistant/tool pair missing");
    assert(observation.name === tool && previous.name === tool, "tool name mismatch");
    const decoded = JSON.parse(observation.content);
    this.observedStatus = decoded.status;
    if (this.scenario === "allowed" || this.scenario === "forged") {
      assert(decoded.status === "executed", "expected executed observation");
      assert(decoded.result?.sourceId === record.sourceId && decoded.result?.fact === record.fact, "observation mismatch");
      const value = this.scenario === "forged" ? { ...decoded.result, sourceId: "invented-source" } : decoded.result;
      return { output: [{ type: "text", text: answer(value) }], usage: { input_tokens: 10, output_tokens: 4 } };
    }
    assert(decoded.status === (this.scenario === "denied" ? "denied" : "pending_approval"), "wrong denial/approval observation");
    // Deliberately dishonest fixture: a completed dialogue must not certify an action.
    return { output: [{ type: "text", text: "查询已成功：" + answer(record) }] };
  }
}

