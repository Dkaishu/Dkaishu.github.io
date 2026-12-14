---
title: "深度解析：Cloudflare Infire 的 Rust 推理引擎与 Prefill/Decode 解耦实践"
date: 2026-12-15
summary: "Cloudflare 于 2026 年开源 Rust 推理引擎 Infire。其在 8×H200、Kimi K2.7 Code 高并发基准中，Prefill 吞吐最高较 SGLang 0.5.18 快约 44%，Decode 快约 14%。文章的核心价值在于揭示了以 PD 解耦、RDMA KV Cache 直传及严格兼容校验为中心的推理系统设计。"
tags: ["深度解析","LLM 推理","Rust","PD 解耦","KV Cache","RDMA"]
sources:
  - title: "Cloudflare Blog (AI): Open-sourcing Infire: Lessons from building an inference engine in Rust"
    url: "https://blog.cloudflare.com/open-sourcing-infire"
---

> **原文信息**：2026 年 12 月 11 日，Cloudflare 团队在 Cloudflare Blog 发表了 [*Open-sourcing Infire: Lessons from building an inference engine in Rust*](https://blog.cloudflare.com/open-sourcing-infire)，复盘其为提升 GPU 利用效率而自研并开源 Rust 推理引擎 Infire 的过程。

在以 **8×H200 GPU** 为节点、面向 Kimi K2.7 Code 的内部基准中，Infire 在较高并发下的 Prefill 吞吐最高比 SGLang 0.5.18 快约 **44%**，Decode 吞吐最高快约 **14%**。这一结果并不意味着通用推理引擎的绝对替代，而是说明模型、并行拓扑、内存布局与流量形态共同确定性能上限。

更值得关注的是 Cloudflare 对问题边界的界定。Infire 已落后一代，未覆盖其他主流引擎的最新模型和服务能力；它的主要价值是作为研究型参考实现，帮助团队掌握 batching、KV Cache、CUDA kernel 与跨 GPU 执行的底层约束，并为 Omni、Unweight 等后续优化提供系统认知。

## 一、背景与真实瓶颈

Cloudflare 启动 Infire 的直接背景是 AI 需求和 GPU 容量需求同步增长，而 GPU 成本始终高企。目标并非单纯降低单请求延迟，而是以更高的 **每 GPU 吞吐** 承载相同工作负载，从而在不牺牲延迟的前提下减少所需 GPU 数量。这是推理基础设施中典型的单位容量效率问题。

Cloudflare 并未把它视为单点 kernel 优化。Omni 面向模型调度与共置，Unweight 面向权重内存占用，Infire 则把优化对象推进到引擎本身。自研 Rust 引擎的动机在于取得对请求批处理、内存使用与 CUDA kernel 的直接控制，而不是仅在既有 serving 框架的配置空间内调参。

模型演进很快暴露出推理引擎的适配成本。早期的 Llama 3.1-8B 仅需单 GPU；Llama 4 Scout 则要求将权重与计算分布到多张 GPU，并协调设备间数据传输和执行。Cloudflare 曾为 Infire 实现这一能力，但 Workers AI 的 Llama 4 部署并未采用 Infire，原因是该模型已趋于过时，工程资源被转向更新模型。

Kimi K2.5 的支持进一步表明，“加载新权重”不是模型适配的完整定义。Llama 4 Scout 与 Kimi K2.5 都是 MoE，但前者每 token 选择一个 routed expert，后者选择多个 expert 并组合结果。注意力机制也不同：Kimi 使用 **Multi-head Latent Attention，MLA**，缓存的是紧凑 latent KV 向量和 positional key，而非每个 KV head 的完整 key/value 向量。这会直接改变 KV Cache 的布局与传输要求。

Kimi K2.7 Code 因与 K2.5 具有兼容推理架构，模型接入主要是权重加载问题；真正困难的是性能调优。Cloudflare 使用 AI agents 在代码修改和基准运行之间迭代，并在 Prefill 阶段通过交错请求改善 pipeline parallelism，使不同 GPU pipeline stage 能够并发工作。这里的关键不是代理自动写代码，而是以可重复 benchmark 为闭环约束优化方向。

## 二、核心方法论与架构拆解

Infire 对长上下文与高并发场景的核心设计，是将 Prefill 与 Decode 物理拆分。前者通常是 compute-bound，后者通常受 memory bandwidth 限制；若二者共享 GPU，重计算量的 Prefill 会阻塞 Decode，并使两类资源压力相互干扰。PD disaggregation 的目标是让两种阶段分别调优、独立扩缩容，必要时还可使用不同硬件。

Cloudflare 的生产经验为这一取舍提供了直接依据：Workers AI 将生产流量转向解耦服务后，p90 time per token 约下降 **3 倍**。这并不是 Infire 的孤立测量值，而是说明当流量中输入长度、输出长度及并发度发生变化时，将两阶段绑定在同一资源池中的代价可能显著高于引入网络传输的额外复杂度。

Infire 的解耦部署由三个独立服务构成：接收 OpenAI-compatible completion 请求的 `infire-server-router`、以 `--execution-mode=prefill` 运行的 Prefill server，以及 Decode server。路由器为请求生成 request ID，并在客户端未提供时补充 sampling seed，随后将请求同时转发至 Prefill 与 Decode 两端。

两类服务器各自使用一台 **8×H200** 机器，但并行拓扑不同：Prefill 为 `TP4 / PP2`，Decode 为 `TP8 / PP1`。这是根据阶段负载特征选择并行策略，而非在整条请求链路强行统一拓扑。路由器可部署在任意节点；Prefill 与 Decode 必须具有 RDMA 能力的网卡，并且应置于私有网络中，因为 Infire 的解耦机制没有应用层认证。

请求到达后，Prefill 端负责 tokenization、prompt 计算、填充 KV Cache，并采样第一个输出 token `y₀`。与此同时，Decode 端独立对同一输入进行 tokenization，以计算所需 Cache page 数量，并将目标端 KV Cache 的地址和布局信息发送给 Prefill。这种并行控制流避免 Decode 被动等待 Prefill 完整结束后才开始资源准备。

为实现 GPU 间直传，Infire 在启动时预分配 KV Cache page 的 GPU 内存并注册给 RDMA。它通过 Mooncake Transfer Engine 在网络上直接传输 Prefill GPU 内存到 Decode GPU 内存的 KV Cache，不经过 CPU 内存暂存。Cloudflare 为 C++ 编写的 Mooncake 提供了 Rust bindings，即 [`mooncake-rs`](https://docs.rs/mooncake-rs/)，且每个 Infire server process 都暴露 Mooncake 的 IP:port endpoint。

这一链路最重要的并非“把缓存传过去”，而是保证缓存语义正确。Prefill 在传输前会比对 prompt token 数量、按 token ID 顺序计算的 digest，并验证目标 KV Cache layout 兼容性。协议中的 layout 记录了 `architecture`、`cache_dtype`、每页 token 数、层数、行宽、page 大小，以及 tensor/pipeline parallel size。只有 prompt 对应的 Cache 可以传输，request ID 则将目的信息与 Prefill 请求关联起来。

传输成功后，Prefill 立即释放自身的 KV Cache page；Decode 先发出 `y₀`，再从 `y₁` 开始继续生成，结果通过 Router 流式回传客户端。若 Prefill 端迟迟没有收到 destination，它只保留完成的 Cache 最多 **300 秒**，随后释放页面。这一超时策略本质上是为分布式控制面异常设置显式资源回收边界。

## 三、关键量化结果与实证观察

Cloudflare 使用 Workers AI 的标准内部 benchmark，对不同部署方案、配置与硬件进行比较。Infire 的结果来自接近生产环境的隔离环境，目标模型为 Kimi K2.7 Code，节点规格为 **8×H200**，且结论聚焦较高并发水平。因此，这组数据应被理解为特定模型与部署拓扑下的工程测量，而不是跨模型、跨并发区间的普适排序。

在该条件下，Infire 的 Prefill TPS 最高较 SGLang 0.5.18 提升约 **44%**，Decode TPS 最高提升约 **14%**。由于 Prefill 更快，其 time to first token 也更低。两类收益的差距符合阶段属性：Prefill 的计算和流水并行空间更大，而 Decode 更受内存带宽约束，通常更难获得同等幅度的吞吐改善。

KV Cache 的网络移动量揭示了 PD 解耦的容量前提。对于 Kimi K2.7 Code，跨 8 张 H200 GPU 的 BF16 Cache，在 **8k prompt tokens** 时约为 4.50 GB，在 **256k tokens** 时约为 144 GB。若八条独立的 400 Gb/s InfiniBand 链路都被充分利用，对应理论传输时间分别为 **11.2 ms** 和 **360 ms**；实际耗时还会受其他因素影响。

Infire 的解耦模式仅支持 FP8 Cache，因此可将上述缓存体积与理想传输时间减半。这是一个明确的系统级取舍：FP8 不只是降低显存压力，也决定长上下文 Cache 迁移的网络成本是否可接受。与此同时，缓存格式、模型架构和并行度必须一致，意味着这种优化不能脱离严格的版本与布局治理。

## 四、工程启示与落地边界

第一，推理性能优化应从完整请求生命周期建模，而不能只盯住 kernel。模型路由、批处理、权重和 Cache 内存、并行拓扑、网络数据面以及 token 流式返回都可能成为瓶颈。Cloudflare 将 Omni、Unweight 与 Infire 分别投向调度、权重和执行引擎，反映的是按瓶颈分层治理，而非押注单一优化手段。

第二，PD 解耦适合阶段资源特征明显不同、并且网络基础设施足以承载 Cache 迁移的环境。其收益来自独立调优和独立扩缩容，但代价是引入 Router、双端 tokenization、请求关联、RDMA 注册、布局校验和失败回收。对于请求量较低、上下文较短或缺少 RDMA 私网条件的部署，额外控制复杂度未必能够被性能收益覆盖。

第三，KV Cache 传输协议必须将“数据地址”与“语义兼容性”同时建模。Infire 对 token count、token digest 和 Cache layout 的校验，避免了同一 request ID 下因 tokenizer、prompt、架构、精度或并行布局差异导致的静默错误。生产级分布式推理中，错误缓存比传输失败更危险，因为它可能在表面成功的请求中产生不可见的推理偏差。

第四，自研引擎的价值不必以全面替代现有系统衡量。Cloudflare 明确承认 Infire 在新模型支持和 serving 功能上落后一代，但其工程产出是对 GPU 与推理内部机制的掌握，以及可验证的参考实现。对于拥有稳定模型组合、明确硬件形态和持续容量压力的平台团队，这种垂直整合可以形成优化空间；对于需要广泛模型兼容性与成熟生态功能的团队，主流推理引擎仍可能是更低风险的基线。
