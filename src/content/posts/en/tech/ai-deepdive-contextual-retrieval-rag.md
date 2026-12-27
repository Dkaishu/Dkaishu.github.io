---
title: "Deep Dive: How Anthropic's Contextual Retrieval Rebuilds RAG Recall with Chunk-Level Context"
date: 2026-12-28
summary: "Anthropic automatically prepends document-level context to each retrieval chunk and indexes it for both vector and BM25 search. Across code, papers, and fiction, the method reduces top-20 retrieval failure from 5.7% to 2.9%; combined with reranking, failed retrievals drop by up to 67%."
tags: ["RAG","Contextual Retrieval","BM25","Reranking","Prompt Caching"]
sources:
  - title: "Anthropic Engineering & Research: Contextual Retrieval"
    url: "https://www.anthropic.com/research/contextual-retrieval"
---

> **Source**: On September 19, 2024, Anthropic Engineering & Research published [*Introducing Contextual Retrieval*](https://www.anthropic.com/research/contextual-retrieval), proposing automatically generated chunk-level explanatory context to repair the information loss caused by traditional RAG chunking.

In Anthropic's cross-domain evaluation, Contextual Embeddings alone reduced the top-20 retrieval failure rate from **5.7% to 3.7%**. Adding Contextual BM25 further reduced it to **2.9%**. This is not a minor prompt-tuning adjustment to the generation model; it directly changes the information unit represented by the retrieval index.

The engineering value of the approach also lies in its clear cost boundary. Under assumptions of 800-token chunks, 8k-token documents, a 50-token instruction, and 100 tokens of context per chunk, Prompt Caching brings the cost of generating contextualized chunks to **$1.02 per million document tokens**. It converts what was previously an expensive repeated document-level understanding step into a batchable offline indexing operation.

## 1. Background and the Real Bottleneck

The basic RAG path splits a corpus into segments, typically no more than a few hundred tokens each, generates semantic vectors for them, and writes them to a vector database. At query time, the system recalls several chunks by semantic similarity between the query and the chunks, then inserts them into the generation model's context. This architecture scales a knowledge base far beyond a single context window, but its core cost is that **document structure is severed**.

A typical failure is not that the model fails to understand a sentence, but that the sentence is detached from its original referential scope. The original article uses an SEC filing as an example: a chunk stating "the company's revenue grew 3% quarter over quarter" is difficult to recall accurately for the query "What was ACME Corp's revenue growth in Q2 2023?" without the company name and quarter, and is also difficult to use safely in an answer after recall. Smaller chunk granularity improves retrieval efficiency, but this kind of context loss usually becomes more severe.

Traditional vector retrieval has another blind spot. Embeddings are good at encoding semantic proximity but may miss exact strings. For queries such as "Error code TS-999" that contain unique identifiers, semantic retrieval may return many generic error-code explanations, while **BM25** is more likely to hit the original string. BM25 builds on TF-IDF by incorporating document length and term-frequency saturation handling, preventing common words from dominating results; it is well suited to supplementing retrieval of exact terms, identifiers, and proper nouns.

Therefore, more mature traditional RAG runs BM25 and vector retrieval in parallel, merges and deduplicates results with rank fusion, and then selects top-K chunks for the prompt. However, this hybrid retrieval addresses the coverage problem of "semantic matching versus lexical matching"; it does not address the representation problem that "the indexed chunk itself lacks complete context." Anthropic's entry point is precisely the latter.

Before adopting complex RAG, the original article also offers an important scale judgment: if the knowledge base is smaller than **200,000 tokens, roughly 500 pages of material**, the entire knowledge base can be placed directly in the prompt without RAG. Claude's Prompt Caching can reduce latency for such repeated prompts by more than 2x and cost by up to 90%. This means Contextual Retrieval is not the default answer for every knowledge application, but is aimed at scenarios that exceed the context window and require indexed scaling.

## 2. Core Methodology and Architecture Breakdown

The principle of Contextual Retrieval is simple but far-reaching: do not index only the raw chunk; first generate for each chunk a **chunk-specific context** that explains its position and meaning within the full document. This context is prepended to the raw chunk and enters both the vector Embedding and the BM25 inverted index. The former is called **Contextual Embeddings**, and the latter **Contextual BM25**.

The key here is not adding a uniform document summary. The original article notes that the team experimented with adding a generic document summary to chunks and found very limited gains; they also evaluated hypothetical document embedding and summary-based indexing, with the latter performing worse. The reason is that a generic summary cannot reliably answer the referent, time, section relationship, or local argument of a specific segment. Contextual Retrieval pursues segment-level discriminative information, not document-level overview information.

Offline preprocessing can be broken down into five steps:

- Split the full document into chunks according to established boundaries;
- Submit "full document + current chunk" to Claude and ask it to generate concise, chunk-specific explanatory context;
- Prepend the generated text to the raw chunk;
- Build both semantic vector and BM25 indexes for "context + raw chunk";
- At the online stage, retrieve in parallel, fuse and deduplicate, and pass the top-ranked results to the generation model.

Anthropic uses Claude 3 Haiku to generate context. Each generated text is typically **50–100 tokens**. This length choice reflects an explicit engineering trade-off: the context must be sufficient to cover missing information such as company, time, topic, and entity relationships, while not allowing index size, vector input length, and BM25 document length to expand without control. It does not rewrite the original text; it attaches retrievable meta-context to the original text.

Prompt Caching is the prerequisite for scaling this approach. If the full text were repeatedly passed for every chunk of the same reference document, preprocessing cost would multiply with the number of chunks. Caching allows the document to be loaded first and referenced in subsequent chunk processing; the model can still understand the current chunk based on the full document without repeatedly sending the same document. The original article's estimate of **$1.02 per million document tokens** is based on this caching path and its specific token assumptions.

The online retrieval layer still retains hybrid retrieval rather than replacing BM25 with Contextual Embeddings. The logic can be summarized as follows: Contextual Embeddings encode "who, when, and in what document context this segment is about" into semantic space; Contextual BM25 brings key entities and exact terms that were originally absent from the chunk into lexical matching space. The two index channels improve different types of missed recall, and then fusion forms the candidate set.

## 3. Key Quantitative Results and Empirical Observations

Anthropic experimented across multiple knowledge domains, including codebases, fiction, ArXiv papers, and Science Papers, examining different Embedding models, retrieval strategies, and evaluation metrics. The charts report average performance across domains, using the best-performing **Gemini Text 004** Embedding configuration and fixing retrieval at top-20 chunks. The metric is **1 - recall@20**, i.e., the proportion of relevant documents that fail to appear in the top 20 chunks.

The baseline result shows a top-20 failure rate of **5.7%** for traditional retrieval. After adding Contextual Embeddings, this value drops to **3.7%**, a **35%** reduction in failure rate. This result shows that even without changing the number of recalled items, changing only the text representation being embedded already yields significant improvement at the retrieval stage.

Further combining Contextual Embeddings with Contextual BM25 reduces the failure rate to **2.9%**, a **49%** reduction relative to baseline. This ablation result is especially important: contextualization does not serve only vector retrieval; it also strengthens the lexical channel. Entity, title, or time information in user queries enters the BM25-visible term set through the generated chunk-level context, improving the discoverability of chunks that would otherwise be difficult to hit after being detached from the document.

The original article also reports that, combined with reranking on this basis, failed retrievals can be reduced by **67%**. Its reranking process is: initial retrieval obtains top-150 candidate chunks; candidate chunks and the user query are passed to a reranking model for scoring; the top-20 chunks are retained; these are then passed to the generation model. Contextual Retrieval increases the probability that "the correct answer enters the candidate pool," while the reranker addresses uneven relevance within the candidate pool; the two serve different roles.

The benefit of reranking is not limited to accuracy. Initial retrieval over a large knowledge base often returns hundreds of candidates with varying relevance; passing all of them directly to the generation model increases cost, latency, and distracting information. Reranking performs finer-grained filtering before generation, reducing the final context burden. However, the original article does not disclose the reranking model used, per-domain breakdowns, or specific end-to-end answer-quality numbers, so the 67% figure cannot be simplified into a fixed question-answering improvement for arbitrary business settings.

Regarding candidate count, Anthropic compared providing 5, 10, and 20 chunks to the model and reported that **20 chunks was optimal**. This is not a universal constant: more chunks increase the probability of including relevant information but may also dilute the generation model's attention. This observation reinforces a frequently overlooked fact: retrieval evaluation and answer-generation evaluation must be conducted together; one cannot assume the final answer is better merely because recall rises.

## 4. Engineering Implications and Deployment Boundaries

First, the main quality problem in RAG is often not that the retrieval algorithm is insufficiently complex, but that the indexed object has incomplete information. Teams should first check whether chunking has lost entities, time, titles, sections, table sources, and referential relationships. If answers depend on this information, merely increasing chunk overlap or blindly expanding top-K usually cannot fundamentally repair the representation defect.

Second, contextualization should be treated as a form of **offline knowledge compilation**. The input is the full document and chunks; the output is enhanced chunks consumable by multiple retrievers. Because the same enhanced text is used by both Embedding and BM25, the index layer can retain existing hybrid retrieval, fusion, and deduplication architecture; the main changes are concentrated in the ingestion pipeline rather than the online question-answering protocol. This lowers integration difficulty for experimenting within existing RAG systems.

Third, dual-channel recall must be maintained. Embeddings are effective for conceptual expression, paraphrasing, and implicit topics; BM25 is effective for error codes, version numbers, legal clause numbers, and technical terms. Contextual Retrieval does not negate this complementarity; by letting both channels see the same supplementary context, it increases their combined value. Deploying only a vector database while ignoring lexical indexing still exposes the system to missed recall on exact matches.

Fourth, domain-specific contextualizer prompts deserve to be treated as an evaluation variable. The original article explicitly states that generic prompts are already effective, but adding information such as glossaries for a specific domain may yield further gains. For example, when key terms are defined only in other documents in the knowledge base, the prompt can require the model to explicitly supply the relevant explanation. At the same time, this introduces a risk regarding the accuracy of generated context: context is model-generated index content and should be validated on a representative query set to check whether it causes entity mismatches or semantic drift.

Deployment also requires careful handling of chunk boundaries, chunk size, and overlap. Anthropic explicitly treats these as variables affecting performance, not negligible preprocessing details. Larger chunks may retain more natural context but reduce retrieval localization precision; smaller chunks rely more on generated context and may increase index count and preprocessing workload. The original article does not provide a universally optimal chunk size across scenarios, so comparison should be based on business corpora and real question sets.

Finally, evaluation should cover at least three layers: top-K retrieval failure rate, candidate quality after reranking, and answer quality based on the final prompt. The original article specifically notes that when passing contextualized chunks to the generation model, "context" and "raw chunk" can be distinguished, and that evaluation should always be run. Its implicit boundary is that adding context to retrieval chunks improves discoverability, but the generation stage still needs to identify which content is auxiliary explanation and which content is directly quotable source evidence. Only by incorporating indexing, ranking, and answering into evaluation together can Contextual Retrieval move from a paper-style technique to a maintainable production capability.
