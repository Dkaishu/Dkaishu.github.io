---
title: "深度解析：Cloudflare Infire 的 Rust 推理引擎與 Prefill/Decode 解耦實踐"
date: 2026-12-15
summary: "Cloudflare 於 2026 年開源 Rust 推理引擎 Infire。其在 8×H200、Kimi K2.7 Code 高併發基準中，Prefill 吞吐最高較 SGLang 0.5.18 快約 44%，Decode 快約 14%。文章的核心價值在於揭示了以 PD 解耦、RDMA KV Cache 直傳及嚴格兼容校驗為中心的推理系統設計。"
tags: ["深度解析","LLM 推理","Rust","PD 解耦","KV Cache","RDMA"]
sources:
  - title: "Cloudflare Blog (AI): Open-sourcing Infire: Lessons from building an inference engine in Rust"
    url: "https://blog.cloudflare.com/open-sourcing-infire"
---

> **原文資訊**：2026 年 12 月 11 日，Cloudflare 團隊在 Cloudflare Blog 發表了 [*Open-sourcing Infire: Lessons from building an inference engine in Rust*](https://blog.cloudflare.com/open-sourcing-infire)，復盤其為提升 GPU 利用效率而自研並開源 Rust 推理引擎 Infire 的過程。

在以 **8×H200 GPU** 為節點、面向 Kimi K2.7 Code 的內部基準中，Infire 在較高併發下的 Prefill 吞吐最高比 SGLang 0.5.18 快約 **44%**，Decode 吞吐最高快約 **14%**。這一結果並不意味著通用推理引擎的絕對替代，而是說明模型、並行拓撲、記憶體佈局與流量形態共同確定性能上限。

更值得關注的是 Cloudflare 對問題邊界的界定。Infire 已落後一代，未覆蓋其他主流引擎的最新模型和服務能力；它的主要價值是作為研究型參考實現，幫助團隊掌握 batching、KV Cache、CUDA kernel 與跨 GPU 執行的底層約束，併為 Omni、Unweight 等後續優化提供系統認知。

## 一、背景與真實瓶頸

Cloudflare 啟動 Infire 的直接背景是 AI 需求和 GPU 容量需求同步增長，而 GPU 成本始終高企。目標並非單純降低單請求延遲，而是以更高的 **每 GPU 吞吐** 承載相同工作負載，從而在不犧牲延遲的前提下減少所需 GPU 數量。這是推理基礎設施中典型的單位容量效率問題。

Cloudflare 並未把它視為單點 kernel 優化。Omni 面向模型調度與共置，Unweight 面向權重記憶體佔用，Infire 則把優化對象推進到引擎本身。自研 Rust 引擎的動機在於取得對請求批處理、記憶體使用與 CUDA kernel 的直接控制，而不是僅在既有 serving 框架的配置空間內調參。

模型演進很快暴露出推理引擎的適配成本。早期的 Llama 3.1-8B 僅需單 GPU；Llama 4 Scout 則要求將權重與計算分佈到多張 GPU，並協調設備間數據傳輸和執行。Cloudflare 曾為 Infire 實現這一能力，但 Workers AI 的 Llama 4 部署並未採用 Infire，原因是該模型已趨於過時，工程資源被轉向更新模型。

Kimi K2.5 的支持進一步表明，“加載新權重”不是模型適配的完整定義。Llama 4 Scout 與 Kimi K2.5 都是 MoE，但前者每 token 選擇一個 routed expert，後者選擇多個 expert 並組合結果。注意力機制也不同：Kimi 使用 **Multi-head Latent Attention，MLA**，快取的是緊湊 latent KV 向量和 positional key，而非每個 KV head 的完整 key/value 向量。這會直接改變 KV Cache 的佈局與傳輸要求。

Kimi K2.7 Code 因與 K2.5 具有兼容推理架構，模型接入主要是權重加載問題；真正困難的是性能調優。Cloudflare 使用 AI agents 在代碼修改和基準運行之間迭代，並在 Prefill 階段通過交錯請求改善 pipeline parallelism，使不同 GPU pipeline stage 能夠併發工作。這裡的關鍵不是代理自動寫代碼，而是以可重複 benchmark 為閉環約束優化方向。

## 二、核心方法論與架構拆解

Infire 對長上下文與高併發場景的核心設計，是將 Prefill 與 Decode 物理拆分。前者通常是 compute-bound，後者通常受 memory bandwidth 限制；若二者共享 GPU，重計算量的 Prefill 會阻塞 Decode，並使兩類資源壓力相互干擾。PD disaggregation 的目標是讓兩種階段分別調優、獨立擴縮容，必要時還可使用不同硬件。

Cloudflare 的生產經驗為這一取捨提供了直接依據：Workers AI 將生產流量轉向解耦服務後，p90 time per token 約下降 **3 倍**。這並不是 Infire 的孤立測量值，而是說明當流量中輸入長度、輸出長度及併發度發生變化時，將兩階段綁定在同一資源池中的代價可能顯著高於引入網路傳輸的額外複雜度。

Infire 的解耦部署由三個獨立服務構成：接收 OpenAI-compatible completion 請求的 `infire-server-router`、以 `--execution-mode=prefill` 運行的 Prefill server，以及 Decode server。路由器為請求生成 request ID，並在客戶端未提供時補充 sampling seed，隨後將請求同時轉發至 Prefill 與 Decode 兩端。

兩類伺服器各自使用一臺 **8×H200** 機器，但並行拓撲不同：Prefill 為 `TP4 / PP2`，Decode 為 `TP8 / PP1`。這是根據階段負載特徵選擇並行策略，而非在整條請求鏈路強行統一拓撲。路由器可部署在任意節點；Prefill 與 Decode 必須具有 RDMA 能力的網卡，並且應置於私有網路中，因為 Infire 的解耦機制沒有應用層認證。

請求到達後，Prefill 端負責 tokenization、prompt 計算、填充 KV Cache，並採樣第一個輸出 token `y₀`。與此同時，Decode 端獨立對同一輸入進行 tokenization，以計算所需 Cache page 數量，並將目標端 KV Cache 的地址和佈局資訊發送給 Prefill。這種並行控制流避免 Decode 被動等待 Prefill 完整結束後才開始資源準備。

為實現 GPU 間直傳，Infire 在啟動時預分配 KV Cache page 的 GPU 記憶體並註冊給 RDMA。它通過 Mooncake Transfer Engine 在網路上直接傳輸 Prefill GPU 記憶體到 Decode GPU 記憶體的 KV Cache，不經過 CPU 記憶體暫存。Cloudflare 為 C++ 編寫的 Mooncake 提供了 Rust bindings，即 [`mooncake-rs`](https://docs.rs/mooncake-rs/)，且每個 Infire server process 都暴露 Mooncake 的 IP:port endpoint。

這一鏈路最重要的並非“把快取傳過去”，而是保證快取語義正確。Prefill 在傳輸前會比對 prompt token 數量、按 token ID 順序計算的 digest，並驗證目標 KV Cache layout 兼容性。協議中的 layout 記錄了 `architecture`、`cache_dtype`、每頁 token 數、層數、行寬、page 大小，以及 tensor/pipeline parallel size。只有 prompt 對應的 Cache 可以傳輸，request ID 則將目的資訊與 Prefill 請求關聯起來。

傳輸成功後，Prefill 立即釋放自身的 KV Cache page；Decode 先發出 `y₀`，再從 `y₁` 開始繼續生成，結果通過 Router 流式回傳客戶端。若 Prefill 端遲遲沒有收到 destination，它只保留完成的 Cache 最多 **300 秒**，隨後釋放頁面。這一超時策略本質上是為分佈式控制面異常設置顯式資源回收邊界。

## 三、關鍵量化結果與實證觀察

Cloudflare 使用 Workers AI 的標準內部 benchmark，對不同部署方案、配置與硬件進行比較。Infire 的結果來自接近生產環境的隔離環境，目標模型為 Kimi K2.7 Code，節點規格為 **8×H200**，且結論聚焦較高併發水平。因此，這組數據應被理解為特定模型與部署拓撲下的工程測量，而不是跨模型、跨併發區間的普適排序。

在該條件下，Infire 的 Prefill TPS 最高較 SGLang 0.5.18 提升約 **44%**，Decode TPS 最高提升約 **14%**。由於 Prefill 更快，其 time to first token 也更低。兩類收益的差距符合階段屬性：Prefill 的計算和流水並行空間更大，而 Decode 更受記憶體帶寬約束，通常更難獲得同等幅度的吞吐改善。

KV Cache 的網路移動量揭示了 PD 解耦的容量前提。對於 Kimi K2.7 Code，跨 8 張 H200 GPU 的 BF16 Cache，在 **8k prompt tokens** 時約為 4.50 GB，在 **256k tokens** 時約為 144 GB。若八條獨立的 400 Gb/s InfiniBand 鏈路都被充分利用，對應理論傳輸時間分別為 **11.2 ms** 和 **360 ms**；實際耗時還會受其他因素影響。

Infire 的解耦模式僅支持 FP8 Cache，因此可將上述快取體積與理想傳輸時間減半。這是一個明確的系統級取捨：FP8 不只是降低顯存壓力，也決定長上下文 Cache 遷移的網路成本是否可接受。與此同時，快取格式、模型架構和並行度必須一致，意味著這種優化不能脫離嚴格的版本與佈局治理。

## 四、工程啟示與落地邊界

第一，推理性能優化應從完整請求生命週期建模，而不能只盯住 kernel。模型路由、批處理、權重和 Cache 記憶體、並行拓撲、網路數據面以及 token 流式返回都可能成為瓶頸。Cloudflare 將 Omni、Unweight 與 Infire 分別投向調度、權重和執行引擎，反映的是按瓶頸分層治理，而非押注單一優化手段。

第二，PD 解耦適合階段資源特徵明顯不同、並且網路基礎設施足以承載 Cache 遷移的環境。其收益來自獨立調優和獨立擴縮容，但代價是引入 Router、雙端 tokenization、請求關聯、RDMA 註冊、佈局校驗和失敗回收。對於請求量較低、上下文較短或缺少 RDMA 私網條件的部署，額外控制複雜度未必能夠被性能收益覆蓋。

第三，KV Cache 傳輸協議必須將“數據地址”與“語義兼容性”同時建模。Infire 對 token count、token digest 和 Cache layout 的校驗，避免了同一 request ID 下因 tokenizer、prompt、架構、精度或並行佈局差異導致的靜默錯誤。生產級分佈式推理中，錯誤快取比傳輸失敗更危險，因為它可能在表面成功的請求中產生不可見的推理偏差。

第四，自研引擎的價值不必以全面替代現有系統衡量。Cloudflare 明確承認 Infire 在新模型支持和 serving 功能上落後一代，但其工程產出是對 GPU 與推理內部機制的掌握，以及可驗證的參考實現。對於擁有穩定模型組合、明確硬件形態和持續容量壓力的平臺團隊，這種垂直整合可以形成優化空間；對於需要廣泛模型兼容性與成熟生態功能的團隊，主流推理引擎仍可能是更低風險的基線。
