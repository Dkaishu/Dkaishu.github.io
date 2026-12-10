---
title: "Deep Dive: Lovable's Multi-Agent Generation and Result Selection Problem"
date: 2026-12-11
summary: "A Latent Space interview with Lovable co-founder and CTO Fabian Hedin raises a core challenge: when 100 coding agents all pass compilation, how should the system select a business-ready solution? The article places compilation checks, preview memory, user payment, and parallel Drafts into a single evaluation framework, revealing that the key to Vibe Coding lies not in generation but in result verification and selection."
tags: ["deep-dive","multi-agent","agent-evaluation","vibe-coding","software-engineering"]
sources:
  - title: "Latent Space: Inside Lovable: Engineering the $13B Vibe Coding Machine — A Latent Space × Syntax.fm Special"
    url: "https://latent.space/p/lovable"
---

> **Source**: On December 10, 2026, Latent.Space published [*Inside Lovable: Engineering the $13B Vibe Coding Machine — A Latent Space × Syntax.fm Special*](https://latent.space/p/lovable/), a joint interview with Syntax.fm featuring Lovable co-founder and CTO Fabian Hedin, discussing multi-agent systems, parallel exploration, and result evaluation in AI coding products.

The original article opens with a question grounded in engineering reality: feed the same task to **100 coding agents**, and you can immediately discard answers that fail to compile; but if **all 100 answers compile**, compilation success is no longer the decision criterion. At this point, the system faces not insufficient generation capability but the evaluation and selection problem that arises after an explosion of candidate solutions.

The Lovable case also shows that code-level correctness and product-level effectiveness operate on different time scales. TypeScript results can be checked immediately; whether a business will pay for the generated product requires a longer observation window. AI coding systems therefore cannot mistake "runnable" for "valuable," nor equate a single-turn model output with completed software delivery.

## 1. Background and the Real Bottleneck

The "$13B" in the original title is part of its narrative framing, but what truly merits attention in the interview is not the valuation symbol but a class of common system problems Lovable faces: when natural language becomes the entry point for application building, the marginal cost of generating candidate solutions drops, and the engineering bottleneck shifts from writing code to judging which code and which product path are worth keeping.

In traditional development workflows, candidate implementations are usually constrained by team size, development cycles, and code review capacity. The same requirement typically yields only a few implementation paths. Multi-agent systems break this constraint: they can have many agents attempt the same problem in parallel, or let users or the system pursue different directions simultaneously. The original article explicitly uses **100 agents** as an example, noting that a rising number of candidates quickly renders a single technical threshold ineffective.

Compilation is the most typical first-layer gate. It is fast, low-cost, and relatively unambiguous, suitable for eliminating candidates with syntax errors, type errors, or build failures. But a compiler only proves that code satisfies certain language and build rules; it cannot prove whether a page meets requirements, whether resource usage is reasonable, whether interactions are usable, let alone whether the product has real commercial value.

The original article concretizes this difference into two types of verification. The first is immediate technical verification, such as "running TypeScript"; the second is delayed business verification, such as "whether the customer actually pays." The two are not substitutes but signals at different levels. The former suits large-scale automated screening; the latter determines the final product direction but is inherently slower, scarcer, and harder to automate.

This is also the dividing line between Vibe Coding products and ordinary code completion tools. If a tool is only responsible for outputting code, its responsibility boundary can stop at generation quality; if a tool promises to help users build usable applications, it must bear quality constraints on preview environments, runtime resources, delivery paths, and user outcomes. The original article mentions that Lovable's first multi-agent system "made the product worse," which precisely shows that parallelization itself does not automatically yield better results.

## 2. Core Methodology and Architecture Breakdown

### 1. From "Generating One Answer" to "Managing a Set of Candidate Solutions"

The most important methodology in the original article is not a particular model or prompting technique but the recognition that the basic object of a multi-agent system should be a **set of candidate solutions**, not a single response. Facing the same problem, the system first obtains multiple candidates, then filters them layer by layer using evaluators with different costs and feedback latencies. This process resembles quality gates in software delivery, but the object of evaluation expands from a single commit to multiple parallel implementation directions.

The lowest-cost gate is deterministic checks that can be automated. The original article directly gives the example of "discarding all answers that fail to compile." The value of such a gate is not in selecting the best solution but in rapidly reducing the proportion of invalid candidates, preserving budget for more expensive verification downstream. It should be understood as an **elimination mechanism**, not a complete ranking mechanism.

When all candidates compile, the selection logic must introduce signals closer to product goals. The original article uses "whether the customer pays" as an example, clearly distinguishing technical feasibility from commercial effectiveness. This means the evaluation architecture must accommodate at least two chains: one for immediate engineering signals such as build, runtime, and resources; another for delayed outcome signals such as usage, retention, or payment. The original article does not disclose specific scoring functions, traffic allocation mechanisms, or attribution models, so it cannot be inferred that Lovable has adopted a unified automated ranking system.

### 2. What Is Forked Is Not Just the Agent but the Computing Environment

The topics listed in the original article include "Forking the computer along with the agent." This phrasing reveals an often-overlooked condition for agent parallelization: if multiple agents explore different implementations separately, what must be isolated is not only conversation context or code branches but also the computing environment on which execution depends.

In application generation scenarios, code state, dependencies, build artifacts, preview processes, and runtime resources are coupled. If multiple candidates share the same environment, they may cause dependency overwrites, state contamination, or confusion in preview results. Thus, "forking the computer along with the agent" can be understood as an infrastructure statement for parallel exploration: each candidate direction needs an execution boundary that can be independently verified, independently presented, and independently reclaimed.

The original article does not explain the specific virtualization, containerization, or sandbox implementation here, nor does it provide environment creation latency, isolation strength, or resource costs. Therefore, engineering-wise it should be understood as a design principle, not an endorsement of a specific technical implementation. For external teams, the key questions are whether candidate states are reproducible, whether executions are isolated from one another, and whether resources can be reclaimed after failure—not binding to a particular runtime solution upfront.

### 3. The Role of Drafts: Parallel Exploration, Not Unconstrained Forking

Another capability listed in the original article is [Drafts](https://lovable.dev/blog/introducing-drafts), whose goal is to "try several directions at once." This provides an important interface for productizing multi-agent systems: turning internal candidate generation into multiple directions that users can understand, compare, and continue editing, rather than throwing a large volume of raw model outputs directly at users.

Drafts addresses the irreversibility problem in the exploration phase. Application building requirements usually carry many implicit preferences, such as information architecture, visual direction, interaction pacing, or feature priorities. Making continuous modifications along a single path too early can turn subsequent exploration into expensive rework. Keeping multiple Drafts is equivalent to codifying "compare directions first, then implement in depth" into the interaction flow.

But Drafts does not mean the more candidates the better. The original article does not give default parallelism, user selection rates, or Draft storage and reclamation data, so no conclusion can be drawn about its efficiency. What is certain is that more candidates simultaneously increase preview computation, state management, user comparison cost, and result selection difficulty. Parallel mechanisms must have clear creation conditions and convergence mechanisms; otherwise, they transfer model uncertainty to users.

### 4. Performance Optimization Enters the Core Path of Agent Products

The original article provides a concrete engineering anecdote: one of the problems the team could immediately test was how much memory each preview uses. One engineer proposed rewriting Vite in Rust; Fabian Hedin's initial reaction was to open the Vite source code and ask for a pause, but **a week later**, the engineer had completed a working version. The related project is called [Orange Juice](https://lovable.dev/blog/faster-previews-oj).

The value of this story is not in the "Rust rewrite" itself but in what it exposes about the resource structure of AI application generation systems. When every candidate needs a preview, preview is no longer an auxiliary feature of the development experience but the unit cost of multi-agent parallelism. If the memory footprint of a single preview cannot be controlled, the number of candidates that can run simultaneously, overall system stability, and unit generation cost will all be constrained.

The original article does not provide memory data for Orange Juice relative to Vite, performance improvement ratios, or production deployment scope, so it cannot be claimed that the rewrite has delivered specific numerical gains. What can be confirmed from the original article is only that Lovable treated "memory usage per preview" as an immediately measurable problem, and a working version was completed within a week. This practice of bringing resource metrics forward into the product iteration process is more transferable than the language choice itself.

## 3. Key Quantitative Results and Empirical Observations

The original article contains limited quantitative information that can be precisely confirmed, but its boundaries are worth preserving. First, the interview uses **100 coding agents** handling the same problem as an example of the selection challenge; second, the Orange Juice prototype went from proposal to a working version in **one week**; third, the original page lists the content duration as **36 minutes**. Beyond these, the main text provides no model counts, concurrency scale, pass rates, absolute memory values, build latencies, or commercial conversion rates.

Therefore, "100 agents" must not be misread as Lovable's publicly disclosed normal production concurrency configuration, nor should "a working version completed in a week" be extrapolated to mean the Vite rewrite project has completed a production-grade replacement. The former is the core problem posed by the interview setup; the latter is a case of the team rapidly validating an engineering hypothesis. Strictly maintaining this distinction is a prerequisite for avoiding packaging narrative statements as benchmark tests when reading AI engineering interviews.

The original article also provides a qualitative but important empirical observation: Lovable's first multi-agent system made the product worse. This shows that multi-agent failure modes are not limited to models writing incorrect code; they also include candidate dispersion, degraded decision quality, increased system interaction complexity, or rising resource costs. Although the original article does not disclose specific causes or data, this negative result is sufficient to refute the simple assumption that "increasing the number of agents necessarily improves the product."

Another confirmable observation is that the final evaluation of an application can extend to user payment. It does not provide specific payment conversion data, but it defines a hierarchy of metrics: compilation success suits immediate judgment, while payment occurs more slowly but is closer to business outcomes. For evaluation systems, this means one cannot optimize only the easiest-to-measure proxy metrics; otherwise, the system may stably produce candidates that are "technically valid but product-wise ineffective."

## 4. Engineering Implications and Implementation Boundaries

First, teams should design agent systems as **layered verification pipelines**. The front layer uses compilation, building, or other low-cost automated checks, with the goal of quickly eliminating obvious failures; verification closer to user value should be placed in later layers because it is more expensive, slower to provide feedback, and noisy. The key is not to use a single metric for unified adjudication but to recognize that different metrics answer different questions.

Second, parallel generation must be designed in pairs with isolated execution. The original article's "fork computer" reminds engineering teams that code branches alone are insufficient to guarantee that parallel candidates are comparable. Preview environments, dependency states, runtime resources, and result presentation all need clear boundaries. Without isolation and reclamation strategies, increasing the number of agents is likely to first amplify infrastructure costs and state complexity.

Third, preview resources should become product-level metrics. Lovable's entry point of memory usage per preview shows that in the "generate—execute—present" loop, the runtime environment is already a core capability. Teams need not replicate the path of rewriting Vite in Rust, but they should establish visibility into the resource consumption of a single execution unit before large-scale parallelism. Without a resource baseline, candidate generation scale cannot expand stably.

Fourth, restraint must be maintained regarding the applicable boundaries of multi-agent systems. The original article already provides a counterexample: an early multi-agent system made the product worse. Multi-agent approaches are better suited to tasks where multiple reasonable paths exist, parallel verification is possible, and users or the system can effectively converge; for scenarios with highly deterministic requirements, very high verification costs, or users unable to compare multiple solutions, additional forking may only add noise.

Finally, compilation success is not the endpoint of application delivery but the lowest-level entry ticket. The value of the original article lies precisely in turning this common sense into an architectural problem: when generation becomes nearly cheap, what is truly scarce is trustworthy verification, controllable execution environments, and selection mechanisms that connect technical signals with real user outcomes. Lovable's case has not yet disclosed complete implementation details, but it accurately identifies the hardest and most unavoidable engineering proposition for the next stage of AI coding systems.
