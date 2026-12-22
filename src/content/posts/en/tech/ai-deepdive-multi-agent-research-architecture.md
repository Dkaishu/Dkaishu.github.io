---
title: "Deep Dive: Anthropic's Multi-Agent Research System — Orchestration, Evaluation, and Cost Boundaries"
date: 2026-12-23
summary: "Anthropic built Research as a system where a lead agent orchestrates parallel subagents for retrieval. Its internal evaluation shows a 90.2% improvement over single-agent Opus 4, but multi-agent token consumption is roughly 15x that of ordinary chat. The core of the article is not adding more agents, but co-designing task decomposition, tool selection, parallel strategy, and cost constraints."
tags: ["Multi-Agent","Agent Orchestration","Prompt Engineering","MCP","AI Evaluation","Cost Optimization"]
sources:
  - title: "Anthropic Engineering & Research: Multi Agent Research System"
    url: "https://www.anthropic.com/research/multi-agent-research-system"
---

> **Source**: On June 13, 2025, the Anthropic Engineering & Research team published [*How we built our multi-agent research system*](https://www.anthropic.com/research/multi-agent-research-system) on Anthropic Research, reviewing the engineering trade-offs in multi-agent orchestration, tool invocation, prompting, and evaluation as Claude Research moved from prototype to production.

Anthropic's internal research evaluation shows that a multi-agent system with **Claude Opus 4** as the lead agent and **Claude Sonnet 4** as subagents outperforms single-agent Claude Opus 4 by **90.2%**. This result does not mean every task should move to multi-agent; rather, it indicates that open-ended, breadth-first information retrieval has a parallelizable reasoning-capacity gap.

The cost is equally clear. A typical agent task uses about **4x** the tokens of a chat interaction, while a multi-agent system uses about **15x**. The architecture of Research is therefore not about obtaining "free intelligence" through more model instances, but about trading a significantly larger reasoning and retrieval budget for broader search coverage, lower path dependence, and a higher probability of completing complex tasks.

## 1. Background and the Real Bottleneck

Research addresses open-ended questions whose steps cannot be fully planned in advance. User questions generate new leads during investigation, and the system must adjust direction, expand branches, or abandon low-value paths accordingly. Traditional linear pipelines rely on one-shot planning and sequential execution, which struggle with this dynamic, highly path-dependent exploration process.

Anthropic frames retrieval as a **compression process**: finding a small amount of decisive information from a vast corpus and tool space, then compressing it into a final answer. A single agent's context window, serial tool calls, and single exploration trajectory all limit the hypothesis space it can cover simultaneously. The value of multiple agents is that different instances can each hold independent context and explore different directions in parallel.

This judgment is supported by Anthropic's BrowseComp analysis. Anthropic states that three factors explain **95% of the performance variance** in that evaluation: token usage, number of tool calls, and model choice. Token usage alone explains **80% of the variance**. This means many failures on difficult retrieval tasks do not stem simply from an inability to reason, but from insufficient capacity for searching, reading, verifying, and integrating.

The article also draws an important distinction between quality and capacity: upgrading to Claude Sonnet 4 yields a larger performance gain than doubling the token budget of Claude Sonnet 3.7. Model capability still determines the effective output per token and per call; the role of multi-agent architecture is to let tasks beyond a single agent's capacity continue to scale through distributed context and parallel execution.

But parallelism is not a universal answer. Domains that require multiple agents to share the same context or that involve heavy immediate dependencies between tasks are not well suited to this pattern. The original article specifically notes that most coding tasks have less truly parallelizable work than research tasks, and that current LLM agents are not yet good at real-time coordination and delegation. The applicable targets are therefore high-value, heavily parallelizable tasks where the information volume may exceed a single context window and where multiple complex tools must be operated.

## 2. Core Methodology and Architecture Breakdown

Research uses a typical **orchestrator-worker** pattern. After receiving the user question, the lead agent first determines the research strategy, then creates multiple specialized subagents. The subagents use search and external tools in parallel to filter local information, and the lead agent finally synthesizes the results into an answer. The lead agent's job is not to perform all retrieval itself, but to define the problem space, divide boundaries, and control resource allocation.

The difference from static RAG lies in the retrieval process. Traditional RAG typically centers on the input query, retrieves a batch of similar text chunks, and then generates an answer. Research performs multi-step, adjustable search. The agent judges information quality based on results obtained, identifies gaps, revises subsequent queries, and continuously decides whether further retrieval is needed. Retrieval is no longer a fixed preprocessing step before generation, but part of the reasoning loop.

The initial difficulty was not that subagents could not search, but that coordination complexity grew rapidly. Early failures observed by Anthropic included creating **50 subagents** for a simple question, repeatedly searching for sources that did not exist, and subagents interfering with each other through excessive status updates. These phenomena show that agent count, runtime, and message traffic must all become explicitly controlled engineering variables.

### 1. Turn Delegation Descriptions into Executable Contracts

Instructions from the lead agent to subagents must include at least four types of information: **objective, output format, available tools or source guidance, and task boundaries**. A brief command such as "research the semiconductor shortage" makes it easy for subagents to misunderstand scope or duplicate work. The example in the original article is that one agent investigated the 2021 automotive chip crisis while two others repeatedly studied the 2025 supply chain, so the division of labor did not produce complementary coverage.

The key to delegation is therefore not splitting a large problem into more natural-language clauses, but defining each subtask as a work unit with clear boundaries, mergeable results, and low overlap with other tasks. For the lead agent, the correct planning artifact is not an abstract research plan, but a task contract that can be handed directly to a worker for execution and consumed by the final answer.

### 2. Encode Resource Tiers in Prompts

Anthropic does not let agents guess the scale of investment on their own; it writes resource tiers into prompts. Simple factual queries use **1 agent and 3–10 tool calls**; direct comparisons can use **2–4 subagents with 10–15 calls each**; only complex research may use **more than 10** subagents with clearly defined responsibilities.

The value of these rules is that they give the lead agent a budget prior. Models often struggle to judge reliably when they have "done enough" and tend to over-invest in simple questions. Explicit scale rules move complexity judgment forward to the orchestration stage, turning agent count and tool calls from implicit model behavior into an evaluable, tunable system policy.

### 3. Treat the Tool Interface as the Agent's Interaction Surface

The original article emphasizes that the agent-tool interface is as important as the human-computer interface. If the required context exists only in Slack, continuing to search the web will fail from the start. As MCP servers bring in more external capabilities, inconsistent tool descriptions will further amplify selection errors: models may encounter tools they have never seen and can only infer their purpose from text descriptions.

Anthropic gives agents explicit heuristics: first inspect all available tools, then match them to user intent; use web search for broad external exploration; prefer specialized tools over general ones when available. Each tool should have a clear, differentiated purpose description. The tool registry is not ancillary documentation, but a runtime control plane that affects task paths, cost, and success rates.

### 4. Use Thinking Processes to Support Planning and Adaptation

The lead agent uses **extended thinking** for task planning: identifying applicable tools, judging problem complexity, determining the number of subagents, and defining their roles. Subagents use **interleaved thinking** after receiving tool results to evaluate result quality, identify information gaps, and adjust the next query. The original article's test conclusion is that this mechanism improves instruction following, reasoning, and efficiency.

Search strategy is also explicitly constrained to "broad first, then narrow." Agents tend to submit overly long, overly specific queries at the start, resulting in very low recall. Anthropic uses prompts to require short, broad searches first, observing the information landscape before gradually converging. The point of this strategy is not to increase the number of calls, but to avoid locking down the search space too early.

### 5. Use Parallelism to Eliminate Waiting Chains in Research Tasks

Parallelism occurs at two levels. First, the lead agent launches **3–5 subagents** in parallel rather than dispatching them sequentially. Second, subagents themselves call **3 or more tools** in parallel. For complex queries, these two forms of parallelism reduce research time by up to **90%**, compressing work that might otherwise take hours into minutes.

The performance gain here essentially comes from shortening the critical path, not from reducing total work. The system still pays more in tokens and calls, but independent retrieval branches no longer wait in line. Whether this benefit is realized depends on the proportion of independent branches in the task dependency graph, not simply on the number of agents that can be launched.

## 3. Key Quantitative Results and Empirical Observations

The most valuable empirical result in the original article is the **90.2%** advantage of the multi-agent system over single-agent Opus 4 on the internal research evaluation. Its applicable scenario is breadth-first queries, such as finding all board members of companies in the Information Technology S&P 500. Multiple agents can assign list collection, company splitting, and source lookup to different subagents; a single agent is prone to slow sequential search.

At the same time, Anthropic does not generalize this result to all tasks. The metric comes from an internal research eval, and the article provides no information on sample size, question distribution, or statistical significance. In engineering terms, it should be treated as empirical validation of an architectural direction, not directly extrapolated as an expected gain for arbitrary business scenarios.

Another actionable data point comes from tool description optimization. Anthropic created a dedicated tool-testing agent that repeatedly attempts to use defective MCP tools and rewrites their descriptions to avoid failures. After dozens of tests, the improved descriptions reduced subsequent agents' task completion time by **40%**. This shows that the comprehensibility of tool semantics can translate directly into end-to-end efficiency, not merely improved documentation experience.

Taken together, these results suggest understanding performance levers by layer: model choice determines the capability ceiling per token; token and tool-call budgets determine the search space that can be covered; task decomposition and parallelization determine whether those budgets are used with low duplication and low waiting; and tool descriptions and prompts determine whether agents invest their budgets along the right paths.

## 4. Engineering Implications and Deployment Boundaries

First, the primary design object in a multi-agent project should be the **task dependency graph**, not the number of agents. Parallelization reduces the critical path only when subproblems are relatively independent during evidence collection and their results can be aggregated by an upper layer. For tasks with dense shared state and frequent required negotiation, additional agents may only add coordination noise and context cost.

Second, prompts in such systems carry part of the runtime policy responsibility. Complexity tiers, delegation templates, stopping conditions, tool selection order, and search convergence paths cannot rely solely on models forming them spontaneously. They should be versionable, replayable system configurations that can be validated through simulation, not one-off copy.

Third, evaluation must cover process quality, not just final answers. Anthropic uses Console simulations with real prompts and tools to observe agent behavior step by step, thereby discovering failure modes such as continuing after sufficient results are already available, overly verbose queries, and choosing the wrong tool. For production systems, task decomposition overlap rate, invalid tool calls, stopping timing, and tool selection correctness should all be core observability targets.

Fourth, cost thresholds must be made explicit at the product design stage. Multi-agent systems consume about **15x the tokens** of chat interactions, meaning they are better suited to workflows where errors are costly, manual research time is long, or results directly generate high business value. If a problem can be solved by a single retrieval, fixed RAG, or a small number of sequential calls, multi-agent is usually not economically justified.

Ultimately, Anthropic's retrospective conveys not the abstract conclusion of "letting models collaborate," but a stricter set of engineering principles: trade independent context for exploration breadth, use explicit orchestration to control coordination complexity, rely on tool semantics to ensure correct action, and use evaluation and cost constraints to determine system boundaries. Multi-agent is an architectural means of expanding the reasoning budget, not a shortcut that replaces task modeling and system governance.
