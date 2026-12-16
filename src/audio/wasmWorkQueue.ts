export type WasmWorkTaskKind = 'llm' | 'tts';

export interface WasmWorkEnqueueOptions {
  readonly priority?: number;
  readonly isCancelled?: () => boolean;
}

export interface WasmWorkQueueStats {
  readonly activeKind: WasmWorkTaskKind | null;
  readonly activeCount: number;
  readonly maxObservedConcurrent: number;
  readonly queuedCount: number;
  readonly completedCount: number;
}

export interface WasmWorkQueue {
  enqueue<T>(
    kind: WasmWorkTaskKind,
    run: () => Promise<T>,
    options?: WasmWorkEnqueueOptions,
  ): Promise<T>;
  getStats(): WasmWorkQueueStats;
  resetForTest(): void;
}

interface QueuedTask<T = unknown> {
  readonly kind: WasmWorkTaskKind;
  readonly priority: number;
  readonly seq: number;
  readonly run: () => Promise<T>;
  readonly isCancelled?: () => boolean;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
  detached?: boolean;
}

/**
 * Serializes heavy WASM worker inferences (SmolLM2-135M and Kokoro-82M) so both never
 * execute simultaneously during Rapier3D physics simulation ticks.
 */
export function createWasmWorkQueue(): WasmWorkQueue {
  let activeCount = 0;
  let activeKind: WasmWorkTaskKind | null = null;
  let activeTask: QueuedTask | null = null;
  let maxObservedConcurrent = 0;
  let completedCount = 0;
  let seqCounter = 0;
  const pendingQueue: QueuedTask[] = [];

  const drainNext = (): void => {
    while (activeCount === 0 && pendingQueue.length > 0) {
      const next = pendingQueue.shift()!;
      if (next.isCancelled?.()) {
        next.reject(new Error('WASM task cancelled before execution'));
        continue;
      }
      executeTask(next);
      break;
    }
  };

  const executeTask = <T>(task: QueuedTask<T>): void => {
    activeCount += 1;
    activeKind = task.kind;
    activeTask = task as QueuedTask;
    if (activeCount > maxObservedConcurrent) {
      maxObservedConcurrent = activeCount;
    }

    let taskPromise: Promise<T>;
    try {
      taskPromise = task.run();
    } catch (err) {
      taskPromise = Promise.reject(err);
    }

    taskPromise
      .then(
        (val) => {
          if (task.detached) {
            task.resolve(val);
            return;
          }
          completedCount += 1;
          activeCount = Math.max(0, activeCount - 1);
          activeKind = null;
          if (activeTask === (task as QueuedTask)) {
            activeTask = null;
          }
          task.resolve(val);
          drainNext();
        },
        (err) => {
          if (task.detached) {
            task.reject(err);
            return;
          }
          completedCount += 1;
          activeCount = Math.max(0, activeCount - 1);
          activeKind = null;
          if (activeTask === (task as QueuedTask)) {
            activeTask = null;
          }
          task.reject(err);
          drainNext();
        },
      );
  };

  return {
    enqueue<T>(
      kind: WasmWorkTaskKind,
      run: () => Promise<T>,
      options?: WasmWorkEnqueueOptions,
    ): Promise<T> {
      if (options?.isCancelled?.()) {
        return Promise.reject(new Error('WASM task cancelled before enqueue'));
      }

      if (activeCount > 0 && activeTask?.isCancelled?.()) {
        activeTask.detached = true;
        activeTask = null;
        activeCount = 0;
        activeKind = null;
      }

      const priority = options?.priority ?? (kind === 'tts' ? 1 : 2);
      const seq = ++seqCounter;

      return new Promise<T>((resolve, reject) => {
        const task: QueuedTask<T> = {
          kind,
          priority,
          seq,
          run,
          isCancelled: options?.isCancelled,
          resolve,
          reject,
        };

        if (activeCount === 0 && pendingQueue.length === 0) {
          // Invoke immediately when idle so synchronous worker postMessage expectations hold
          executeTask(task);
          return;
        }

        // Insert sorted by ascending priority, preserving FIFO order within same priority
        let insertIdx = pendingQueue.length;
        for (let i = 0; i < pendingQueue.length; i += 1) {
          const item = pendingQueue[i]!;
          if (priority < item.priority || (priority === item.priority && seq < item.seq)) {
            insertIdx = i;
            break;
          }
        }
        pendingQueue.splice(insertIdx, 0, task as QueuedTask);
      });
    },

    getStats(): WasmWorkQueueStats {
      return {
        activeKind,
        activeCount,
        maxObservedConcurrent,
        queuedCount: pendingQueue.length,
        completedCount,
      };
    },

    resetForTest(): void {
      while (pendingQueue.length > 0) {
        const dropped = pendingQueue.shift()!;
        dropped.reject(new Error('WASM work queue reset'));
      }
      activeCount = 0;
      activeKind = null;
      activeTask = null;
      maxObservedConcurrent = 0;
      completedCount = 0;
      seqCounter = 0;
    },
  };
}

let sharedWasmWorkQueue: WasmWorkQueue | null = null;

export function getSharedWasmWorkQueue(): WasmWorkQueue {
  if (!sharedWasmWorkQueue) {
    sharedWasmWorkQueue = createWasmWorkQueue();
  }
  return sharedWasmWorkQueue;
}

export function resetSharedWasmWorkQueueForTest(): void {
  sharedWasmWorkQueue?.resetForTest();
  sharedWasmWorkQueue = null;
}
