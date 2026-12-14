---
title: "Deep Dive: Cloudflare Infire's Rust Inference Engine and Prefill/Decode Disaggregation in Practice"
date: 2026-12-15
summary: "Cloudflare open-sourced Infire, a Rust inference engine, in 2026. In an 8×H200, Kimi K2.7 Code high-concurrency benchmark, Prefill throughput was up to ~44% faster than SGLang 0.5.18 and Decode up to ~14% faster. The article's core value lies in its system design centered on PD disaggregation, direct RDMA KV Cache transfer, and strict compatibility validation."
tags: ["deep-dive","LLM inference","Rust","PD disaggregation","KV Cache","RDMA"]
sources:
  - title: "Cloudflare Blog (AI): Open-sourcing Infire: Lessons from building an inference engine in Rust"
    url: "https://blog.cloudflare.com/open-sourcing-infire"
---

> **Source**: On December 11, 2026, the Cloudflare team published [*Open-sourcing Infire: Lessons from building an inference engine in Rust*](https://blog.cloudflare.com/open-sourcing-infire) on the Cloudflare Blog, reviewing its development of the open-source Rust inference engine Infire to improve GPU utilization.

In an internal benchmark using **8×H200 GPU** nodes and targeting Kimi K2.7 Code, Infire achieved Prefill throughput up to about **44%** higher than SGLang 0.5.18 at higher concurrency, and Decode throughput up to about **14%** higher. This result does not imply that Infire is an absolute replacement for general-purpose inference engines; rather, it shows that the model, parallel topology, memory layout, and traffic pattern jointly determine the performance ceiling.

More notable is how Cloudflare defines the problem boundary. Infire is already one generation behind and does not cover the latest model and serving capabilities of other mainstream engines. Its main value is as a research-oriented reference implementation that helps the team understand the low-level constraints of batching, KV Cache, CUDA kernels, and cross-GPU execution, and provides system-level insight for subsequent optimizations such as Omni and Unweight.

## 1. Background and Real Bottlenecks

The direct motivation for Infire was the simultaneous growth of AI demand and GPU capacity requirements, while GPU costs remain persistently high. The goal was not simply to reduce single-request latency, but to carry the same workload with higher **throughput per GPU**, thereby reducing the number of GPUs required without sacrificing latency. This is a classic unit-capacity efficiency problem in inference infrastructure.

Cloudflare did not treat this as a single-point kernel optimization. Omni targets model scheduling and colocation, Unweight targets weight memory footprint, and Infire pushes the optimization target into the engine itself. The motivation for building a Rust engine in-house was to gain direct control over request batching, memory usage, and CUDA kernels, rather than merely tuning configuration parameters within the configuration space of an existing serving framework.

Rapid model evolution quickly exposed the adaptation cost of inference engines. Early Llama 3.1-8B required only a single GPU; Llama 4 Scout required distributing weights and computation across multiple GPUs and coordinating inter-device data transfer and execution. Cloudflare implemented this capability for Infire, but the Workers AI Llama 4 deployment did not use Infire because the model was already becoming outdated and engineering resources were redirected to newer models.

Support for Kimi K2.5 further showed that "loading new weights" is not a complete definition of model adaptation. Llama 4 Scout and Kimi K2.5 are both MoE models, but the former selects one routed expert per token, while the latter selects multiple experts and combines their results. The attention mechanism also differs: Kimi uses **Multi-head Latent Attention, MLA**, which caches compact latent KV vectors and positional keys rather than full key/value vectors for each KV head. This directly changes KV Cache layout and transfer requirements.

Because Kimi K2.7 Code has an inference architecture compatible with K2.5, model integration was mainly a matter of loading weights; the real difficulty was performance tuning. Cloudflare used AI agents to iterate between code changes and benchmark runs, and during Prefill it interleaved requests to improve pipeline parallelism so that different GPU pipeline stages could work concurrently. The key here is not that an agent automatically writes code, but that repeatable benchmarks constrain the optimization direction in a closed loop.

## 2. Core Methodology and Architecture Breakdown

Infire's core design for long-context and high-concurrency scenarios is to physically separate Prefill and Decode. The former is typically compute-bound, while the latter is typically limited by memory bandwidth; if both share GPUs, compute-heavy Prefill blocks Decode and causes the two types of resource pressure to interfere with each other. The goal of PD disaggregation is to let the two stages be tuned separately and scaled independently, and, when necessary, to use different hardware.

Cloudflare's production experience provides direct evidence for this trade-off: after Workers AI shifted production traffic to a disaggregated service, p90 time per token dropped by about **3×**. This is not an isolated measurement of Infire; rather, it shows that when input length, output length, and concurrency vary across traffic, binding the two stages to the same resource pool can cost significantly more than the added complexity of network transfer.

Infire's disaggregated deployment consists of three independent services: `infire-server-router`, which receives OpenAI-compatible completion requests; a Prefill server running with `--execution-mode=prefill`; and a Decode server. The router generates a request ID for each request and supplies a sampling seed if the client does not provide one, then forwards the request to both Prefill and Decode.

The two server types each use one **8×H200** machine, but with different parallel topologies: Prefill uses `TP4 / PP2`, while Decode uses `TP8 / PP1`. This is a choice of parallel strategy based on stage load characteristics rather than forcing a single topology across the entire request path. The router can be deployed on any node; Prefill and Decode must have RDMA-capable NICs and should be placed in a private network, because Infire's disaggregation mechanism has no application-layer authentication.

When a request arrives, the Prefill side handles tokenization, prompt computation, KV Cache population, and sampling of the first output token `y₀`. Meanwhile, the Decode side independently tokenizes the same input to compute the required number of Cache pages and sends the destination KV Cache address and layout information to Prefill. This parallel control flow avoids having Decode passively wait for Prefill to finish before beginning resource preparation.

To enable direct GPU-to-GPU transfer, Infire preallocates GPU memory for KV Cache pages at startup and registers it with RDMA. It uses the Mooncake Transfer Engine to transfer KV Cache directly from Prefill GPU memory to Decode GPU memory over the network, without staging through CPU memory. Cloudflare provides Rust bindings for the C++ Mooncake implementation, namely [`mooncake-rs`](https://docs.rs/mooncake-rs/), and each Infire server process exposes a Mooncake IP:port endpoint.

The most important part of this path is not "moving the cache across," but ensuring cache semantic correctness. Before transfer, Prefill compares the prompt token count, computes a digest over token IDs in order, and verifies destination KV Cache layout compatibility. The layout in the protocol records `architecture`, `cache_dtype`, tokens per page, number of layers, row width, page size, and tensor/pipeline parallel size. Only Cache corresponding to the prompt may be transferred, and the request ID associates destination information with the Prefill request.

After a successful transfer, Prefill immediately releases its own KV Cache pages; Decode first emits `y₀`, then continues generation from `y₁`, with results streamed back to the client through the Router. If Prefill does not receive a destination in time, it retains the completed Cache for at most **300 seconds** before releasing the pages. This timeout policy is essentially an explicit resource-reclamation boundary for distributed control-plane failures.

## 3. Key Quantitative Results and Empirical Observations

Cloudflare used Workers AI's standard internal benchmark to compare different deployment schemes, configurations, and hardware. Infire's results come from an isolated environment close to production, targeting Kimi K2.7 Code on **8×H200** nodes, and the conclusions focus on higher concurrency levels. These data should therefore be understood as engineering measurements under a specific model and deployment topology, not as a universal ranking across models and concurrency ranges.

Under these conditions, Infire's Prefill TPS was up to about **44%** higher than SGLang 0.5.18, and Decode TPS up to about **14%** higher. Because Prefill is faster, its time to first token is also lower. The gap between the two gains is consistent with stage characteristics: Prefill has more room for computation and pipeline parallelism, while Decode is more constrained by memory bandwidth and is generally harder to improve by a comparable margin.

The volume of KV Cache moved over the network reveals the capacity prerequisite for PD disaggregation. For Kimi K2.7 Code, BF16 Cache across 8 H200 GPUs is about 4.50 GB at **8k prompt tokens** and about 144 GB at **256k tokens**. If eight independent 400 Gb/s InfiniBand links were fully utilized, the corresponding theoretical transfer times would be **11.2 ms** and **360 ms**, respectively; actual time would also be affected by other factors.

Infire's disaggregated mode supports only FP8 Cache, which halves the above cache volumes and ideal transfer times. This is an explicit system-level trade-off: FP8 not only reduces memory pressure but also determines whether the network cost of long-context Cache migration is acceptable. At the same time, cache format, model architecture, and parallelism must match, meaning this optimization cannot be separated from strict version and layout governance.

## 4. Engineering Implications and Deployment Boundaries

First, inference performance optimization should model the full request lifecycle rather than focusing only on kernels. Model routing, batching, weight and Cache memory, parallel topology, the network data plane, and token streaming can all become bottlenecks. Cloudflare's allocation of Omni, Unweight, and Infire to scheduling, weights, and the execution engine respectively reflects layered treatment by bottleneck rather than a bet on a single optimization technique.

Second, PD disaggregation is suitable for environments where the two stages have clearly different resource characteristics and the network infrastructure can carry Cache migration. Its benefits come from independent tuning and independent scaling, but the cost is introducing a Router, dual-side tokenization, request association, RDMA registration, layout validation, and failure reclamation. For deployments with low request volume, short contexts, or no RDMA private-network conditions, the additional control complexity may not be offset by performance gains.

Third, a KV Cache transfer protocol must model both "data address" and "semantic compatibility." Infire's validation of token count, token digest, and Cache layout prevents silent errors under the same request ID caused by differences in tokenizer, prompt, architecture, precision, or parallel layout. In production distributed inference, a wrong cache is more dangerous than a failed transfer, because it can produce invisible inference bias in a request that appears to succeed.

Fourth, the value of a self-built engine need not be measured by full replacement of existing systems. Cloudflare explicitly acknowledges that Infire is one generation behind in new model support and serving features, but its engineering output is mastery of GPU and inference internals, along with a verifiable reference implementation. For platform teams with a stable model portfolio, a defined hardware form factor, and sustained capacity pressure, this kind of vertical integration can create optimization headroom; for teams that need broad model compatibility and mature ecosystem features, mainstream inference engines may remain the lower-risk baseline.
