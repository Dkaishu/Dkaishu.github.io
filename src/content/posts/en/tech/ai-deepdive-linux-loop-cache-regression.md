---
title: "Deep Dive: How Vercel Fixed a Linux loop Device Regression and Sped Up Build Cache Initialization by 99%"
date: 2026-12-22
summary: "Vercel found that after Linux 6.15, an unconditional flush in the loop driver forced freshly downloaded SquashFS cache mounts to wait for dirty pages to be written to disk. A 12-line patch restored conditional flushing based on direct I/O, cutting build initialization by 2.3 seconds on average and 14 seconds at P99, and the fix was pushed upstream to Linux 7.5."
tags: ["Linux kernel","loop device","build cache","SquashFS","performance engineering","I-O"]
sources:
  - title: "Vercel Blog: Patching the Linux kernel for 99% faster build cache initialization"
    url: "https://vercel.com/blog/patching-the-linux-kernel-for-99-faster-build-cache-initialization"
---

> **Source**: On December 16, 2026, the Vercel team published [*Patching the Linux kernel for 99% faster build cache initialization*](https://vercel.com/blog/patching-the-linux-kernel-for-99-faster-build-cache-initialization) on the Vercel Blog, reviewing a build cache mount regression caused by a Linux kernel behavior change and the full path from production observation to upstream fix.

In Vercel's build pipeline, cache restoration should be a millisecond-level operation, yet after a kernel upgrade it began showing second-level tail latency. The fix that eventually shipped made build initialization **2.3 seconds faster on average**, 6.5 seconds faster at P90, and 14 seconds faster at P99. For a platform that continuously creates short-lived build VMs, this is not a local micro-optimization but a systemic loss on the critical path.

More notable is that the problem was not in network downloads, the SquashFS format, or the application runtime, but in an unconditional dirty-page writeback when a loop device attaches a file. Using production distributions, controlled experiments, kernel version comparisons, and block-layer tests, Vercel narrowed an apparently sporadic "two-second anomaly" into a verifiable, upstreamable kernel fix.

## 1. Background and the Real Bottleneck

A Vercel build proceeds through: starting an isolated build machine, fetching source code, restoring the build cache, installing dependencies, running the build, and deploying artifacts. The team had previously reduced build initialization time by **45%** and file-write I/O wait by 75%; parallel cache shard downloads had cut it by another 30%. Against that backdrop, second-level stalls during cache restoration stood out.

The cache is not a tar archive to unpack but a compressed, read-only **SquashFS image**. During restoration, the system attaches the image file as a loop device and mounts the filesystem inside it, reading files on demand. This design avoids pre-expanding a cache whose compressed size can reach **5 GB**; decompressing it every time would add several seconds and negate the value of the mount approach.

The anomaly first surfaced while optimizing source fetching. The team benchmarked the full path from commit to the start of the build command, and once the source step got faster, a cache mount taking more than two seconds appeared in the trace. This illustrates a basic rule of performance engineering: a local optimization does not automatically reduce total latency; it often just makes the next previously hidden bottleneck visible.

After expanding the production sample, Vercel did not simply attribute the issue to averages. It found two diagnostically useful patterns: first, mount time grew with cache image size; second, slow mounts occurred only immediately after a download finished, and after waiting long enough, even large images mounted instantly. This narrowed the investigation from the download path and cache contents to the **on-disk state of the file**.

## 2. Core Methodology and Architecture Breakdown

When Linux receives downloaded data, it typically writes it to the page cache first and asynchronously writes it back to disk. Pages not yet written back are called **dirty data**. This mechanism should help overlap downloads with subsequent reads: a loop device can read a file through the page cache by default, so it should be able to start reading even if the image has not been fully written to disk.

Vercel therefore formed a falsifiable hypothesis: if the mount is indeed waiting for dirty data to be written back, then forcing the image directly to disk and waiting for dirty pages to clear before mounting should eliminate the delay. The experiment clearly supported the hypothesis, with mount time dropping from **2.58 seconds to 4 milliseconds**. The importance of this step is that it did not modify the production path directly but first turned correlation into a causal mechanism.

The team then compared changes in the build VM's guest kernel from **Linux 6.12 to 6.18** and located a specific commit. That commit made the loop driver wait for relevant dirty data to be flushed to disk when a file is attached to a loop device, regardless of whether direct I/O is ultimately used. Vercel's consecutive "attach and mount" operations turned that wait directly into a slow mount.

The loop device has two relevant read semantics: the default mode reads through the page cache and can see data not yet written to disk; direct I/O bypasses the page cache and reads directly from disk. For the latter, dirty pages must be flushed first, or the device may not see the latest content. Therefore, **before Linux 6.15**, the loop driver flushed only when direct I/O would be used after initialization, a conditional constraint matching the I/O semantics.

The original motivation for the change was not arbitrary. The kernel lock checker had found a deadlock risk in a file-swap scenario: thread A pauses the loop device and then flushes the new file, with the flush waiting on a filesystem lock; thread B holds that lock and tries to write back to the already paused loop device, waiting for the file swap to complete. This forms a cycle of "flush waits for lock, filesystem waits for device, device waits for flush."

The original commit eliminated the deadlock window by completing the flush before pausing the loop device, but it also expanded the flush to **every attach, in both modes**. The stated reason in the code comment was "may switch to direct I/O in the future." This choice preserved conservatism for a potential mode switch, but made the default page-cache mode pay an unnecessary synchronous writeback cost.

This is why the issue was amplified in Vercel's scenario. When a cache image has just finished downloading, most of its data is still dirty; the larger the image, the more writeback must be waited for. Moreover, the build VM is discarded after the build completes, so writing the cache fully to persistent disk in advance neither improves later reuse nor serves readability in the current default mode. The kernel's general safety policy and the performance goals of short-lived workloads conflict here.

Vercel's fix was restrained: restore the pre-6.15 condition, flushing only when the loop device will use direct I/O after setup. The patch modifies a single file, **adding 7 lines and deleting 5**. If a device switches to direct I/O after setup, the switch path itself still performs a flush, so default-path performance was not gained at the expense of direct I/O correctness.

## 3. Key Quantitative Results and Empirical Observations

To validate the patch, the team used AI to build a sandbox VM with a rate-limited disk and a freshly written file, deliberately reproducing the key condition that "most of the file is still dirty data." This test design did not mask the problem with a normal disk state but verified behavioral differences under the state most likely to trigger degradation.

In that environment, attaching a freshly written **512 MiB** file to a default-mode loop device dropped from about **3.5 seconds to under 0.1 seconds**. Meanwhile, the Linux block layer's `blktests` produced identical results before and after the fix. The former proves the critical performance path was restored; the latter provides a regression signal that block-layer behavior did not degrade unexpectedly.

Production results are more representative than a single-point test. After Vercel deployed the patch in its custom kernel to build machines on **December 3**, build initialization was 2.3 seconds shorter on average, 6.5 seconds shorter at P90, and 14 seconds shorter at P99. The average shows broad benefit across the path, while the significant P99 reduction indicates that combinations such as large caches and just-completed downloads had caused substantial tail amplification.

Two workloads give a more intuitive sense of scale: cache mount time for a small Python backend dropped from **1.3 seconds to 3 milliseconds**; for a large Next.js documentation site, from **8.6 seconds to 8 milliseconds**. These results are not about faster cache downloads but about removing a barrier that should not have existed after download—waiting for writeback before reading—and thus shortening the initialization dependency graph.

The team also closed the loop upstream: the patch was submitted to the mailing list on **November 26**, reviewed by Christoph Hellwig on November 30, and merged into the block tree by Jens Axboe on December 9, queued for Linux 7.5 and marked for backport to stable kernels. For infrastructure teams, a production hotfix is only the first step; feeding a general fix back upstream reduces the long-term cost of maintaining a custom kernel fork.

## 4. Engineering Lessons and Applicability Boundaries

First, performance diagnosis should prioritize **state correlation** rather than merely comparing fast and slow samples. Three facts—correlation with file size, occurrence immediately after download, and disappearance after waiting—jointly point to the dirty-page lifecycle. Compared with replacing components broadly, such constraint-driven hypotheses narrow the system boundary faster.

Second, distinguish "data is readable" from "data is persisted." For a read-only SquashFS read through the page cache by default, data can serve the mount once it is in memory; for direct I/O, it must be on disk. Much of the extra waiting in build, cache, and image systems stems from conflating these two semantics.

Third, performance fixes cannot rely on benchmarks alone. Vercel also checked the original cause of the deadlock: during setup the loop device is not yet paused, so the flush cannot get stuck behind a paused device; and a later switch to direct I/O still retains an independent flush. This shows that restoring the old condition is not rolling back a safety fix but placing the safety constraint back at the state transition that actually needs it.

Fourth, tail-latency management must extend from application code into the kernel and I/O stack. A cache mount in a build system may be a single step, but it sits on the serial critical path of every build and is coupled with image size, disk writeback pressure, and VM lifecycle. A 14-second P99 reduction is worth far more than optimizing average throughput on a non-critical path.

The approach also has clear boundaries. It targets the combination of **a freshly written file, default page-cache mode, and subsequent attachment as a loop device**; it cannot be generalized to "files need not be flushed." Devices using direct I/O still require data to be on disk; caches that need persistent reuse across processes or nodes must have their persistence timing evaluated separately. More importantly, any kernel behavior change should undergo regression testing against the target kernel version rather than being promoted solely on the basis of application-side latency improvements.

From a methodological standpoint, the most reusable part of this review is not "patching the kernel" but the complete narrowing chain: first discover a new bottleneck with end-to-end traces, then extract state patterns from production samples; validate the dirty-data hypothesis with a minimal experiment; locate the specific semantic change with a version diff; and finally complete controlled validation, production rollout, and upstream maintenance. For AI engineering and build platforms running large-scale short-lived tasks, this is a more reliable path to system optimization than parameter tuning alone.
